// Enhance the static page without replacing its native links and controls.
import { initializeChapterFolds } from './chapter-fold.mjs';
import { imageZoom, bindHorizontalSwipe } from './zoom.mjs';

function isPlainClick(event) {
    return event.button === 0 && !event.ctrlKey && !event.altKey &&
        !event.shiftKey && !event.metaKey;
}

function initializeGallery() {
    const track = document.querySelector('#carouselTrack');
    if (!track) return;

    const displayed = [...track.querySelectorAll('.thumb')];
    const links = [...displayed].sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
    const image = document.querySelector('#carouselFront');
    const main = document.querySelector('#carouselMainDisplay');
    const counter = document.querySelector('#carouselDot');
    if (!links.length || !image || !main || !counter) return;
    let position = 0;

    const multiple = links.length > 1;
    main.setAttribute('aria-label', '放大：' + links[0].dataset.label);
    main.addEventListener('click', event => {
        if (!isPlainClick(event) || event.defaultPrevented) return;
        event.preventDefault();
        imageZoom.open(main.href, {
            alt: image.alt,
            onNavigate: multiple ? direction => {
                select(position + direction);
                return { src: main.href, alt: image.alt };
            } : null,
        });
    });
    if (multiple) {
        bindHorizontalSwipe(main, direction => select(position + direction));
        main.addEventListener('keydown', event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            select(position + (event.key === 'ArrowLeft' ? -1 : 1));
        });
    }

    function select(index) {
        if (!links.length) return;
        position = (index + links.length) % links.length;
        const link = links[position];
        const src = link.getAttribute('href');

        image.src = src;
        image.alt = link.dataset.alt;
        main.href = src;
        main.setAttribute('aria-label', '放大：' + link.dataset.label);
        counter.textContent =
            String(position + 1).padStart(2, '0') + ' / ' +
            String(links.length).padStart(2, '0');

        links.forEach((item, i) => {
            if (i === position) item.setAttribute('aria-current', 'true');
            else item.removeAttribute('aria-current');
        });

        const trackRect = track.getBoundingClientRect();
        const rect = link.getBoundingClientRect();
        if (rect.right > trackRect.right) track.scrollLeft += rect.right - trackRect.right;
        else if (rect.left < trackRect.left) track.scrollLeft -= trackRect.left - rect.left;
    }

    // Tab and directional movement within the thumbnail rail follow the
    // visible left-to-right arrangement; image paging remains source order.
    displayed.forEach((link, visualIndex) => {
        link.addEventListener('click', event => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            select(Number(link.dataset.index));
        });
        link.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const target = event.key === 'Home' ? 0 :
                event.key === 'End' ? displayed.length - 1 :
                (visualIndex + (event.key === 'ArrowRight' ? 1 : -1) + displayed.length) % displayed.length;
            const next = displayed[target];
            select(Number(next.dataset.index));
            next.focus({ preventScroll: true });
        });
    });

    for (const [id, direction] of [['carouselPrev', -1], ['carouselNext', 1]]) {
        const button = document.getElementById(id);
        if (!button) continue;
        button.hidden = false;
        button.addEventListener('click', () => select(position + direction));
    }
}

function initializeReturnToTop(reduceMotion) {
    document.querySelectorAll('a[href="#top"]').forEach(link => {
        link.addEventListener('click', event => {
            if (!isPlainClick(event)) return;
            const top = document.getElementById('top');
            if (!top) return;

            event.preventDefault();
            if (location.hash !== '#top') {
                try { history.pushState(null, '', '#top'); }
                catch { /* A restricted history must not block scrolling. */ }
            }
            top.focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        });
    });
}

function initializeContactLinks() {
    document.querySelectorAll('button.mail').forEach(button => {
        button.hidden = false;
        button.addEventListener('click', () => {
            location.href = 'mailto:' + encodeURIComponent(button.dataset.user) +
                '@' + encodeURIComponent(button.dataset.domain);
        });
    });
}

function initializeJsonCopy() {
    const copy = document.getElementById('copy-json');
    const raw = document.querySelector('#arcane-data code');
    if (!copy || !raw) return;

    const status = document.getElementById('copy-status');
    copy.hidden = false;
    copy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(raw.textContent);
            status.textContent = '已复制';
        } catch {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(raw);
            selection.removeAllRanges();
            selection.addRange(range);
            status.textContent = '已选中 JSON，请按 Ctrl+C / ⌘C';
        }
    });
}

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
initializeGallery();
initializeReturnToTop(reduceMotion);
initializeContactLinks();
initializeChapterFolds(reduceMotion);
initializeJsonCopy();
