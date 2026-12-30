import Price from "@Content/Modules/Currency/Price";
import SelectorMap from "@Content/SelectorMap";
import {selectSubId} from "../SteamPY/selectPackage";
import {toCents, type SteamPrice} from "./rules";

const BOX = ".game_area_purchase_game";
const WRAPPER = ".game_area_purchase_game_wrapper";

/** The element of a purchase box that price boxes are put in front of */
export function findPurchaseBox(type: "sub" | "bundle", id: number): HTMLElement | null {
    if (type === "sub") {
        const input = document.querySelector(`input[name=subid][value="${id}"]`);
        return input?.closest<HTMLElement>(WRAPPER) // on app pages
            ?? input?.closest<HTMLElement>(BOX) // on sub pages
            ?? null;
    }
    return document.querySelector<HTMLElement>(`${WRAPPER}[data-ds-bundleid="${id}"]`)
        ?? document.querySelector<HTMLElement>(`${BOX}[data-ds-bundleid="${id}"]`);
}

/** The package of the standard edition among the purchase boxes, by the same rules as SteamPY's */
export function findStandardSubid(appName: string): number | null {
    const subs = [...document.querySelectorAll<HTMLInputElement>(`${BOX} input[name=subid]`)].map(input => ({
        packageid: input.value,
        option_text: input.closest(BOX)?.querySelector("h1, h2.title, .title")?.textContent?.trim() ?? ""
    }));
    const subid = selectSubId({
        name: appName,
        type: document.querySelector(".game_area_dlc_bubble") ? "dlc" : "game",
        package_groups: [{name: "default", subs}]
    });
    return subid === null ? null : Number(subid);
}

/** Price in the purchase box of a package on a store page */
export function storePrice(subid: number | null): SteamPrice {
    return currency => {
        const pageCurrency = document.querySelector("meta[itemprop=priceCurrency]")?.getAttribute("content");
        const cents = subid === null ? undefined : findPurchaseBox("sub", subid)
            ?.querySelector<HTMLElement>(".game_purchase_action [data-price-final]")
            ?.dataset.priceFinal;
        return pageCurrency === currency && cents && /^\d+$/.test(cents) ? Number(cents) : null;
    };
}

/** Without spaces, and other ways in which Steam writes the same price, written like Price does it */
function normalize(text: string, currency: string): string {
    const compact = text.replace(/\s+/g, "");
    switch (currency) {
        case "CAD": return compact.replace(/^C\$/, "CDN$");
        case "EUR": return compact.replace(/,--€$/, ",00€");
        default: return compact;
    }
}

/**
 * Reads a price only if it is written the way Steam writes prices in that currency:
 * the wishlist doesn't say which currency it uses. Only spaces can differ, as the
 * wishlist has "¥110.40" where store pages have "¥ 110.40".
 */
export function parsePrice(text: string, currency: string): number | null {
    const normalized = normalize(text, currency);
    try {
        const price = Price.parseFromString(normalized, currency);
        return price && normalize(price.toString(), currency) === normalized ? toCents(price.value) : null;
    } catch {
        return null; // unknown currency
    }
}

/** Price in a wishlist row */
export function wishlistPrice(row: HTMLElement): SteamPrice {
    return currency => {
        const {parent, current, normal} = SelectorMap.wishlist.prices;
        const prices = row.querySelector(parent);
        // Without a discount there is only the normal price
        const node = prices?.querySelector(current) ?? prices?.querySelector(normal);
        return node ? parsePrice(node.textContent ?? "", currency) : null;
    };
}
