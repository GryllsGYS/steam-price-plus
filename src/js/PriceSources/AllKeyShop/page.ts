// Reads the source of a game page of AllKeyShop, as it was on 2026-12-30. Nothing of
// the page is run or loaded, its data is only parsed as JSON:
//
//   <script type="application/ld+json">  a "Product" with the name of the game, and
//                                        the currency of the prices
//   .game-info-table-label, -value       companies and release date
//   <script id="aks-offers-js-extra">    var gamePageTrans = {...}; with all offers:
//     prices[]          one per shop, region and edition. `priceCard` is with the fees
//                       for credit cards and with the coupon `voucher_code`. That is
//                       what the page shows by default.
//     regions{}         `activation`: "*", the countries, or null if it is not known.
//                       `gift` is true for gifts.
//     merchants{}       `activation`: null, or the countries that the shop is limited to
//     editions{}        their names
//     activation{}      `countries`: all that the page knows
//
// Names of regions like GLOBAL, ROW or EUROPE don't say where a key can be
// activated, so only `activation` counts.

export interface PageOffer {
    id: string;
    merchant: string;
    edition: string;
    /** A Steam key in stock: no gift, account, or purchase on Steam itself */
    isKey: boolean;
    /** Codes of the countries. Null for all, empty if it is not known. */
    activation: string[] | null;
    price: number; // for payment by card
    coupon: string | null; // that the price needs
}

export interface GamePage {
    name: string;
    companies: string[];
    released: string;
    currency: string;
    countries: string[];
    offers: PageOffer[];
}

const DATA_SCRIPT = /<script\b[^>]*\bid="aks-offers-js-extra"[^>]*>([^]*?)<\/script>/g;
const DATA = /^\s*var gamePageTrans = (\{.*\});\s*$/m; // in one line
const PRODUCT_SCRIPT = /<script\b[^>]*\btype="application\/ld\+json"[^>]*>([^]*?)<\/script>/g;
const INFO = /<div class="game-info-table-label">([^<]*)<\/div>\s*<div class="game-info-table-value[^"]*">([^]*?)<\/div>/g;

const ENTITIES: Record<string, string> = {amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " "};

type Data = Record<string, any>;

const isObject = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);

function parseObject(json: string | undefined): Data | null {
    try {
        const value: unknown = JSON.parse(json ?? "");
        return isObject(value) ? value : null;
    } catch {
        return null;
    }
}

/** The text of a piece of HTML, only used for comparisons */
function toText(html: string): string {
    return html
        .replace(/<[^>]*>/g, " ")
        .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]+));/gi, (entity, dec, hex, name) => {
            const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
            return code ? String.fromCodePoint(Math.min(code, 0x10ffff)) : ENTITIES[name?.toLowerCase()] ?? entity;
        })
        .replace(/\s+/g, " ")
        .trim();
}

/** @return undefined if it is not in the known format */
function readCountries(value: unknown): string[] | null | undefined {
    if (value === "*") {
        return null;
    }
    if (value === null) {
        return [];
    }
    return typeof value === "string" && /^[A-Z]{2}(?: [A-Z]{2})*$/.test(value) ? value.split(" ") : undefined;
}

/** @return null if anything that matters is not in the known format */
function readOffer(offer: unknown, {regions, merchants, editions}: Data): PageOffer | null {
    if (!isObject(offer)) {
        return null;
    }
    const region = regions[offer.region];
    const shop = merchants[offer.merchant];
    const edition = editions[offer.edition]?.name;
    const inRegion = readCountries(region?.activation);
    const inShop = shop?.activation === null ? null : readCountries(shop?.activation); // null: not limited
    const {id, merchantName, priceCard, voucher_code: coupon} = offer;
    if (!Number.isInteger(id) || typeof merchantName !== "string" || typeof edition !== "string"
        || typeof region?.filter_name !== "string" || typeof region.gift !== "boolean"
        || inRegion === undefined || inShop === undefined
        || typeof offer.account !== "boolean" || typeof offer.isFirstParty !== "boolean"
        || typeof offer.allowCard !== "boolean" || typeof offer.activationPlatform !== "string"
        || !Number.isFinite(offer.dispo) || !Number.isFinite(priceCard)
        || !(coupon === null || typeof coupon === "string" && /^\S{0,40}$/.test(coupon))) {
        return null;
    }
    return {
        id: String(id),
        merchant: merchantName,
        edition,
        isKey: !region.gift && !offer.account
            && !offer.otherProduct // set for accounts
            && !/\b(?:gift|account)s?\b/i.test(`${region.filter_name} ${region.region_name}`)
            && !offer.isFirstParty && merchantName !== "Steam"
            && offer.activationPlatform === "steam"
            && offer.dispo === 1
            && offer.allowCard && priceCard > 0,
        activation: inShop && inRegion ? inRegion.filter(code => inShop.includes(code)) : inRegion ?? inShop,
        price: priceCard,
        coupon: coupon || null
    };
}

/** @return null if the page doesn't have the data in the known format, which is not the same as having no offers */
export function readGamePage(html: string): GamePage | null {
    const scripts = [...html.matchAll(DATA_SCRIPT)];
    const data = scripts.length === 1 ? parseObject(DATA.exec(scripts[0]![1]!)?.[1]) : null;
    const product = [...html.matchAll(PRODUCT_SCRIPT)]
        .map(([, json]) => parseObject(json))
        .find(item => item?.["@type"] === "Product");
    const countries = readCountries(data?.activation?.countries);
    const currency = product?.offers?.priceCurrency;
    if (!data || !Array.isArray(data.prices) || !countries?.length || typeof product?.name !== "string") {
        return null;
    }
    // The lists are empty arrays instead of objects if there are no offers
    const lists = Object.fromEntries(["regions", "merchants", "editions"].map(key => [key, isObject(data[key]) ? data[key] : {}]));
    const offers = data.prices.flatMap(offer => readOffer(offer, lists) ?? []);
    if (data.prices.length > 0 && (offers.length === 0 || typeof currency !== "string")) {
        return null;
    }

    const info = new Map([...html.matchAll(INFO)].map(([, label, value]) => [toText(label!), value!]));
    const names = (key: string) => {
        const value = info.get(key) ?? "";
        const links = [...value.matchAll(/<a\b[^>]*>([^]*?)<\/a>/g)].map(([, link]) => link!);
        return (links.length > 0 ? links : [value]).map(toText).filter(Boolean);
    };
    return {
        name: toText(product.name),
        companies: [...names("Developer"), ...names("Publisher")],
        released: toText(info.get("Release date") ?? ""),
        currency: currency ?? "",
        countries,
        offers
    };
}

/**
 * The cheapest Steam key of the standard edition that the page says can be activated
 * in that country. What isn't certain is not used.
 *
 * @param excluded ids of offers that are known not to be keys in stock
 */
export function findBestKey(page: GamePage, country: string, excluded: readonly string[] = []): PageOffer | null {
    if (!page.countries.includes(country)) {
        return null;
    }
    return page.offers
        .filter(offer => offer.isKey
            && offer.edition === "Standard"
            && (offer.activation === null || offer.activation.includes(country))
            && !excluded.includes(offer.id))
        .sort((a, b) => a.price - b.price)[0] ?? null;
}
