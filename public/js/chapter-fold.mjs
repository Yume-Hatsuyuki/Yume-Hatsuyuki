// A chapter's native checkbox remains its source of truth. Its measured height,
// animation and optional scroll tracking share one frame timeline.
function initializeChapterFold(fold, reduceMotion, printing) {
    const body = fold.querySelector('.fold-body');
    const check = fold.querySelector('.fold-check');
    const label = fold.querySelector('.fold-control');
    if (!body || !check || !label) return;

    let limit = 0;
    let full = 0;
    let frame = 0;
    let running = false;
    let following = false;
    let shown = 0;
    let expanded = check.checked;

    function stopFollowing() {
        following = false;
        window.removeEventListener('wheel', stopFollowing);
        window.removeEventListener('touchstart', stopFollowing);
    }

    function finish() {
        cancelAnimationFrame(frame);
        running = false;
        stopFollowing();
        fold.classList.remove('fold-in-motion');
        fold.style.removeProperty('--fold-animated-height');
        shown = expanded ? full : limit;
    }

    function measure() {
        if (printing.matches) return;
        const cap = getComputedStyle(fold).getPropertyValue('--fold-limit').trim();
        const max = parseFloat(cap) || 0;
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const nextLimit = cap.endsWith('rem') ? max * rem : max;
        if (nextLimit <= 0) return;

        const nextFull = Math.ceil(body.scrollHeight);
        if (running && (nextFull !== full || nextLimit !== limit)) finish();
        limit = nextLimit;
        full = nextFull;

        const value = full + 'px';
        if (fold.style.getPropertyValue('--fold-full-height') !== value) {
            fold.style.setProperty('--fold-full-height', value);
        }
        const tall = full > limit + 2;
        fold.classList.toggle('can-fold', tall);
        if (!tall) {
            check.checked = false;
            expanded = false;
        }
        if (!running) shown = expanded ? full : Math.min(limit, full);
    }

    function onToggle() {
        if (!fold.classList.contains('can-fold')) return;
        const from = running ? shown : (expanded ? full : limit);
        const to = check.checked ? full : limit;
        expanded = check.checked;
        cancelAnimationFrame(frame);
        stopFollowing();

        if (reduceMotion.matches || printing.matches || Math.abs(to - from) < 1) {
            finish();
            return;
        }
        // Freeze the actual previous height. Reversals start from the visible
        // intermediate height rather than jumping to either endpoint.
        shown = from;
        fold.style.setProperty('--fold-animated-height', from + 'px');
        fold.classList.add('fold-in-motion');
        running = true;

        let origin = 0;
        let anchor = 0;
        if (!expanded) {
            const rect = body.getBoundingClientRect();
            const control = label.getBoundingClientRect();
            const offset = control.top - rect.bottom;
            if (rect.top + to + offset < 24) {
                anchor = Math.min(Math.max(control.top, 24), window.innerHeight - control.height - 16);
                origin = window.scrollY + rect.top + offset;
                following = true;
                window.addEventListener('wheel', stopFollowing, { passive: true });
                window.addEventListener('touchstart', stopFollowing, { passive: true });
            }
        }

        const duration = Math.min(760, Math.max(300, 290 + Math.sqrt(Math.abs(to - from)) * 7.2));
        let elapsed = 0;
        let previous;
        let started;

        function step(now) {
            if (reduceMotion.matches || printing.matches) {
                finish();
                return;
            }
            // Bound a late interval so a slow paint does not consume the
            // entire visible motion. Also bound total wall-clock time.
            if (started === undefined) started = now;
            if (previous !== undefined) elapsed += Math.min(34, Math.max(0, now - previous));
            previous = now;

            const t = now - started > duration + 600 ? 1 : Math.min(1, elapsed / duration);
            const ease = t * t * (3 - 2 * t);
            shown = from + (to - from) * ease;
            fold.style.setProperty('--fold-animated-height', shown.toFixed(2) + 'px');

            if (following) {
                const y = Math.max(0, origin + shown - anchor);
                if (Math.abs(window.scrollY - y) > .75) {
                    window.scrollTo({ top: y, behavior: 'instant' });
                }
            }
            if (t < 1) frame = requestAnimationFrame(step);
            else finish();
        }
        frame = requestAnimationFrame(step);
    }

    check.addEventListener('change', onToggle);
    measure();
    if (window.ResizeObserver) {
        // Observe stable content rather than the animated clipping box.
        const observer = new ResizeObserver(measure);
        for (const content of body.children) observer.observe(content);
    }
    window.addEventListener('resize', measure, { passive: true });
    printing.addEventListener?.('change', measure);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && running) finish();
    });

    function ready() {
        measure();
        requestAnimationFrame(() => fold.classList.add('fold-motion'));
    }
    if (document.fonts?.ready) document.fonts.ready.then(ready);
    else ready();
}

export function initializeChapterFolds(reduceMotion) {
    const printing = window.matchMedia('print');
    document.querySelectorAll('.chapter-fold').forEach(fold => {
        initializeChapterFold(fold, reduceMotion, printing);
    });
}
