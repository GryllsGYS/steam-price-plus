import {EAction} from "@Background/EAction";
import Background from "@Core/Background";
import ExtensionResources from "@Core/ExtensionResources";
import type {PriceProvider, PriceQuery, PriceResult} from "../types";
import {getAccountCountry} from "./pageAccount";

/**
 * Requests a provider price from the background and turns any transport failure
 * into an honest error state instead of throwing into the UI.
 */
export async function fetchPrice(
    provider: PriceProvider["id"],
    query: Omit<PriceQuery, "country">
): Promise<PriceResult> {
    try {
        const result = await Background.send<PriceResult>(EAction.PriceSources_Get, {
            provider,
            appid: query.appid,
            title: query.title,
            country: await getAccountCountry()
        });
        if (!result || typeof result !== "object" || !("status" in result)) {
            return {status: "error", message: "无效的返回数据"};
        }
        return result;
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return {status: "error", message: message || "请求失败"};
    }
}

export function optionsUrl(): string {
    return `${ExtensionResources.getURL("html/price-options.html")}`;
}

export function safeHttpUrl(url: string | undefined): string | null {
    if (!url) {
        return null;
    }
    return /^https?:\/\//i.test(url) ? url : null;
}
