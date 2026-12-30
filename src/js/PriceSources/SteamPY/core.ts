import {CHINA} from "../countries";
import type {PriceQuery, PriceResult} from "../types";
import {getPositiveId, selectSubId} from "./selectPackage";

// SteamPY CD key prices.
//
// Endpoints:
//   GET https://store.steampowered.com/api/appdetails
//       Only used to obtain the Steam package (subId) for the app when the
//       caller did not already provide one. No SteamPY token is sent here.
//   GET https://steampy.com/xboot/common/plugIn/getGame
//       Public, no login. Requires subId, appId and type=subid. Only
//       `result.id` (SteamPY's internal game id) is used. Its `keyPrice` is a
//       region-agnostic reference price and is never used as an offer price.
//   GET https://steampy.com/xboot/steamKeySale/listSale
//       Requires the user's token in the `accessToken` request header.
//       Returns seller offers for the game id. Seller rows have no region
//       field; the response contains `result.content` and
//       `result.totalElements`.
export const STEAMPY_ORIGIN = "https://steampy.com";
export const STEAM_APP_DETAILS_ENDPOINT = "https://store.steampowered.com/api/appdetails";
export const STEAMPY_GAME_ENDPOINT = `${STEAMPY_ORIGIN}/xboot/common/plugIn/getGame`;
export const STEAMPY_SALE_LIST_ENDPOINT = `${STEAMPY_ORIGIN}/xboot/steamKeySale/listSale`;

const SALE_PAGE_SIZE = 20;
const MAX_SALE_PAGES = 10;

export interface SteamPYFetchContext {
    token: string;
    fetchFn?: typeof fetch;
    now?: () => number;
}

type JsonObject = Record<string, unknown>;

// `subId` is not part of PriceQuery yet; accept it when a caller can provide
// it (for example from the Steam store page), otherwise read it from Steam's
// public app details endpoint.
type SteamPyQuery = PriceQuery & {subId?: unknown; subid?: unknown};

function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value.trim());
        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }
    return null;
}

function errorResult(message: string, token: string): PriceResult {
    const safeMessage = token ? message.split(token).join("[redacted]") : message;
    return {status: "error", message: safeMessage};
}

function sanitizeMessage(value: unknown, fallback: string): string {
    return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 200) : fallback;
}

async function requestJson(
    url: string,
    ctx: SteamPYFetchContext,
    accessToken: string | null,
    service: string
): Promise<{payload: JsonObject} | {failure: PriceResult}> {
    const fetchFn = ctx.fetchFn ?? fetch;
    const headers: Record<string, string> = {Accept: "application/json"};
    if (accessToken !== null) {
        headers.accessToken = accessToken;
    }

    let response: Response;
    try {
        response = await fetchFn(url, {
            method: "GET",
            headers,
            redirect: "follow",
        });
    } catch (error) {
        const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        return {failure: errorResult(`${service} request failed: ${message}`, accessToken ?? "")};
    }

    const finalUrl = typeof response.url === "string" ? response.url : "";
    if (accessToken !== null && (finalUrl.includes("/common/needLogin") || response.status === 401)) {
        return {failure: {status: "auth_required"}};
    }
    if (!response.ok) {
        return {failure: errorResult(`${service} HTTP ${response.status}`, accessToken ?? "")};
    }

    let text: string;
    try {
        text = await response.text();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {failure: errorResult(`${service} response could not be read: ${message}`, accessToken ?? "")};
    }

    let payload: unknown;
    try {
        payload = JSON.parse(text) as unknown;
    } catch {
        return {failure: errorResult(`${service} returned invalid JSON`, accessToken ?? "")};
    }
    if (!isObject(payload)) {
        return {failure: errorResult(`${service} returned an unexpected response shape`, accessToken ?? "")};
    }
    return {payload};
}

function getAuthOrFailure(
    payload: JsonObject,
    token: string,
    context: string
): {failure: PriceResult} | null {
    const code = getNumber(payload.code);
    if (code === 401) {
        return {failure: {status: "auth_required"}};
    }
    if (payload.success !== true) {
        const message = sanitizeMessage(payload.message, `${context} failed`);
        if (
            code === 203 ||
            code === 404 ||
            /未录入|没有录入|不存在|找不到|not\s*found|no\s*game/i.test(message)
        ) {
            return {failure: {status: "not_found"}};
        }
        return {failure: errorResult(`SteamPY ${context} failed: ${message}`, token)};
    }
    return null;
}

function getExplicitSubId(query: SteamPyQuery): string | null {
    return getPositiveId(query.subId) ?? getPositiveId(query.subid);
}

async function fetchSteamSubId(
    appid: number,
    ctx: SteamPYFetchContext
): Promise<{subId: string} | {failure: PriceResult}> {
    const params = new URLSearchParams({
        appids: String(appid),
        l: "schinese",
        cc: "cn",
    });
    const response = await requestJson(`${STEAM_APP_DETAILS_ENDPOINT}?${params.toString()}`, ctx, null, "Steam");
    if ("failure" in response) {
        return response;
    }

    const entry = response.payload[String(appid)];
    if (!isObject(entry) || entry.success !== true) {
        return {failure: {status: "error", message: "Steam 商店未返回该游戏的详情"}};
    }
    const data = entry.data;
    if (!isObject(data)) {
        return {failure: {status: "error", message: "Steam 商店详情格式异常"}};
    }

    const subId = selectSubId(data);
    if (subId) {
        return {subId};
    }

    // Valid details without a package of the app itself: unreleased or not
    // sold, so there is nothing to look up.
    return {failure: {status: "not_found"}};
}

async function resolveSteamPyGameId(
    appid: number,
    subId: string,
    token: string,
    ctx: SteamPYFetchContext
): Promise<{gameId: string} | {failure: PriceResult}> {
    const params = new URLSearchParams({
        subId,
        appId: String(appid),
        type: "subid",
    });
    const response = await requestJson(`${STEAMPY_GAME_ENDPOINT}?${params.toString()}`, ctx, null, "SteamPY");
    if ("failure" in response) {
        return response;
    }
    const payload = response.payload;
    const authOrFailure = getAuthOrFailure(payload, token, "game lookup");
    if (authOrFailure) {
        return authOrFailure;
    }

    const result = payload.result;
    if (result === null || result === undefined) {
        return {failure: {status: "not_found"}};
    }
    if (!isObject(result)) {
        return {failure: errorResult("SteamPY game lookup returned an unexpected result", token)};
    }

    const gameId = getPositiveId(result.id);
    if (!gameId) {
        return {failure: errorResult("SteamPY game lookup did not include a game id", token)};
    }
    return {gameId};
}

interface SalePage {
    items: unknown[];
    totalElements: number | null;
}

async function fetchSalePage(
    gameId: string,
    pageNumber: number,
    token: string,
    ctx: SteamPYFetchContext
): Promise<{page: SalePage} | {failure: PriceResult}> {
    const params = new URLSearchParams({
        pageNumber: String(pageNumber),
        pageSize: String(SALE_PAGE_SIZE),
        sort: "keyPrice",
        order: "asc",
        gameId,
    });
    const response = await requestJson(`${STEAMPY_SALE_LIST_ENDPOINT}?${params.toString()}`, ctx, token, "SteamPY");
    if ("failure" in response) {
        return response;
    }
    const payload = response.payload;
    const authOrFailure = getAuthOrFailure(payload, token, "seller list");
    if (authOrFailure) {
        return authOrFailure;
    }

    if (payload.result === null || payload.result === undefined) {
        return {page: {items: [], totalElements: 0}};
    }
    if (!isObject(payload.result)) {
        return {failure: errorResult("SteamPY seller list returned an unexpected result", token)};
    }
    const content = payload.result.content;
    if (content === undefined || content === null) {
        return {page: {items: [], totalElements: 0}};
    }
    if (!Array.isArray(content)) {
        return {failure: errorResult("SteamPY seller list content is not an array", token)};
    }
    const totalElements = getNumber(payload.result.totalElements);
    return {
        page: {
            items: content,
            totalElements: totalElements !== null && totalElements >= 0 ? Math.floor(totalElements) : null,
        },
    };
}

export async function fetchSteamPyPrice(query: PriceQuery, ctx: SteamPYFetchContext): Promise<PriceResult> {
    const token = typeof ctx.token === "string" ? ctx.token.trim() : "";
    if (token === "") {
        return {status: "auth_required"};
    }
    if (!Number.isInteger(query.appid) || query.appid <= 0) {
        return {status: "error", message: "Invalid Steam appid"};
    }

    let subId = getExplicitSubId(query as SteamPyQuery);
    if (!subId) {
        const subResult = await fetchSteamSubId(query.appid, ctx);
        if ("failure" in subResult) {
            return subResult.failure;
        }
        subId = subResult.subId;
    }
    const subid = Number(subId);

    const resolved = await resolveSteamPyGameId(query.appid, subId, token, ctx);
    if ("failure" in resolved) {
        const {failure} = resolved;
        return failure.status === "not_found" ? {...failure, subid} : failure;
    }
    const {gameId} = resolved;
    const url = `${STEAMPY_ORIGIN}/cdkDetail?name=cn&gameId=${encodeURIComponent(gameId)}`;

    let best: {price: number; stock: number} | null = null;
    for (let pageNumber = 1; pageNumber <= MAX_SALE_PAGES; pageNumber++) {
        const pageResult = await fetchSalePage(gameId, pageNumber, token, ctx);
        if ("failure" in pageResult) {
            return pageResult.failure;
        }
        const {items, totalElements} = pageResult.page;

        for (const item of items) {
            if (!isObject(item)) {
                continue;
            }
            const price = getNumber(item.keyPrice);
            if (price === null || price <= 0) {
                continue;
            }
            const stockValue = getNumber(item.stock);
            if (stockValue === null || stockValue <= 0) {
                continue;
            }
            const stock = Math.floor(stockValue);
            if (stock <= 0) {
                continue;
            }
            if (best === null || price < best.price || (price === best.price && stock > best.stock)) {
                best = {price, stock};
            }
        }

        // The server sorts by keyPrice ascending, so a seller found on this
        // page is the lowest-priced in-stock offer.
        if (best !== null) {
            break;
        }
        if (items.length === 0) {
            break;
        }
        if (totalElements !== null) {
            if (pageNumber * SALE_PAGE_SIZE >= totalElements) {
                break;
            }
        } else if (items.length < SALE_PAGE_SIZE) {
            break;
        }
    }

    if (best === null) {
        return {status: "not_found", url, subid};
    }

    // This rests on SteamPY's platform rules: /steamKeySale/listSale is the
    // China-region market itself (ru/us/tl have their own endpoints), and the
    // site's sell page states that non-China CD keys cannot be listed. Seller
    // rows have no region field, so individual keys are not verified one by one.
    return {
        status: "ok",
        price: best.price,
        currency: "CNY",
        region: CHINA,
        stock: best.stock,
        url,
        subid,
        fetchedAt: (ctx.now ?? Date.now)(),
    };
}
