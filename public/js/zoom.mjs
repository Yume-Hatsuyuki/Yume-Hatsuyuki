// Both galleries use one lazily created image dialog. Navigation returns
// the next image and its description; closing restores the original focus.
let modal = null;
let image = null;
let closeButton = null;
let previousButton = null;
let nextButton = null;
let isOpen = false;
let isZoomedIn = false;
let onNavigate = null;
let returnFocus = null;
let overflowBefore = '';

// Only a single-finger, predominantly horizontal gesture turns a page.
// Leave taps, vertical scrolling, and pinch zoom to the browser.
export function bindHorizontalSwipe(element, navigate) {
    let start = null;
    let suppressClickUntil = 0;
    element.classList.add('horizontal-swipe');

    element.addEventListener('touchstart', event => {
        if (event.touches.length !== 1) {
            start = null;
            return;
        }
        const touch = event.touches[0];
        suppressClickUntil = 0;
        start = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    element.addEventListener('touchmove', event => {
        if (event.touches.length !== 1) start = null;
    }, { passive: true });
    element.addEventListener('touchcancel', () => { start = null; }, { passive: true });
    element.addEventListener('touchend', event => {
        const origin = start;
        start = null;
        if (!origin || event.touches.length) return;
        const touch = Array.from(event.changedTouches).find(item => item.identifier === origin.id);
        if (!touch) return;
        const dx = touch.clientX - origin.x;
        const dy = touch.clientY - origin.y;
        if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
        if (event.cancelable) event.preventDefault();
        // Some browsers still dispatch a synthetic click after touchend.
        suppressClickUntil = performance.now() + 400;
        navigate(dx < 0 ? 1 : -1);
    }, { passive: false });
    element.addEventListener('click', event => {
        if (event.detail === 0 || !suppressClickUntil || performance.now() > suppressClickUntil) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, { capture: true });
}

function navigate(direction) {
    const next = onNavigate?.(direction);
    if (!next?.src) return;
    image.src = next.src;
    image.alt = next.alt || '放大图片';
    image.setAttribute('aria-label', image.alt + '：切换缩放');
    image.classList.remove('zoomed-in');
    isZoomedIn = false;
    image.setAttribute('aria-pressed', 'false');
}

function build() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'carouselZoomModal';
    modal.className = 'carousel-zoom-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '放大图片');
    modal.innerHTML = `<button type="button" class="carousel-zoom-close" title="关闭（Esc）" aria-label="关闭">
                         <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20"
                           fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                           <line x1="4" y1="4" x2="16" y2="16"/>
                           <line x1="16" y1="4" x2="4" y2="16"/>
                         </svg>
                       </button>
                       <button type="button" class="carousel-zoom-prev carousel-zoom-step" aria-label="上一张" hidden>‹</button>
                       <img id="carouselZoomImg" alt="放大图片" tabindex="0" role="button" aria-label="切换缩放" aria-pressed="false">
                       <button type="button" class="carousel-zoom-next carousel-zoom-step" aria-label="下一张" hidden>›</button>`;
    document.body.appendChild(modal);

    image = modal.querySelector('#carouselZoomImg');
    closeButton = modal.querySelector('.carousel-zoom-close');
    previousButton = modal.querySelector('.carousel-zoom-prev');
    nextButton = modal.querySelector('.carousel-zoom-next');
    previousButton.addEventListener('click', () => navigate(-1));
    nextButton.addEventListener('click', () => navigate(1));
    bindHorizontalSwipe(image, direction => navigate(direction));

    image.addEventListener('click', event => {
        event.stopPropagation();
        isZoomedIn = !isZoomedIn;
        image.classList.toggle('zoomed-in', isZoomedIn);
        image.setAttribute('aria-pressed', String(isZoomedIn));
    });
    image.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            image.click();
        }
    });
    closeButton.addEventListener('click', event => {
        event.stopPropagation();
        imageZoom.close();
    });
    modal.addEventListener('click', event => {
        if (event.target === modal) imageZoom.close();
    });

    document.addEventListener('keydown', event => {
        if (!isOpen) return;
        if (event.key === 'Escape') {
            imageZoom.close();
            return;
        }
        if (event.key === 'Tab') {
            event.preventDefault();
            const controls = [closeButton, previousButton, image, nextButton].filter(control => !control.hidden);
            const index = controls.indexOf(document.activeElement);
            const next = index < 0 ? (event.shiftKey ? controls.length - 1 : 0) :
                (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
            controls[next].focus();
            return;
        }
        if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && onNavigate) {
            event.preventDefault();
            navigate(event.key === 'ArrowLeft' ? -1 : 1);
        }
    });
}

export const imageZoom = {
    open(src, opts = {}) {
        build();
        onNavigate = opts.onNavigate || null;
        previousButton.hidden = nextButton.hidden = !onNavigate;
        returnFocus = document.activeElement;
        overflowBefore = document.body.style.overflow;
        image.src = src;
        image.alt = opts.alt || '放大图片';
        image.setAttribute('aria-label', image.alt + '：切换缩放');
        image.classList.remove('zoomed-in');
        isZoomedIn = false;
        image.setAttribute('aria-pressed', 'false');
        modal.classList.add('active');
        isOpen = true;
        document.body.style.overflow = 'hidden';
        closeButton.focus();
    },

    close() {
        if (!isOpen) return;
        modal.classList.remove('active');
        image.classList.remove('zoomed-in');
        isZoomedIn = false;
        isOpen = false;
        document.body.style.overflow = overflowBefore;
        returnFocus?.focus?.({ preventScroll: true });
        returnFocus = null;
        onNavigate = null;
    },
};
