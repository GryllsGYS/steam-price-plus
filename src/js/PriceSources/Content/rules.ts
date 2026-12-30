import type {TPriceOverview} from "@Background/Modules/AugmentedSteam/_types";
import type {ProviderId} from "../sources";
import type {PriceResult} from "../types";
import type {TItadResult} from "./ItadWishlistLoader";

/** Of the sources that are asked for the account's country, `undefined` while one is loading */
export type Offers = Partial<Record<ProviderId, PriceResult | undefined>>;

/** Steam's current price in cents, or null if it is not known in that currency */
export type SteamPrice = (currency: string) => number | null;

export function toCents(amount: number): number {
    return Math.round(amount * 100);
}

/**
 * A source that has no offer for a game, or that the user has not set up, is left
 * out of the page entirely. Loading, offers and errors are shown.
 */
export function isShown(result: {status: string; reason?: string} | null | undefined): boolean {
    return result !== null && result?.status !== "not_found" && result?.reason !== "not_set_up";
}

/** The current price is the historical low, or beats the recorded one, so one line says it all */
export function isHistoricalLow({current, lowest}: TPriceOverview): boolean {
    return current !== null
        && lowest !== null
        && current.price.currency === lowest.price.currency
        && toCents(current.price.amount) <= toCents(lowest.price.amount);
}

interface LowestParams {
    itad: TItadResult | null | undefined; // null when turned off in options
    offers: Offers;
    steam: SteamPrice;
    /**
     * Steam package of the standard edition on this page. null if the page doesn't
     * say, undefined if the page has no packages to compare with (wishlist).
     */
    standardSubid: number | null | undefined;
}

/**
 * The key offers that are marked as the lowest price. They have to be cheaper than
 * both Steam and the best current price on IsThereAnyDeal, so nothing is marked
 * unless all of these are known, and in the same currency.
 */
export function getLowest({itad, offers, steam, standardSubid}: LowestParams): ProviderId[] {
    const entries = Object.entries(offers) as [ProviderId, PriceResult | undefined][];
    if (itad?.status !== "ok" || !itad.data.current || entries.some(([, result]) => result === undefined)) {
        return [];
    }

    const priced = entries.flatMap(([id, result]) =>
        result?.status === "ok" && Number.isFinite(result.price) ? [{id, result}] : []);
    const currency: string | undefined = priced[0]?.result.currency;
    if (!currency
        || priced.some(({result}) => result.currency !== currency)
        || itad.data.current.price.currency !== currency) {
        return [];
    }

    const steamPrice = steam(currency);
    if (steamPrice === null) {
        return [];
    }

    const best = Math.min(...priced.map(({result}) => toCents(result.price)));
    if (best >= steamPrice || best >= toCents(itad.data.current.price.amount)) {
        return [];
    }
    return priced
        .filter(({id, result}) => toCents(result.price) === best
            // SteamPY goes by package, which can be another edition than the one on the page
            && (id !== "steampy" || standardSubid === undefined
                || (standardSubid !== null && result.subid === standardSubid)))
        .map(({id}) => id);
}
