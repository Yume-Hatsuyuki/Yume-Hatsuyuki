'use strict';

const { esc: e, safeUrl, externalLinkAttrs } = require('./html.cjs');

// Read the destination to its matching parenthesis; angle brackets remain
// available for destinations containing whitespace.
function linkDestination(value, start) {
    let pos = start, url;
    if (value[pos] === '<') {
        const end = value.indexOf('>', pos + 1);
        if (end <= pos + 1 || value.slice(pos + 1, end).includes('\n')) return null;
        url = value.slice(pos + 1, end);
        pos = end + 1;
    } else {
        let depth = 0;
        while (pos < value.length && !/\s/.test(value[pos])) {
            if (value[pos] === '(') depth++;
            else if (value[pos] === ')') {
                if (!depth) break;
                depth--;
            }
            pos++;
        }
        if (depth || pos === start) return null;
        url = value.slice(start, pos);
    }
    if (value[pos] === ')') return { url, title: '', end: pos + 1 };
    const title = /^\s+"([^"\n]*)"\)/.exec(value.slice(pos));
    return title ? { url, title: title[1], end: pos + title[0].length } : null;
}

// Render the supported book syntax to static HTML. Source HTML is always escaped,
// and every link/image URL is checked before it becomes an attribute.
function inline(text, imageUrl, origin, links = true) {
    const tokens = /\\[!\\\x60*~_[\]()<>#|]|\x60[^\x60\n]+\x60|!?\[[^\]\n]*\]\(|~~[^\n]+?~~|~[^~\n]+?~|\*\*[^\n]+?\*\*|__[^\n]+?__|\*[^*\n]+?\*|(?<![\p{L}\p{N}])_[^_\n]+?_(?![\p{L}\p{N}])/gu;
    const value = String(text);
    let result = '', last = 0;
    let match;
    while ((match = tokens.exec(value))) {
        result += e(value.slice(last, match.index));
        const token = match[0];
        last = match.index + token.length;
        if (token.startsWith('\\')) {
            result += e(token.slice(1));
        } else if (token.startsWith('\x60')) {
            result += '<code>' + e(token.slice(1, -1)) + '</code>';
        } else {
            const prefix = /^(!?)\[([^\]\n]*)\]\($/.exec(token);
            if (prefix) {
                const link = linkDestination(value, last);
                if (!link) {
                    result += e(token);
                    continue;
                }
                last = tokens.lastIndex = link.end;
                const [, image, label] = prefix;
                const { title } = link;
                const url = safeUrl(link.url);
                const titleAttr = title ? ' title="' + e(title) + '"' : '';
                const src = image && url ? imageUrl(url) : '';
                if (src) {
                    result += '<img src="' + e(src) + '" alt="' + e(label) + '"' + titleAttr + ' loading="lazy" decoding="async">';
                } else if (links && url) {
                    result += '<a href="' + e(url) + '"' + externalLinkAttrs(url, origin) + titleAttr + '>' + (label ? inline(label, imageUrl, origin, false) : e(url)) + '</a>';
                } else {
                    result += e(label);
                }
            } else {
                const width = token.startsWith('~~') || token.startsWith('**') || token.startsWith('__') ? 2 : 1;
                const tag = token[0] === '~' ? 'del' : width === 2 ? 'strong' : 'em';
                result += '<' + tag + '>' + inline(token.slice(width, -width), imageUrl, origin, links) + '</' + tag + '>';
            }
        }
    }
    return result + e(value.slice(last));
}

const listMarker = /^([ \t]*)([-+*]|\d+[.)])([ \t]+)(.*)$/;
const indentWidth = text => text.replace(/\t/g, '    ').length;
const horizontal = line => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
const heading = line => /^(#{1,6})\s+(.+)$/.exec(line);

function tableCells(line) {
    const text = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
    return text.split(/(?<!\\)\|/).map(cell => cell.trim());
}

function tableAlign(header, delimiter) {
    if (!header?.includes('|') || !delimiter?.includes('|')) return null;
    const cells = tableCells(header), rules = tableCells(delimiter);
    if (cells.length !== rules.length || !rules.every(rule => /^:?-{3,}:?$/.test(rule))) return null;
    return rules.map(rule => rule.startsWith(':') && rule.endsWith(':') ? 'center'
        : rule.endsWith(':') ? 'right' : rule.startsWith(':') ? 'left' : '');
}

function paragraph(lines, imageUrl, origin) {
    return lines.map((line, i) => {
        const hard = /(?: {2,}|\\)$/.test(line);
        const body = hard ? line.replace(/(?: {2,}|\\)$/, '') : line;
        return inline(body, imageUrl, origin) + (i === lines.length - 1 ? '' : hard ? '<br>\n' : '\n');
    }).join('');
}

function renderBlocks(lines, imageUrl, origin, loose = true) {
    let result = '', i = 0;
    function list() {
        const first = listMarker.exec(lines[i]);
        const ordered = /^\d/.test(first[2]), tag = ordered ? 'ol' : 'ul';
        const indent = indentWidth(first[1]), start = ordered ? parseInt(first[2], 10) : 1;
        let output = '<' + tag + (ordered && start !== 1 ? ' start="' + start + '"' : '') + '>';
        while (i < lines.length) {
            const item = listMarker.exec(lines[i]);
            if (!item || indentWidth(item[1]) !== indent || /^\d/.test(item[2]) !== ordered) break;
            const contentIndent = indent + item[2].length + indentWidth(item[3]);
            const body = [item[4]];
            i++;
            while (i < lines.length) {
                if (!lines[i].trim()) {
                    const next = lines.slice(i + 1).find(line => line.trim());
                    if (!next || indentWidth(/^[ \t]*/.exec(next)[0]) < contentIndent) break;
                    body.push('');
                    i++;
                    continue;
                }
                if (indentWidth(/^[ \t]*/.exec(lines[i])[0]) < contentIndent) break;
                body.push(lines[i].replace(/\t/g, '    ').slice(contentIndent));
                i++;
            }
            output += '<li>' + renderBlocks(body, imageUrl, origin, body.includes('')) + '</li>';
            // A blank line can separate list items, but not unrelated paragraphs.
            let next = i;
            while (next < lines.length && !lines[next].trim()) next++;
            const marker = listMarker.exec(lines[next] || '');
            if (marker && indentWidth(marker[1]) === indent && /^\d/.test(marker[2]) === ordered) i = next;
        }
        return output + '</' + tag + '>';
    }

    function startsBlock(index) {
        const line = lines[index] || '';
        return !line.trim() || horizontal(line) || heading(line) || listMarker.test(line)
            || /^\s{0,3}>/.test(line) || /^\s{0,3}(?:\x60{3,}|~{3,})/.test(line)
            || tableAlign(line, lines[index + 1]);
    }

    while (i < lines.length) {
        let line = lines[i];
        if (!line.trim()) { i++; continue; }

        const fence = /^\s{0,3}(\x60{3,}|~{3,})/.exec(line);
        if (fence) {
            i++;
            const code = [];
            const close = new RegExp('^\\s{0,3}' + fence[1][0] + '{' + fence[1].length + ',}\\s*$');
            while (i < lines.length && !close.test(lines[i])) code.push(lines[i++]);
            if (i < lines.length) i++;
            result += '<pre><code>' + e(code.join('\n')) + '</code></pre>\n';
            continue;
        }
        if (horizontal(line)) { result += '<hr>\n'; i++; continue; }
        const h = heading(line);
        if (h) {
            const level = Math.min(6, h[1].length + 2);
            result += '<h' + level + '>' + inline(h[2], imageUrl, origin) + '</h' + level + '>\n';
            i++;
            continue;
        }
        const align = tableAlign(line, lines[i + 1]);
        if (align) {
            function cells(values, tag) {
                return align.map((position, column) => '<' + tag
                    + (position ? ' style="text-align:' + position + '"' : '') + '>'
                    + inline(values[column] || '', imageUrl, origin) + '</' + tag + '>').join('');
            }
            result += '<div class="book-table"><table><thead><tr>' + cells(tableCells(line), 'th') + '</tr></thead><tbody>';
            i += 2;
            while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !startsBlock(i)) {
                result += '<tr>' + cells(tableCells(lines[i++]), 'td') + '</tr>';
            }
            result += '</tbody></table></div>\n';
            continue;
        }
        if (listMarker.test(line)) { result += list() + '\n'; continue; }
        if (/^\s{0,3}>/.test(line)) {
            const quote = [];
            while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quote.push(lines[i++].replace(/^\s{0,3}> ?/, ''));
            const green = /^\{green\}\s*/i.test(quote[0]);
            quote[0] = quote[0].replace(/^\{green\}\s*/i, '');
            const label = /^\*\*([^*]+)\*\*[:：]?\s*/.exec(quote[0]);
            if (label) quote[0] = quote[0].slice(label[0].length);
            result += '<blockquote class="callout-box' + (green ? ' green' : '') + '">'
                + (label ? '<div class="callout-label">' + e(label[1].replace(/[:：]\s*$/, '')) + '：</div>' : '')
                + renderBlocks(quote, imageUrl, origin) + '</blockquote>\n';
            continue;
        }

        const linesOfParagraph = [line];
        i++;
        while (i < lines.length && !startsBlock(i)) linesOfParagraph.push(lines[i++]);
        const rendered = paragraph(linesOfParagraph, imageUrl, origin);
        result += loose ? '<p>' + rendered + '</p>\n' : rendered;
    }

    return result;
}

function markdown(text, imageUrl = () => '', origin = 'https://scroll.invalid') {
    return renderBlocks(String(text).replace(/\r\n?/g, '\n').split('\n'), imageUrl, origin);
}

module.exports = { markdown };
