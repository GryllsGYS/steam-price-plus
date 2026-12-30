// Runs in the page. Tells the wishlist content script that React has taken over the
// server-rendered page, and what Steam's config says, using an attribute that no
// other extension uses.
(function() {
    const timer = setInterval(() => {
        if (window.SSR?.hydrated) {
            clearInterval(timer);
            const {COUNTRY, LANGUAGE} = window.Config ?? {};
            const {logged_in, country_code} = window.UserConfig ?? {};
            document.documentElement.dataset.sppHydrated = JSON.stringify({
                COUNTRY, LANGUAGE, USER: {logged_in, country_code}
            });
        }
    }, 50);
    setTimeout(() => clearInterval(timer), 60 * 1000);
})();
