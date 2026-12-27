'use strict';

// Native screen rendering; Chromium is a build tool, never a Worker dependency.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { server } = require('../preview.cjs');

function browserPath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const windows = process.platform === 'win32';
  const names = windows ? ['chrome.exe', 'msedge.exe'] :
    ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'chrome-headless-shell'];
  const folders = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const candidates = folders.flatMap(dir => names.map(name => path.join(dir, name)));
  if (windows) {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(path.join(root, 'Google/Chrome/Application/chrome.exe'), path.join(root, 'Microsoft/Edge/Application/msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  const browser = candidates.find(p => {
    try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; }
  });
  if (!browser) throw Error('未找到 Chrome、Edge 或 Chromium；请安装浏览器或将 CHROME_PATH 指向可执行文件。');
  return browser;
}

function deadline(work, ms, message) {
  let timer;
  return Promise.race([work, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(message)), ms);
  })]).finally(() => clearTimeout(timer));
}

async function openPage(child, stopped, diagnostics) {
  // A new, isolated browser publishes its random loopback DevTools port on stderr.
  const endpoint = await deadline(new Promise((resolve, reject) => {
    child.stderr.on('data', chunk => {
      diagnostics.tail = (diagnostics.tail + chunk).slice(-3000);
      const match = diagnostics.tail.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (match) resolve('http://127.0.0.1:' + match[1]);
    });
    stopped.then(() => reject(Error('浏览器未能启动；请检查 CHROME_PATH 和浏览器系统依赖。')));
  }), 20000, '等待浏览器启动超时。');
  const targets = await (await fetch(endpoint + '/json/list', {signal: AbortSignal.timeout(5000)})).json();
  const target = targets.find(tab => tab.type === 'page');
  if (!target) throw Error('浏览器未创建截图标签页。');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await deadline(once(socket, 'open'), 5000, '无法连接截图标签页。');
  let id = 0;
  const pending = new Map();
  const loaded = Promise.withResolvers();
  const errors = [];
  socket.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.method === 'Page.loadEventFired') loaded.resolve();
    if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400) {
      errors.push(msg.params.response.status + ' ' + new URL(msg.params.response.url).pathname);
    }
    const reply = pending.get(msg.id);
    if (!reply) return;
    pending.delete(msg.id);
    if (msg.error) reply.reject(Error(msg.error.message)); else reply.resolve(msg.result);
  });
  socket.addEventListener('close', () => {
    for (const p of pending.values()) p.reject(Error('截图浏览器已断开。'));
    pending.clear();
  });
  return {socket, loaded: loaded.promise, errors, send(method, params = {}) {
    const reply = Promise.withResolvers();
    pending.set(++id, reply);
    socket.send(JSON.stringify({id, method, params}));
    return reply.promise;
  }};
}

async function capture(page, url) {
  const {send} = page;
  await send('Page.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 960, height: 900, deviceScaleFactor: 1.5, mobile: false});
  await send('Emulation.setEmulatedMedia', {media: 'screen', features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  const nav = await send('Page.navigate', {url});
  if (nav.errorText) throw Error(nav.errorText);
  await page.loaded;

  const prepared = await send('Runtime.evaluate', {awaitPromise: true, returnByValue: true, expression: `(async () => {
    if (!document.querySelector('main.manuscript') || !document.querySelector('.colophon')) throw Error('首页未完整加载');
    const style = document.createElement('style');
    style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}';
    document.head.append(style);
    const images = [...document.images].filter(i => i.getAttribute('src') && i.getClientRects().length);
    for (const i of images) i.loading = 'eager';
    await Promise.all(images.map(i => i.decode().catch(() => { throw Error('可见图片未能解码：' + i.alt); })));
    await document.fonts.ready;
    if ([...document.fonts].some(f => f.status === 'error')) throw Error('本地字体加载失败');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`});
  if (prepared.exceptionDetails) throw Error(prepared.exceptionDetails.exception?.description || '快照资源加载失败');
  if (page.errors.length) throw Error('快照资源请求失败：' + page.errors.join('，'));
  const {cssContentSize} = await send('Page.getLayoutMetrics');
  const clip = {x: 0, y: 0, width: Math.ceil(cssContentSize.width), height: Math.ceil(cssContentSize.height), scale: 1};
  const {data} = await send('Page.captureScreenshot', {format: 'webp', quality: 90, fromSurface: true, captureBeyondViewport: true, clip});
  const bytes = Buffer.from(data, 'base64');
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
      bytes.readUInt32LE(4) + 8 !== bytes.length) throw Error('浏览器未生成完整的 WebP。');
  return bytes;
}

async function snapshot(root) {
  const binary = browserPath();
  const preview = server(root);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scroll-chrome-'));
  let child, stopped, page;
  const diagnostics = {tail: ''};
  try {
    preview.listen(0, '127.0.0.1');
    await once(preview, 'listening');
    child = spawn(binary, ['--headless', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + profile,
      'about:blank'], {stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
    stopped = new Promise(resolve => child.once('close', resolve));
    const startError = new Promise((_, reject) => child.once('error', reject));
    page = await Promise.race([openPage(child, stopped, diagnostics), startError]);
    return await deadline(capture(page, 'http://127.0.0.1:' + preview.address().port + '/'), 60000, '整页快照超时，请检查图片、字体和浏览器。');
  } catch (error) {
    const detail = diagnostics.tail.trim().split('\n').filter(l => !l.includes('DevTools listening')).slice(-2).join('\n');
    throw Error('首页快照失败：' + error.message + (detail ? '\n' + detail : ''), {cause: error});
  } finally {
    page?.socket.close();
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (stopped) await stopped;
    preview.closeAllConnections();
    if (preview.listening) await new Promise(resolve => preview.close(resolve));
    fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 150});
  }
}

module.exports = { snapshot };
