<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import PriceWithAlt from "@Content/Modules/Prices/PriceWithAlt.svelte";
    import external from "@Content/externalLink";
    import HTML from "@Core/Html/Html";
    import {L} from "@Core/Localization/Localization";
    import {
        __pricing_bundleCount,
        __pricing_bundled,
        __pricing_store,
        __pricing_withVoucher
    } from "@Strings/_strings";
    import type {TItadResult} from "./ItadWishlistLoader";
    import {optionsUrl, safeHttpUrl} from "./fetchPrice";
    import {SOURCES, type ProviderId} from "../sources";
    import {isHistoricalLow, isShown, type Offers} from "./rules";
    import {hasFixedLabels, text} from "./strings";

    interface Props {
        itad: TItadResult | null | undefined; // undefined while loading, null when turned off
        offers?: Offers; // none on pages that only have IsThereAnyDeal prices
        lowest?: ProviderId[];
        hasRates?: boolean; // currency rates are loaded, needed to convert prices of sources
    }

    let {itad, offers, lowest = [], hasRates = false}: Props = $props();

    let showItad = $derived(isShown(itad));
    let shownSources = $derived(offers ? SOURCES.filter(({id}) => id in offers && isShown(offers[id])) : []);

    // Prices are longer then. Prices from IsThereAnyDeal only come after the rates.
    let converted = $derived((hasRates || itad?.status === "ok") && CurrencyManager.hasCustomCurrency);

    // Not PriceWithAlt, which needs the currency rates
    function formatPrice(price: number, currency: string): string {
        try {
            return (new Price(price, currency)).toString();
        } catch {
            return `${price.toFixed(2)} ${currency}`; // a currency that Steam doesn't have
        }
    }

    /**
     * The price in the currency chosen in the options or else in that of the account,
     * shown in brackets like those of IsThereAnyDeal. Empty until the rates are loaded.
     * @param convert The source has prices in other currencies than the account's
     */
    function formatConverted(price: number, currency: string, convert: boolean = false): string {
        if (!hasRates || !(convert || CurrencyManager.hasCustomCurrency)) {
            return "";
        }
        const {customCurrency} = CurrencyManager;
        try {
            return currency === customCurrency
                ? ""
                : (new Price(price, currency)).inCurrency(customCurrency).toString();
        } catch {
            return ""; // no rate
        }
    }

    function errorText(message: string): string {
        return `${text("error")}${text("colon")}${text("colon") === ":" ? " " : ""}${message}`;
    }
</script>


{#snippet state(message: string, isError: boolean = false)}
    <span class="state" class:error={isError} title={message}>{message}</span>
{/snippet}

{#if showItad || shownSources.length > 0}
    <div class="frame">
        <div class="box" class:itad={showItad} class:fixed={hasFixedLabels()} class:converted>
            {#if showItad}
                <div class="group shops" class:alone={shownSources.length === 0}>
                    {#if !itad}
                        <span class="label">{text("current")}</span>
                        {@render state(text("loading"))}
                    {:else if itad.status === "error"}
                        <span class="label">{text("current")}</span>
                        {@render state(errorText(itad.message), true)}
                    {:else if itad.status === "ok"}
                        {@const {current, lowest: low, urls, bundled} = itad.data}
                        {@const same = isHistoricalLow(itad.data)}
                        {#if current}
                            {@const drms = current.drm.filter(d => d.id !== 61).map(d => d.name)} <!-- 61 = Steam -->
                            <a class="label" href={urls.info} {@attach external}>{text(same && current.cut > 0 ? "newLow" : "current")}</a>
                            <span class="price"><PriceWithAlt price={current.price} /></span>
                            {#if current.cut > 0}
                                <span class="cut">-{current.cut}%</span>
                            {/if}
                            <a class="note" class:wrap={current.voucher} href={safeHttpUrl(current.url) ?? urls.info} {@attach external}>
                                {#if current.voucher}
                                    <span class="voucher">{L(__pricing_withVoucher, {"voucher": current.voucher})}</span>
                                {/if}
                                <span class="shop" title={[current.shop.name, ...drms].join(", ")}>
                                    {@html L(__pricing_store, {"store": HTML.escape(current.shop.name)})}
                                    {#if drms.length > 0}
                                        <span class="drm">({drms.join(", ")})</span>
                                    {/if}
                                </span>
                            </a>
                        {/if}
                        {#if low && !same}
                            <a class="label" href={urls.history} {@attach external}>{text("historical")}</a>
                            <span class="price"><PriceWithAlt price={low.price} /></span>
                            {#if low.cut > 0}
                                <span class="cut">-{low.cut}%</span>
                            {/if}
                            <span class="note">
                                <span class="shop" title={low.shop.name}>{@html L(__pricing_store, {"store": HTML.escape(low.shop.name)})}</span>
                                <span class="date">{new Date(low.timestamp).toLocaleDateString()}</span>
                            </span>
                        {/if}
                        {#if bundled}
                            <a class="label bundled" href={urls.info} {@attach external}>{L(__pricing_bundled)}</a>
                            <span class="price bundled count">{L(__pricing_bundleCount, {"count": bundled})}</span>
                        {/if}
                    {/if}
                </div>
            {/if}

            {#if offers && shownSources.length > 0}
                <div class="group keys">
                    {#each shownSources as {id, label: name, convert} (id)}
                        {@const result = offers[id]}
                        {@const isLowest = lowest.includes(id)}
                        {#if result?.status === "ok" && Number.isFinite(result.price)}
                            {@const url = safeHttpUrl(result.url)}
                            {@const alt = formatConverted(result.price, result.currency, convert)}
                            <!-- Without a href these are plain text -->
                            <a class="label" data-provider={id} href={url} target="_blank" rel="noopener noreferrer">{name}{text("colon")}</a>
                            <a class="price" class:lowest={isLowest} href={url} target="_blank" rel="noopener noreferrer">
                                {formatPrice(result.price, result.currency)}
                                {#if alt}
                                    <span class="alt">({alt})</span>
                                {/if}
                            </a>
                            <span class="note">
                                {#if isLowest}
                                    <span class="lowest">{text("lowest")}</span>
                                {/if}
                                {#if result.stock !== null}
                                    <span class="stock">{text("stock").replace("__count__", String(result.stock))}</span>
                                {/if}
                                {#if result.coupon}
                                    <span class="coupon">{text("coupon").replace("__code__", () => result.coupon ?? "")}</span>
                                {/if}
                            </span>
                        {:else}
                            <span class="label" data-provider={id}>{name}{text("colon")}</span>
                            {#if result === undefined}
                                {@render state(text("loading"))}
                            {:else if result.status === "auth_required"}
                                <span class="state auth">
                                    {text(result.reason === "invalid_key" ? "invalidKey"
                                        : result.reason === "unconfirmed_email" ? "confirmEmail" : "signIn")}
                                    <a href={optionsUrl()} target="_blank" rel="noopener noreferrer">{text("openOptions")}</a>
                                </span>
                            {:else if result.status === "error"}
                                {@render state(errorText(result.message || text("noResponse")), true)}
                            {:else}
                                {@render state(errorText(text("invalidPrice")), true)}
                            {/if}
                        {/if}
                    {/each}
                </div>
            {/if}
        </div>
    </div>
{/if}


<style>
    /* Colors, sizes and the icon are those of PriceOverview.svelte */
    .frame {
        container-type: inline-size;
    }
    .box {
        display: flex;
        gap: 32px;
        padding: 5px 12px 5px 42px;
        font-size: 12px;
        line-height: 1.5;
        color: #a8b2ba;
        background-color: rgba(0, 0, 0, 0.2);
        text-align: left;
        white-space: nowrap;
    }
    .itad {
        background-image: url("extension://img/itad.png");
        background-repeat: no-repeat;
        background-position: 9px center;
        background-size: 24px;
    }

    /*
     * Two groups side by side. The first one has a fixed width, so that the second
     * one starts at the same place in every box. Gaps are padding of the cells.
     */
    .group {
        display: grid;
        align-items: baseline;
        align-content: start;
        min-width: 0;
    }
    .shops {
        flex: 0 1 420px;
        grid-template-columns: max-content minmax(68px, max-content) 40px minmax(0, 1fr);
    }
    .fixed .shops {
        flex: 0 0 370px;
        grid-template-columns: 72px minmax(68px, max-content) 40px minmax(0, 1fr);
    }
    .box .shops.alone {
        flex: 1 1 0;
    }
    .keys {
        flex: 1 0 276px;
        grid-template-columns: 86px minmax(68px, max-content) 0 minmax(0, 1fr);
    }

    .fixed .keys {
        flex: 1 1 0;
    }

    a {
        color: inherit;
        text-decoration: none;
    }
    .box a[href]:hover {
        color: #66c0f4;
    }
    .label {
        grid-column: 1;
        color: #ffffff;
    }
    .price {
        grid-column: 2;
        padding-left: 2px;
        font-size: 1.1em;
        color: #acdbf5;
        text-align: right;
    }
    .box:not(.fixed) .price, .keys .price {
        padding-left: 8px;
    }
    .cut {
        grid-column: 3;
        padding-left: 10px;
        color: #a4d007;
    }
    .note {
        grid-column: 4;
        display: flex;
        column-gap: 4px;
        padding-left: 6px;
        min-width: 0;
    }
    .keys .note {
        padding-left: 10px;
    }
    a.note {
        color: #ffffff;
    }
    .wrap {
        flex-wrap: wrap;
    }
    .shop, .voucher {
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
    }
    .date {
        flex: none;
    }
    .drm {
        text-transform: uppercase;
        color: #626366;
    }
    .lowest {
        color: #a4d007;
    }
    .price.count {
        font-size: inherit;
        color: inherit;
    }
    .state {
        grid-column: 2 / -1;
        padding-left: 16px; /* where most prices start */
        line-height: 19.8px; /* of a line with a price */
        overflow: hidden;
        text-overflow: ellipsis;
        color: #8f98a0;
    }
    .error {
        color: #ff6b6b;
    }
    .auth {
        color: #f0b232;
    }
    .auth a {
        color: #66c0f4;
    }
    .auth a:hover {
        color: #ffffff;
    }

    /* Two prices take more space: the second group goes below the first one if they don't fit side by side */
    .converted {
        flex-wrap: wrap;
        row-gap: 0;
    }
    .box.converted .keys {
        flex: 1 0 max-content;
    }
    .converted .note {
        flex-wrap: wrap;
    }
    .converted .note:not(.wrap) .shop {
        flex: 1 1 40px;
        max-width: max-content; /* the date only goes below if there is hardly any space for the name */
    }

    @container (min-width: 700px) and (max-width: 726px) {
        .fixed {
            gap: 28px;
        }
        .fixed .shops {
            flex-basis: 352px;
            grid-template-columns: 72px minmax(64px, max-content) 37px minmax(0, 1fr);
        }
        .fixed .cut {
            padding-left: 9px;
        }
        .fixed .shops .note {
            padding-left: 5px;
        }
        .fixed .keys .note {
            padding-left: 8px;
        }
    }

    /* Too narrow for two groups: all lines below each other, in the same columns */
    @container (max-width: 699px) {
        .box {
            display: grid;
            grid-template-columns: minmax(86px, max-content) minmax(68px, max-content) 40px minmax(0, 1fr);
            align-items: baseline;
            gap: 0;
        }
        .group {
            display: contents;
        }
        .keys .note {
            grid-column: 3 / -1;
        }
        .bundled {
            order: 1; /* after the other sources */
        }
    }
    @container (max-width: 409px) {
        .converted .price :global(.alt) {
            display: block;
        }
        .converted .coupon {
            white-space: normal;
        }
    }
</style>
