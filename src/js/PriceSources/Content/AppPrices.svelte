<script lang="ts" module>
    import type {Offers} from "./rules";

    // Shown again right away when the same game is opened again, while it is looked up anew
    const known = new Map<number, Offers>();
</script>

<script lang="ts">
    import {onMount, untrack} from "svelte";
    import type {ProviderId} from "../sources";
    import type {PriceResult} from "../types";
    import type {TItadResult} from "./ItadWishlistLoader";
    import {fetchPrice} from "./fetchPrice";
    import PriceBox from "./PriceBox.svelte";
    import {getLowest, isShown, type SteamPrice} from "./rules";

    interface Props {
        appid: number;
        title: string;
        sources: ProviderId[]; // to ask besides IsThereAnyDeal
        itad: Promise<TItadResult> | null; // null when turned off in options
        steam: SteamPrice;
        standardSubid?: number | null; // see getLowest()
        rates?: Promise<unknown>; // settled when the currency rates are loaded
        delay?: number; // ms to wait before the sources other than IsThereAnyDeal are asked
        delays?: Partial<Record<ProviderId, number>>; // for single sources
        waitForPrice?: boolean; // show nothing until there is something other than "loading"
        onShown: (shown: boolean) => void;
    }

    let {appid, title, sources, itad, steam, standardSubid, rates, delay = 0, delays = {}, waitForPrice = false, onShown}: Props = $props();

    let itadResult: TItadResult | null | undefined = $state.raw(untrack(() => itad) ? undefined : null);
    let offers: Offers = $state.raw({
        ...Object.fromEntries(untrack(() => sources).map(id => [id, undefined])),
        ...known.get(untrack(() => appid))
    });

    let hasRates: boolean = $state(false);

    let results = $derived([itadResult, ...Object.values(offers)].filter(result => isShown(result)));
    let shown = $derived(waitForPrice ? results.some(result => result) : results.length > 0);
    let lowest = $derived(getLowest({itad: itadResult, offers, steam, standardSubid}));

    $effect(() => onShown(shown));

    onMount(() => {
        let cancelled = false;

        itad?.then(
            result => result,
            (e: unknown): TItadResult => ({status: "error", message: e instanceof Error ? e.message : String(e)})
        ).then(result => {
            if (!cancelled) itadResult = result;
        });

        rates?.then(() => {
            if (!cancelled) hasRates = true;
        }, () => {});

        const load = (id: ProviderId) => fetchPrice(id, {appid, title}).then((result: PriceResult) => {
            if (!cancelled) {
                offers = {...offers, [id]: result};
                known.set(appid, offers);
            }
        });
        const timers = sources.map(id => setTimeout(() => load(id), delays[id] ?? delay));

        return () => {
            cancelled = true;
            timers.forEach(timer => clearTimeout(timer));
        };
    });
</script>

{#if shown}
    <PriceBox itad={itadResult} {offers} {lowest} {hasRates} />
{/if}
