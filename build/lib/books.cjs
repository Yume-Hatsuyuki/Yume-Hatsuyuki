'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { esc: e, join, safeUrl, externalLinkAttrs, siteOrigin, linkCategories } = require('./html.cjs');
const { markdown } = require('./markdown.cjs');
const { assetName } = require('./content.cjs');

// Logical page ranges omit missing page numbers.
function pageRanges(numbers) {
    const runs = [];
    for (const n of numbers) {
        const last = runs.at(-1);
        if (last && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
    }
    return runs.map(([first, last]) => first === last ? String(first) : first + '–' + last).join('、');
}

function chapterIndex(pages, names) {
    const entries = [];
    let chapter = null;

    for (const { n } of pages) {
        const title = names.get(n);
        if (title) {
            chapter = { n, title, pages: [n], named: true };
            entries.push(chapter);
        } else if (chapter?.named) {
            chapter.pages.push(n);
        } else {
            entries.push({ n, title: '第 ' + n + ' 页', pages: [n], named: false });
        }
    }

    return entries.map(chapter => ({ ...chapter, range: pageRanges(chapter.pages) }));
}

function renderTocRow(chapter) {
    return join([
        `<li><a class="book-toc-row" href="#${chapter.n}">`,
        `<span class="book-toc-title">${e(chapter.title)}</span>`,
        '<span class="book-toc-leader" aria-hidden="true"></span>',
        `<span class="book-toc-range">${e(chapter.range)}</span></a></li>`
    ]);
}

function bookContents(chapters) {
    if (!chapters.length) return '';
    const arrow = '<svg class="book-toc-chevron" viewBox="0 0 14 9" width="12" height="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg>';
    const mark = '<svg class="book-toc-mark" viewBox="0 0 24 20" width="19" height="16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" aria-hidden="true"><path d="M12 4C9 1 5 1 1 2v13c4-1 8 0 11 3 3-3 7-4 11-3V2c-4-1-8-1-11 2v14M4 5l5 1M4 9l5 1m6-4 5-1m-5 5 5-1"/></svg>';
    const bounded = chapters.length > 6;
    const count = bounded
        ? `<span class="book-toc-count">${chapters.length}${chapters.every(chapter => chapter.named) ? ' 篇' : ' 项'}</span>`
        : '';
    return join([
        '<details class="book-toc" open><summary class="book-toc-summary">',
        `<span class="book-toc-heading">${mark}篇目${count}</span>`,
        `<span class="book-toc-meta">卷内页码 ${arrow}</span></summary>`,
        `<nav class="book-contents${bounded ? ' book-contents-bounded' : ''}" aria-label="篇目目录"${bounded ? ' tabindex="0"' : ''}>`,
        `<ol class="book-toc-list">${chapters.map(renderTocRow).join('')}</ol></nav></details>`
    ]);
}

function readBookPages(directory) {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(file => {
        if (!file.isFile()) return [];
        const match = /^p([1-9]\d*)\.md$/.exec(file.name);
        const n = match ? Number(match[1]) : 0;
        return n && Number.isSafeInteger(n) ? [{ f: file.name, n }] : [];
    }).sort((a, b) => a.n - b.n);
}

function resolveBookNames(route, pages, entries, origin) {
    const names = new Map();
    const pageIds = new Set(pages.map(page => page.n));

    for (const entry of entries) {
        const href = safeUrl(entry.url);
        if (!href || (!safeUrl(href, true) &&
            (!/^https?:\/\//i.test(href) || externalLinkAttrs(href, origin)))) continue;
        const url = new URL(href, origin + '/');
        let localPath;
        try {
            localPath = decodeURI(url.pathname).slice(1);
        } catch {
            continue;
        }
        if (localPath !== route || !/^#[1-9]\d*$/.test(url.hash)) continue;
        const n = Number(url.hash.slice(1));
        if (pageIds.has(n) && !names.has(n)) names.set(n, entry.title);
    }
    return names;
}

function renderPageNavigation(n, prev, next) {
    return join([
        `<nav class="book-paging" aria-label="第 ${n} 页导航">`,
        prev ? `<a class="book-prev" href="#${prev.n}">← 上一页</a>` : '<span aria-hidden="true"></span>',
        '<a class="book-return" href="#contents">回目录 ↑</a>',
        next ? `<a class="book-next" href="#${next.n}">下一页 →</a>` : '<span aria-hidden="true"></span>',
        '</nav>'
    ]);
}

function renderBookPage(page, chapter, raw, prev, next, imageUrl, origin) {
    return join([
        `<article class="book-page" id="${page.n}">`,
        chapter.named ? `<span class="overline">卷一 · 第 ${page.n} 页</span>` : '',
        `<h2>${e(chapter.title)}</h2>`,
        markdown(raw, imageUrl, origin),
        renderPageNavigation(page.n, prev, next),
        '</article>'
    ]);
}

function renderVolume(book, name, canonical, chapters, pages) {
    const local = '../../../';
    const description = book + ' · ' + chapters.map(chapter => chapter.title).join('、');
    return join([
        '<!doctype html><html lang="zh-CN"><head>',
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
        `<title>${e(book)} · 卷一 | ${e(name.zh)}</title>`,
        `<meta name="description" content="${e(description)}"><link rel="canonical" href="${e(canonical)}">`,
        `<script src="${local}js/seal-session.js"></script>`,
        `<link rel="icon" href="${local}favicon.ico">`,
        `<link rel="stylesheet" href="${local}css/base.css">`,
        `<link rel="stylesheet" href="${local}css/book.css">`,
        `<link rel="stylesheet" href="${local}css/corruption.css">`,
        `<link rel="stylesheet" href="${local}css/print.css">`,
        '</head><body><main class="manuscript book">',
        '<div aria-hidden="true" class="edge-rule"></div>',
        '<header class="book-header" id="contents" tabindex="-1">',
        `<a href="${local}index.html#lore">← 返回其他典籍</a><h1>${e(book)}</h1>`,
        bookContents(chapters),
        '</header>',
        pages,
        '<footer class="colophon"><a href="#contents">回到本卷目录 ↑</a></footer>',
        '</main></body></html>'
    ]);
}

// Book Markdown image destinations historically resolve against 卷1.html,
// rather than against the md/ folder. Only copy explicit public image assets.
function bookImageResolver(src, route, copy) {
    const origin = 'https://scroll.invalid';
    const volume = route.slice(0, route.lastIndexOf('/') + 1);
    const allowed = relative => (relative.startsWith('images/') || relative.startsWith(volume))
        && !relative.split('/').some(part => !part || part.startsWith('.'))
        && /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(relative);
    return value => {
        if (!safeUrl(value, true)) return '';
        const url = new URL(value, origin + '/' + route);
        let relative;
        try {
            relative = decodeURIComponent(url.pathname).slice(1);
        } catch {
            return '';
        }
        try {
            assetName(relative);
        } catch (error) {
            if (error.message === '正式资源不能引用本地专用目录') {
                throw Error('典籍插图不能引用本地专用目录');
            }
            return '';
        }
        if (!allowed(relative) || /[\\:\0]/.test(relative)) return '';
        const filename = path.join(src, relative);
        if (!fs.existsSync(filename)) throw Error('典籍插图缺失：public/' + relative);
        const actual = path.relative(src, fs.realpathSync(filename)).split(path.sep).join('/');
        if (!allowed(actual)) throw Error('典籍插图不在允许的公开资源目录内：' + relative);
        copy(relative);
        return value;
    };
}

function renderBooks({ src, stage, cfg, name, links, copy }) {
    const root = path.join(src, 'docs', 'book');
    if (!fs.existsSync(root)) return [];
    const origin = siteOrigin(cfg);
    const entries = linkCategories(links).flatMap(category => category.entries);
    const routes = [];
    const books = fs.readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort();

    for (const book of books) {
        const pages = readBookPages(path.join(root, book, 'md'));
        if (!pages.length) continue;
        const route = 'docs/book/' + book + '/卷1.html';
        const target = path.join(stage, route);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const names = resolveBookNames(route, pages, entries, origin);
        const chapters = chapterIndex(pages, names);
        const chapterByPage = new Map(chapters.flatMap(chapter =>
            chapter.pages.map(n => [n, chapter])));
        const canonical = new URL(route, origin + '/').href;
        const imageUrl = bookImageResolver(src, route, copy);
        const body = pages.map((page, index) => {
            const relative = 'docs/book/' + book + '/md/' + page.f;
            copy(relative);
            const raw = fs.readFileSync(path.join(src, relative), 'utf8');
            return renderBookPage(page, chapterByPage.get(page.n), raw, pages[index - 1], pages[index + 1], imageUrl, origin);
        }).join('');
        fs.writeFileSync(target, renderVolume(book, name, canonical, chapters, body));
        routes.push(route);
    }

    return routes;
}

module.exports = { renderBooks };
