'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const own = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;
const join = parts => parts.join('');

function safeUrl(input, localOnly = false) {
    const raw = typeof input === 'string' ? input.trim() : '';
    if (!raw || /[\u0000-\u001f\\]/.test(raw) || raw.startsWith('//')) return '';
    if (/^https?:/i.test(raw) && !/^https?:\/\/[^/?#\s]/i.test(raw)) return '';
    let absolute;
    try {
        absolute = new URL(raw, 'https://scroll.invalid/');
    } catch {
        return '';
    }
    if (localOnly) {
        if (absolute.origin !== 'https://scroll.invalid' || /^[a-z][a-z\d+.-]*:/i.test(raw) || raw.startsWith('#')) return '';
        return raw;
    }
    return ['https:', 'http:', 'mailto:'].includes(absolute.protocol) ? raw : '';
}

// Only HTTP(S) destinations outside the main site open a separate tab.
// Only the exact configured hostname is the main site.
function externalLinkAttrs(value, origin) {
    const href = safeUrl(value);
    if (!/^https?:/i.test(href)) return '';
    const external = ' target="_blank" rel="noopener noreferrer"';
    let destination;
    try {
        destination = new URL(href);
    } catch {
        return external;
    }
    const main = new URL(origin);
    if (destination.username || destination.password) return external;
    if (destination.origin === main.origin) return '';
    if (destination.port || main.port) return external;
    return destination.hostname === main.hostname ? '' : external;
}

function siteOrigin(cfg) {
    let origin;
    try {
        if (!safeUrl(cfg?.origin) || !/^https?:\/\//i.test(cfg.origin.trim())) throw Error();
        origin = new URL(cfg.origin);
        if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password) throw Error();
    } catch {
        throw Error('site.config.json: origin 必须是有效的 HTTP(S) 站点地址');
    }
    return origin.origin;
}

function profileName(profile) {
    const base = profile['基础信息'];
    const entry = Array.isArray(base) ? base.find(item => own(item) && isText(item.名字)) : base;
    if (!own(entry) || !isText(entry.名字)) throw Error('基础信息.名字必须是非空字符串');
    const name = entry.名字.trim();
    const match = name.match(/^(.+?)\s*[(（]([^()（）]+)[)）]$/);
    if (match) return { zh: match[1].trim(), en: match[2].trim() };
    return { zh: name, en: '' };
}

// Index and book pages consume the same checked collection. Metadata remains
// in the original JSON; invalid records never become empty or unsafe links.
function linkCategories(data) {
    if (!Array.isArray(data?.links)) return [];
    return data.links.flatMap(category => {
        if (!own(category) || !Array.isArray(category.entries)) return [];
        const entries = category.entries.flatMap(entry => {
            if (!own(entry) || !isText(entry.title)) return [];
            const url = safeUrl(entry.url);
            return url ? [{
                title: entry.title.trim(),
                url,
                description: typeof entry.description === 'string' ? entry.description : '',
                badge: typeof entry.badge === 'string' ? entry.badge : ''
            }] : [];
        });
        return entries.length ? [{
            category: isText(category.category) ? category.category : '',
            icon: typeof category.icon === 'string' ? category.icon : '',
            entries
        }] : [];
    });
}

function contactItems(data) {
    if (!Array.isArray(data)) return [];
    return data.flatMap(item => {
        if (!own(item) || !isText(item.platform)) return [];
        const platform = item.platform;
        const label = isText(item.label) ? item.label : platform;
        const url = safeUrl(item.url);
        if (platform === 'email') {
            if (!isText(item.user) || !isText(item.domain) || /[\r\n]/.test(item.user + item.domain)) return [];
            return [{ platform, label, user: item.user, domain: item.domain, url }];
        }
        return url ? [{ platform, label, url, icon: item.icon }] : [];
    });
}

function imageItems(data) {
    const valid = (Array.isArray(data?.images) ? data.images : [])
        .filter(own)
        .map(item => ({ item, src: safeUrl(item.src, true) }))
        .filter(({ src }) => src);

    return valid.map(({ item, src }, index) => {
        const fallback = '图 ' + (index + 1);
        const label = isText(item.label) ? item.label : isText(item.alt) ? item.alt : fallback;
        const alt = isText(item.alt) ? item.alt : label;
        return {
            src,
            label,
            alt
        };
    });
}

function inline(value) {
    return esc(value)
        .replace(/&lt;(\/?(?:del|s|strong|em|b|i|br|small|sup|sub))&gt;/gi, '<$1>')
        .replace(/\r?\n/g, '<br>');
}

function prose(value) {
    return String(value ?? '').split(/(?:\r?\n){2,}/)
        .map(paragraph => `<p>${inline(paragraph)}</p>`).join('');
}

function colour(value) {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}(\s*\n\s*#[0-9a-f]{6})*$/i.test(value)) return '';
    const stops = value.match(/#[0-9a-f]{6}/gi);
    const paint = stops.length > 1 ? `linear-gradient(${stops.join(',')})` : stops[0];
    return `<i class="swatch" style="--pigment:${paint}" aria-hidden="true"></i>`;
}

function rows(fields) {
    return Object.entries(fields).map(([key, value]) =>
        `<div class="field"><dt>${esc(key)}</dt><dd>${colour(value)}${inline(value ?? '—')}</dd></div>`
    ).join('');
}

function slug(value) {
    return 'section-' + Buffer.from(String(value)).toString('hex');
}

function heading(level) {
    return 'h' + Math.max(2, Math.min(6, level));
}

const EMPTY = '<p class="pending">尚未记载</p>';

function isEntry(value) {
    return own(value) && (Object.hasOwn(value, '名称') || Object.hasOwn(value, '描述'));
}

function renderEntry(value, level) {
    const { 名称: name, 描述: description, ...more } = value;
    const tag = heading(level);
    const title = name === undefined ? '' : `<${tag}>${inline(name)}</${tag}>`;
    const body = description === undefined ? ''
        : typeof description === 'string' ? prose(description)
        : dataBlock(description, level + 1);
    return `<article class="entry">${title}${body}${Object.keys(more).length ? dataBlock(more, level + 1) : ''}</article>`;
}

function renderArray(data, level) {
    if (!data.length) return EMPTY;
    if (data.length === 1 && own(data[0]) && !isEntry(data[0])) return dataBlock(data[0], level);
    if (data.every(value => !own(value) && !Array.isArray(value))) {
        const items = data.map(value => `<li>${colour(value)}${inline(value ?? '—')}</li>`).join('');
        return `<ul class="plain-list">${items}</ul>`;
    }
    const entries = data.map(value => isEntry(value)
        ? renderEntry(value, level)
        : `<div class="group-item">${dataBlock(value, level)}</div>`).join('');
    return `<div class="entry-list">${entries}</div>`;
}

function renderObject(data, level) {
    const fields = Object.entries(data);
    if (!fields.length) return EMPTY;

    const blocks = [];
    let batch = Object.create(null);
    function flush() {
        if (Object.keys(batch).length) {
            blocks.push(`<dl class="fields">${rows(batch)}</dl>`);
            batch = Object.create(null);
        }
    }

    for (const [key, value] of fields) {
        if (own(value) || Array.isArray(value)) {
            flush();
            const tag = heading(level);
            blocks.push(`<section class="nested"><${tag}>${esc(key)}</${tag}>${dataBlock(value, level + 1)}</section>`);
        } else {
            batch[key] = value;
        }
    }
    flush();
    return join(blocks);
}

function dataBlock(data, level = 3) {
    if (data === null || data === undefined || data === '') return EMPTY;
    if (Array.isArray(data)) return renderArray(data, level);
    return own(data) ? renderObject(data, level) : prose(data);
}

function jsonScript(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

module.exports = { esc, own, isText, join, safeUrl, externalLinkAttrs, siteOrigin, linkCategories, contactItems,
    profileName, slug, imageItems, isEntry, dataBlock, jsonScript };
