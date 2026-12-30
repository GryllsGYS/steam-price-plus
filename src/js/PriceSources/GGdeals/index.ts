import browser from "webextension-polyfill";
import {GGDEALS_STORAGE_KEY, type PriceProvider, type PriceQuery, type PriceResult} from "../types";
import {hasAccess} from "./access";

// Prices API of GG.deals: https://gg.deals/api/prices/
//   GET /v1/prices/by-steam-app-id/?ids=<appid>&key=<key>&region=<region>
//   {"success": true, "data": {"<appid>": null | {"title", "url", "prices": {
//       "currentRetail", "currentKeyshops", "historicalRetail", "historicalKeyshops",  // "12.99" or null
//       "currency"}}}}
//   {"success": false, "data": {"message", ...}}, with status 400 for a wrong key
//   and for an account whose email address is not confirmed
//
// - Every user needs a key of their own. Up to 100 games per minute and 1000 per
//   hour; "x-ratelimit-reset" of the answer is the time at which that starts anew.
// - Prices have to be shown with a link to GG.deals, and only with the one that is
//   in the answer, not with one to a shop.
// - The key can only be sent in the address. So the address must not get into
//   messages, logs or the browser's cache.
//
// Which keys work in a region is up to GG.deals, that is not checked. Prices of
// official shops are left to IsThereAnyDeal.

const API_URL = "https://api.gg.deals/v1/prices/by-steam-app-id/";

const PAUSE_KEY = "ggdealsPausedUntil"; // in the storage, as the background is often restarted
const DEFAULT_PAUSE = 10 * 60 * 1000;
const MAX_PAUSE = 24 * 60 * 60 * 1000; // against a wrong header

const error = (message: string): PriceResult => ({status: "error", message});

/** When requests can be made again after a 429, by the headers of that answer */
export function getPauseEnd(headers: Headers, now: number): number {
    const retryAfter = headers.get("retry-after") ?? "";
    const reset = headers.get("x-ratelimit-reset") ?? "";
    const end = /^\d+$/.test(retryAfter)
        ? now + Number(retryAfter) * 1000
        : /^\d+$/.test(reset) ? Number(reset) * 1000 : NaN; // Unix time
    return end > now ? Math.min(end, now + MAX_PAUSE) : now + DEFAULT_PAUSE;
}

/** The address if it is a page of GG.deals, null otherwise */
export function getGgDealsUrl(value: unknown): string | null {
    try {
        const url = new URL(String(value));
        const isGgDeals = url.hostname === "gg.deals" || url.hostname.endsWith(".gg.deals");
        return isGgDeals && url.protocol === "https:" && !url.username && !url.password && !url.port
            ? url.href
            : null;
    } catch {
        return null;
    }
}

/** undefined if it is not a price */
function parsePrice(value: unknown): number | null | undefined {
    if (value === null || value === undefined || value === "") {
        return null;
    }
    return /^\d+(\.\d+)?$/.test(String(value)) ? Number(value) : undefined;
}

export function parseAnswer(body: any, {appid, country}: PriceQuery): PriceResult {
    if (body?.success !== true || !body.data || typeof body.data !== "object") {
        return error("无法识别 GG.deals 的返回数据");
    }
    const game = body.data[appid];
    if (!game) {
        return {status: "not_found"};
    }

    const price = parsePrice(game.prices?.currentKeyshops);
    if (price === undefined) {
        return error("GG.deals 返回了无效的价格");
    }
    if (!price) { // no keys. 0 can't be the price of a key either
        return {status: "not_found"};
    }
    const url = getGgDealsUrl(game.url);
    if (!url) {
        return error("GG.deals 返回了无效的链接");
    }
    return {
        status: "ok",
        price,
        currency: game.prices.currency,
        region: country,
        stock: null,
        url,
        fetchedAt: Date.now()
    };
}

function parseRefusal(status: number, body: any): PriceResult {
    if (body?.success === false && [400, 401, 403].includes(status)) {
        const message = String(body.data?.message ?? "");
        if (/e-?mail/i.test(message)) {
            return {status: "auth_required", reason: "unconfirmed_email"};
        }
        if (!message || /key|token|auth/i.test(message)) {
            return {status: "auth_required", reason: "invalid_key"};
        }
    }
    return error(`GG.deals 返回 HTTP ${status}`);
}

async function getPrice(query: PriceQuery): Promise<PriceResult> {
    const stored = await browser.storage.local.get([GGDEALS_STORAGE_KEY, PAUSE_KEY]);
    const key = stored[GGDEALS_STORAGE_KEY];
    if (typeof key !== "string" || !key || !(await hasAccess())) {
        return {status: "auth_required", reason: "not_set_up"};
    }
    if (Number(stored[PAUSE_KEY]) > Date.now()) {
        return error("GG.deals 请求次数已达上限，请稍后再试");
    }

    let response: Response;
    let body: unknown;
    try {
        response = await fetch(`${API_URL}?${new URLSearchParams({
            ids: String(query.appid),
            key,
            region: query.country.toLowerCase()
        })}`, {
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer"
        });
        body = await response.json().catch(() => null);
    } catch {
        return error("无法连接 GG.deals"); // the reason can have the address in it
    }

    if (response.status === 429) {
        await browser.storage.local.set({[PAUSE_KEY]: getPauseEnd(response.headers, Date.now())});
        return error("GG.deals 请求次数已达上限，请稍后再试");
    }
    return response.ok ? parseAnswer(body, query) : parseRefusal(response.status, body);
}

const provider: PriceProvider = {
    id: "ggdeals",
    label: "GG.deals",
    getPrice
};

export default provider;
