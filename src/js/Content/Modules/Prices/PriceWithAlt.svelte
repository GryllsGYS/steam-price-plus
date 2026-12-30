<script lang="ts">
    import type {TPrice} from "@Background/Modules/AugmentedSteam/_types";
    import Price from "@Content/Modules/Currency/Price";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";

    interface Props {
        price: TPrice;
    }

    let { price }: Props = $props();

    function getAltPrice(price: TPrice): string|null {
        const customCurrency = CurrencyManager.customCurrency;
        if (price.currency !== customCurrency) {
            try {
                return (new Price(price.amount, price.currency)).inCurrency(customCurrency).toString();
            } catch (err) {
                console.warn(`Could not convert currency ${price.currency} to ${customCurrency}`);
            }
        }
        return null;
    }

    let strPrice = $derived((new Price(price.amount, price.currency)).toString());
    let strPriceAlt = $derived(getAltPrice(price));
</script>


{strPrice}
{#if strPriceAlt}
    <span class="alt">({strPriceAlt})</span>
{/if}
