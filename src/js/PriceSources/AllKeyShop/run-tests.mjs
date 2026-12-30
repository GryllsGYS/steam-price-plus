// Offline tests for the AllKeyShop prices, with made-up pages and answers in the format
// that the site had on 2026-12-30. Run with: node src/js/PriceSources/AllKeyShop/run-tests.mjs
//
// The site's own page is not in the repository. To read it too, set ALLKEYSHOP_SAMPLE
// to a file with the page of "Elden Ring" for Singapore, saved on that day once its
// scripts had run: then it has both the data and the table made of it. Nothing of it
// is run or loaded here.

import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {JSDOM} from "jsdom";

const here = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = "https://www.allkeyshop.com/*";
const APPID = 1245620;
const PAGE = "https://www.allkeyshop.com/blog/buy-elden-ring-cd-key-compare-prices/";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// --- The background's surroundings

const state = {};
globalThis.browserStub = {
    storage: {
        onChanged: {addListener: () => {}},
        local: {
            get: async keys => structuredClone(Object.fromEntries(
                [keys].flat().filter(key => key in state.stored).map(key => [key, state.stored[key]]))),
            set: async items => { Object.assign(state.stored, structuredClone(items)); },
        },
    },
    permissions: {contains: async ({origins}) => origins.every(origin => state.origins.has(origin))},
};
// Simulated clock for the cache and the pauses
let clock = Date.now();
Date.now = () => clock;

const bundle = await build({
    stdin: {
        contents: `
            export {default as Api} from "../PriceSourcesApi";
            export {EAction} from "@Background/EAction";
            export {sourcesFor} from "../sources";
            export {getPauseEnd} from "./index";
            export {findProduct, getGameUrl, isSameGame, normalizeName} from "./match";
            export {findBestKey, readGamePage} from "./page";
        `,
        resolveDir: here,
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    tsconfig: path.join(here, "../../../../tsconfig.json"),
    plugins: [{
        name: "browser",
        setup(b) {
            b.onResolve({filter: /^webextension-polyfill$/}, args => ({path: args.path, namespace: "stub"}));
            b.onLoad({filter: /.*/, namespace: "stub"}, () => ({contents: "export default globalThis.browserStub;"}));
        },
    }],
    logLevel: "error",
});
const {
    Api, EAction, sourcesFor, getPauseEnd, findProduct, getGameUrl, isSameGame, normalizeName, findBestKey, readGamePage
} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

// --- The source of a game page

const REGIONS = {
    2: {filter_name: "STEAM GLOBAL", region_name: "GLOBAL", activation: "*", gift: false},
    9: {filter_name: "STEAM EU", region_name: "EUROPE", activation: "AT DE FR", gift: false},
    25: {filter_name: "STEAM GIFT GLOBAL", region_name: "GIFT", activation: "*", gift: true},
    259: {filter_name: "STEAM GIFT EU", region_name: "GIFT EU", activation: "AT DE FR", gift: true},
    412: {filter_name: "STEAM ACCOUNT", region_name: "ACCOUNT", activation: "*", gift: false},
    steamrow: {filter_name: "STEAM ROW", region_name: "ROW", activation: null, gift: false},
    asia: {filter_name: "STEAM ASIA", region_name: "ASIA", activation: "JP SG", gift: false},
    odd: {filter_name: "STEAM ODD", region_name: "ODD", activation: "Asia", gift: false},
};
const MERCHANTS = {
    1: {name: "Shop", activation: null},
    2: {name: "German Shop", activation: "DE"},
    3: {name: "Odd Shop", activation: "Germany"},
};
const EDITIONS = {1: {name: "Standard"}, 3819: {name: "Shadow of the Erdtree Edition"}};

let nextId = 1;
const key = (priceCard, more = {}) => ({
    id: nextId++, originalPrice: priceCard, merchant: 1, merchantIcon: "shop", merchantName: "Shop", isFirstParty: false, isOfficial: false,
    allowPaypal: true, allowCard: true, edition: "1", region: "2", voucher_code: null, voucher_discount_value: null, voucher_discount_type: null,
    price: priceCard - 1, pricePaypal: priceCard - 0.5, feesPaypal: 0.5, priceCard, feesCard: 1, dispo: 1, account: false,
    activationPlatform: "steam", ...more
});
const gameData = (prices, more = {}) => ({
    accPopUpContent: "You'll be <b>redirected</b> to an offer; var x = {};", merchants: MERCHANTS, editions: EDITIONS, prices, regions: REGIONS,
    activation: {countries: "AT CN DE FR GB JP SG US", siteCountry: ""}, ...more
});

const scriptOf = data => `<script id="aks-offers-js-extra">
var gamePageTrans = ${JSON.stringify(data).replaceAll("/", "\\/")};
//# sourceURL=aks-offers-js-extra
</script>`;

function gamePage(prices, {
    name = "Elden Ring", developer = "<a href=\"#\">Fromsoftware</a>", publisher = developer, released = "24 February 2022",
    currency = "EUR", script = scriptOf(gameData(prices)), title = "Buy Elden Ring Steam Key at best Price (PC) - Allkeyshop.com"
} = {}) {
    return `<!DOCTYPE html><html><head><title>${title}</title>
<script type="application/ld+json" class="yoast-schema-graph">{"@context":"https:\\/\\/schema.org","@graph":[{"@type":"WebPage","name":"Other"}]}</script>
<script>throw new Error("scripts of the page must not run")</script></head><body>
<div class="game-info-table">
<div>\n<div class="game-info-table-label">Release date</div>\n<div class="game-info-table-value nowrap">\n${released}\n</div>\n</div>
<div>\n<div class="game-info-table-label">Developer</div>\n<div class="game-info-table-value">\n${developer}\n</div>\n</div>
<div>\n<div class="game-info-table-label">Publisher</div>\n<div class="game-info-table-value">\n${publisher}\n</div>\n</div>
</div>
<script type="application/ld+json">\n${JSON.stringify({"@type": "Product", name, sku: "29109", offers: {"@type": "AggregateOffer", priceCurrency: currency}})}\t</script>
${script}
<script id="aks-select-js-extra">\nvar offerListTrans = {"search":"Search..."};\n</script></body></html>`;
}
const read = (offers, options) => readGamePage(gamePage(offers, options));
const best = (offers, country = "SG", excluded) => findBestKey(read(offers), country, excluded);

const steamGame = {name: "ELDEN RING", companies: ["FromSoftware, Inc.", "Bandai Namco Entertainment"], released: "24 Feb, 2022"};
const appDetails = (more = {}) => ({
    type: "game", name: "ELDEN RING™", developers: ["FromSoftware, Inc."], publishers: ["FromSoftware, Inc.", "Bandai Namco Entertainment"],
    release_date: {coming_soon: false, date: "24 Feb, 2022"}, ...more
});

// As answered on 2026-12-30, shortened
const gift = {
    id: 134234935, region: {id: "25", name: "Steam Gift", display_name: "GIFT"}, edition: {name: "Standard"},
    merchant: {name: "G2A"}, price: 26.86, stock_status: "in_stock", original_name: "Elden Ring (PC) - Steam Gift - GLOBAL",
};
const product = (more = {}) => ({
    id: 29109, name: "Elden Ring", link: PAGE, type: "game", extended_match: false, offers_count: 138,
    operating_system: {id: "pc"}, release_date: "2022-02-24", activation_platforms: [{slug: "steam"}], offers: [gift],
    historical_low_offers: [{price: 10.79, merchant: {name: "Eneba"}, region: {display_name: "EUROPE"}}],
    official_offers: [{price: 34.19, merchant: {name: "Fanatical"}, region: {display_name: "GLOBAL"}}], ...more
});
const link = slug => `https://www.allkeyshop.com/blog/buy-${slug}-cd-key-compare-prices/`;
const OTHERS = [
    product({id: 180801, name: "ELDEN RING NIGHTREIGN", link: link("elden-ring-nightreign"), release_date: "2025-05-30"}),
    product({id: 105049, name: "Puzzle For ELDEN RING Games", link: link("puzzle-for-elden-ring-games"), release_date: "2022-03-01"}),
    product({
        id: 1201, name: "LEGO Marvel Superheroes", link: link("lego-marvel-superheroes"), extended_match: true, release_date: "2013-11-15",
        offers: [{
            id: 77, region: {name: "Steam", display_name: "GLOBAL"}, edition: {name: "Standard"}, merchant: {name: "Wyrel"}, price: 1.44,
            stock_status: "in_stock", original_name: "LEGO Marvel Super Heroes (PC) Standard Global Steam Gift",
        }],
    }),
];

// --- The background

const json = (body, status = 200, headers = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), {status, headers});
const cheapest = () => gamePage([key(30, {voucher_code: "CODE12", id: 500}), key(29, {region: "9"})]);

let requests = [];
/** `reply`: other answers of Steam, the search or the page */
function start({
    stored = {allkeyshopEnabled: true}, origins = [ORIGIN], steam = appDetails(), products = [product(), ...OTHERS], page = cheapest(), reply = {}
} = {}) {
    Object.assign(state, {stored, origins: new Set(origins)});
    requests = [];
    globalThis.fetch = async (url, init) => {
        const {hostname, pathname, searchParams} = new URL(url);
        const kind = hostname === "store.steampowered.com" ? "steam" : pathname.startsWith("/api/") ? "search" : "page";
        requests.push({url: String(url), init, kind});
        return reply[kind]?.() ?? {
            steam: () => json({[searchParams.get("appids")]: {success: true, data: steam}}),
            search: () => json({status: "success", products}),
            page: () => json(page),
        }[kind]();
    };
    return restart();
}
function restart() {
    const api = new Api();
    return (country = "SG", appid = APPID) => api.handle({
        action: EAction.PriceSources_Get, params: {provider: "allkeyshop", appid, title: "艾尔登法环", country},
    });
}
const count = kind => requests.filter(request => request.kind === kind).length;
const toAllKeyShop = () => count("search") + count("page");
const outcome = () => state.stored.allkeyshopLastLookup?.outcome;
const NOT_FOUND = {status: "not_found"};

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("page: price with fees, shop, edition, coupon and countries of every offer", () => {
    const page = read([
        key(28.5, {id: 7, merchantName: "A", voucher_code: "X1"}), key(30, {id: 8, region: "259", edition: "3819"}),
        key(31, {id: 9, region: "steamrow"}), key(32, {id: 10, merchant: 2}), key(33, {id: 11, merchant: 2, region: "asia"}),
    ], {name: "Tom &amp; Jerry&#8217;s", developer: "<a>A &amp; B</a>, <a>C</a>", publisher: "D"});
    assert.deepEqual(page, {
        name: "Tom & Jerry’s", companies: ["A & B", "C", "D"], released: "24 February 2022", currency: "EUR",
        countries: "AT CN DE FR GB JP SG US".split(" "),
        offers: [
            {id: "7", merchant: "A", edition: "Standard", isKey: true, activation: null, price: 28.5, coupon: "X1"},
            {id: "8", merchant: "Shop", edition: "Shadow of the Erdtree Edition", isKey: false, activation: ["AT", "DE", "FR"], price: 30, coupon: null},
            {id: "9", merchant: "Shop", edition: "Standard", isKey: true, activation: [], price: 31, coupon: null},
            {id: "10", merchant: "Shop", edition: "Standard", isKey: true, activation: ["DE"], price: 32, coupon: null},
            {id: "11", merchant: "Shop", edition: "Standard", isKey: true, activation: [], price: 33, coupon: null},
        ],
    });
});

test("page: only the cheapest Steam key of the standard edition that surely can be activated", () => {
    const right = key(40);
    for (const [name, more] of Object.entries({
        "for other countries": {region: "9"},
        "countries not known": {region: "steamrow"},
        "countries in another format": {region: "odd"},
        "unknown region": {region: "77"},
        "not a region": {region: "constructor"},
        "gift": {region: "25"},
        "region of accounts": {region: "412"},
        "account": {account: true},
        "account or not?": {account: undefined},
        "another product": {otherProduct: true},
        "other edition": {edition: "3819"},
        "unknown edition": {edition: "9"},
        "other platform": {activationPlatform: "ea"},
        "bought on Steam itself": {isFirstParty: true},
        "Steam": {merchantName: "Steam"},
        "shop that only serves Germany": {merchant: 2},
        "shop with another format": {merchant: 3},
        "unknown shop": {merchant: 9},
        "not in stock": {dispo: 0},
        "no cards": {allowCard: false},
        "price of 0": {priceCard: 0},
        "price as text": {priceCard: "5"},
        "coupon that can't be shown": {voucher_code: "ask the shop"},
    })) {
        assert.equal(best([key(5, more), right])?.price, 40, name);
        assert.equal(best([key(5, more)].concat(key(1, {region: "9"}))), null, name);
    }
    assert.equal(best([key(41), right, key(42)])?.price, 40);
    assert.equal(best([key(5, {region: "asia"}), right])?.price, 5);
    assert.equal(best([key(5, {merchant: 2}), right], "DE")?.price, 5);
    assert.equal(best([key(5, {isOfficial: true}), right])?.price, 5); // other official shops sell keys
    assert.equal(best([key(5, {id: 77}), right], "SG", ["77"])?.price, 40);
    // By the price that is paid, not the one without fees
    assert.equal(best([key(12, {price: 5}), key(11, {price: 10})])?.price, 11);
    // A country that the page doesn't know, also not for keys that work everywhere
    assert.equal(best([right], "AQ"), null);
    assert.equal(best([]), null);
});

const UNREADABLE = {
    "another page": "<title>AllKeyShop</title><h1>Elden Ring</h1>",
    "no data": gamePage([], {script: ""}),
    "data twice": gamePage([], {script: scriptOf(gameData([key(5)])).repeat(2)}),
    "code instead of data": gamePage([], {script: "<script id=\"aks-offers-js-extra\">\nvar gamePageTrans = {prices: (() => { throw 1; })()};\n</script>"}),
    "cut off": gamePage([key(5)]).slice(0, -900),
    "no offers in there": gamePage([], {script: scriptOf({...gameData([]), prices: undefined})}),
    "no countries": gamePage([], {script: scriptOf(gameData([key(5)], {activation: {}}))}),
    "offers in another format": gamePage([key(5, {account: undefined}), key(6, {region: "odd"})]),
    "regions in another format": gamePage([], {script: scriptOf(gameData([key(5)], {regions: undefined}))}),
};

test("page: data that can't be read is not the same as no offers", () => {
    for (const [name, html] of Object.entries(UNREADABLE)) {
        assert.equal(readGamePage(html), null, name);
    }
    const lists = {regions: [], merchants: [], editions: []}; // as PHP writes them
    assert.deepEqual(readGamePage(gamePage([], {script: scriptOf(gameData([], lists))})).offers, []);
});

test("search: the same name only, and never an offer from there", () => {
    const found = findProduct([product(), ...OTHERS], "ELDEN RING™");
    assert.deepEqual(found, {url: PAGE, released: "2022-02-24", excluded: ["134234935"]});
    assert.equal(findProduct([...OTHERS].reverse().concat(product()), "ELDEN RING").url, PAGE);
    assert.equal(findProduct(OTHERS, "ELDEN RING"), null);

    // Shown as GLOBAL, but named a gift
    const lego = findProduct([{...OTHERS[2], extended_match: false}], "LEGO® Marvel™ Superheroes");
    assert.deepEqual(lego.excluded, ["77"]);
    assert.equal(findProduct([OTHERS[2]], "LEGO Marvel Superheroes"), null);
    assert.deepEqual(findProduct([product({offers: [{...gift, region: {name: "Steam"}, original_name: "Elden Ring Steam Key"}]})], "Elden Ring").excluded, []);

    for (const more of [
        {type: "dlc"}, {operating_system: {id: "ps5"}}, {activation_platforms: [{slug: "gog"}]}, {activation_platforms: undefined},
        {extended_match: true}, {extended_match: undefined}, {link: "https://evil.test/blog/buy-elden-ring-cd-key-compare-prices/"},
        {link: PAGE.replace("cd-key", "steam-account")}, {name: undefined},
    ]) {
        assert.equal(findProduct([product(more)], "ELDEN RING"), null, JSON.stringify(more));
    }
    assert.equal(findProduct([product(), product({link: link("elden-ring-2")})], "Elden Ring"), null); // which one?
    assert.equal(findProduct([null, 1, {}], "Elden Ring"), null);
    assert.equal(findProduct([product({name: "™"})], "™"), null);
});

test("the same game: name, and a company or the release date", () => {
    const found = {url: PAGE, released: "", excluded: []};
    const same = (steam, page, more) => isSameGame({...steamGame, ...steam}, {...found, ...more}, read([], page));
    assert.ok(same());
    assert.ok(same({companies: []}));
    assert.ok(same({}, {released: "Unknown"}));
    assert.ok(same({companies: []}, {released: "2022"}, {released: "2022-02-25"}));
    assert.ok(!same({}, {name: "Elden Ring Nightreign"}));
    assert.ok(!same({companies: ["Other Ltd"], released: "24 Feb, 2012"}));
    assert.ok(!same({companies: [""], released: "2022"}, {developer: "", publisher: "", released: "2022"}));
    assert.equal(normalizeName("Pokémon™: Let’s Go & Win!"), "pokemon lets go and win");
    assert.notEqual(normalizeName("Portal"), normalizeName("Portal 2"));
});

test("only pages for PC keys on AllKeyShop", () => {
    for (const url of [PAGE, PAGE.replace("/blog/", "/blog/en-gb/")]) {
        assert.equal(getGameUrl(`${url}?x=1#y`), url);
    }
    for (const url of [
        PAGE.replace("https", "http"), PAGE.replace("www.", ""), PAGE.replace("www.allkeyshop.com", "www.allkeyshop.com.evil.test"),
        PAGE.replace("www", "user@www"), PAGE.replace("cd-key-", "ps5-"), "https://www.allkeyshop.com/redirection/offer/eur/1", "", null, {},
    ]) {
        assert.equal(getGameUrl(url), null, String(url));
    }
});

test("a price: one search and one page, as ordinary requests", async () => {
    const get = start();
    assert.deepEqual(await get(), {
        status: "ok", price: 30, currency: "EUR", region: "SG", stock: null, url: PAGE, coupon: "CODE12", fetchedAt: clock,
    });
    assert.deepEqual(requests.map(({kind}) => kind), ["steam", "search", "page"]);
    const [steam, search, page] = requests.map(({url}) => new URL(url));
    assert.equal(steam.searchParams.get("l"), "english");
    assert.equal(search.origin + search.pathname, "https://www.allkeyshop.com/api/v2-1-250304/vakrs_catalogv2.php");
    assert.equal(search.searchParams.get("search_name"), "ELDEN RING");
    assert.equal(page.href, PAGE);
    for (const {init} of requests) {
        assert.equal(init.credentials, "omit");
        assert.deepEqual([init.headers, init.method, init.body], [undefined, undefined, undefined]);
    }
    assert.equal(requests[2].init.redirect, "error");
    assert.equal(outcome(), "price");
    assert.equal((await start()("DE")).price, 29);
});

test("pounds and dollars for the United Kingdom and the United States", async () => {
    for (const [country, currency, locale] of [["GB", "GBP", "en-gb/"], ["US", "USD", "en-us/"], ["DE", "EUR", ""]]) {
        const result = await start({page: gamePage([key(30)], {currency})})(country);
        const url = PAGE.replace("/blog/", `/blog/${locale}`);
        assert.deepEqual([result.currency, result.url, requests[2].url], [currency, url, url]);
    }
    // Another currency than expected
    const result = await start({page: gamePage([key(30)])})("GB");
    assert.deepEqual([result, outcome()], [NOT_FOUND, "unreadable"]);
});

test("kept for an hour, also after a restart, and the same game is asked for once", async () => {
    let get = start();
    await Promise.all([get(), get(), get()]);
    assert.deepEqual([count("search"), count("page")], [1, 1]);
    get = restart();
    clock += 59 * MINUTE;
    assert.equal((await get()).status, "ok");
    assert.equal(toAllKeyShop(), 2);
    clock += 2 * MINUTE;
    await get();
    assert.deepEqual([count("search"), count("page"), count("steam")], [2, 2, 1]); // Steam's answer is kept longer
    await get("DE");
    assert.equal(count("page"), 3);

    // No key, no offers or not readable: an hour too
    for (const [page, last, seen] of [
        [gamePage([key(1, {region: "9"})]), "no_key", 1],
        [gamePage([]), "no_offers", undefined],
        [UNREADABLE["no data"], "unreadable", undefined],
    ]) {
        get = start({page});
        assert.deepEqual([await get(), outcome(), state.stored.allkeyshopLastLookup.seen], [NOT_FOUND, last, seen]);
        assert.equal(state.stored.allkeyshopPausedUntil, undefined);
        clock += 59 * MINUTE;
        await get();
        assert.equal(count("page"), 1);
        clock += 2 * MINUTE;
        await get();
        assert.equal(count("page"), 2);
    }

    // No such game: 6 hours
    get = start({products: OTHERS});
    assert.deepEqual([await get(), outcome()], [NOT_FOUND, "no_game"]);
    clock += 5.9 * HOUR;
    await get();
    assert.deepEqual([count("search"), count("page")], [1, 0]);
    clock += 0.2 * HOUR;
    await get();
    assert.equal(count("search"), 2);
});

test("games are looked up one after the other", async () => {
    let open = 0;
    const slow = body => () => {
        assert.equal(++open, 1);
        return new Promise(resolve => setTimeout(() => { open--; resolve(json(body)); }, 20));
    };
    const get = start({reply: {search: slow({products: [product()]}), page: slow(cheapest())}});
    const results = await Promise.all([1, 2, 3].map(appid => get("SG", appid)));
    assert.deepEqual([results.map(({price}) => price), count("page")], [[30, 30, 30], 3]);
});

test("nothing is shown for a gift that the page doesn't mark, another game or DLC", async () => {
    assert.deepEqual([await start({page: gamePage([key(1.44, {id: 134234935})])})(), outcome()], [NOT_FOUND, "no_key"]);
    assert.deepEqual([await start({page: gamePage([key(1)], {name: "Elden Ring Nightreign"})})(), outcome()], [NOT_FOUND, "no_game"]);
    assert.deepEqual(await start({steam: appDetails({type: "dlc"})})(), NOT_FOUND);
    assert.equal(toAllKeyShop(), 0);
});

test("refused or not reachable: no requests for an hour, or for longer if it says so", async () => {
    const answer = (...args) => () => json(...args);
    const offline = () => { throw new TypeError("Failed to fetch"); };
    const check = "<title>Just a moment...</title>";
    for (const [name, reply, minutes, last, status] of [
        ["403", {search: answer("no", 403)}, 60, "refused", 403],
        ["429", {search: answer("no", 429, {"retry-after": "60"})}, 60, "refused", 429],
        ["429 with a longer time", {search: answer("no", 429, {"retry-after": "7200"})}, 120, "refused", 429],
        ["503", {search: answer("no", 503)}, 60, "refused", 503],
        ["verification", {search: answer(check)}, 60, "refused", 200],
        ["not the data", {search: answer("0")}, 60, "refused", 200],
        ["offline", {search: offline}, 60, "unreachable"],
        ["page 403", {page: answer("no", 403)}, 60, "refused", 403],
        ["page 429", {page: answer("no", 429, {"retry-after": "7200"})}, 120, "refused", 429],
        ["page with a verification", {page: answer(check)}, 60, "refused", 200],
        ["page of Cloudflare", {page: answer(cheapest(), 200, {"cf-mitigated": "challenge"})}, 60, "refused", 200],
        ["page not reachable, or moved", {page: offline}, 60, "unreachable"],
    ]) {
        let get = start({reply});
        assert.deepEqual(await get(), NOT_FOUND, name); // not shown, other sources are not affected
        assert.deepEqual([outcome(), state.stored.allkeyshopLastLookup.status], [last, status], name);
        const before = toAllKeyShop();
        assert.equal(before, reply.search ? 1 : 2, name); // no second try
        get = restart();
        clock += (minutes - 1) * MINUTE;
        for (const appid of [APPID, 1, 2]) {
            assert.deepEqual(await get("SG", appid), {status: "auth_required", reason: "not_set_up"}, name); // not shown either
        }
        assert.equal(toAllKeyShop(), before, name);
        clock += 2 * MINUTE;
        await get();
        assert.equal(toAllKeyShop(), 2 * before, name);
    }
    // A game with such a name is not a refusal
    assert.equal((await start({page: gamePage([key(30)], {title: "Buy Access Denied Steam Key"})})()).price, 30);

    const date = new Date(clock + 3 * HOUR);
    assert.equal(getPauseEnd(date.toUTCString(), clock), Math.floor(date.getTime() / 1000) * 1000);
    assert.equal(getPauseEnd("soon", clock), clock + HOUR);
    assert.equal(getPauseEnd("99999999999", clock), clock + 7 * 24 * HOUR);
});

test("Steam failing is not a reason to leave AllKeyShop alone", async () => {
    const get = start({reply: {steam: () => json("", 500)}});
    assert.deepEqual([await get(), outcome(), toAllKeyShop()], [NOT_FOUND, "steam", 0]);
    assert.equal(state.stored.allkeyshopPausedUntil, undefined);
});

test("only outside China, when it is turned on and allowed", async () => {
    assert.deepEqual(sourcesFor("CN"), ["steampy", "cdkeynogap"]);
    assert.deepEqual(sourcesFor("SG"), ["allkeyshop"]);
    assert.deepEqual(sourcesFor("DE"), ["ggdeals", "allkeyshop"]);
    assert.deepEqual(sourcesFor(null), []);
    for (const country of ["CN", null, "", "XYZ"]) {
        assert.deepEqual(await start()(country), NOT_FOUND);
        assert.deepEqual(requests, []);
    }
    for (const options of [{stored: {}}, {origins: []}]) {
        assert.deepEqual(await start(options)(), {status: "auth_required", reason: "not_set_up"});
        assert.deepEqual(requests, []);
    }
    const {default: manifest} = await import("../../../../scripts/tools/manifest.mjs");
    assert.ok(manifest.optional_host_permissions.includes(ORIGIN));
    assert.ok(!JSON.stringify([manifest.host_permissions, manifest.content_scripts]).includes("allkeyshop"));
    assert.deepEqual(manifest.permissions, ["storage", "declarativeNetRequestWithHostAccess"]);
});

if (process.env.ALLKEYSHOP_SAMPLE) {
    test("the real page of Elden Ring, compared with what it showed for Singapore", async () => {
        const html = await readFile(process.env.ALLKEYSHOP_SAMPLE, "utf8");
        const page = readGamePage(html);
        assert.deepEqual([page.name, page.currency, page.offers.length, page.countries.length], ["Elden Ring", "EUR", 153, 250]);
        assert.deepEqual([page.companies, page.released], [["Fromsoftware", "Fromsoftware"], "24 February 2022"]);
        assert.ok(isSameGame(steamGame, findProduct([product()], "ELDEN RING"), page));

        // The first offers, as the site itself wrote them into its table
        const text = node => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
        const rows = [...new JSDOM(html).window.document.querySelectorAll("#offerTable > tbody > tr")].filter(row => row.querySelector(".offers-merchant-name"));
        assert.equal(rows.length, 14);
        for (const row of rows) {
            const link = row.querySelector(".offers-price-card .offers-price-link");
            const offer = page.offers.find(({id}) => id === /\/offer\/eur\/(\d+)/.exec(link.href)[1]);
            const says = [...row.querySelector(".offers-region-cell .offers-activation").classList].find(name => name.includes("--"));
            const isGift = row.querySelector(".offers-kind") !== null;
            const knows = offer.activation === null || offer.activation.length > 0;
            const activates = offer.activation === null || offer.activation.includes("SG");
            assert.deepEqual(
                [text(row.querySelector(".merchantCell .offers-merchant-name")), text(link), text(row.querySelector(".offer-coupon__code")) || null, says, isGift],
                [offer.merchant, `${offer.price.toFixed(2)}€`, offer.coupon, `offers-activation--${activates ? "yes" : knows ? "no" : "unknown"}`, !offer.isKey]
            );
        }

        const result = await start({page: html})();
        assert.deepEqual([result.price, result.currency, result.coupon, outcome()], [33.68, "EUR", "SEAL17AKS", "price"]);
        for (const country of ["SG", "DE", "US", "TR", "ZA", "AQ"]) {
            const {id, merchant, price, coupon} = findBestKey(page, country) ?? {};
            console.log(`     ${country}: ${id ? [id, merchant, price, coupon].join(" ") : "no key"}`);
        }
    });
}

let failed = 0;
for (const [name, fn] of tests) {
    try {
        await fn();
        console.log(`PASS ${name}`);
    } catch (error) {
        failed++;
        console.log(`FAIL ${name}\n${error?.stack ?? error}`);
    }
}
console.log(`${tests.length - failed}/${tests.length} tests passed${process.env.ALLKEYSHOP_SAMPLE ? "" : ", the real page was not read"}`);
process.exit(failed ? 1 : 0); // limits of the requests are still running
