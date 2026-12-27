/* The ward is progressively dismantled. Images remain inert until release. */
import { imageZoom } from './zoom.mjs';
import { createFractureRenderer } from './seal-fractures.mjs';

const BREAK_HINT = '0%';
const UNLOCKED_HINT = '不...不要看啊......';
const EMPTY_HINT = '未知的力量仍未消散......';
const SHARD_COUNT = 48;
const SVG_NS = 'http://www.w3.org/2000/svg';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function initializeSealedGallery() {
    const root = document.getElementById('sealedGallery');
    if (!root) return;
    const cover = root.querySelector('.sealed-cover');
    const stage = root.querySelector('.sealed-stage');
    const sigil = root.querySelector('.sealed-sigil');
    const hint = root.querySelector('.sealed-hint');
    const reveal = root.querySelector('.sealed-reveal');
    const title = root.querySelector('.sealed-title');
    const template = root.querySelector('#sealed-figures');
    if (!cover || !stage || !sigil || !hint || !reveal || !title || !template) return;

    const clicksToBreak = Number(root.dataset.clicks);
    if (!Number.isSafeInteger(clicksToBreak) || clicksToBreak <= 0) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fractures = createFractureRenderer(sigil);
    let clicks = 0;
    let broken = false;
    let revealed = false;

    if (scrollSeal.isOpen) release(true);
    else {
        cover.addEventListener('click', onPress);
        cover.disabled = false;
    }

    window.addEventListener('pageshow', event => {
        if (!event.persisted) return;
        if (scrollSeal.isOpen) release(true);
        else if (broken) location.reload(); // A refresh in a book reset this cached, dismantled seal.
    });

    function release(quiet = false) {
        if (revealed) return;
        revealed = broken = true;
        cover.remove();
        stage.querySelectorAll('.sealed-shard,.sealed-flash').forEach(el => el.remove());
        scrollSeal.apply();
        showImages(quiet);
    }

    function onPress() {
        if (broken) return;
        clicks++;
        const progress = clicks / clicksToBreak;
        root.style.setProperty('--seal-lift', String(progress));
        root.dataset.damage = String(clicks);
        fractures.add(clicks, progress);

        if (clicks >= clicksToBreak) breakSeal();
        else {
            setHint(Math.round((1 - progress) * 100) + '%');
            if (!reduceMotion) jolt();
        }
    }

    async function breakSeal() {
        broken = true;
        scrollSeal.remember();
        setHint(BREAK_HINT);
        cover.disabled = true;
        cover.classList.add('is-breaking');
        if (!reduceMotion) await Promise.race([shatter(), delay(1800)]);
        if (revealed) return;
        // The actual palette changes once. A viewport-only native transition
        // blends the two rendered papers instead of repainting every node.
        if (!reduceMotion && typeof document.startViewTransition === 'function') {
            try {
                const transition = document.startViewTransition(release);
                transition.ready.catch(() => {});
                transition.finished.catch(() => {});
                await transition.updateCallbackDone.catch(() => release());
            } catch {
                release();
            }
        } else release();
    }

    function shardPolygon(svg, points, fill, stroke) {
        const polygon = document.createElementNS(SVG_NS, 'polygon');
        polygon.setAttribute('points', points);
        polygon.setAttribute('fill', fill);
        polygon.setAttribute('stroke', stroke);
        polygon.setAttribute('stroke-width', '.7');
        svg.appendChild(polygon);
    }

    function shatter() {
        flash();
        const radius = sigil.getBoundingClientRect().width / 2;
        return Promise.allSettled(Array.from({ length: SHARD_COUNT }, (_, i) => fly(i, radius)));
    }

    function fly(index, radius) {
        // Small fragments belong to the circular ward; the dark page is not a glass sheet.
        const angle = index / SHARD_COUNT * Math.PI * 2 + (Math.random() - .5) * .12;
        const distance = radius * (.35 + (index % 4) * .17);
        const x = Math.cos(angle), y = Math.sin(angle);
        const size = Math.max(3, radius * (.065 + Math.random() * .09));
        const shard = document.createElement('div');
        shard.className = 'sealed-shard';
        shard.style.left = `calc(50% + ${(x * distance).toFixed(2)}px)`;
        shard.style.top = `calc(50% + ${(y * distance).toFixed(2)}px)`;
        shard.style.width = shard.style.height = size + 'px';
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 16 16');
        const fronts = ['#d4aa73', '#ad6b79', '#9b759e'];
        shardPolygon(svg, '1,2 15,6 6,15', '#4a2639', '#a66a83');
        shardPolygon(svg, '1,2 15,6 6,8', fronts[index % fronts.length], '#edc5a0');
        shard.appendChild(svg);
        stage.appendChild(shard);
        if (typeof shard.animate !== 'function') {
            shard.remove();
            return Promise.resolve();
        }
        const travel = radius * (.5 + Math.random() * .7);
        const rotate = (Math.random() - .5) * 120;
        return shard.animate([
            { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
            { transform: `translate(calc(-50% + ${(x * travel).toFixed(1)}px),calc(-50% + ${(y * travel).toFixed(1)}px)) rotate(${rotate}deg) scale(.55)`, opacity: 0 },
        ], {
            duration: 560 + Math.random() * 400,
            delay: Math.random() * 95,
            easing: 'cubic-bezier(.16,.64,.3,1)',
            fill: 'forwards',
        }).finished.catch(() => {}).finally(() => shard.remove());
    }

    function flash() {
        const flare = document.createElement('div');
        flare.className = 'sealed-flash';
        stage.appendChild(flare);
        if (typeof flare.animate !== 'function') { flare.remove(); return; }
        flare.animate([{ opacity: 0 }, { opacity: .8 }, { opacity: 0 }], { duration: 590, easing: 'ease-out' })
            .onfinish = () => flare.remove();
    }

    function showEmpty(quiet) {
        template.remove();
        stage.remove();
        title.hidden = true;
        root.setAttribute('aria-labelledby', hint.id);
        root.classList.add('is-empty');
        const remnants = root.querySelector('.sealed-remnants');
        if (remnants) remnants.removeAttribute('hidden');
        setHint(EMPTY_HINT);
        if (!quiet) hint.focus({ preventScroll: true });
    }

    function showImages(quiet) {
        const content = template.content.cloneNode(true);
        const items = [...content.querySelectorAll('.sealed-item')];
        if (!items.length) { showEmpty(quiet); return; }

        // Attach error handling before activating src. Failed files are never placeholders.
        for (const fig of items) {
            const img = fig.querySelector('img[data-src]');
            img.addEventListener('error', () => {
                fig.remove();
                if (!reveal.querySelector('.sealed-item')) showEmpty(quiet);
            }, { once: true });
            img.src = img.dataset.src;
            img.removeAttribute('data-src');
            fig.querySelector('button')?.addEventListener('click', () => {
                const available = [...reveal.querySelectorAll('.sealed-item img')];
                let position = available.indexOf(img);
                imageZoom.open(img.src, { alt: img.alt, onNavigate: available.length > 1 ? dir => {
                    position = (position + dir + available.length) % available.length;
                    return { src: available[position].src, alt: available[position].alt };
                } : null });
            });
        }
        reveal.replaceChildren(content);
        template.remove();
        setHint(UNLOCKED_HINT);
        reveal.hidden = false;
        if (!quiet && !reduceMotion) items.forEach((fig, i) => {
            fig.animate?.([
                { opacity: 0, transform: 'translateY(4px)' },
                { opacity: 1, transform: 'translateY(0)' },
            ], { duration: 540, delay: Math.min(i * 80, 320), easing: 'ease-out', fill: 'backwards' });
        });
        if (!quiet) reveal.focus({ preventScroll: true });
    }

    function setHint(text) {
        hint.textContent = text;
    }

    function jolt() {
        sigil.animate?.([
            { transform: 'scale(1)' },
            { transform: 'scale(1.018) rotate(-.35deg)' },
            { transform: 'scale(1)' },
        ], { duration: 230, easing: 'ease-out' });
    }
}

initializeSealedGallery();
