import {CHINA} from "../countries";
import type {PriceProvider, PriceQuery, PriceResult} from "../types";

// CdkeyNoGap (www.cdkeynogap.com) is a Chinese CD-key price comparison site.
// Search results come from its public JSON endpoint; offer details (seller,
// title, price, affiliate link and region hints) are rendered into /d/<id>.
//
// The site has no field for the region of a key, but says that all keys it lists
// work in China, and that users elsewhere have to look at the shop's page:
//   https://www.cdkeynogap.com/help/area.html
//     "我们网站上罗列的所有cdkey，都能在国区使用。"
//     "对于外区的用户朋友们，可以在跳转之后的详情页上，查看该cdkey的激活区域。"
// The owner of this project decided to trust that and not to check the shops:
//   - Accounts in China: all offers are used, unless the title or link that the
//     site shows names another region or says that China is excluded.
//   - Elsewhere: the site is not asked at all, see ../sources.ts.
//
// The site's own listings (seller "CdkeyNogap", Taobao links) have only the
// site's name as title, so the page does not state game, edition or region. The
// owner of this project opened the one on /d/14006 (Palworld) on 2026-12-30, and
// it sells a key that can be activated in China. Others were not checked.

export const CDKEYNOGAP_ORIGIN = "https://www.cdkeynogap.com";
// Host permission required by a browser manifest for this provider.
export const CDKEYNOGAP_HOST_PERMISSION = "https://www.cdkeynogap.com/*";

const SEARCH_ENDPOINT = `${CDKEYNOGAP_ORIGIN}/api/v1/nogap/search/simple/list?index=1&q=`;
const DETAIL_ENDPOINT = `${CDKEYNOGAP_ORIGIN}/d/`;
const MAX_CANDIDATES = 5;

export interface SearchCandidate {
    id: number;
    name: string;
    cnname: string;
    enname: string;
}

export interface ParsedOffer {
    site: string;
    title: string;
    price: number;
    href: string;
}

export interface ParsedDetail {
    url: string;
    title: string;
    appid: number | null;
    offers: ParsedOffer[];
}

export interface OfferClassification {
    accepted: boolean;
    reason?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function asString(value: unknown): string {
    return typeof value === "string" ? value : "";
}

export function decodeHtmlEntities(text: string): string {
    return text
        .replace(/&nbsp;/gi, " ")
        .replace(/&quot;/gi, "\"")
        .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&amp;/gi, "&")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
            const code = Number.parseInt(hex, 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : "";
        })
        .replace(/&#(\d+);/g, (_, dec: string) => {
            const code = Number.parseInt(dec, 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : "";
        });
}

function stripTags(html: string): string {
    return decodeHtmlEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function getAttribute(tag: string, name: string): string {
    const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
    const match = tag.match(re);
    if (!match) {
        return "";
    }
    return decodeHtmlEntities(match[1] ?? match[2] ?? "");
}

function findTagByClass(text: string, className: string, tagName = "[a-z][a-z0-9]*"): string | null {
    const re = new RegExp(
        `<(${tagName})\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`,
        "i"
    );
    const match = text.match(re);
    return match ? match[0] : null;
}

export function parseSearchResponse(body: string): SearchCandidate[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        throw new Error("CdkeyNoGap search returned invalid JSON");
    }
    if (!isRecord(parsed)) {
        throw new Error("CdkeyNoGap search returned an unexpected response");
    }
    if (parsed.code !== 0) {
        const message = asString(parsed.message) || `code ${String(parsed.code)}`;
        throw new Error(`CdkeyNoGap search error: ${message}`);
    }
    const data = parsed.data;
    if (!isRecord(data) || !Array.isArray(data.list)) {
        throw new Error("CdkeyNoGap search response is missing data.list");
    }
    const candidates: SearchCandidate[] = [];
    for (const item of data.list) {
        if (!isRecord(item)) {
            continue;
        }
        const id = typeof item.id === "number" ? item.id : Number(item.id);
        if (!Number.isInteger(id) || id <= 0) {
            continue;
        }
        candidates.push({
            id,
            name: asString(item.name),
            cnname: asString(item.cnname),
            enname: asString(item.enname),
        });
    }
    return candidates;
}

function extractDetailTitle(html: string): string {
    const labelMatch = html.match(
        /<div\b[^>]*class\s*=\s*["'][^"']*\bdetail_label\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    );
    if (labelMatch) {
        return stripTags(labelMatch[1] ?? "").replace(/\s+Steam\s*$/i, "").trim();
    }
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (!titleMatch) {
        return "";
    }
    return stripTags(titleMatch[1] ?? "")
        .replace(/\s*[-–—|]\s*CdkeyNoGap.*$/i, "")
        .replace(/\s+Steam\s*$/i, "")
        .trim();
}

function extractSteamAppId(html: string): number | null {
    const anchor = findTagByClass(html, "steam_url");
    if (!anchor) {
        return null;
    }
    const href = getAttribute(anchor, "href");
    const match = href.match(/\/app\/(\d+)(?:[/?#]|$)/i);
    if (!match || !match[1]) {
        return null;
    }
    const appid = Number(match[1]);
    return Number.isInteger(appid) && appid > 0 ? appid : null;
}

function extractOfferPrice(block: string): number | null {
    const re = /<div\b[^>]*class\s*=\s*["'][^"']*\bmain_item_cost\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(block)) !== null) {
        const inner = match[1] ?? "";
        // The member reward box also uses main_item_cost, with a percentage.
        if (/membernum/i.test(inner)) {
            continue;
        }
        const text = decodeHtmlEntities(inner.replace(/<[^>]*>/g, "")).replace(/\s+/g, "");
        const priceMatch = text.match(/[￥¥]([0-9][0-9,]*(?:\.[0-9]+)?)/);
        if (!priceMatch || !priceMatch[1]) {
            continue;
        }
        const price = Number(priceMatch[1].replace(/,/g, ""));
        if (Number.isFinite(price) && price > 0) {
            return Math.round(price * 100) / 100;
        }
    }
    return null;
}

export function parseDetailPage(html: string, url: string): ParsedDetail {
    if (
        typeof html !== "string" ||
        !(
            /id\s*=\s*["']detail["']/i.test(html) ||
            /class\s*=\s*["'][^"']*\bdetail\b/i.test(html)
        )
    ) {
        throw new Error("CdkeyNoGap detail page has an unexpected format");
    }

    const offers: ParsedOffer[] = [];
    const parts = html.split(
        /<div\b[^>]*class\s*=\s*["'][^"']*\bdetail_main_item\b[^"']*["'][^>]*>/i
    );
    for (let i = 1; i < parts.length; i++) {
        const block = parts[i] ?? "";

        const imageTag = findTagByClass(block, "main_item_img", "img");
        const title = imageTag ? getAttribute(imageTag, "title") || getAttribute(imageTag, "alt") : "";
        if (!title.trim()) {
            continue;
        }

        const siteMatch = block.match(
            /<span\b[^>]*class\s*=\s*["'][^"']*\bmain_item_name\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
        );
        let site = "";
        if (siteMatch) {
            const openingTag = (siteMatch[0].match(/^<span\b[^>]*>/i) ?? [""])[0];
            site = getAttribute(openingTag, "title") || stripTags(siteMatch[1] ?? "");
        }

        const price = extractOfferPrice(block);
        if (price === null) {
            continue;
        }

        const buyTag = findTagByClass(block, "info_bottom_buy");
        const href = buyTag ? getAttribute(buyTag, "href") : "";

        offers.push({site, title, price, href});
    }

    return {
        url,
        title: extractDetailTitle(html),
        appid: extractSteamAppId(html),
        offers,
    };
}

function normalizeName(text: string): string {
    return text
        .toLowerCase()
        .normalize("NFKC")
        .replace(/[™®©]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function candidateScore(candidate: SearchCandidate, queryTitle: string): number {
    const wanted = normalizeName(queryTitle);
    if (!wanted) {
        return 3;
    }
    let best = 3;
    for (const raw of [candidate.enname, candidate.name, candidate.cnname]) {
        const name = normalizeName(raw);
        if (!name) {
            continue;
        }
        if (name === wanted) {
            best = Math.min(best, 0);
        } else if (name.startsWith(wanted) || wanted.startsWith(name)) {
            best = Math.min(best, 1);
        } else if (name.includes(wanted) || wanted.includes(name)) {
            best = Math.min(best, 2);
        }
    }
    return best;
}

export function rankCandidates(candidates: SearchCandidate[], queryTitle: string): SearchCandidate[] {
    return candidates
        .map((candidate, index) => ({candidate, index, score: candidateScore(candidate, queryTitle)}))
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map((entry) => entry.candidate);
}

function getPathTokens(href: string): string[] {
    if (!href) {
        return [];
    }
    try {
        const url = new URL(href, CDKEYNOGAP_ORIGIN);
        return url.pathname
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((token) => token.length > 0);
    } catch {
        return [];
    }
}

function isSteamStoreLink(href: string): boolean {
    if (!href) {
        return false;
    }
    try {
        const host = new URL(href, CDKEYNOGAP_ORIGIN).hostname.toLowerCase();
        return host === "store.steampowered.com" || host.endsWith(".steampowered.com");
    } catch {
        return false;
    }
}

const EXCLUDED_PLATFORM_TITLE_PATTERNS: RegExp[] = [
    /\bepic(?:\s+games?)?\b/i,
    /\bxbox(?:\s+(?:one|series(?:\s+x\|s)?|live|360))?\b/i,
    /\bplaystation(?:\s*[345])?\b/i,
    /\bps[345]\b/i,
    /\bnintendo(?:\s+switch)?\b/i,
    /\bswitch\b/i,
    /\bgog(?:\.com)?\b/i,
    /\buplay\b/i,
    /\bubisoft\b/i,
    /\borigin\b/i,
    /\bea\s+(?:app|play|origin)\b/i,
    /\bbattle\.?net\b/i,
    /\brockstar(?:\s+games)?\b/i,
    /\br星(?:平台)?\b/i,
    /\bmicrosoft\s+store\b/i,
    /\bwindows\s+store\b/i,
    /\bstadia\b/i,
    /\bprime\s+gaming\b/i,
    /(?:alter|steam)[\s-]?gift/i,
    /steam[\s-]?account/i,
    /账号|帐号|帳號|賬號|成品号|成品號|白号|白號|租号|租號|代购|代購|代充/,
    /(?:steam\s*|好友)(?:礼物|禮物)|(?:礼物|禮物)(?:版|链接|連結)/i,
    /\bsteam\s+(?:account|gift|wallet)\b/i,
    /\b(?:accounts?|gifts?|giftcards?|wallet|top[- ]?up|subscription|membership|trial|demo|beta)\b/i,
];

const EXCLUDED_PATH_TOKENS = new Set([
    "epic",
    "xbox",
    "playstation",
    "ps4",
    "ps5",
    "nintendo",
    "switch",
    "gog",
    "uplay",
    "ubisoft",
    "origin",
    "battlenet",
    "rockstar",
    "account",
    "accounts",
    "steamaccount",
    "steamaccounts",
    "gift",
    "gifts",
    "giftcard",
    "giftcards",
    "altergift",
    "altergifts",
    "steamgift",
    "steamgifts",
    "wallet",
    "topup",
    "subscription",
    "membership",
    "demo",
    "beta",
]);

function isNonSteamOrNonKeyOffer(title: string, pathTokens: string[]): boolean {
    if (EXCLUDED_PLATFORM_TITLE_PATTERNS.some((pattern) => pattern.test(title))) {
        return true;
    }
    return pathTokens.some((token) => EXCLUDED_PATH_TOKENS.has(token));
}

interface EditionTagDef {
    tag: string;
    pattern: RegExp;
}

const EDITION_TAG_DEFS: EditionTagDef[] = [
    {
        tag: "dlc",
        pattern: /\bdlc\b|downloadable content|\bexpansion\b|add[- ]?on|season pass|季票|扩展包|资料片|追加内容/i,
    },
    {
        tag: "soundtrack",
        pattern: /soundtrack|原声带|原声音乐/i,
    },
    {
        tag: "upgrade",
        pattern: /\bupgrade\b|升级包|升级版/i,
    },
    {
        tag: "deluxe",
        pattern: /deluxe|豪华版|豪華版/i,
    },
    {
        tag: "ultimate",
        pattern: /\bultimate\b|终极版|終極版/i,
    },
    {
        tag: "premium",
        pattern: /\bpremium\b|高级版|高級版|尊享版/i,
    },
    {
        tag: "gold",
        pattern: /\bgold\s+edition\b|黄金版|黃金版/i,
    },
    {
        tag: "complete",
        pattern: /\bcomplete(?:\s+edition)?\b|完全版|完整版|全集/i,
    },
    {
        tag: "goty",
        pattern: /\bgoty\b|game of the year|年度版|年度游戏|年度遊戲/i,
    },
    {
        tag: "definitive",
        pattern: /\bdefinitive\b|决定版|決定版/i,
    },
    {
        tag: "collector",
        pattern: /\bcollector'?s?(?:\s+edition)?\b|典藏版|收藏版/i,
    },
    {
        tag: "bundle",
        pattern: /\bbundle\b|\bcollection\b|捆绑包|捆綁包|组合包|合集/i,
    },
    {
        tag: "directorscut",
        pattern: /\bdirector'?s?\s*cut\b|导演剪辑版|導演剪輯版/i,
    },
    {
        tag: "standard",
        pattern: /标准版|標準版|\bstandard\s+edition\b/i,
    },
];

function extractEditionTags(text: string): Set<string> {
    const tags = new Set<string>();
    for (const def of EDITION_TAG_DEFS) {
        if (def.pattern.test(text)) {
            tags.add(def.tag);
        }
    }
    return tags;
}

function significantEditionTags(tags: Set<string>): Set<string> {
    const result = new Set(tags);
    result.delete("standard");
    return result;
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const value of a) {
        if (!b.has(value)) {
            return false;
        }
    }
    return true;
}

function hasEditionMismatch(queryTitle: string, offerTitle: string, pathTokens: string[]): boolean {
    const wanted = significantEditionTags(extractEditionTags(queryTitle));
    const offered = significantEditionTags(extractEditionTags(`${offerTitle} ${pathTokens.join(" ")}`));
    if (wanted.size === 0) {
        return offered.size > 0;
    }
    return !sameSet(wanted, offered);
}

const CHINA_EXCLUDED_RE =
    /非国区|(?:国区|中国|中国大陆|大陆|china)除外|(?:不含|不支持|不适用于|除)(?:国区|中国|大陆|china)|\b(?:excl(?:\.|udes?|uding)?|except|non|not for)[\s-]*(?:mainland\s+)?china\b|\bchina\s+excluded\b/i;

const OTHER_REGION_WORD_RE = new RegExp(
    "\\b(?:" +
        [
            "europe",
            "european union",
            "eu",
            "north america",
            "na",
            "us",
            "usa",
            "united states",
            "uk",
            "united kingdom",
            "russia",
            "ru",
            "cis",
            "row",
            "rest of world",
            "latin america",
            "latam",
            "south america",
            "mena",
            "middle east",
            "africa",
            "asia",
            "asia[- ]pacific",
            "apac",
            "sea",
            "southeast asia",
            "japan",
            "jp",
            "korea",
            "kr",
            "south korea",
            "turkey",
            "tr",
            "argentina",
            "ar",
            "brazil",
            "br",
            "india",
            "in",
            "australia",
            "au",
            "new zealand",
            "nz",
            "canada",
            "ca",
            "mexico",
            "mx",
            "germany",
            "de",
            "france",
            "fr",
            "spain",
            "es",
            "italy",
            "it",
            "poland",
            "pl",
            "netherlands",
            "nl",
            "benelux",
            "scandinavia",
            "nordics?",
            "eastern europe",
            "western europe",
            "emea",
            "hong kong",
            "hk",
            "taiwan",
            "tw",
            "macau",
            "mo",
        ].join("|") +
        ")\\b",
    "i"
);

const OTHER_CN_REGION_RE =
    /欧区|欧洲区|欧版|美区|美国区|美版|英区|英版|俄区|俄罗斯区|独联体|拉美区|拉丁美洲|南美区|中东区|非洲区|亚太区|东南亚|日区|日本区|韩区|韩国区|土区|土耳其区|阿区|阿根廷区|巴区|巴西区|印度区|港区|香港区|台区|台湾区|澳门区|澳区|澳大利亚区|加区|加拿大区|墨区|墨西哥区|亚洲区/i;

const OTHER_PATH_TOKENS = new Set([
    "europe",
    "european",
    "eu",
    "usa",
    "unitedstates",
    "unitedkingdom",
    "russia",
    "cis",
    "row",
    "restofworld",
    "latam",
    "latinamerica",
    "southamerica",
    "mena",
    "middleeast",
    "africa",
    "asia",
    "apac",
    "sea",
    "southeastasia",
    "japan",
    "korea",
    "southkorea",
    "turkey",
    "argentina",
    "brazil",
    "india",
    "australia",
    "newzealand",
    "canada",
    "mexico",
    "germany",
    "france",
    "spain",
    "italy",
    "poland",
    "netherlands",
    "benelux",
    "scandinavia",
    "nordics",
    "emea",
    "hongkong",
    "taiwan",
    "macau",
]);

function hasOtherRegionLabel(title: string): boolean {
    if (CHINA_EXCLUDED_RE.test(title) || OTHER_CN_REGION_RE.test(title)) {
        return true;
    }
    // Region is normally shown in parentheses/brackets, e.g. "(Europe)" or
    // "(US)", or in phrases like "EU key". Avoid matching short codes that
    // could be ordinary words in a game title (e.g. "Among Us").
    const groups = title.match(/[\(\[（【][^\)\]）】]*[\)\]）】]/g) ?? [];
    for (const group of groups) {
        if (OTHER_REGION_WORD_RE.test(group)) {
            return true;
        }
    }
    // Short codes are matched case-sensitively outside parentheses so game
    // titles such as "Among Us" are not mistaken for a US region tag.
    if (/\b(?:EU|US|USA|UK|RU|CIS|ROW|LATAM|MENA|APAC|SEA|JP|KR|TR|BR|IN|AU|CA|MX|HK|TW)\s+(?:key|region|only|version|edition|code)\b/.test(title)) {
        return true;
    }
    if (/\b(?:region|key|only)\s+(?:EU|US|USA|UK|RU|CIS|ROW|LATAM|MENA|APAC|SEA|JP|KR|TR|BR|IN|AU|CA|MX|HK|TW)\b/.test(title)) {
        return true;
    }
    return false;
}

export function classifyOffer(offer: ParsedOffer, queryTitle: string): OfferClassification {
    if (!offer || typeof offer.title !== "string" || !offer.title.trim()) {
        return {accepted: false, reason: "missing offer title"};
    }
    if (!Number.isFinite(offer.price) || offer.price <= 0) {
        return {accepted: false, reason: "invalid price"};
    }
    if (offer.site.trim().toLowerCase() === "steam" || isSteamStoreLink(offer.href)) {
        return {accepted: false, reason: "official Steam store offer is not a key"};
    }

    const pathTokens = getPathTokens(offer.href);
    if (isNonSteamOrNonKeyOffer(offer.title, pathTokens)) {
        return {accepted: false, reason: "not a Steam key offer"};
    }
    if (hasEditionMismatch(queryTitle, offer.title, pathTokens)) {
        return {accepted: false, reason: "edition or DLC mismatch"};
    }

    if (hasOtherRegionLabel(offer.title) || pathTokens.some(token => OTHER_PATH_TOKENS.has(token))) {
        return {accepted: false, reason: "region restricted outside China"};
    }
    return {accepted: true};
}

/** The cheapest offer that is accepted */
export function selectBestOffer(offers: ParsedOffer[], queryTitle: string): ParsedOffer | null {
    return offers
        .filter(offer => classifyOffer(offer, queryTitle).accepted)
        .sort((a, b) => a.price - b.price)[0] ?? null;
}

async function fetchText(
    url: string,
    accept: string
): Promise<{ok: boolean; status: number; text: string}> {
    // In Steam's CEF, extension requests carry "Origin: null", which the site's
    // CDN answers with HTTP 403 (Edge sends no Origin here). The static DNR rule
    // in src/rules/cdkeynogap-origin.json sets Origin to the site's own origin;
    // "remove" is not enough, as it has no effect on Origin in Steam's CEF. The
    // rule matches third-party requests only and excludes the sites this
    // extension has host access to, so browsing the site itself is not affected.
    let response: Response;
    try {
        response = await fetch(url, {
            method: "GET",
            credentials: "omit",
            headers: {
                Accept: accept,
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.5",
            },
        });
    } catch (error) {
        throw new Error(`request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await response.text();
    return {ok: response.ok, status: response.status, text};
}

async function getPrice(query: PriceQuery): Promise<PriceResult> {
    if (!query || typeof query !== "object") {
        return {status: "error", message: "invalid query"};
    }
    const appid = Number(query.appid);
    if (!Number.isInteger(appid) || appid <= 0) {
        return {status: "error", message: "invalid appid"};
    }
    const title = typeof query.title === "string" ? query.title.trim() : "";
    if (!title) {
        return {status: "not_found"};
    }

    try {
        const searchUrl = SEARCH_ENDPOINT + encodeURIComponent(title);
        const searchResponse = await fetchText(searchUrl, "application/json, text/plain, */*");
        if (!searchResponse.ok) {
            return {status: "error", message: `CdkeyNoGap search HTTP ${searchResponse.status}`};
        }
        const candidates = rankCandidates(
            parseSearchResponse(searchResponse.text),
            title
        ).slice(0, MAX_CANDIDATES);
        if (candidates.length === 0) {
            return {status: "not_found"};
        }

        for (const candidate of candidates) {
            const detailUrl = DETAIL_ENDPOINT + String(candidate.id);
            const detailResponse = await fetchText(
                detailUrl,
                "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
            );
            if (detailResponse.status === 404 || detailResponse.status === 410) {
                continue;
            }
            if (!detailResponse.ok) {
                return {status: "error", message: `CdkeyNoGap detail HTTP ${detailResponse.status}`};
            }
            const detail = parseDetailPage(detailResponse.text, detailUrl);
            if (detail.appid !== appid) {
                // Different game/edition/DLC: never guess.
                continue;
            }
            const best = selectBestOffer(detail.offers, title);
            if (!best) {
                return {status: "not_found", url: detailUrl};
            }
            return {
                status: "ok",
                price: best.price,
                currency: "CNY",
                region: CHINA,
                stock: null,
                url: detailUrl,
                fetchedAt: Date.now(),
            };
        }
        return {status: "not_found"};
    } catch (error) {
        return {
            status: "error",
            message: error instanceof Error ? error.message : String(error),
        };
    }
}

const provider: PriceProvider = {
    id: "cdkeynogap",
    label: "CdkeyNoGap",
    getPrice,
};

export default provider;
