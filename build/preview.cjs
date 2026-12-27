'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

// 本地预览配置。可直接修改默认值，也可使用环境变量临时覆盖。
const HOST = process.env.PREVIEW_HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 2117);
const ROOT = path.resolve(process.env.PREVIEW_ROOT || path.join(__dirname, '../dist'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function insideRoot(root, file) {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' &&
    !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function resolveFile(root, requestUrl) {
  const url = new URL(requestUrl, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  const relative = pathname + (pathname.endsWith('/') ? 'index.html' : '');
  const file = path.resolve(root, '.' + relative);

  // Check both the requested path and the resolved real path (including symlinks).
  if (!insideRoot(root, file) || !fs.existsSync(file)) return null;
  const real = fs.realpathSync(file);
  if (!insideRoot(root, real)) return null;
  const stat = fs.statSync(real);
  return stat.isFile() ? { file: real, size: stat.size, type: MIME[path.extname(file)] } : null;
}

function server(root) {
  root = fs.realpathSync(root);
  if (!fs.statSync(root).isDirectory()) throw Error('预览目录不是文件夹：' + root);

  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    try {
      const asset = resolveFile(root, req.url);
      if (!asset) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      res.writeHead(200, {
        'Content-Type': asset.type || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': asset.size,
      });

      if (req.method === 'HEAD') {
        res.end();
      } else {
        const stream = fs.createReadStream(asset.file);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      }
    } catch {
      if (res.headersSent) res.destroy();
      else {
        res.writeHead(400);
        res.end('Bad request');
      }
    }
  });
}

function start() {
  if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
    console.error('预览端口无效，请检查 PORT（0–65535）。');
    process.exitCode = 1;
    return;
  }

  try {
    const preview = server(ROOT);
    preview.once('error', error => {
      console.error('预览启动失败：' + error.message);
      process.exitCode = 1;
    });
    preview.listen(PORT, HOST, () => {
      const host = HOST.includes(':') ? '[' + HOST + ']' : HOST;
      console.log('本地预览：http://' + host + ':' + preview.address().port + '/');
      console.log('预览目录：' + ROOT);
    });
  } catch (error) {
    console.error('预览启动失败：' + error.message);
    console.error('请先运行 npm run build，并检查预览目录。');
    process.exitCode = 1;
  }
}

if (require.main === module) start();

module.exports = { server };
