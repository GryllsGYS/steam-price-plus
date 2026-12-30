import browser from "webextension-polyfill";
import {EAction} from "@Background/EAction";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import {Unrecognized} from "@Background/Unrecognized";
import RequestQueue from "./RequestQueue";
import steampy from "./SteamPY";
import cdkeynogap from "./CdkeyNoGap";
import ggdeals from "./GGdeals";
import allkeyshop, {LOOKUP_LIMIT} from "./AllKeyShop";
import {CHINA, normalizeCountry} from "./countries";
import {sourcesFor, type ProviderId} from "./sources";
import {
    GGDEALS_STORAGE_KEY,
    STEAMPY_TOKEN_KEY,
    type PriceProvider,
    type PriceQuery,
    type PriceResult
} from "./types";

const OK_TTL = 30 * 60 * 1000;
const NOT_FOUND_TTL = 10 * 60 * 1000;
const REQUEST_TIMEOUT = 15 * 1000;
const REQUEST_TIMEOUTS: Partial<Record<ProviderId, number>> = {allkeyshop: LOOKUP_LIMIT};
// Minimum spacing between outgoing requests for each provider.
const THROTTLE_MS: Record<ProviderId, number> = {
    steampy: 500,
    cdkeynogap: 300,
    ggdeals: 700, // 100 per minute are allowed
    allkeyshop: 0
};

const providers: Record<ProviderId, PriceProvider> = {
    steampy,
    cdkeynogap,
    ggdeals,
    allkeyshop
};

// Providers that keep their results themselves
const HAS_OWN_CACHE: ProviderId[] = ["allkeyshop"];

// Where the user's token or key for a provider is in browser.storage.local
const SECRETS: Partial<Record<ProviderId, string>> = {
    steampy: STEAMPY_TOKEN_KEY,
    ggdeals: GGDEALS_STORAGE_KEY
};

interface CacheEntry {
    result: PriceResult;
    expires: number;
}

export default class PriceSourcesApi implements MessageHandlerInterface {

    #cache = new Map<string, CacheEntry>();
    #pending = new Map<string, Promise<PriceResult>>();
    #queues: Record<ProviderId, RequestQueue> = {
        steampy: new RequestQueue(THROTTLE_MS.steampy),
        cdkeynogap: new RequestQueue(THROTTLE_MS.cdkeynogap),
        ggdeals: new RequestQueue(THROTTLE_MS.ggdeals),
        allkeyshop: new RequestQueue(THROTTLE_MS.allkeyshop)
    };
    // Bumped whenever a token changes so stale entries/requests are ignored.
    #tokenRevision: Partial<Record<ProviderId, number>> = {};

    constructor() {
        browser.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== "local") {
                return;
            }
            for (const [id, key] of Object.entries(SECRETS) as [ProviderId, string][]) {
                if (key in changes) {
                    this.#invalidateProvider(id);
                }
            }
        });
    }

    #invalidateProvider(id: ProviderId): void {
        this.#tokenRevision[id] = (this.#tokenRevision[id] ?? 0) + 1;
        const prefix = `${id}:`;
        for (const key of [...this.#cache.keys()]) {
            if (key.startsWith(prefix)) {
                this.#cache.delete(key);
            }
        }
        for (const key of [...this.#pending.keys()]) {
            if (key.startsWith(prefix)) {
                this.#pending.delete(key);
            }
        }
    }

    async #getToken(id: ProviderId): Promise<string> {
        const key = SECRETS[id];
        if (!key) {
            return "";
        }
        try {
            const data = await browser.storage.local.get(key);
            const value = data?.[key];
            return typeof value === "string" ? value : "";
        } catch {
            return "";
        }
    }

    #sanitizeMessage(message: string, token: string): string {
        let result = message;
        for (const secret of [token, encodeURIComponent(token)]) {
            if (secret.length > 0) {
                result = result.split(secret).join("***");
            }
        }
        return result.slice(0, 300);
    }

    #withTimeout<T>(promise: Promise<T>, timeout: number): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("请求超时")), timeout);
            promise.then(
                value => {
                    clearTimeout(timer);
                    resolve(value);
                },
                err => {
                    clearTimeout(timer);
                    reject(err);
                }
            );
        });
    }

    #normalize(raw: unknown, token: string, country: string): PriceResult {
        if (!raw || typeof raw !== "object") {
            return {status: "error", message: "无效的返回数据"};
        }
        const r = raw as Record<string, unknown>;
        const subid = typeof r.subid === "number" && Number.isInteger(r.subid) && r.subid > 0
            ? {subid: r.subid}
            : {};
        switch (r.status) {
            case "ok": {
                const price = r.price;
                if (typeof price !== "number" || !Number.isFinite(price)) {
                    return {status: "error", message: "无效的价格"};
                }
                const currency = r.currency;
                if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)
                    || (country === CHINA && currency !== "CNY")) {
                    return {status: "error", message: "无效的货币"};
                }
                if (r.region !== country) {
                    return {status: "not_found", ...subid};
                }
                const stock = typeof r.stock === "number" && Number.isFinite(r.stock) ? r.stock : null;
                const url = typeof r.url === "string" && /^https?:\/\//i.test(r.url) ? r.url : "";
                const fetchedAt = typeof r.fetchedAt === "number" && Number.isFinite(r.fetchedAt)
                    ? r.fetchedAt
                    : Date.now();
                const coupon = typeof r.coupon === "string" && /^\S{1,40}$/.test(r.coupon) ? {coupon: r.coupon} : {};
                return {
                    status: "ok",
                    price,
                    currency,
                    region: country,
                    stock,
                    url,
                    ...subid,
                    ...coupon,
                    fetchedAt
                };
            }
            case "not_found": {
                const url = typeof r.url === "string" && /^https?:\/\//i.test(r.url) ? r.url : undefined;
                return {status: "not_found", ...(url ? {url} : {}), ...subid};
            }
            case "auth_required":
                return r.reason === "not_set_up" || r.reason === "invalid_key" || r.reason === "unconfirmed_email"
                    ? {status: "auth_required", reason: r.reason}
                    : {status: "auth_required"};
            case "error":
            default: {
                const message = typeof r.message === "string" && r.message.length > 0
                    ? r.message
                    : "未知错误";
                return {status: "error", message: this.#sanitizeMessage(message, token)};
            }
        }
    }

    async #getPrice(id: ProviderId, query: PriceQuery): Promise<PriceResult> {
        const provider = providers[id];
        if (!provider) {
            return {status: "error", message: "未知的价格来源"};
        }
        if (!Number.isFinite(query.appid) || query.appid <= 0) {
            return {status: "error", message: "无效的 AppID"};
        }

        const country = normalizeCountry(query.country);
        if (!country || !sourcesFor(country).includes(id)) {
            return {status: "not_found"};
        }

        // The package is derived from the appid, so the appid is enough for the game
        const key = `${id}:${country}:${query.appid}`;

        const cached = this.#cache.get(key);
        if (cached) {
            if (cached.expires > Date.now()) {
                return cached.result;
            }
            this.#cache.delete(key);
        }

        const inflight = this.#pending.get(key);
        if (inflight) {
            return inflight;
        }

        let revision = this.#tokenRevision[id];
        const runOnce = async (): Promise<PriceResult> => {
            const token = await this.#getToken(id);
            try {
                const raw = await this.#queues[id].run(() =>
                    this.#withTimeout(
                        provider.getPrice({appid: query.appid, title: query.title ?? "", country}),
                        REQUEST_TIMEOUTS[id] ?? REQUEST_TIMEOUT
                    )
                );
                return this.#normalize(raw, token, country);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                return {status: "error", message: this.#sanitizeMessage(message || "请求失败", token)};
            }
        };
        const promise = (async (): Promise<PriceResult> => {
            let result = await runOnce();

            // A token change while the request was in flight invalidates this result.
            if (revision !== this.#tokenRevision[id]) {
                revision = this.#tokenRevision[id];
                result = await runOnce();
                if (revision !== this.#tokenRevision[id]) {
                    return result;
                }
            }

            if (HAS_OWN_CACHE.includes(id)) {
                return result;
            }
            const now = Date.now();
            if (result.status === "ok") {
                this.#cache.set(key, {result, expires: now + OK_TTL});
            } else if (result.status === "not_found") {
                this.#cache.set(key, {result, expires: now + NOT_FOUND_TTL});
            }
            // auth_required and error are never cached so the UI recovers as soon as possible.
            return result;
        })();

        this.#pending.set(key, promise);
        try {
            return await promise;
        } finally {
            if (this.#pending.get(key) === promise) {
                this.#pending.delete(key);
            }
        }
    }

    handle(message: any): typeof Unrecognized | Promise<any> {
        switch (message.action) {
            case EAction.PriceSources_Get: {
                const {provider, appid, title, country} = message.params ?? {};
                return this.#getPrice(provider as ProviderId, {
                    appid: Number(appid),
                    title: typeof title === "string" ? title : "",
                    country
                });
            }
        }

        return Unrecognized;
    }
}
