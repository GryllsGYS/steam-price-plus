import Feature from "@Content/Modules/Context/Feature";
import AppId from "@Content/Modules/GameId/AppId";
import SelectorMap from "@Content/SelectorMap";
import Settings from "@Core/Storage/Settings.svelte";
import {mount, unmount} from "svelte";
import AppPrices from "./AppPrices.svelte";
import type {ProviderId} from "../sources";
import type {PriceContext} from "./bootstrap";
import ItadWishlistLoader, {type TItadResult} from "./ItadWishlistLoader";
import {wishlistPrice} from "./steamPage";
import {initStrings} from "./strings";

const CONTAINER_CLASS = "spp-prices";
const ROW = "[data-index]"; // holds the game and the gap below it

// The sources besides IsThereAnyDeal are asked for one game at a time and with pauses, so rows
// that the pointer only passes must not get in the queue
const REQUEST_DELAY = 150;
const REQUEST_DELAYS = {allkeyshop: 500}; // only for games that the user looks at

interface Game {
    appid: number;
    title: string;
}

interface OpenRow extends Game {
    row: HTMLElement;
    container: HTMLElement;
    component: ReturnType<typeof mount>;
}

function getGame(row: HTMLElement): Game | null {
    const link = row.querySelector<HTMLAnchorElement>(SelectorMap.wishlist.titleNode);
    const appid = link ? AppId.fromUrl(link.href) : null;
    return link && appid ? {appid, title: link.textContent?.trim() ?? ""} : null;
}

/**
 * Prices below the wishlist row under the pointer, inserted the way Augmented Steam
 * does it in FWishlistITADPrices.ts: the rows below move down by the height of the box.
 */
export default class FWishlistPriceSources extends Feature<PriceContext> {

    #loader: ItadWishlistLoader | null = null;
    #sources: ProviderId[] = [];
    #open: OpenRow | null = null;

    override async isEnabled(): Promise<boolean> {
        return true;
    }

    override async apply(): Promise<void> {
        await initStrings(this.context);
        this.#sources = await this.context.sources;
        if (Settings.showlowestprice_onwishlist) {
            this.#loader = new ItadWishlistLoader(this.context.user);
        }

        // On the root element, so that it doesn't matter which parts of the page are replaced
        const root = document.documentElement;
        root.addEventListener("mouseover", e => {
            this.#hover((e.target as Element).closest<HTMLElement>(ROW));
        });
        root.addEventListener("mouseleave", () => this.#hover(null));

        // React and Aika's wishlist helpers can replace the open row or what's in it
        let queued = false;
        const observer = new MutationObserver(() => {
            if (queued || !this.#open) {
                return;
            }
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                this.#restore();
            });
        });
        observer.observe(root, {childList: true, subtree: true});
    }

    #hover(row: HTMLElement | null): void {
        const game = row && getGame(row);
        if (!game) {
            this.#close();
            return;
        }
        if (this.#open?.row !== row || this.#open.appid !== game.appid) {
            this.#close();
            this.#show(row, game);
        }
    }

    #restore(): void {
        if (!this.#open) {
            return;
        }
        const {row, appid, container} = this.#open;
        if (!row.isConnected) {
            this.#hover(document.querySelector<HTMLElement>(`${ROW}:hover`));
        } else if (getGame(row)?.appid !== appid) {
            this.#hover(row);
        } else if (container.parentElement !== row) {
            row.append(container);
        }
    }

    #show(row: HTMLElement, {appid, title}: Game): void {
        const container = document.createElement("div");
        container.className = CONTAINER_CLASS;
        container.dataset.appid = String(appid);
        container.style.display = "none";

        // The box goes into the gap below the game, and the gap below the box
        const game = row.querySelector(SelectorMap.wishlist.game);
        const margin = game ? window.getComputedStyle(game).marginBottom : "";
        if (margin) {
            container.style.marginTop = `-${margin}`;
            container.style.marginBottom = margin;
        }
        row.append(container);

        const component = mount(AppPrices, {
            target: container,
            props: {
                appid,
                title,
                sources: this.#sources,
                itad: this.#loader && this.#loadItad(appid, this.#loader),
                steam: wishlistPrice(row),
                rates: this.context.itadReady,
                delay: REQUEST_DELAY,
                delays: REQUEST_DELAYS,
                waitForPrice: true,
                onShown: (shown: boolean) => {
                    container.style.display = shown ? "" : "none";
                }
            }
        });
        this.#open = {row, appid, title, container, component};
    }

    #close(): void {
        if (this.#open) {
            unmount(this.#open.component);
            this.#open.container.remove();
            this.#open = null;
        }
    }

    /** Also requests the other rows on the page, so that they are there when the pointer gets to them */
    async #loadItad(appid: number, loader: ItadWishlistLoader): Promise<TItadResult> {
        await this.context.itadReady;
        const result = loader.get(appid);
        for (const row of document.querySelectorAll<HTMLElement>(ROW)) {
            const game = getGame(row);
            if (game) {
                loader.get(game.appid);
            }
        }
        return result;
    }
}
