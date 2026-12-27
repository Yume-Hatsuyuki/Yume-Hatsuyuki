// A ward breaks at its engraved sectors, not across the surrounding panel.
const SVG_NS = 'http://www.w3.org/2000/svg';
const ORDER = [0, 5, 2, 8, 4, 7, 1, 9, 3, 6];
const CUTS = [
    [[112, 16], [116, 24], [113, 31], [120, 38], [118, 48]],
    [[128, 15], [123, 23], [127, 31], [121, 37], [125, 46]],
    [[115, 17], [119, 25], [116, 30], [123, 36], [121, 47]],
];
const SHARDS = [
    'M111 13 115 5 118 12Z',
    'M128 27 136 22 133 32Z',
    'M103 34 109 29 108 38Z',
];

function svg(tag, className, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    if (className) node.setAttribute('class', className);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
}

function coord(point) {
    return point.map(value => value.toFixed(2)).join(' ');
}

function outline(points) {
    const left = [], right = [];
    const widths = [.12, 1.15, 1.65, .8, .06];
    points.forEach(([x, y], i) => {
        const prev = points[Math.max(0, i - 1)];
        const next = points[Math.min(points.length - 1, i + 1)];
        const dx = next[0] - prev[0], dy = next[1] - prev[1];
        const length = Math.hypot(dx, dy) || 1;
        const width = widths[i];
        left.push([x - dy / length * width, y + dx / length * width]);
        right.push([x + dy / length * width, y - dx / length * width]);
    });
    const poly = 'M' + [...left, ...right.slice().reverse()].map(coord).join('L') + 'Z';
    return { poly, edge: 'M' + left.map(coord).join('L'), centre: 'M' + points.map(coord).join('L') };
}

function chip(path, index) {
    const fragment = svg('g', 'seal-chip');
    const transform = index % 2 ? 'translate(1 1) rotate(-8 120 28)' : 'rotate(5 120 28)';
    fragment.setAttribute('transform', transform);
    fragment.append(
        svg('path', 'seal-chip-shadow', { d: path, transform: 'translate(.7 1)' }),
        svg('path', 'seal-chip-face', { d: path }),
    );
    return fragment;
}

function fault(index) {
    const group = svg('g', 'seal-fault');
    const line = outline(CUTS[index % CUTS.length]);
    group.append(
        svg('path', 'seal-fault-depth', { d: line.poly }),
        svg('path', 'seal-fault-glow', { d: line.centre }),
        svg('path', 'seal-fault-edge', { d: line.edge }),
        chip(SHARDS[index % SHARDS.length], index),
        chip(SHARDS[(index + 1) % SHARDS.length], index + 1),
    );
    return group;
}

export function createFractureRenderer(sigil) {
    const sectors = [...sigil.querySelectorAll('.seal-sector')];
    const heart = [...sigil.querySelectorAll('.seal-heart-piece')];
    const damaged = [];
    return {
        add(index, progress) {
            const sector = sectors[ORDER[index - 1]];
            if (!sector) return;
            sector.classList.add('is-fractured');
            const face = sector.querySelector('.seal-sector-face');
            sector.appendChild(fault(index));
            damaged.push({ face, index });

            // A displaced engraved sector leaves a short, sharply faceted gap.
            for (const part of damaged) {
                const sign = part.index % 2 ? 1 : -1;
                const drift = 3.5 + (part.index % 3) * 1.8 + progress * 3.5;
                part.face.style.transform = `translate(${sign * 1.7}px,${-drift}px) rotate(${sign * (2 + progress * 2.5)}deg)`;
                part.face.style.opacity = String(.78 - progress * .22 - (part.index % 3) * .055);
            }
            const split = Math.max(0, progress - .35) * 5.8;
            sigil.style.setProperty('--heart-split', String(Math.min(1, split / 2)));
            for (const piece of heart) {
                piece.style.transform = `translate(${Number(piece.dataset.x) * split}px,${Number(piece.dataset.y) * split}px)`;
            }
        },
    };
}
