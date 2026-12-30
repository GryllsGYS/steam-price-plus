// Picks the package of the standard edition from Steam's app details.
//
// `packages` is every package that ever contained the app, in no useful order:
// for Monster Hunter: World (582010) it starts with 405536, which is not sold
// and which SteamPY does not know. `package_groups` is what can be bought now;
// its "default" group holds the same subids as the purchase boxes of the store
// page. Both the store page and the wishlist, which has no purchase boxes, are
// looked up by appid through this data, so they always get the same package.
//
// Order of preference:
//   1. the first item of the default group without an edition the app name does
//      not mention itself
//   2. the first item left in the default group: some games are only sold as an
//      edition (BioShock: Legacy Edition), and names can be translated on one
//      side only
//   3. the first package that is in no purchase group: games that were pulled
//      from sale can still have keys (Horizon Zero Dawn, 392522)
// Commercial licenses are never picked. Neither are DLC bundles, upgrades and
// the like for a game, nor items of other groups, which hold subscriptions,
// in-game currency (Call of Duty) or several different games.

type JsonObject = Record<string, unknown>;

const COMMERCIAL_LICENSE_RE = /commercial\s+licen[cs]e|商业(?:许可|授权)|商業(?:許可|授權)/i;

// Not the game itself
const ADD_ON_PATTERNS: RegExp[] = [
    /\bdlcs?\b|downloadable content|\bexpansion\b|\badd[- ]?ons?\b|扩展包|擴充包|资料片|資料片|追加内容/i,
    /\bseason\s+pass\b|季票/i,
    /\bupgrade\b|升级|升級/i,
    /\bsoundtrack\b|\bost\b|原声|原聲/i,
    /\bart\s?book\b|\bdigital\s+book\b|艺术集|设定集|画集/i,
];

// The game, but not its standard edition. The last pattern catches the names
// that are not listed; the others tell editions of the same app apart.
const EDITION_PATTERNS: RegExp[] = [
    /\bdeluxe\b|豪华|豪華/i,
    /\bultimate\b|终极|終極/i,
    /\bpremium\b|高级版|高級版|尊享/i,
    /\bgold\b|黄金版|黃金版/i,
    /\bcomplete\b|完全版|完整版/i,
    /\bgoty\b|\bgame of the year\b|年度/i,
    /\bdefinitive\b|决定版|決定版/i,
    /\banniversary\b|周年|週年/i,
    /\bspecial\b|特别版|特別版/i,
    /\bcollector'?s?\b|典藏|收藏版/i,
    /\blegendary\b|传奇版|傳奇版/i,
    /\bdirector'?s?\s+cut\b|导演剪辑|導演剪輯/i,
    /\bbundle\b|\bcollection\b|\btrilogy\b|捆绑包|捆綁包|组合包|合集|三部曲|\s\+\s/i,
    /\bpack\b|[二两三四]人包|礼包/i,
    /\bedition\b|版/i,
];

const STANDARD_EDITION_RE = /\bstandard\s+edition\b|标准版|標準版/gi;

function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getPositiveId(value: unknown): string | null {
    if (typeof value === "number" && Number.isInteger(value) && value > 0) {
        return String(value);
    }
    if (typeof value === "string" && /^\d+$/.test(value.trim()) && Number(value.trim()) > 0) {
        return value.trim();
    }
    return null;
}

function hasExtra(patterns: RegExp[], text: string, appName: string): boolean {
    return patterns.some(pattern => pattern.test(text) && !pattern.test(appName));
}

/** @param data `data` of the app in Steam's appdetails response */
export function selectSubId(data: JsonObject): string | null {
    const appName = typeof data.name === "string" ? data.name : "";
    // A DLC is itself what the add-on words describe
    const isAddOn = data.type !== undefined && data.type !== "game";

    const listed = new Set<string>();
    const candidates: {subId: string; text: string}[] = [];
    for (const group of Array.isArray(data.package_groups) ? data.package_groups : []) {
        if (!isObject(group) || !Array.isArray(group.subs)) {
            continue;
        }
        for (const sub of group.subs) {
            const subId = isObject(sub) ? getPositiveId(sub.packageid) : null;
            if (!subId) {
                continue;
            }
            listed.add(subId);
            if (group.name !== "default") {
                continue;
            }
            const text = (typeof sub.option_text === "string" ? sub.option_text : "")
                .replace(STANDARD_EDITION_RE, "");
            if (COMMERCIAL_LICENSE_RE.test(text)
                || (!isAddOn && hasExtra(ADD_ON_PATTERNS, text, appName))) {
                continue;
            }
            candidates.push({subId, text});
        }
    }

    const best = candidates.find(({text}) => !hasExtra(EDITION_PATTERNS, text, appName)) ?? candidates[0];
    if (best) {
        return best.subId;
    }

    for (const pkg of Array.isArray(data.packages) ? data.packages : []) {
        const subId = getPositiveId(pkg);
        if (subId && !listed.has(subId)) {
            return subId;
        }
    }
    return null;
}
