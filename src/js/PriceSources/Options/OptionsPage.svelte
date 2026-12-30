<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {
        __options_headers_itadPriceInfo,
        __options_lowestprice,
        __options_lowestpriceCoupon,
        __options_lowestpriceOnwishlist
    } from "@Strings/_strings";
    import Settings from "@Core/Storage/Settings.svelte";
    import OptionGroup from "@Options/Modules/Options/Components/OptionGroup.svelte";
    import Section from "@Options/Modules/Options/Components/Section.svelte";
    import Toggle from "@Options/Modules/Options/Components/Toggle.svelte";
    import OverridePriceSetting from "@Options/Modules/Options/Settings/OverridePriceSetting.svelte";
    import StoreList from "@Options/Modules/Options/Settings/StoreListSetting.svelte";
    import "@Options/options.css";
    import {CHINA} from "../countries";
    import {sourcesFor} from "../sources";
    import AllKeyShop from "./AllKeyShop.svelte";
    import AccountCountry from "./AccountCountry.svelte";
    import GgDealsKey from "./GgDealsKey.svelte";
    import SteamPyToken from "./SteamPyToken.svelte";

    let country: string|null = $state(null);
</script>


<main>
    <Section title="Steam Price Plus">
        <h3>账号地区</h3>
        <OptionGroup>
            <AccountCountry bind:country />
        </OptionGroup>

        {#if country === CHINA}
            <h3>SteamPY / CdkeyNoGap 价格</h3>
            <OptionGroup>
                <SteamPyToken />
            </OptionGroup>
        {:else if country}
            <h3>GG.deals 价格</h3>
            <OptionGroup>
                {#if sourcesFor(country).includes("ggdeals")}
                    <GgDealsKey />
                {:else}
                    <p class="note">GG.deals 没有这个账号地区的价格，所以不会查询，也不会显示。</p>
                {/if}
            </OptionGroup>

            <h3>AllKeyShop 价格</h3>
            <OptionGroup>
                <AllKeyShop />
            </OptionGroup>
        {/if}

        <h3>{L(__options_headers_itadPriceInfo)}</h3>
        <OptionGroup>
            <Toggle bind:value={Settings.showlowestprice}>{L(__options_lowestprice)}</Toggle>
            <Toggle bind:value={Settings.showlowestprice_onwishlist}>{L(__options_lowestpriceOnwishlist)}</Toggle>
        </OptionGroup>
        <OptionGroup>
            <Toggle bind:value={Settings.showlowestpricecoupon}>{L(__options_lowestpriceCoupon)}</Toggle>
        </OptionGroup>
        <OptionGroup>
            <StoreList />
        </OptionGroup>
        <OptionGroup>
            <OverridePriceSetting />
        </OptionGroup>
    </Section>
</main>


<style>
    main {
        max-width: var(--page-width);
        margin: auto;
        padding: var(--spacing-4);
        font-size: var(--text-size);
    }
    .note {
        margin: 0;
        color: var(--text-sub, #a8b2ba);
        line-height: 1.5;
    }
</style>
