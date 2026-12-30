import {resolveAccountCountry} from "../accountCountry";
import {normalizeCountry} from "../countries";

function parse(json: string|undefined): any {
    try {
        return json ? JSON.parse(json) : null;
    } catch (e) {
        console.error("Steam Price Plus: failed to read the page's account data", e);
        return null;
    }
}

/** country_code of the page, null unless the user is signed in */
export function readSignedInCountry(): string|null {
    // Changes the country of the page, maybe also this one
    if (new URLSearchParams(window.location.search).has("cc")) {
        return null;
    }
    const user = parse(document.documentElement.dataset.sppHydrated)?.USER // React, from scriptlets/PriceHydration.js
        ?? parse(document.querySelector<HTMLElement>("#application_config[data-userinfo]")?.dataset.userinfo); // legacy
    return user?.logged_in === true ? normalizeCountry(user.country_code) : null;
}

let country: Promise<string|null>|undefined;

/** Country of the user's Steam account, null when it is not known */
export function getAccountCountry(): Promise<string|null> {
    return country ??= resolveAccountCountry(readSignedInCountry());
}
