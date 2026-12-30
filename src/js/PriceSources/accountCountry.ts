import browser from "webextension-polyfill";
import {normalizeCountry} from "./countries";

// The country of the user's Steam account: the one that decides where a key can
// be activated, and the country and currency of IsThereAnyDeal prices.
//
// Order: the user's own choice, then the country_code of a page the user is
// signed in to, then the last one that was seen that way. Signed-out pages show
// the country of the IP address or of a ?cc= parameter, and the first page the
// Steam client opens can be a signed-out one, so they are never used.

export const COUNTRY_CHOICE_KEY = "accountCountryChoice"; // set in the options
export const COUNTRY_SEEN_KEY = "accountCountrySeen"; // from a signed-in page

export interface StoredCountry {
    choice: string|null;
    seen: string|null;
}

export async function readStoredCountry(): Promise<StoredCountry> {
    try {
        const stored = await browser.storage.local.get([COUNTRY_CHOICE_KEY, COUNTRY_SEEN_KEY]);
        return {
            choice: normalizeCountry(stored[COUNTRY_CHOICE_KEY]),
            seen: normalizeCountry(stored[COUNTRY_SEEN_KEY])
        };
    } catch (e) {
        console.error("Steam Price Plus: failed to read the account country", e);
        return {choice: null, seen: null};
    }
}

/**
 * @param signedIn country_code of the current page, null unless the user is signed in
 * @return null when the country is not known
 */
export async function resolveAccountCountry(signedIn: string|null): Promise<string|null> {
    const {choice, seen} = await readStoredCountry();
    if (signedIn && signedIn !== seen) {
        try {
            await browser.storage.local.set({[COUNTRY_SEEN_KEY]: signedIn});
        } catch (e) {
            console.error("Steam Price Plus: failed to remember the account country", e);
        }
    }
    return choice ?? signedIn ?? seen;
}
