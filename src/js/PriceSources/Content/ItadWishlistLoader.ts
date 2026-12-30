import Prices from "@Content/Modules/Prices/Prices";
import type UserInterface from "@Content/Modules/User/UserInterface";
import type {TPriceOverview} from "@Background/Modules/AugmentedSteam/_types";

export type TItadResult =
    | {status: "ok"; data: TPriceOverview}
    | {status: "not_found"}
    | {status: "error"; message: string};

interface QueueItem {
    appid: number;
    resolve: (result: TItadResult) => void;
}

const CHUNK_SIZE = 40;

/**
 * Batches wishlist ITAD app lookups in chunks of 40, matching what the
 * existing wishlist ITAD price feature does.
 */
export default class ItadWishlistLoader {

    #loader: Prices;
    #cache = new Map<number, TItadResult>();
    #pending = new Map<number, Promise<TItadResult>>();
    #queue: QueueItem[] = [];
    #timer: number | null = null;
    #chain: Promise<void> = Promise.resolve();

    constructor(user: UserInterface) {
        this.#loader = new Prices(user);
    }

    get(appid: number): Promise<TItadResult> {
        const cached = this.#cache.get(appid);
        if (cached) {
            return Promise.resolve(cached);
        }

        const pending = this.#pending.get(appid);
        if (pending) {
            return pending;
        }

        let resolveFn!: (result: TItadResult) => void;
        const promise = new Promise<TItadResult>(resolve => {
            resolveFn = resolve;
        });
        this.#pending.set(appid, promise);
        this.#queue.push({appid, resolve: resolveFn});

        if (this.#timer === null) {
            this.#timer = window.setTimeout(() => this.#flush(), 50);
        }
        return promise;
    }

    #flush(): void {
        this.#timer = null;
        const items = this.#queue.splice(0, CHUNK_SIZE);
        if (items.length === 0) {
            return;
        }
        if (this.#queue.length > 0) {
            this.#timer = window.setTimeout(() => this.#flush(), 50);
        }
        this.#chain = this.#chain
            .then(() => this.#load(items))
            .catch(() => undefined);
    }

    async #load(items: QueueItem[]): Promise<void> {
        try {
            const {prices} = await this.#loader.load({apps: items.map(item => item.appid)});
            const map = new Map<number, TPriceOverview>();
            for (const {type, id, data} of prices) {
                if (type === "app") {
                    map.set(id, data);
                }
            }
            for (const item of items) {
                const data = map.get(item.appid);
                let result: TItadResult;
                if (data && (data.current || data.lowest)) {
                    result = {status: "ok", data};
                    this.#cache.set(item.appid, result);
                } else {
                    result = {status: "not_found"};
                    this.#cache.set(item.appid, result);
                }
                this.#pending.delete(item.appid);
                item.resolve(result);
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            const result: TItadResult = {status: "error", message: message || "请求失败"};
            // Do not cache errors so the next render can retry.
            for (const item of items) {
                this.#pending.delete(item.appid);
                item.resolve(result);
            }
        }
    }
}
