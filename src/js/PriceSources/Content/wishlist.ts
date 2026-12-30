import {EBootstrapMode} from "@Content/Modules/Context/EBootstrapMode";
import FWishlistPriceSources from "./FWishlistPriceSources";
import {applyFeature, claimPage, PriceContext} from "./bootstrap";

const HYDRATION_TIMEOUT = 20 * 1000;

/**
 * The rows are part of the server-rendered page, so they can't be touched until
 * React has hydrated them. scriptlets/PriceHydration.js reports it from the page.
 */
function hydrated(): Promise<void> {
    const root = document.documentElement;
    return new Promise(resolve => {
        if (root.dataset.sppHydrated) {
            resolve();
            return;
        }
        const done = () => {
            clearTimeout(timer);
            observer.disconnect();
            resolve();
        };
        const observer = new MutationObserver(done);
        observer.observe(root, {attributeFilter: ["data-spp-hydrated"]});
        const timer = setTimeout(done, HYDRATION_TIMEOUT);
    });
}

/**
 * @contentScript
 * @match *://*.steampowered.com/[/]wishlist
 */
export async function run(): Promise<void> {
    if (!claimPage()) {
        return;
    }
    await hydrated();
    const context = new PriceContext(EBootstrapMode.React);
    applyFeature(new FWishlistPriceSources(context));
}
