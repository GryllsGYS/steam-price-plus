<script lang="ts">
    import browser from "webextension-polyfill";
    import {onMount} from "svelte";
    import LocalizedCountryList from "@Options/Modules/Options/Components/LocalizedCountryList";
    import Select from "@Options/Modules/Options/Components/Select.svelte";
    import {COUNTRY_CHOICE_KEY, readStoredCountry} from "../accountCountry";

    interface Props {
        country: string|null; // null when it is not known
    }

    let {country = $bindable()}: Props = $props();

    const AUTO = "";
    const names = LocalizedCountryList().sort(([, a], [, b]) => a.localeCompare(b));

    let choice: string = $state(AUTO);
    let seen: string|null = $state(null);
    let loaded: boolean = $state(false);
    let error: string = $state("");

    function nameOf(code: string): string {
        return names.find(([key]) => key.toUpperCase() === code)?.[1] ?? code;
    }

    async function load(): Promise<void> {
        const stored = await readStoredCountry();
        choice = stored.choice ?? AUTO;
        seen = stored.seen;
        country = stored.choice ?? stored.seen;
        loaded = true;
    }

    async function save(value: string): Promise<void> {
        error = "";
        try {
            if (value === AUTO) {
                await browser.storage.local.remove(COUNTRY_CHOICE_KEY);
            } else {
                await browser.storage.local.set({[COUNTRY_CHOICE_KEY]: value});
            }
        } catch {
            error = "保存失败，请重试";
        }
        await load();
    }

    onMount(load);
</script>

{#if loaded}
    <Select label="Steam 账号所在地区" value={choice} onchange={save} options={[
        [AUTO, seen ? `自动（${nameOf(seen)}）` : "自动"],
        ...names.map(([key, name]): [string, string] => [key.toUpperCase(), name])
    ]} />

    <p class="note">
        IsThereAnyDeal 使用这个地区的价格和货币。SteamPY 和 CdkeyNoGap 的 key 用于国区激活，只在中国账号显示；其他地区可以用 GG.deals 和 AllKeyShop 的价格。“自动”会从已登录的 Steam 商店页面读取。修改后请刷新已打开的 Steam 页面。
    </p>
    {#if !country}
        <p class="note warning">
            还不知道你的账号地区，SteamPY、CdkeyNoGap、GG.deals 和 AllKeyShop 价格暂不显示。请在上面选择，或登录 Steam 后打开任意游戏的商店页面。
        </p>
    {/if}
    {#if error}
        <p class="note error">{error}</p>
    {/if}
{/if}

<style>
    .note {
        margin: 0;
        padding: var(--spacing-1) var(--spacing-3);
        color: var(--text-sub, #a8b2ba);
        line-height: 1.5;
    }
    .warning {
        color: #f0b232;
    }
    .error {
        color: #ff6b6b;
    }
</style>
