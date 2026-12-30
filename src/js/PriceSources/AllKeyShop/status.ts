import browser from "webextension-polyfill";

// In browser.storage.local

/** true when the user has turned AllKeyShop on in the options */
export const ENABLED_KEY = "allkeyshopEnabled";
/** Until when nothing is requested, after AllKeyShop refused or could not be reached */
export const PAUSE_KEY = "allkeyshopPausedUntil";
/** How the last look-up ended, for the options */
export const STATUS_KEY = "allkeyshopLastLookup";

export type Outcome =
    | "price"
    | "no_key" // offers, but no key that is certain to be right for the account
    | "no_offers" // the page has none
    | "unreadable" // the page doesn't have its offers in the known format
    | "no_game" // not on AllKeyShop, or not certain to be the same game
    | "steam" // Steam didn't say which game it is
    | "refused"
    | "unreachable";

export interface LastLookup {
    outcome: Outcome;
    time: number;
    game: string;
    status?: number; // HTTP status of a refusal
    seen?: number; // offers in the page
    country?: string;
}

/** AllKeyShop is only shown, and asked, while this is true */
export async function isActive(now: number = Date.now()): Promise<boolean> {
    try {
        const stored = await browser.storage.local.get([ENABLED_KEY, PAUSE_KEY]);
        return stored[ENABLED_KEY] === true && !(Number(stored[PAUSE_KEY]) > now);
    } catch {
        return false;
    }
}
