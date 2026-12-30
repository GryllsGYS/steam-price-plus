<script lang="ts">
    import browser from "webextension-polyfill";
    import {onMount} from "svelte";
    import {hasAccess, removeAccess, requestAccess} from "../GGdeals/access";
    import {GGDEALS_STORAGE_KEY} from "../types";

    let input: string = $state("");
    let saved: boolean = $state(false);
    let granted: boolean = $state(false);
    let asking: boolean = $state(false);
    let refused: boolean = $state(false);
    let status: string = $state("");
    let error: string = $state("");

    async function refresh(): Promise<void> {
        try {
            saved = !!(await browser.storage.local.get(GGDEALS_STORAGE_KEY))[GGDEALS_STORAGE_KEY];
        } catch {
            saved = false;
        }
        granted = await hasAccess();
    }

    onMount(refresh);

    function reset(): void {
        status = "";
        error = "";
        refused = false;
    }

    /** First thing after a click, browsers only ask for permissions then */
    async function ask(): Promise<boolean> {
        const answer = requestAccess().catch(() => false);
        asking = true;
        refused = !(await answer);
        asking = false;
        return !refused;
    }

    async function save(): Promise<void> {
        reset();
        const value = input.trim();
        if (!value || /\s/.test(value)) {
            error = value ? "密钥里不能有空格，请重新复制" : "请先粘贴 GG.deals API 密钥";
            return;
        }
        if (await ask()) {
            try {
                await browser.storage.local.set({[GGDEALS_STORAGE_KEY]: value});
                input = "";
                status = "已保存到本机。请刷新已打开的 Steam 页面。";
            } catch {
                error = "保存失败，请重试";
            }
        }
        await refresh();
    }

    async function allow(): Promise<void> {
        reset();
        await ask();
        await refresh();
    }

    async function clear(): Promise<void> {
        reset();
        try {
            await browser.storage.local.remove(GGDEALS_STORAGE_KEY);
            await removeAccess();
            input = "";
            status = "已清除 GG.deals API 密钥";
        } catch {
            error = "清除失败，请重试";
        }
        await refresh();
    }
</script>

<div class="ggdeals-key">
    <p>
        填写你自己的 GG.deals API 密钥后，会显示 GG.deals 收录的 key 店在你的账号地区的当前最低价。
        登录 GG.deals 后，在账号设置里申请，也可以从 <a href="https://gg.deals/api/" target="_blank" rel="noopener noreferrer">gg.deals/api</a> 进入。个人使用免费。
    </p>
    <p>
        密钥只保存在本机，只发给 gg.deals，不会同步，也不会写入日志。保存时，浏览器会请你允许访问 api.gg.deals。
    </p>

    <div class="row">
        <span class:configured={saved && granted}>
            当前状态：{!saved ? "未填写密钥" : granted ? "已填写密钥" : "已填写密钥，但还没有允许访问 api.gg.deals"}
        </span>
        {#if saved && !granted}
            <button type="button" class="btn" onclick={allow}>允许访问</button>
        {/if}
    </div>

    <div class="row">
        <input
            type="password"
            autocomplete="off"
            spellcheck="false"
            placeholder="粘贴 GG.deals API 密钥"
            bind:value={input}
            aria-label="GG.deals API 密钥"
        />
        <button type="button" class="btn" onclick={save}>保存</button>
        <button type="button" class="btn" onclick={clear}>清除</button>
    </div>

    {#if status}
        <p class="configured">{status}</p>
    {/if}
    {#if error}
        <p class="error">{error}</p>
    {/if}
    {#if asking || refused}
        <p class:error={refused}>
            {refused ? "没有获得访问 api.gg.deals 的权限，GG.deals 价格不会显示。" : "请在浏览器弹出的窗口里允许访问。"}
            如果在 Steam（Extendium）里没有弹出窗口：在 Extendium 的扩展管理页点“Advanced extension management”，在打开的窗口里进入本扩展的“详细信息”，再从那里打开“扩展程序选项”并保存密钥。
        </p>
    {/if}
</div>

<style>
    .ggdeals-key {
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
    input {
        flex: 1 1 320px;
        min-width: 220px;
        padding: 6px 8px;
        background: var(--bg-input, #1b1f27);
        color: inherit;
        border: 1px solid var(--border, #3d4450);
        border-radius: 3px;
    }
    .configured {
        color: #a4d007;
    }
    .error {
        color: #ff6b6b;
    }
</style>
