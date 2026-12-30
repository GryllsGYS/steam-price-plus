<script lang="ts">
    import browser from "webextension-polyfill";
    import {onMount} from "svelte";
    import {hasAccess, removeAccess, requestAccess} from "../AllKeyShop/access";
    import {ENABLED_KEY, PAUSE_KEY, STATUS_KEY, type LastLookup} from "../AllKeyShop/status";

    let enabled: boolean = $state(false);
    let pausedUntil: number = $state(0);
    let last: LastLookup|null = $state(null);
    let asking: boolean = $state(false);
    let refused: boolean = $state(false);
    let error: string = $state("");

    let lastText = $derived(last && describe(last));

    function describe({outcome, status, seen, country}: LastLookup): string {
        switch (outcome) {
            case "price": return "查到了价格";
            case "no_key": return `读到了 ${seen} 条报价，但没有确认能在账号地区（${country}）激活的标准版 Steam key，所以没有显示`;
            case "no_offers": return "找到了游戏页，但它现在没有报价";
            case "unreadable": return "打开了游戏页，但读不出里面的报价数据，可能是网页改版了。这不代表没有合适的 key";
            case "no_game": return "没有找到能确认是同一个游戏的页面，所以没有显示";
            case "steam": return "Steam 没有返回游戏信息，无法核对";
            case "refused": return `AllKeyShop 拒绝了请求${status ? `（HTTP ${status}）` : ""}`;
            case "unreachable": return "没有连上 AllKeyShop，可能是网络不通、被它拦下，或网页换了地址";
        }
    }

    async function refresh(): Promise<void> {
        try {
            const stored = await browser.storage.local.get([ENABLED_KEY, PAUSE_KEY, STATUS_KEY]);
            enabled = stored[ENABLED_KEY] === true && await hasAccess();
            pausedUntil = Number(stored[PAUSE_KEY]) || 0;
            last = (stored[STATUS_KEY] as LastLookup|undefined) ?? null;
        } catch {
            enabled = false;
        }
    }

    onMount(refresh);

    async function turnOn(): Promise<void> {
        // First thing after the click, browsers only ask for permissions then
        const answer = requestAccess().catch(() => false);
        error = "";
        refused = false;
        asking = true;
        refused = !(await answer);
        asking = false;
        if (!refused) {
            try {
                await browser.storage.local.set({[ENABLED_KEY]: true});
            } catch {
                error = "保存失败，请重试";
            }
        }
        await refresh();
    }

    async function turnOff(): Promise<void> {
        error = "";
        refused = false;
        try {
            await browser.storage.local.remove([ENABLED_KEY, STATUS_KEY]);
            await removeAccess();
        } catch {
            error = "关闭失败，请重试";
        }
        await refresh();
    }
</script>

<div class="allkeyshop">
    <p>
        开启后，在你打开游戏的商店页，或在愿望单里停留时，自动查询 <a href="https://www.allkeyshop.com/blog/" target="_blank" rel="noopener noreferrer">AllKeyShop</a>
        收录的标准版 Steam key 最低价。只显示它确认能在你的账号地区激活的 key，不含礼物和账号。价格含信用卡手续费；需要优惠码时会写出来。
    </p>
    <p>查询时会在后台搜索这个游戏，再读取一次它的公开网页，按网页里写明的可激活国家筛选。不需要密钥，不发送你的任何账号信息。每个游戏的结果保存一小时；它拒绝访问或连不上时，暂停至少一小时。</p>

    <div class="row">
        <span class:on={enabled}>当前状态：{enabled ? "已开启" : "未开启"}</span>
        {#if enabled}
            <button type="button" class="btn" onclick={turnOff}>关闭</button>
        {:else}
            <button type="button" class="btn" onclick={turnOn}>开启</button>
        {/if}
    </div>

    {#if enabled && pausedUntil > Date.now()}
        <p class="warning">已暂停查询，{new Date(pausedUntil).toLocaleString()} 以后再试。其他来源不受影响。</p>
    {/if}
    {#if enabled && last}
        <p>上次查询（{new Date(last.time).toLocaleString()}{last.game ? `，${last.game}` : ""}）：{lastText}。</p>
    {/if}
    {#if error}
        <p class="error">{error}</p>
    {/if}
    {#if asking || refused}
        <p class:error={refused}>
            {refused ? "没有获得访问 www.allkeyshop.com 的权限，AllKeyShop 价格不会显示。" : "请在浏览器弹出的窗口里允许访问。"}
            如果在 Steam（Extendium）里没有弹出窗口：在 Extendium 的扩展管理页点“Advanced extension management”，在打开的窗口里进入本扩展的“详细信息”，再从那里打开“扩展程序选项”并开启。
        </p>
    {/if}
</div>

<style>
    .allkeyshop {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-2, 8px);
        width: 100%;
        color: var(--text-sub, #a8b2ba);
        line-height: 1.5;
    }
    p {
        margin: 0;
    }
    a {
        color: #66c0f4;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .on {
        color: #a4d007;
    }
    .warning {
        color: #f0b232;
    }
    .error {
        color: #ff6b6b;
    }
</style>
