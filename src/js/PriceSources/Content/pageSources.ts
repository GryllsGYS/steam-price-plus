import browser from "webextension-polyfill";
import {isActive} from "../AllKeyShop/status";
import {sourcesFor, type ProviderId} from "../sources";
import {GGDEALS_STORAGE_KEY} from "../types";

/**
 * The sources to ask for an account of that country. GG.deals is left out until the
 * user has saved a key, and AllKeyShop until it is turned on and while it is not
 * requested, so that they aren't even shown as loading.
 */
export async function getSources(country: string|null): Promise<ProviderId[]> {
    const sources = sourcesFor(country);
    const isReady: Partial<Record<ProviderId, () => Promise<boolean>>> = {
        ggdeals: async () => !!(await browser.storage.local.get(GGDEALS_STORAGE_KEY))[GGDEALS_STORAGE_KEY],
        allkeyshop: () => isActive()
    };
    const ready = await Promise.all(sources.map(async id => isReady[id]?.().catch(() => false) ?? true));
    return sources.filter((_, i) => ready[i]);
}
