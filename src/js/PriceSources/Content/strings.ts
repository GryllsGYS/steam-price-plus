import Language from "@Core/Localization/Language";
import Localization, {L} from "@Core/Localization/Localization";
import Settings, {SettingsStore} from "@Core/Storage/Settings.svelte";
import type Context from "@Content/Modules/Context/Context";
import {
    __loading,
    __lowest,
    __pricing_historicalLow,
    __pricing_lowestPrice,
    __theworderror
} from "@Strings/_strings";

interface Strings {
    current: string;
    newLow: string;
    historical: string;
    lowest: string;
    loading: string;
    error: string;
    noResponse: string;
    invalidPrice: string;
    signIn: string;
    invalidKey: string;
    confirmEmail: string;
    openOptions: string;
    stock: string;
    coupon: string;
    colon: string;
}

const CHINESE: Record<string, Strings> = {
    "zh-CN": {
        current: "当前最低：",
        newLow: "新历史最低：",
        historical: "历史最低：",
        lowest: "最低",
        loading: "加载中…",
        error: "错误",
        noResponse: "无响应",
        invalidPrice: "无效价格",
        signIn: "需要登录",
        invalidKey: "密钥无效",
        confirmEmail: "请先验证账号邮箱",
        openOptions: "前往设置",
        stock: "库存 __count__",
        coupon: "优惠码 __code__",
        colon: "："
    },
    "zh-TW": {
        current: "目前最低：",
        newLow: "新歷史最低：",
        historical: "歷史最低：",
        lowest: "最低",
        loading: "載入中…",
        error: "錯誤",
        noResponse: "沒有回應",
        invalidPrice: "價格無效",
        signIn: "需要登入",
        invalidKey: "金鑰無效",
        confirmEmail: "請先驗證帳號信箱",
        openOptions: "前往設定",
        stock: "庫存 __count__",
        coupon: "優惠碼 __code__",
        colon: "："
    }
};

let strings: Strings | null = null;

/**
 * Loads the settings and the language, but not the currency rates, which come
 * from the network and are only needed for prices from IsThereAnyDeal.
 */
export async function initStrings(context: Context): Promise<void> {
    await SettingsStore.init();
    await Localization.init(context.language);
    // Localization.init() stores the language of the page, if there was one
    setLanguage(new Language(Settings.language).code);
}

/** Chinese has its own wording. Others use the upstream texts, and English for what is missing there. */
export function setLanguage(code: string | null): void {
    strings = CHINESE[code ?? ""] ?? {
        current: L(__pricing_lowestPrice),
        newLow: "New historical low:",
        historical: L(__pricing_historicalLow),
        lowest: L(__lowest),
        loading: L(__loading),
        error: L(__theworderror),
        noResponse: "no response",
        invalidPrice: "invalid price",
        signIn: "Sign-in required",
        invalidKey: "Invalid API key",
        confirmEmail: "Confirm your email address first",
        openOptions: "open options",
        stock: "__count__ in stock",
        coupon: "code __code__",
        colon: ":"
    };
}

export function text(key: keyof Strings): string {
    return strings?.[key] ?? "";
}

/** Chinese labels have a known width, so the columns can be the same everywhere */
export function hasFixedLabels(): boolean {
    return text("colon") === "：";
}
