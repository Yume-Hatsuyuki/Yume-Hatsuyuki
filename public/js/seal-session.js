/* Shared by the scroll and its books; runs before the first sheet is painted. */
const scrollSeal = (() => {
    const key = 'yume-scroll:seal-open';
    const root = document.documentElement;

    function sync(reset = false) {
        try {
            if (reset) sessionStorage.removeItem(key);
            root.classList.toggle('seal-corrupted', sessionStorage.getItem(key) === '1');
        } catch { /* Storage blocked: the seal still works on this page. */ }
    }

    const navigation = performance.getEntriesByType('navigation')[0];
    sync(navigation ? navigation.type === 'reload' : performance.navigation?.type === 1);
    window.addEventListener('pageshow', event => { if (event.persisted) sync(); });

    return {
        get isOpen() { return root.classList.contains('seal-corrupted'); },
        remember() { try { sessionStorage.setItem(key, '1'); } catch { /* Page only. */ } },
        apply() { root.classList.add('seal-corrupted'); }
    };
})();
