'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { own, isText, safeUrl, siteOrigin, profileName } = require('./html.cjs');

function localName(value) {
  if (!safeUrl(value, true)) throw Error('需使用站内相对资源路径');
  const raw = String(value).split(/[?#]/, 1)[0];
  const name = decodeURIComponent(raw).replace(/^(?:\.\/|\/)/, '');
  if (!name || name.split('/').some(x => !x || /[ .]$/.test(x)) ||
      name.includes('\\') || name.includes('\0') || name.includes(':')) {
    throw Error('无效资源路径');
  }
  return name;
}

// Decode before checking reserved paths; case and trailing dots/spaces can
// alias a directory on Windows. Local-only paths never enter release output.
function assetName(value) {
  const name = localName(value);
  const first = name.split('/')[0].toLowerCase().replace(/[ .]+$/, '');
  if (first === 'local-sealed' || first === '.local') {
    throw Error('正式资源不能引用本地专用目录');
  }
  return name;
}

// Check each component before reading a file: a link can point at private
// material even when a public-looking path itself passes validation.
function assertNoSymlink(root, name) {
  let current = root;
  for (const part of name.split('/')) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw Error('资源路径不得包含符号链接');
    } catch (error) {
      if (error.code === 'ENOENT') break;
      throw error;
    }
  }
}

// JSON.parse remains the parser. Some V8 errors omit coordinates, notably
// misspelled literals. Locate their first invalid token without guessing from
// the abbreviated (and potentially sensitive) text in the error message.
function tokenPosition(text, unexpected) {
  const token = /[ \t\r\n]+|[{}\[\]:,]|"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let offset = 0;
  while (offset < text.length) {
    token.lastIndex = offset;
    if (token.exec(text)) {
      offset = token.lastIndex;
      continue;
    }
    const literal = { t: 'true', f: 'false', n: 'null' }[text[offset]];
    if (literal) {
      let i = 0;
      while (i < literal.length && text[offset + i] === literal[i]) i++;
      offset += i;
    }
    return text[offset] === unexpected ? offset : null;
  }
  return null;
}

function syntaxError(file, text, error) {
  const native = error.message;
  const coordinates = / at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(native);
  const unexpected = /^Unexpected token '([\s\S])',/.exec(native);
  let offset = null;
  let reason = 'JSON.parse 无法解析此文件';
  if (coordinates) {
    offset = Number(coordinates[1]);
    reason = native.slice(0, coordinates.index);
  } else if (unexpected) {
    offset = tokenPosition(text, unexpected[1]);
    reason = 'Unexpected token ' + JSON.stringify(unexpected[1]);
  } else if (native === 'Unexpected end of JSON input') {
    offset = text.length;
    reason = native;
  } else if (/^"?(?:undefined|NaN|Infinity)"? is not valid JSON$/.test(native)) {
    reason = native;
  }
  // Never echo JSON excerpts or private source lines into build logs.
  const lines = offset === null ? null : text.slice(0, offset).split(/\r\n|\n|\r/);
  const location = lines ? ':' + lines.length + ':' + (lines.at(-1).length + 1) : '';
  return Error(file + location + ' JSON 语法错误：' + reason +
    '\n修正提示：字符串和键名使用英文双引号（例如 "label": "图名"），检查逗号、括号及转义；JSON 不支持 // 注释或尾逗号。');
}

function readJson(root, file, validate) {
  let text;
  try {
    assertNoSymlink(root, file);
    text = fs.readFileSync(path.join(root, file), 'utf8');
  } catch (error) {
    throw Error(file + ' 读取失败（' + (error.code || 'I/O error') + '）' +
      '\n修正提示：确认文件存在且可读。');
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw syntaxError(file, text, error);
  }

  validate(data, (field, reason, example) => {
    throw Error(file + ' · ' + field + ' 配置错误：' + reason +
      '\n修正示例：' + example);
  });
  return data;
}

function object(value, fail, field = '顶层') {
  if (!own(value)) fail(field, '必须是 JSON 对象', '{}');
}

function array(value, fail, field) {
  if (!Array.isArray(value)) fail(field, '必须是 JSON 数组', '[]');
}

function string(value, fail, field, example, required = false) {
  if (required ? !isText(value) : value != null && typeof value !== 'string') {
    fail(field, required ? '必须是非空字符串' : '必须是字符串', example);
  }
}

function imagePath(value, fail, field) {
  let name;
  try {
    name = assetName(value);
  } catch (error) {
    fail(field, error.message === '正式资源不能引用本地专用目录' ? error.message : '必须是 public/ 内有效的站内相对图片路径', '"./images/示例.png"');
  }
  if (!/\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(name)) {
    fail(field, '仅支持 PNG、JPEG、GIF、WebP、AVIF、SVG、BMP、ICO 图片', '"./images/示例.png"');
  }
}

function validatePerson(data, fail) {
  const field = 'person';
  object(data, fail, field);
  string(data.description, fail, field + '.description', '"角色简介。"');
  string(data.additionalType, fail, field + '.additionalType', '"https://example.com/type"');
  if (isText(data.additionalType) && (!/^https?:\/\//i.test(data.additionalType) || !safeUrl(data.additionalType))) {
    fail(field + '.additionalType', '必须是 HTTP(S) 类型网址', '"https://example.com/type"');
  }
  for (const key of ['alternateName', 'knowsLanguage', 'knowsAbout', 'properties']) {
    if (data[key] == null) continue;
    const name = field + '.' + key;
    array(data[key], fail, name);
    data[key].forEach((value, i) => string(value, fail, name + '[' + i + ']', '"示例文字"', true));
  }
}

function validateSite(cfg, fail) {
  object(cfg, fail);
  try {
    siteOrigin(cfg);
  } catch {
    fail('origin', '必须是有效的 HTTP(S) 站点地址', '"https://example.com"');
  }
  for (const field of ['theme', 'tagline']) {
    if (typeof cfg[field] !== 'string') fail(field, '必须是字符串', '"示例文字"');
  }
  string(cfg.appTitle, fail, 'appTitle', '"应用名称后缀"');
  array(cfg.poem, fail, 'poem');
  cfg.poem.forEach((line, i) => {
    if (typeof line !== 'string') fail('poem[' + i + ']', '诗句必须是字符串', '"诗句"');
  });
  if (cfg.avatar != null && cfg.avatar !== '') imagePath(cfg.avatar, fail, 'avatar');
  if (cfg.person != null) validatePerson(cfg.person, fail);
  if (cfg.chapters != null) {
    object(cfg.chapters, fail, 'chapters');
    for (const [key, item] of Object.entries(cfg.chapters)) {
      const field = 'chapters[' + JSON.stringify(key) + ']';
      object(item, fail, field);
      for (const name of ['id', 'heading', 'accent']) {
        string(item[name], fail, field + '.' + name, name === 'accent' ? '"violet"' : '"chapter-id"');
      }
    }
  }
}

function validateProfile(data, fail) {
  object(data, fail);
  try {
    profileName(data);
  } catch {
    fail('基础信息.名字', '必须存在非空姓名字符串', '"姓名 (Roman Name)"');
  }
}

function validateImages(data, fail) {
  object(data, fail);
  array(data.images, fail, 'images');
  data.images.forEach((item, i) => {
    const field = 'images[' + i + ']';
    object(item, fail, field);
    imagePath(item.src, fail, field + '.src');
    for (const name of ['label', 'alt']) {
      string(item[name], fail, field + '.' + name, '"示例文字"');
    }
  });
}

function link(value, fail, field) {
  if (!safeUrl(value)) fail(field, '必须是有效的站内路径或 HTTP(S)/mailto 链接', '"https://example.com/"');
}

function validateLinks(data, fail) {
  object(data, fail);
  array(data.links, fail, 'links');
  data.links.forEach((item, i) => {
    const field = 'links[' + i + ']';
    object(item, fail, field);
    string(item.category, fail, field + '.category', '"传说故事"');
    string(item.icon, fail, field + '.icon', '"tome"');
    array(item.entries, fail, field + '.entries');
    item.entries.forEach((entry, j) => {
      const name = field + '.entries[' + j + ']';
      object(entry, fail, name);
      string(entry.title, fail, name + '.title', '"新故事"', true);
      link(entry.url, fail, name + '.url');
      string(entry.description, fail, name + '.description', '"故事简介"');
      string(entry.badge, fail, name + '.badge', '"童话集"');
    });
  });
}

function validateContacts(data, fail) {
  array(data, fail, '顶层');
  data.forEach((item, i) => {
    const field = '[' + i + ']';
    object(item, fail, field);
    const keys = Object.keys(item);
    if (keys.length && keys.every(key => key.startsWith('_'))) return;
    string(item.platform, fail, field + '.platform', '"website"', true);
    string(item.label, fail, field + '.label', '"个人网站"');
    if (item.platform === 'email') {
      for (const name of ['user', 'domain']) {
        const example = name === 'user' ? '"name"' : '"example.com"';
        string(item[name], fail, field + '.' + name, example, true);
        if (/[\r\n]/.test(item[name])) fail(field + '.' + name, '不能包含换行', example);
      }
    } else {
      link(item.url, fail, field + '.url');
      string(item.icon, fail, field + '.icon', '"https://example.com/icon.png" 或完整内联 SVG');
    }
  });
}

function readContent(src) {
  const root = path.dirname(src);
  const json = (name, validate) => readJson(root, path.basename(src) + '/' + name, validate);
  const cfg = json('site.config.json', validateSite);
  const profile = json('Yume_Hatsuyuki.json', validateProfile);
  const gallery = json('gallery.json', validateImages);
  const links = json('links.json', validateLinks);
  const contacts = json('contacts.json', validateContacts);

  const sealed = json('sealed.json', validateImages);
  return { cfg, profile, gallery, links, contacts, sealed };
}

module.exports = { readContent, localName, assetName, assertNoSymlink };
