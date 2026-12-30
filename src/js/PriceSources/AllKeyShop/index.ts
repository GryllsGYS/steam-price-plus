import browser from "webextension-polyfill";
import type {PriceProvider, PriceQuery, PriceResult} from "../types";
import {hasAccess} from "./access";
import {findProduct, isSameGame, normalizeName, type Product, type SteamGame} from "./match";
import {findBestKey, readGamePage} from "./page";
import {isActive, PAUSE_KEY, STATUS_KEY, type LastLookup} from "./status";

// AllKeyShop (www.allkeyshop.com) compares prices of key shops. It allows this
// project to show the lowest price of a Steam key that works in the user's country,
// with its name and a link to its page, for the game that the user is looking at.
// It has no API for that, and doesn't promise that this keeps working.
//
// For a game, once an hour at most:
//   1. Steam's public app details: English name, companies, release date. Kept for
//      30 days.
//   2. AllKeyShop's search, for the address of the game's page. It has one offer
//      too, but not where that can be activated, so its price is never used.
//   3. The source of the game's page, which has all offers and where they can be
//      activated, see page.ts. The page is not opened, and nothing of it is run.
// Only addresses that its robots.txt allows, without the user's cookies. When
// AllKeyShop refuses, wants a verification or can't be reached, nothing is requested
// for an hour or longer, and nothing is shown.

const STEAM_URL = "https://store.steampowered.com/api/appdetails";
const SEARCH_URL = "https://www.allkeyshop.com/api/v2-1-250304/vakrs_catalogv2.php";

const HOUR = 60 * 60 * 1000;
const PRICE_TTL = HOUR;
const NO_GAME_TTL = 6 * HOUR;
const GAME_TTL = 30 * 24 * HOUR;
const NO_STEAM_TTL = 10 * 60 * 1000;
const PAUSE = HOUR;
const MAX_PAUSE = 7 * 24 * HOUR; // against a wrong header
const REQUEST_LIMIT = 10 * 1000;
const PAGE_LIMIT = 15 * 1000; // about 0.5 MB
/** For a whole look-up, longer than the limits together */
export const LOOKUP_LIMIT = 40 * 1000;

const CACHE_KEY = "allkeyshopCache"; // in the storage, as the background is often restarted
const NOT_FOUND: PriceResult = {status: "not_found"};

interface Expiring<T> {
    value: T;
    until: number;
}

interface Cache {
    games: Record<string, Expiring<SteamGame | null>>; // by appid, null: not a game
    results: Record<string, Expiring<PriceResult>>; // by appid and country
}

/** AllKeyShop can't or doesn't want to answer, so it is left alone for a while */
class Refusal extends Error {
    constructor(
        readonly outcome: "refused" | "unreachable",
        readonly status?: number,
        readonly retryAfter: string | null = null
    ) {
        super(outcome);
    }
}

function live<T>(entries: Record<string, Expiring<T>> | undefined, now: number): Record<string, Expiring<T>> {
    return Object.fromEntries(Object.entries(entries ?? {}).filter(([, entry]) => entry?.until > now));
}

async function readCache(): Promise<Cache> {
    const cache = (await browser.storage.local.get(CACHE_KEY))[CACHE_KEY] as Partial<Cache> | undefined;
    const now = Date.now();
    return {games: live(cache?.games, now), results: live(cache?.results, now)};
}

export function getPauseEnd(retryAfter: string | null, now: number): number {
    const wanted = /^\d+$/.test(retryAfter ?? "") ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter ?? "");
    return Math.min(Math.max(now + PAUSE, wanted || 0), now + MAX_PAUSE);
}

async function request(url: string, limit: number): Promise<string> {
    let response: Response;
    let body: string;
    try {
        response = await fetch(url, {credentials: "omit", redirect: "error", signal: AbortSignal.timeout(limit)});
        body = await response.text();
    } catch {
        throw new Refusal("unreachable");
    }
    const title = /<title[^>]*>([^<]*)/i.exec(body.slice(0, 20000))?.[1] ?? "";
    if (!response.ok || response.headers.has("cf-mitigated")
        || !body.includes("gamePageTrans") // there are games with such names
        && /just a moment|attention required|access denied|verif(?:y|ication)|captcha|are you (?:a )?(?:human|robot)/i.test(title)) {
        throw new Refusal("refused", response.status, response.headers.get("retry-after"));
    }
    return body;
}

async function getSteamGame(appid: number): Promise<SteamGame | null> {
    const response = await fetch(`${STEAM_URL}?${new URLSearchParams({
        appids: String(appid),
        l: "english",
        filters: "basic,developers,publishers,release_date"
    })}`, {credentials: "omit", signal: AbortSignal.timeout(REQUEST_LIMIT)});
    const data = response.ok ? (await response.json())?.[appid]?.data : null;
    if (typeof data?.name !== "string") {
        throw new Error("no app details");
    }
    return data.type === "game" ? {
        name: data.name,
        companies: [...data.developers ?? [], ...data.publishers ?? []].map(String),
        released: String(data.release_date?.date ?? "")
    } : null;
}

async function search(name: string): Promise<Product | null> {
    const body = await request(`${SEARCH_URL}?${new URLSearchParams({
        action: "CatalogV2",
        locale: "en",
        currency: "eur",
        price_mode: "price_card",
        type: "game",
        operating_systems: "pc",
        per_page: "10",
        search_name: name.replace(/[™®©℠]/g, "")
    })}`, REQUEST_LIMIT);
    let products: unknown;
    try {
        products = JSON.parse(body)?.products;
    } catch {
        // below
    }
    if (!Array.isArray(products)) {
        throw new Refusal("refused", 200); // something else instead of the data
    }
    return findProduct(products, name);
}

/** The site has pages for three currencies */
function getPageUrl(url: string, country: string): {url: string; currency: string} {
    const [locale, currency] = country === "GB" ? ["en-gb/", "GBP"] : country === "US" ? ["en-us/", "USD"] : ["", "EUR"];
    return {url: url.replace("/blog/", `/blog/${locale}`), currency: currency!};
}

interface Lookup {
    result: PriceResult;
    ttl: number;
    last: Pick<LastLookup, "outcome" | "seen">;
}

async function lookUp({appid, country}: PriceQuery, cache: Cache, names: {game: string}): Promise<Lookup> {
    const none = (outcome: LastLookup["outcome"], ttl: number, seen?: number): Lookup => ({
        result: NOT_FOUND, ttl, last: {outcome, ...(seen === undefined ? {} : {seen})}
    });

    let steam = cache.games[appid]?.value;
    if (steam === undefined) {
        try {
            steam = await getSteamGame(appid);
        } catch {
            return none("steam", NO_STEAM_TTL);
        }
        cache.games[appid] = {value: steam, until: Date.now() + GAME_TTL};
    }
    names.game = steam?.name ?? "";
    const product = steam && normalizeName(steam.name) ? await search(steam.name) : null;
    if (!steam || !product) {
        return none("no_game", NO_GAME_TTL);
    }

    const {url, currency} = getPageUrl(product.url, country);
    const page = readGamePage(await request(url, PAGE_LIMIT));
    if (!page) {
        return none("unreadable", PRICE_TTL);
    }
    if (!isSameGame(steam, product, page)) {
        return none("no_game", NO_GAME_TTL);
    }
    if (page.offers.length === 0) {
        return none("no_offers", PRICE_TTL);
    }
    if (page.currency !== currency) {
        return none("unreadable", PRICE_TTL);
    }

    const offer = findBestKey(page, country, product.excluded);
    if (!offer) {
        return none("no_key", PRICE_TTL, page.offers.length);
    }
    return {
        result: {
            status: "ok",
            price: offer.price,
            currency,
            region: country,
            stock: null,
            url,
            ...(offer.coupon ? {coupon: offer.coupon} : {}),
            fetchedAt: Date.now()
        },
        ttl: PRICE_TTL,
        last: {outcome: "price", seen: page.offers.length}
    };
}

async function getPrice(query: PriceQuery): Promise<PriceResult> {
    const {appid, country} = query;
    if (!(await isActive()) || !(await hasAccess())) {
        return {status: "auth_required", reason: "not_set_up"}; // not shown
    }

    const cache = await readCache();
    const key = `${appid}:${country}`;
    const cached = cache.results[key];
    if (cached) {
        return cached.value;
    }

    const names = {game: ""};
    const report = (last: Partial<LastLookup>) => ({[STATUS_KEY]: {...last, time: Date.now(), game: names.game, country}});
    try {
        const {result, ttl, last} = await lookUp(query, cache, names);
        cache.results[key] = {value: result, until: Date.now() + ttl};
        await browser.storage.local.set({[CACHE_KEY]: cache, ...report(last)});
        return result;
    } catch (e) {
        if (!(e instanceof Refusal)) {
            throw e;
        }
        await browser.storage.local.set({
            [PAUSE_KEY]: getPauseEnd(e.retryAfter, Date.now()),
            ...report({outcome: e.outcome, ...(e.status ? {status: e.status} : {})})
        });
        return NOT_FOUND;
    }
}

const provider: PriceProvider = {
    id: "allkeyshop",
    label: "AllKeyShop",
    getPrice
};

export default provider;
