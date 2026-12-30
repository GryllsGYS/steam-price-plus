import type {TBundle, TPriceOverview} from "@Background/Modules/AugmentedSteam/_types";
import StorePageUtils from "@Content/Features/Store/storeUtils";
import Feature from "@Content/Modules/Context/Feature";
import BundleOverview from "@Content/Modules/Prices/BundleOverview.svelte";
import Prices from "@Content/Modules/Prices/Prices";
import Settings from "@Core/Storage/Settings.svelte";
import {mount} from "svelte";
import AppPrices from "./AppPrices.svelte";
import type {ProviderId} from "../sources";
import type {PriceContext} from "./bootstrap";
import type {TItadResult} from "./ItadWishlistLoader";
import PriceBox from "./PriceBox.svelte";
import {findPurchaseBox, findStandardSubid, storePrice} from "./steamPage";
import {initStrings} from "./strings";

const CONTAINER_CLASS = "spp-prices";

interface ItadPrices {
    boxes: Map<string, TPriceOverview>; // by "sub/1" or "bundle/1"
    bundles: TBundle[];
}

/** Where the prices go if the page has no purchase box for the standard edition */
function findFallbackAnchor(): HTMLElement | null {
    for (const selector of [
        "#game_area_purchase .game_area_purchase_game_wrapper",
        "#game_area_purchase .game_area_purchase_game",
        ".game_area_purchase_game_wrapper",
        ".game_area_purchase_game"
    ]) {
        const node = document.querySelector<HTMLElement>(selector);
        if (node) {
            return node;
        }
    }
    return null;
}

/**
 * Price boxes on store pages: IsThereAnyDeal prices above every purchase box, and
 * on app pages the other sources next to those of the standard edition.
 */
export default class FStorePrices extends Feature<PriceContext> {

    // How to put each container back where it belongs
    readonly #placements = new Map<HTMLElement, () => void>();

    override async isEnabled(): Promise<boolean> {
        return true;
    }

    override async apply(): Promise<void> {
        await initStrings(this.context);

        const itad = Settings.showlowestprice ? this.#loadItad() : null;
        const appid = this.context.appid;
        const mainKey = appid ? this.#mountApp(appid, itad, await this.context.sources) : null;
        this.#keepPlaced();

        if (!itad) {
            return;
        }
        const {boxes, bundles} = await itad;
        for (const [key, data] of boxes) {
            const [type, id] = key.split("/") as ["sub" | "bundle", string];
            const find = () => findPurchaseBox(type, Number(id));
            if (key !== mainKey && find()) {
                mount(PriceBox, {
                    target: this.#addContainer(find),
                    props: {itad: {status: "ok", data}}
                });
            }
        }

        const anchor = document.querySelector("#game_area_purchase")?.nextElementSibling;
        if (anchor) {
            mount(BundleOverview, {target: anchor.parentElement!, anchor, props: {data: bundles}});
        }
    }

    async #loadItad(): Promise<ItadPrices> {
        const subs = StorePageUtils.getAllSubids().map(Number);
        const bundles = [...document.querySelectorAll<HTMLElement>("[data-ds-bundleid]")]
            .map(node => Number(node.dataset.dsBundleid));
        if (subs.length === 0 && bundles.length === 0) {
            return {boxes: new Map(), bundles: []};
        }

        await this.context.itadReady;
        const response = await (new Prices(this.context.user)).load({subs, bundles});
        return {
            boxes: new Map(response.prices.map(({type, id, data}) => [`${type}/${id}`, data])),
            bundles: response.bundles
        };
    }

    /** @return the purchase box whose IsThereAnyDeal prices are shown here, if any */
    #mountApp(appid: number, itad: Promise<ItadPrices> | null, sources: ProviderId[]): string | null {
        const title = (
            this.context.appName
            || document.querySelector("#appHubAppName")?.textContent
            || document.title
        ).trim();
        const standardSubid = findStandardSubid(title);

        const find = () => (standardSubid === null ? null : findPurchaseBox("sub", standardSubid))
            ?? findFallbackAnchor();
        const box = find();
        const subid = box?.querySelector<HTMLInputElement>("input[name=subid]")?.value;
        const bundleid = box?.dataset.dsBundleid
            ?? box?.querySelector<HTMLElement>("[data-ds-bundleid]")?.dataset.dsBundleid;
        const key = subid ? `sub/${subid}` : bundleid ? `bundle/${bundleid}` : null;

        const container = this.#addContainer(find, true);
        container.dataset.appid = String(appid);
        mount(AppPrices, {
            target: container,
            props: {
                appid,
                title,
                sources,
                itad: itad && itad.then(({boxes}): TItadResult => {
                    const data = key ? boxes.get(key) : undefined;
                    return data ? {status: "ok", data} : {status: "not_found"};
                }),
                steam: storePrice(standardSubid),
                rates: this.context.itadReady,
                standardSubid,
                onShown: (shown: boolean) => {
                    container.style.display = shown ? "" : "none";
                }
            }
        });
        return key;
    }

    #addContainer(find: () => HTMLElement | null, isApp: boolean = false): HTMLElement {
        const container = document.createElement("div");
        container.className = CONTAINER_CLASS;

        const place = () => {
            const anchor = find();
            if (anchor) {
                if (container.nextElementSibling !== anchor) {
                    anchor.before(container);
                }
                return;
            }
            const area = isApp ? document.querySelector("#game_area_purchase") : null;
            if (area && area.firstElementChild !== container) {
                area.prepend(container);
            }
        };
        this.#placements.set(container, place);
        place();
        return container;
    }

    /**
     * Aika's store page and Steam's React can rebuild or move page sections after
     * the prices are in place. The same components are put back then.
     */
    #keepPlaced(): void {
        let queued = false;
        const observer = new MutationObserver(() => {
            if (queued) {
                return;
            }
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                for (const place of this.#placements.values()) {
                    place();
                }
            });
        });
        observer.observe(document.documentElement, {childList: true, subtree: true});
    }
}
