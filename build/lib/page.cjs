'use strict';

const {
    esc: e, own, isText, join, siteOrigin, externalLinkAttrs, linkCategories, contactItems,
    slug, isEntry, dataBlock, jsonScript
} = require('./html.cjs');
const { contactIcon, titleOrnament, loreIcon } = require('./contact-icons.cjs');
const { buildPersonSchema } = require('./person.cjs');

const RECORD_KEYS = new Set(['基础信息', '形态信息']);
const CHAPTER_ACCENTS = new Set(['blood', 'gold', 'violet']);

function ornament(variant = 'star') {
    return join([
        '<svg class="orn" viewBox="0 0 48 48" fill="none" aria-hidden="true">',
        '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="13" stroke-dasharray="1 3"/>',
        '<path d="M24 3l4 16 16 5-16 5-4 16-4-16-16-5 16-5Z"/>',
        variant === 'violet'
            ? '<path d="m13 13 11 6 11-6-6 11 6 11-11-6-11 6 6-11Z"/>'
            : '<circle cx="24" cy="24" r="3"/>',
        '</svg>'
    ]);
}

function sectionHead(title, id) {
    return `<header class="sec-head"><h2 id="${e(id)}">${e(title)}</h2></header>`;
}

// Conservative no-script fold limit. With JavaScript, actual rendered overflow is measured.
function foldWeight(data) {
    if (data == null) return 1;
    if (Array.isArray(data)) {
        return data.reduce((total, item) => total + foldWeight(item) + (item && typeof item === 'object' ? 0 : 1), 0);
    }
    if (own(data)) {
        if (isEntry(data)) {
            const { 名称: name, 描述: description, ...more } = data;
            return 2 + foldWeight(description) + (Object.keys(more).length ? foldWeight(more) : 0);
        }
        return Object.entries(data).reduce((total, [key, value]) =>
            total + Math.ceil(key.length / 24) + foldWeight(value), 0);
    }
    return String(data).split(/\r?\n/).reduce((total, line) =>
        total + Math.max(1, Math.ceil(line.length / 16)), 0);
}

function chapterBody(key, data, id) {
    const body = dataBlock(data, 3);
    const fold = foldWeight(data) > 8;
    const control = id + '-expand';
    const panel = id + '-body';
    return join([
        `<div class="chapter-fold${fold ? ' can-fold' : ''}">`,
        `<input type="checkbox" class="fold-check" id="${e(control)}" aria-controls="${e(panel)}" aria-label="显示完整章节：${e(key)}">`,
        `<div class="fold-body" id="${e(panel)}">${body}</div>`,
        `<label class="fold-control" for="${e(control)}">`,
        '<span class="fold-more">展开全文</span><span class="fold-less">收起全文</span>',
        '<svg viewBox="0 0 14 9" width="12" height="8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg>',
        '</label></div>'
    ]);
}

function galleryControl(id, description, sign) {
    return `<button id="${id}" type="button" hidden aria-label="${description}">${sign}</button>`;
}

function galleryThumbnail(image, index) {
    return join([
        '<li>',
        `<a class="thumb" data-index="${index}" data-alt="${e(image.alt)}" data-label="${e(image.label)}" href="${e(image.src)}"${index === 0 ? ' aria-current="true"' : ''}>`,
        `<img src="${e(image.src)}" loading="lazy" decoding="async" alt=""><span>${e(image.label)}</span>`,
        '</a></li>'
    ]);
}

function renderGallery(images) {
    if (!images.length) return '';
    const [first] = images;
    const multiple = images.length > 1;
    const podium = images.length < 5;
    // On an incomplete podium the first image occupies the central place.
    // Keep the original index so visual placement never changes navigation order.
    const order = podium ? [3, 1, 0, 2, 4].filter(index => index < images.length) :
        images.map((_, index) => index);
    return join([
        '<section class="atlas" id="character-gallery" aria-labelledby="atlas-title">',
        '<div class="plate-heading"><h2 id="atlas-title">外形图鉴</h2></div>',
        '<figure class="plate">',
        `<a id="carouselMainDisplay" href="${e(first.src)}" aria-label="查看原图：${e(first.label)}">`,
        `<img id="carouselFront" src="${e(first.src)}" alt="${e(first.alt)}" fetchpriority="high"></a>`,
        '<figcaption>',
        `<span class="counter" id="carouselDot" aria-live="polite">01 / ${String(images.length).padStart(2, '0')}</span></figcaption></figure>`,
        '<div class="thumb-nav">',
        multiple ? galleryControl('carouselPrev', '上一张', '‹') : '',
        `<ol id="carouselTrack"${podium ? ' class="thumb-track--podium"' : ''} aria-label="全部图版">${order.map(index => galleryThumbnail(images[index], index)).join('')}</ol>`,
        multiple ? galleryControl('carouselNext', '下一张', '›') : '',
        '</div>',
        `<figure class="print-plate"><img src="${e(first.src)}" alt="${e(first.alt)}"><figcaption>${e(first.label)}</figcaption></figure>`,
        '</section>'
    ]);
}

function sealedFigure(image) {
    return join([
        '<figure class="sealed-item">',
        `<button type="button" aria-label="放大：${e(image.label)}"><img data-src="${e(image.src)}" alt="${e(image.alt)}" loading="lazy"></button>`,
        `<figcaption>${e(image.label)}</figcaption></figure>`
    ]);
}

const WARD_SECTORS = 10;

function wardPoint(radius, angle) {
    const radians = (angle - 90) * Math.PI / 180;
    return [120 + radius * Math.cos(radians), 120 + radius * Math.sin(radians)]
        .map(value => value.toFixed(2)).join(' ');
}

function wardArc(radius, start, end) {
    return `M${wardPoint(radius, start)}A${radius} ${radius} 0 0 1 ${wardPoint(radius, end)}`;
}

function wardBand(outer, inner, start, end) {
    return wardArc(outer, start, end) +
        `L${wardPoint(inner, end)}A${inner} ${inner} 0 0 0 ${wardPoint(inner, start)}Z`;
}

function wardSector(index) {
    // Original angular rune strokes; each glyph belongs to one breakable arc.
    const glyphs = [
        'M-4 5V-5L4 0-4 5M-4 0H1', 'M-5 4 0-5 5 4M-3 1H3',
        'M-4-5V5M-4-3 4 1 0 5', 'M-5-3 0-5 5-3 0 5ZM0-5V3',
        'M-5 0 0-5 5 0 0 5ZM-1-1 2 2', 'M-5 5-1-5 2 2 5-5M-4 2H3',
        'M-4-4H4L0 0V5M-3 3H3', 'M-4 5V-5L4-2-4 2 4 5',
        'M-5-4 0-1 5-4M0-1V5M-3 3 0 5 3 3', 'M-4 5 4-5M-4-5 4 5M-4 0H4'
    ];
    return `<g class="seal-sector" data-sector="${index}" transform="rotate(${index * 36} 120 120)">
      <g class="seal-sector-face" stroke="url(#seal-brass)" stroke-linejoin="round">
        <path d="${wardBand(103, 99, -17, 17)}" fill="url(#seal-metal)" stroke-width=".8"/>
        <path d="${wardArc(108, -15, 15)}" stroke-width=".7" opacity=".72"/>
        <path d="${wardArc(93, -16, 16)}" stroke-width="1"/>
        <path d="${wardBand(71, 67, -16.5, 16.5)}" fill="url(#seal-metal)" stroke-width="1"/>
        <path d="M120 13l2.5 4-2.5 3.5-2.5-3.5Z" fill="#d4ae75" stroke-width=".55"/>
        <path d="${glyphs[index]}" transform="translate(120 37)" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M105 38l-1 3m31-3 1 3M120 53v6" stroke-width=".8" opacity=".72"/>
      </g>
    </g>`;
}

function wardSigil() {
    return `<svg class="sealed-sigil" viewBox="0 0 240 240" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="seal-brass" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#b88a55"/><stop offset=".35" stop-color="#f0d3a0"/><stop offset=".7" stop-color="#af8050"/><stop offset="1" stop-color="#dab781"/></linearGradient>
        <linearGradient id="seal-metal" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b0845854"/><stop offset=".55" stop-color="#5d352c38"/><stop offset="1" stop-color="#9b694c50"/></linearGradient>
        <radialGradient id="seal-core"><stop stop-color="#8b414263"/><stop offset=".7" stop-color="#5c2a382c"/><stop offset="1" stop-color="#38201a00"/></radialGradient>
        <linearGradient id="seal-crystal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e2be88"/><stop offset=".45" stop-color="#8a4847"/><stop offset="1" stop-color="#44212f"/></linearGradient>
      </defs>
      <circle cx="120" cy="120" r="113" fill="url(#seal-core)"/>
      <g class="seal-inner" stroke="url(#seal-brass)" stroke-linejoin="round">
        <circle cx="120" cy="120" r="57" stroke-width=".8" stroke-dasharray="26 3 8 4" opacity=".7"/>
        <path d="M120 61 164 91 164 149 120 179 76 149 76 91Z" stroke-width=".85" opacity=".72"/>
        <path d="M120 70 154 120 120 170 86 120Z M80 120 120 99 160 120 120 141Z" stroke-width="1.05" opacity=".85"/>
        <path class="seal-heart-fissure" d="M120 88l-2 17 4 15-3 14 1 18M96 120l14 2 12-2 12 1 10-1" stroke="#e68cba" stroke-width="1.1"/>
        <g fill="url(#seal-crystal)" stroke="#e7c18c" stroke-width=".8">
          <path class="seal-heart-piece" data-x="-1" data-y="-1" d="M120 88 120 120 98 120Z"/>
          <path class="seal-heart-piece" data-x="1" data-y="-1" d="M120 88 142 120 120 120Z"/>
          <path class="seal-heart-piece" data-x="1" data-y="1" d="M142 120 120 152 120 120Z"/>
          <path class="seal-heart-piece" data-x="-1" data-y="1" d="M120 120 120 152 98 120Z"/>
        </g>
        <path d="M120 113l7 7-7 7-7-7Z" fill="#d9b478" stroke-width=".65"/>
      </g>
      ${Array.from({ length: WARD_SECTORS }, (_, index) => wardSector(index)).join('')}
    </svg>`;
}

function sealRemnants() {
    return `<svg class="sealed-remnants" viewBox="0 0 720 100" preserveAspectRatio="none" aria-hidden="true" focusable="false" hidden>
      <defs>
        <linearGradient id="remnant-vapor" x1="0" y1="0" x2="1" y2=".15">
          <stop stop-color="#8157a9" stop-opacity="0"/><stop offset=".25" stop-color="#8554b3" stop-opacity=".56"/><stop offset=".55" stop-color="#b58bd0" stop-opacity=".44"/><stop offset="1" stop-color="#a77bc6" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="remnant-wisp" x1="0" y1=".2" x2="1" y2=".8">
          <stop stop-color="#9a76c4" stop-opacity="0"/><stop offset=".28" stop-color="#7146a0" stop-opacity=".26"/><stop offset=".58" stop-color="#bb98d3" stop-opacity=".43"/><stop offset="1" stop-color="#bb98d3" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="remnant-haze">
          <stop stop-color="#a475bf" stop-opacity=".24"/><stop offset=".57" stop-color="#b88ed2" stop-opacity=".14"/><stop offset="1" stop-color="#c19bda" stop-opacity="0"/>
        </radialGradient>
        <filter id="remnant-soft" x="-15%" y="-35%" width="130%" height="170%"><feGaussianBlur stdDeviation="2.7"/></filter>
      </defs>
      <g class="remnant-haze">
        <ellipse cx="125" cy="63" rx="185" ry="38" fill="url(#remnant-haze)"/>
        <ellipse cx="590" cy="40" rx="190" ry="42" fill="url(#remnant-haze)"/>
      </g>
      <g class="remnant-flow remnant-flow-left">
        <path d="M-28 93C18 66 50 79 81 67C105 57 86 41 103 32C125 20 144 40 132 45C119 50 139 61 165 62C193 64 207 55 239 54C211 67 193 80 166 77C126 74 105 59 112 47C119 34 97 38 101 53C107 77 62 93-28 100Z" fill="url(#remnant-vapor)" opacity=".7" filter="url(#remnant-soft)"/>
        <path d="M-25 79C33 59 38 85 93 64C126 51 104 32 135 20C165 8 193 29 170 43C155 52 184 66 231 58C273 51 290 35 337 45C286 45 278 76 230 81C184 86 151 67 151 51C151 39 154 30 141 33C127 37 145 58 115 72C64 89 34 74-25 93Z" fill="url(#remnant-vapor)" filter="url(#remnant-soft)"/>
        <path d="M-12 83C45 59 78 88 111 62C128 48 117 29 141 24C171 18 179 42 161 45C146 48 171 67 215 65C256 63 284 47 326 51" fill="none" stroke="url(#remnant-wisp)" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M10 86C50 72 91 79 122 66C135 56 133 41 144 38C156 35 155 48 169 55C202 81 244 73 268 61" fill="none" stroke="#bca0d2" stroke-opacity=".38" stroke-width="1.2" stroke-linecap="round"/>
      </g>
      <g class="remnant-flow remnant-flow-right">
        <path d="M751 8C706 37 678 19 650 33C632 44 642 56 626 68C609 81 585 72 597 58C607 44 583 37 553 41C520 45 502 57 467 55C508 38 522 26 555 28C598 30 620 43 609 57C597 72 630 60 625 45C622 24 673 9 751 1Z" fill="url(#remnant-vapor)" opacity=".73" filter="url(#remnant-soft)"/>
        <path d="M744 24C688 48 653 21 625 37C589 55 619 75 588 86C557 99 535 79 552 65C569 51 544 39 493 45C455 51 424 68 386 56C435 57 446 27 494 24C553 18 580 46 572 65C564 86 592 75 592 58C588 31 625 15 654 22C687 29 717 10 744 10Z" fill="url(#remnant-vapor)" filter="url(#remnant-soft)"/>
        <path d="M734 20C682 45 662 21 624 38C596 52 611 70 589 79C568 87 549 76 565 62C579 48 546 34 507 39C469 44 432 65 399 54" fill="none" stroke="url(#remnant-wisp)" stroke-width="1.65" stroke-linecap="round"/>
        <path d="M709 32C679 45 646 32 627 43C610 56 619 73 593 84C569 94 547 79 557 63" fill="none" stroke="#b99ad2" stroke-opacity=".35" stroke-width="1.1" stroke-linecap="round"/>
      </g>
      <g class="remnant-flow remnant-flow-drift" fill="none" stroke="url(#remnant-wisp)" stroke-linecap="round">
        <path d="M-12 22C62 12 55 37 112 38C150 39 184 15 221 20C250 24 248 36 274 38" stroke-width="1.3" opacity=".62"/>
        <path d="M455 84C495 69 513 95 557 91C601 87 613 67 650 70C678 73 701 88 737 76" stroke-width="1.4" opacity=".66"/>
      </g>
    </svg>`;
}

function sealedMarkup({ images }) {
    // The ward is always present, including when nothing is available to reveal.
    return `<section class="sealed-gallery" id="sealedGallery" data-clicks="${WARD_SECTORS}" aria-labelledby="sealed-title">
  <h2 class="sealed-title" id="sealed-title">此处内容被一股未知力量遮盖了。</h2>
  <p class="sealed-hint" id="seal-status" aria-live="polite" tabindex="-1">力量的主人似乎在隐藏什么？</p>
  ${sealRemnants()}
  <div class="sealed-stage">
    <div class="sealed-reveal" id="sealed-plates" tabindex="-1" hidden></div>
    <button class="sealed-cover" id="break-seal" type="button" aria-controls="sealed-plates" aria-label="封印。需要多次点击才能解除" disabled>
      ${wardSigil()}
    </button>
  </div>
  <noscript><p>启用 JavaScript 可与封印互动。</p></noscript>
  <template id="sealed-figures">${images.map(sealedFigure).join('')}</template>
 </section>`;
}

function renderBookShelf(category, index, origin) {
    const rows = category.entries.map(entry => join([
        `<a class="shelf-row" href="${e(entry.url)}"${externalLinkAttrs(entry.url, origin)}><b>${e(entry.title)}</b>`,
        entry.badge ? `<small>${e(entry.badge)}</small>` : '',
        `<p>${e(entry.description)}</p><i aria-hidden="true">↗</i></a>`
    ]));
    const first = rows.slice(0, 3).join('');
    const rest = rows.slice(3);
    const id = `shelf-extra-${index}`;
    const more = rest.length ? join([
        `<input class="shelf-check" type="checkbox" id="${id}-toggle" aria-controls="${id}">`,
        `<label class="shelf-toggle" for="${id}-toggle">查阅其余 ${rest.length} 条</label>`,
        `<div class="shelf-extra" id="${id}">${rest.join('')}</div>`
    ]) : '';
    return join([
        `<section class="shelf"><h3>${loreIcon(category.icon)}${e(category.category)}</h3>`,
        `<div>${first}${more}</div></section>`
    ]);
}

function booksMarkup(categories, origin) {
    if (!categories.length) return '';
    return join([
        '<section id="lore" class="supplement">',
        sectionHead('其他典籍', 'lore-title'),
        categories.map((category, index) => renderBookShelf(category, index, origin)).join(''),
        '</section>'
    ]);
}

function renderContact(contact, origin) {
    const icon = contactIcon(contact);
    const label = e(contact.label);
    if (contact.platform !== 'email') {
        return `<a class="contact-item" href="${e(contact.url)}"${externalLinkAttrs(contact.url, origin)}>${icon}<span>${label}</span></a>`;
    }
    const emailLabel = `${label}：${e(contact.user)} [at] ${e(contact.domain)}`;
    return join([
        `<button hidden type="button" class="contact-item mail" data-user="${e(contact.user)}" data-domain="${e(contact.domain)}">${icon}<span>${label}</span></button>`,
        `<noscript><span class="contact-item">${icon}<span>${emailLabel}</span></span></noscript>`,
        `<span class="print-contact">${icon}<span>${emailLabel}</span></span>`
    ]);
}

function contactsMarkup(items, origin) {
    if (!items.length) return '';
    return join([
        '<section class="supplement" id="contact"><header class="contact-heading">',
        titleOrnament('left'),
        '<h2 id="contact-title">委托联络</h2>',
        titleOrnament('right'),
        '</header><ul class="contacts">',
        items.map(item => `<li>${renderContact(item, origin)}</li>`).join(''),
        '</ul></section>'
    ]);
}

function renderHead(cfg, profile, name, images, contacts, avatar, origin) {
    const { zh, en } = name;
    const url = origin + '/';
    const absolute = value => new URL(value, url).href;
    const title = zh + (en ? ' (' + en + ')' : '') + ' · ' + cfg.theme;
    const description = cfg.tagline;
    const schema = buildPersonSchema({ cfg, profile, name, images, contacts, avatar, origin });
    const shareImage = absolute(avatar === './favicon/web-app-manifest-512x512.png'
        ? './favicon/favicon.png' : avatar);
    const appTitle = (en || zh).replace(/\s+/g, '');
    const metas = [
        ['property', 'og:locale', 'zh_CN'],
        ['property', 'og:type', 'website'],
        ['property', 'og:title', title],
        ['property', 'og:description', description],
        ['property', 'og:url', url],
        ['property', 'og:image', shareImage],
        ['property', 'og:site_name', zh],
        ['name', 'twitter:card', 'summary_large_image'],
        ['name', 'twitter:title', title],
        ['name', 'twitter:description', description],
        ['name', 'twitter:image', shareImage],
        ['name', 'apple-mobile-web-app-title', appTitle]
    ].map(([attribute, key, value]) => `<meta ${attribute}="${key}" content="${e(value)}">`).join('\n');
    return join([
        `<title>${e(title)}</title><meta name="description" content="${e(description)}"><link rel="canonical" href="${e(url)}">`,
        metas,
        `<script type="application/ld+json">${jsonScript(schema)}</script>`
    ]);
}

function renderMast(cfg, { zh, en }, avatar) {
    return join([
        '<header class="mast">',
        `<div class="spine-note"><span>${e(cfg.theme)}</span></div>`,
        '<div class="mast-inner"><div class="mast-profile">',
        `<div class="portrait"><img width="176" height="176" src="${e(avatar)}" alt="${e(zh)}头像"></div>`,
        `<div class="identity"><h1>${e(zh)}</h1>`,
        en ? `<p class="roman" lang="en">(${e(en)})</p>` : '',
        '</div>',
        `<blockquote class="greeting" lang="ja" aria-label="角色台词">${e(cfg.tagline)}</blockquote></div>`,
        `<blockquote class="poem" aria-label="卷首诗">${cfg.poem.map(line => `<p>${e(line)}</p>`).join('')}</blockquote>`,
        '</div></header>'
    ]);
}

function chapterMeta(key, data, registered) {
    const candidate = Object.hasOwn(registered, key) ? registered[key] : null;
    const config = own(candidate) ? candidate : {};
    const defaultId = slug(key);
    return {
        key,
        data,
        id: isText(config.id) ? config.id : defaultId,
        heading: isText(config.heading) ? config.heading : defaultId + '-title',
        accent: CHAPTER_ACCENTS.has(config.accent) ? config.accent : 'ink'
    };
}

function profileSections(profile, cfg) {
    const records = [];
    const chapters = [];
    const registered = own(cfg.chapters) ? cfg.chapters : {};
    for (const [key, value] of Object.entries(profile)) {
        if (RECORD_KEYS.has(key)) records.push({ key, value });
        else chapters.push(chapterMeta(key, value, registered));
    }
    return { records, chapters };
}

function renderRecord(records, atlas) {
    const ledger = records.length
        ? records.map(({ key, value }) => `<section class="ledger-section"><h3>${e(key)}</h3>${dataBlock(value, 4)}</section>`).join('')
        : '<p class="pending">尚未记载</p>';
    return join([
        `<section id="record" class="record ${atlas ? 'with-atlas' : ''}">`,
        sectionHead('角色档案', 'record-title'),
        '<div class="record-body"><div class="ledger">',
        ledger,
        '</div>',
        atlas,
        '</div></section>'
    ]);
}

function renderChapter(chapter) {
    return join([
        `<section id="${e(chapter.id)}" class="chapter ${chapter.accent}">`,
        `<div class="chapter-ornament">${ornament(chapter.accent)}</div><div>`,
        sectionHead(chapter.key, chapter.heading),
        chapterBody(chapter.key, chapter.data, chapter.id),
        '</div></section>'
    ]);
}

function renderNavigation(chapters, { atlas, books, contact }) {
    const entries = [
        ['record', '角色档案'],
        ...(atlas ? [['character-gallery', '图鉴']] : []),
        ...chapters.map(chapter => [chapter.id, chapter.key]),
        ...(books ? [['lore', '典籍']] : []),
        ...(contact ? [['contact', '联络']] : [])
    ];
    return entries.map(([id, label]) => `<a href="#${e(id)}">${e(label)}</a>`).join('');
}

function renderRawProfile(profile) {
    return join([
        '<details class="raw" aria-labelledby="raw-title">',
        '<summary class="raw-summary" id="raw-title"><span>原始档案 JSON</span>',
        '<svg width="14" height="9" viewBox="0 0 14 9" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg></summary>',
        '<div class="raw-head"><div class="raw-actions">',
        '<button hidden type="button" id="copy-json">复制 JSON</button>',
        '<span class="raw-status" id="copy-status" aria-live="polite"></span>',
        '</div></div>',
        '<div class="raw-body"><pre id="arcane-data" tabindex="0" role="region" aria-label="原始 JSON，滚动查看更多">',
        `<code>${e(JSON.stringify(profile, null, 2))}</code></pre></div></details>`
    ]);
}

function renderPage(template, { cfg, profile, name, avatar, gallery, sealed, links, contacts }) {
    const origin = siteOrigin(cfg);
    const images = gallery.images;
    const categories = linkCategories(links);
    const contactData = contactItems(contacts);
    const { records, chapters } = profileSections(profile, cfg);

    const atlas = renderGallery(images);
    const books = booksMarkup(categories, origin);
    const contact = contactsMarkup(contactData, origin);
    const slots = {
        head: renderHead(cfg, profile, name, images, contactData, avatar, origin),
        mast: renderMast(cfg, name, avatar),
        nav: renderNavigation(chapters, { atlas, books, contact }),
        record: renderRecord(records, atlas),
        chapters: chapters.map(renderChapter).join(''),
        annex: sealedMarkup(sealed) + renderRawProfile(profile) + books + contact
    };

    return template.replace(/<!--:([a-z]+):-->/g, (_, key) => {
        if (!Object.hasOwn(slots, key)) throw Error('未知模板槽 ' + key);
        return slots[key];
    });
}

module.exports = { renderPage };
