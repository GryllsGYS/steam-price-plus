import type {GamePage} from "./page";

/** What Steam says about a game, in English */
export interface SteamGame {
    name: string;
    companies: string[];
    released: string; // e.g. "24 Feb, 2022"
}

/** A game in the answer of AllKeyShop's search */
export interface Product {
    url: string;
    released: string; // e.g. "2022-02-24"
    /** Offers that are something else than a key in stock, whatever the page says */
    excluded: string[];
}

/** AllKeyShop has no Steam appids, so names have to be the same apart from case, accents and punctuation */
export function normalizeName(name: string): string {
    return name
        .replace(/[™®©℠]/g, "")
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/['’`]/g, "")
        .replace(/&/g, " and ")
        .replace(/[^\p{L}\p{N}+]+/gu, " ")
        .trim();
}

function normalizeCompany(name: string): string {
    return normalizeName(name).replace(/(?: (?:inc|ltd|llc|co|corp|corporation|limited|gmbh|sa|ab|plc))+$/, "");
}

/** Only full dates: "24 February 2022", "24 Feb, 2022" or "2022-02-24" */
function parseDate(date: string): number {
    return /^(?:\d{1,2} [a-z]+,? \d{4}|\d{4}-\d\d-\d\d)$/i.test(date)
        ? Date.parse(/^\d{4}-/.test(date) ? date : `${date.replace(",", "")} UTC`)
        : NaN;
}

const DAY = 24 * 60 * 60 * 1000;

/** Different games can have the same name, so a company or the release date has to be the same too */
export function isSameGame(steam: SteamGame, product: Product, page: GamePage): boolean {
    if (normalizeName(steam.name) !== normalizeName(page.name)) {
        return false;
    }
    const companies = steam.companies.map(normalizeCompany).filter(Boolean);
    return page.companies.map(normalizeCompany).some(company => companies.includes(company))
        || [product.released, page.released].some(date =>
            Math.abs(parseDate(date) - parseDate(steam.released)) <= 3 * DAY);
}

/** The address if it is the page for PC keys of a game on AllKeyShop, null otherwise */
export function getGameUrl(value: unknown): string | null {
    try {
        const url = new URL(String(value));
        return url.origin === "https://www.allkeyshop.com" && !url.username && !url.password
            && /^\/blog\/(?:en-gb\/|en-us\/)?buy-[a-z0-9-]+-cd-key-compare-prices\/$/.test(url.pathname)
            ? url.origin + url.pathname
            : null;
    } catch {
        return null;
    }
}

function getExcluded(offers: unknown): string[] {
    return (Array.isArray(offers) ? offers : []).filter(offer => {
        const names = [offer?.original_name, offer?.region?.name, offer?.region?.display_name].join(" ");
        // Seen: region "Steam", shown as "GLOBAL", with the name "... Global Steam Gift"
        return /\b(?:gift|account)s?\b/i.test(names) || offer?.stock_status !== "in_stock";
    }).map(offer => String(offer?.id));
}

/** The game among the products of a search, null if it is not there or it is not clear which it is */
export function findProduct(products: unknown[], name: string): Product | null {
    const wanted = normalizeName(name);
    const found = new Map<string, Product>();
    for (const product of products as any[]) {
        const url = getGameUrl(product?.link);
        if (url && wanted && normalizeName(String(product.name)) === wanted
            && product.type === "game"
            && product.extended_match === false
            && product.operating_system?.id === "pc"
            && Array.isArray(product.activation_platforms)
            && product.activation_platforms.some((platform: any) => platform?.slug === "steam")) {
            found.set(url, {url, released: String(product.release_date ?? ""), excluded: getExcluded(product.offers)});
        }
    }
    return found.size === 1 ? [...found.values()][0]! : null;
}
