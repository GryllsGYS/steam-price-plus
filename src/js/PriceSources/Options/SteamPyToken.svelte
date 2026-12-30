<script lang="ts">
    import browser from "webextension-polyfill";
    import {onMount} from "svelte";
    import {STEAMPY_TOKEN_KEY} from "../types";

    let input: string = $state("");
    let configured: boolean = $state(false);
    let status: string = $state("");
    let error: string = $state("");

    async function refreshConfigured(): Promise<void> {
        try {
            const data = await browser.storage.local.get(STEAMPY_TOKEN_KEY);
            const value = data?.[STEAMPY_TOKEN_KEY];
            configured = typeof value === "string" && value.length > 0;
        } catch {
            configured = false;
        }
    }

    onMount(() => {
        refreshConfigured();
    });

    async function save(): Promise<void> {
        error = "";
        status = "";
        const value = input.trim();
        if (value.length === 0) {
            error = "请先粘贴 SteamPY accessToken";
            return;
        }
        try {
            await browser.storage.local.set({[STEAMPY_TOKEN_KEY]: value});
            input = "";
            await refreshConfigured();
            status = "已保存到本机（browser.storage.local）";
        } catch {
            error = "保存失败，请重试";
        }
    }

    async function clear(): Promise<void> {
        error = "";
        status = "";
        try {
            await browser.storage.local.remove(STEAMPY_TOKEN_KEY);
            input = "";
            await refreshConfigured();
            status = "已清除 SteamPY accessToken";
        } catch {
            error = "清除失败，请重试";
        }
    }
</script>

<div class="steampy-token">
    <p class="instructions">
        在 SteamPY 登录后复制 accessToken 并粘贴到这里，用于在 Steam 商店页和愿望单显示 SteamPY 价格。
        令牌只保存在本机 <code>browser.storage.local</code>（键名 <code>{STEAMPY_TOKEN_KEY}</code>），不会同步，也不会写入日志。更改或清除令牌后会立即失效 SteamPY 价格缓存。
    </p>

    <div class="row">
        <span class="status" class:configured>
            {configured ? "当前状态：已配置 accessToken" : "当前状态：未配置 accessToken"}
        </span>
    </div>

    <div class="row">
        <input
            type="password"
            autocomplete="off"
            spellcheck="false"
            placeholder="粘贴 SteamPY accessToken"
            bind:value={input}
            aria-label="SteamPY accessToken"
        />
        <button type="button" class="btn" onclick={save}>保存</button>
        <button type="button" class="btn" onclick={clear}>清除</button>
    </div>

    {#if status}
        <div class="row message">{status}</div>
    {/if}
    {#if error}
        <div class="row message error">{error}</div>
    {/if}
</div>

<style>
    .steampy-token {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-2, 8px);
        width: 100%;
    }
    .instructions {
        margin: 0;
        color: var(--text-sub, #a8b2ba);
        line-height: 1.5;
    }
    code {
        font-family: monospace;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .status {
        color: var(--text-sub, #a8b2ba);
    }
    .status.configured {
        color: #a4d007;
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
    .message {
        color: #a4d007;
    }
    .message.error {
        color: #ff6b6b;
    }
</style>
