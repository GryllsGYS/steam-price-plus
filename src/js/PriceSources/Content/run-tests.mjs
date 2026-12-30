// Runs the price features in jsdom with stubbed price requests.
// Run with: node src/js/PriceSources/Content/run-tests.mjs

import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import sveltePlugin from "esbuild-svelte";
import {sveltePreprocess} from "svelte-preprocess";
import {JSDOM} from "jsdom";

const here = path.dirname(fileURLToPath(import.meta.url));

const root = path.join(here, "../../../..");
const locale = async code => JSON.parse(await readFile(path.join(root, `src/localization/compiled/${code}.json`), "utf8"));

// The extension messaging and storage are not under test
const stubs = {
    "./fetchPrice": `
        export const fetchPrice = (provider, query) => globalThis.fetchPriceStub(provider, query);
        export const optionsUrl = () => "https://example.test/options";
        export const safeHttpUrl = url => /^https?:/.test(url ?? "") ? url : null;
    `,
    "@Core/Localization/Localization": `
        export default class Localization { static init = async () => {}; }
        export const L = (key, values = {}) => Object.entries(values).reduce(
            (text, [name, value]) => text.replaceAll("__" + name + "__", String(value)),
            globalThis.locale.strings[key] ?? "<<missing text>>"
        );
    `,
    "@Core/Storage/Settings.svelte": `
        export const SettingsStore = {init: async () => {}};
        export default globalThis.settings;
    `,
    "@Content/Facades/AugmentedSteamApiFacade": `export default {
        fetchPrices: async (country, apps, subs, bundles) => globalThis.fetchItad({apps, subs, bundles}),
    };`,
    "@Content/Facades/SteamStoreApiFacade": "export default {};",
    "@Content/Facades/ITADApiFacade": "export default {};",
    "@Core/Html/HtmlParser": "export default {};",
};

const bundle = await build({
    stdin: {
        contents: `
            export {mount, unmount, flushSync} from "svelte";
            export {default as FStorePrices} from "./FStorePrices";
            export {default as FWishlistPriceSources} from "./FWishlistPriceSources";
            export {default as CurrencyManager} from "@Content/Modules/Currency/CurrencyManager";
            export {default as SelectorMap} from "@Content/SelectorMap";
            export {default as PriceBox} from "./PriceBox.svelte";
            export {getLowest} from "./rules";
            export {parsePrice} from "./steamPage";
            export {setLanguage} from "./strings";
        `,
        resolveDir: here,
    },
    bundle: true,
    write: false,
    outdir: "out",
    format: "iife",
    globalName: "ui",
    footer: {js: "window.ui = ui;"},
    conditions: ["browser"],
    tsconfig: path.join(root, "tsconfig.json"),
    plugins: [{
        name: "stubs",
        setup(b) {
            b.onResolve({filter: /.*/}, args => args.path in stubs ? {path: args.path, namespace: "stub"} : undefined);
            b.onLoad({filter: /.*/, namespace: "stub"}, args => ({contents: stubs[args.path]}));
            b.onResolve({filter: /^extension:/}, args => ({path: args.path, external: true}));
        }
    }, sveltePlugin({preprocess: sveltePreprocess(), compilerOptions: {css: "injected"}})],
    logLevel: "error",
});
const script = bundle.outputFiles.find(f => f.path.endsWith(".js")).text;
const locales = {"zh-CN": await locale("zh-CN"), en: await locale("en")};

/** A page with the components loaded. Prices are what `prices` says, sources missing there never answer. */
function openPage(body, {
    language = "zh-CN", settings = {}, prices = {}, itad = () => ({prices: {}, bundles: []}),
    account = "CNY", chosen = account, rates // currencies of the account and to convert to
} = {}) {
    const {window} = new JSDOM(`<!doctype html><head><meta itemprop="priceCurrency" content="CNY"></head><body>${body}</body>`, {
        runScripts: "outside-only",
        pretendToBeVisual: true,
        url: "https://store.steampowered.com/app/1/",
    });
    window.settings = {
        language: language === "en" ? "english" : "schinese",
        openinnewtab: false,
        showlowestprice: true,
        showlowestprice_onwishlist: true,
        showallstores: true,
        excluded_stores: [],
        showlowestpricecoupon: true,
        ...settings
    };
    window.locale = locales[language];
    window.requests = [];
    window.itadRequests = [];
    window.fetchPriceStub = (provider, query) => {
        window.requests.push(`${provider}/${query.appid}`);
        return prices[provider] ? Promise.resolve(prices[provider]) : new Promise(() => {});
    };
    window.fetchItad = params => {
        window.itadRequests.push(params);
        return itad(params);
    };
    window.eval(script);
    window.ui.setLanguage(language);
    Object.assign(window.ui.CurrencyManager, {storeCurrencyCode: account, customCurrencyCode: chosen, _rates: rates});
    return window;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = node => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

const offer = (price, more = {}) => ({status: "ok", price, currency: "CNY", region: "CN", stock: null, url: "https://example.test/o", fetchedAt: 0, ...more});
const notFound = {status: "not_found", url: "https://example.test/n"};
const error = {status: "error", message: "boom"};
const auth = {status: "auth_required"};

const money = (amount, currency = "CNY") => ({amount, amountInt: Math.round(amount * 100), currency});
const current = (amount, cut = 0, more = {}) => ({
    price: money(amount), cut, voucher: null, drm: [], shop: {id: 1, name: "Current Shop"}, url: "https://example.test/c", ...more
});
const low = (amount, cut = 0, more = {}) => ({
    price: money(amount), cut, shop: {id: 2, name: "Low Shop"}, timestamp: "2026-02-21T00:00:00Z", ...more
});
const overview = (current, lowest, more = {}) => ({
    current, lowest, bundled: 0, urls: {info: "https://example.test/info", history: "https://example.test/history"}, ...more
});
const itadOk = data => ({status: "ok", data});

/** The box as lines of text, by group */
function read(node) {
    const lines = selector => [...node.querySelectorAll(`${selector} > .label`)].map(label => {
        let line = clean(label);
        for (let next = label.nextElementSibling; next && !next.matches(".label"); next = next.nextElementSibling) {
            line += ` ${clean(next)}`;
        }
        return line.trim();
    });
    return {shops: lines(".shops"), keys: lines(".keys")};
}

function render(props, options) {
    const window = openPage("", options);
    window.ui.mount(window.ui.PriceBox, {target: window.document.body, props});
    window.ui.flushSync();
    return {window, body: window.document.body, ...read(window.document.body)};
}

function testShopLines() {
    const date = new Date("2026-02-21T00:00:00Z").toLocaleDateString();

    let r = render({itad: itadOk(overview(current(113.96, 56), low(95.59, 63)))});
    assert.deepEqual(r.shops, [
        "当前最低： ¥ 113.96 -56% 在 Current Shop",
        `历史最低： ¥ 95.59 -63% 在 Low Shop ${date}`,
    ]);
    assert.deepEqual(r.keys, []);
    assert.deepEqual([...r.body.querySelectorAll("a")].map(a => a.href), [
        "https://example.test/info", "https://example.test/c", "https://example.test/history",
    ]);

    // One line if both prices are the same, or the recorded low is outdated
    for (const price of [265.95, 270]) {
        r = render({itad: itadOk(overview(current(265.95, 33), low(price, 33)))});
        assert.deepEqual(r.shops, ["新历史最低： ¥ 265.95 -33% 在 Current Shop"]);
    }
    r = render({itad: itadOk(overview(current(259), low(259)))});
    assert.deepEqual(r.shops, ["当前最低： ¥ 259.00 在 Current Shop"]);

    // Not on sale now, but it has been cheaper
    r = render({itad: itadOk(overview(current(259), low(95.59, 63)))});
    assert.deepEqual(r.shops, ["当前最低： ¥ 259.00 在 Current Shop", `历史最低： ¥ 95.59 -63% 在 Low Shop ${date}`]);

    // Prices in different currencies can't be the same
    r = render({itad: itadOk(overview(current(10, 5), low(10, 5, {price: money(10, "USD")})))});
    assert.equal(r.shops.length, 2);

    r = render({itad: itadOk(overview(null, low(10)))});
    assert.equal(r.shops.length, 1);
    assert.match(r.shops[0], /^历史最低：/);
    console.log("PASS current and historical low are one line when they are the same");

    r = render({itad: itadOk(overview(
        current(1213.96, 56, {voucher: "SAVE<b>", drm: [{id: 61, name: "Steam"}, {id: 1000, name: "Drm Free"}], shop: {id: 1, name: "<i>GOG"}}),
        low(1095.59, 63),
        {bundled: 3}
    ))});
    assert.equal(r.shops[0], "当前最低： ¥ 1,213.96 -56% 可用优惠 SAVE<b> 在 <i>GOG (Drm Free)");
    assert.equal(r.shops[2], "在捆绑包中： 3 次");
    assert.equal(r.body.querySelector("i, b"), null);
    console.log("PASS vouchers, other DRM and the number of bundles are kept");
}

function testKeyLines() {
    const itad = itadOk(overview(current(113.96, 56), low(95.59, 63)));
    let r = render({itad, offers: {steampy: offer(99, {stock: 3}), cdkeynogap: offer(1108)}, lowest: ["steampy"]});
    assert.deepEqual(r.keys, ["SteamPY： ¥ 99.00 最低 库存 3", "CdkeyNoGap： ¥ 1,108.00"]);
    assert.doesNotMatch(clean(r.body), /国区|区域/);
    assert.ok([...r.body.querySelectorAll(".keys a")].every(a => a.href === "https://example.test/o" && a.target === "_blank"));

    r = render({itad, offers: {steampy: notFound, cdkeynogap: offer(108)}});
    assert.deepEqual(r.keys, ["CdkeyNoGap： ¥ 108.00"]);

    r = render({itad, offers: {steampy: notFound, cdkeynogap: notFound}});
    assert.equal(r.shops.length, 2);
    assert.equal(r.body.querySelector(".keys"), null);

    for (const missing of [{status: "not_found"}, null]) {
        r = render({itad: missing, offers: {steampy: offer(99), cdkeynogap: undefined}});
        assert.equal(r.body.querySelector(".shops"), null);
        assert.equal(r.body.querySelector(".box.itad"), null);
        assert.deepEqual(r.keys, ["SteamPY： ¥ 99.00", "CdkeyNoGap： 加载中…"]);
    }

    r = render({itad: null, offers: {steampy: notFound, cdkeynogap: notFound}});
    assert.equal(r.body.querySelector("*:not(style)"), null);

    r = render({itad: error, offers: {steampy: auth, cdkeynogap: error}});
    assert.deepEqual(r.shops, ["当前最低： 错误：boom"]);
    assert.deepEqual(r.keys, ["SteamPY： 需要登录 前往设置", "CdkeyNoGap： 错误：boom"]);
    assert.equal(r.body.querySelector(".auth a").href, "https://example.test/options");

    // The currency is that of the offer
    r = render({itad: null, offers: {steampy: notFound, cdkeynogap: offer(9.5, {currency: "EUR"})}});
    assert.deepEqual(r.keys, ["CdkeyNoGap： 9,50€"]);
    console.log("PASS sources without an offer are left out and the others move up");
}

function testEnglish() {
    let r = render({
        itad: itadOk(overview(current(5, 50), low(5, 50))),
        offers: {steampy: offer(4, {stock: 3}), cdkeynogap: auth},
        lowest: ["steampy"]
    }, {language: "en"});
    assert.deepEqual(r.shops, ["New historical low: ¥ 5.00 -50% at Current Shop"]);
    assert.deepEqual(r.keys, ["SteamPY: ¥ 4.00 Lowest 3 in stock", "CdkeyNoGap: Sign-in required open options"]);
    r = render({itad: itadOk(overview(current(5), low(4))), offers: {steampy: undefined, cdkeynogap: error}}, {language: "en"});
    assert.match(r.shops.join(), /^Current best: .*Historical low: /);
    assert.deepEqual(r.keys, ["SteamPY: Loading...", "CdkeyNoGap: Error: boom"]);
    console.log("PASS other languages use the upstream texts, and English for new ones");
}

/** AllKeyShop only has prices in three currencies */
function testConverted() {
    const result = offer(28.76, {currency: "EUR", coupon: "AKS$&12"});
    const show = (props, options) => {
        const window = openPage("", {account: "SGD", rates: {EUR: {SGD: 1.5}}, ...options});
        window.ui.mount(window.ui.PriceBox, {target: window.document.body, props: {itad: null, hasRates: true, ...props}});
        window.ui.flushSync();
        return {keys: read(window.document.body).keys};
    };
    let {keys} = show({offers: {allkeyshop: result}});
    assert.deepEqual(keys, ["AllKeyShop： 28,76€ (S$43.14) 优惠码 AKS$&12"]);
    ({keys} = show({offers: {allkeyshop: result}}, {language: "en"}));
    assert.deepEqual(keys, ["AllKeyShop: 28,76€ (S$43.14) code AKS$&12"]);

    // Rates that are not there yet, or don't have the currency. Other sources as before.
    const plain = offer(28.76, {currency: "EUR"});
    assert.deepEqual(show({offers: {allkeyshop: plain}, hasRates: false}).keys, ["AllKeyShop： 28,76€"]);
    assert.deepEqual(show({offers: {allkeyshop: {...plain, currency: "GBP"}}}).keys, ["AllKeyShop： £28.76"]);
    assert.deepEqual(show({offers: {allkeyshop: {...plain, currency: "SGD"}}}).keys, ["AllKeyShop： S$28.76"]);
    assert.deepEqual(show({offers: {ggdeals: plain}}).keys, ["GG.deals： 28,76€"]);
    console.log("PASS prices of AllKeyShop are converted, with the coupon");
}

const RATES = {CNY: {USD: 0.125}, SGD: {USD: 0.75}, EUR: {USD: 1.25, SGD: 1.5, CNY: 8}, USD: {CNY: 8, SGD: 1.25}};
const withoutBrackets = lines => lines.map(line => line.replaceAll(/ \([^)]*\)/g, ""));

/** "View in currency" in the options */
function testChosenCurrency() {
    const itad = itadOk(overview(current(110.4, 56), low(96, 63)));
    const offers = {steampy: offer(99, {stock: 3}), cdkeynogap: offer(88.8), ggdeals: offer(80), allkeyshop: offer(72)};
    const show = (options, props) => render({itad, offers, lowest: ["allkeyshop"], hasRates: true, ...props}, {rates: RATES, ...options});

    const auto = show();
    assert.doesNotMatch(clean(auto.body), /\(/);
    assert.equal(auto.body.querySelector(".converted, .alt"), null);

    const usd = show({chosen: "USD"});
    assert.match(usd.shops[0], /^当前最低： ¥ 110\.40 \(\$13\.80\) -56% 在 Current Shop$/);
    assert.match(usd.shops[1], /^历史最低： ¥ 96\.00 \(\$12\.00\) -63% 在 Low Shop /);
    assert.deepEqual(usd.keys, [
        "SteamPY： ¥ 99.00 ($12.38) 库存 3",
        "CdkeyNoGap： ¥ 88.80 ($11.10)",
        "GG.deals： ¥ 80.00 ($10.00)",
        "AllKeyShop： ¥ 72.00 ($9.00) 最低",
    ]);
    assert.ok(usd.body.querySelector(".converted"));
    assert.deepEqual([withoutBrackets(usd.shops), withoutBrackets(usd.keys)], [auto.shops, auto.keys]);

    // The account's own currency is the same as detecting it
    assert.equal(show({chosen: "CNY"}).body.innerHTML, auto.body.innerHTML);
    console.log("PASS chosen currency: every price is followed by the converted one, detecting it changes nothing");

    // Three currencies: account, offer and choice. Only the last one is in brackets.
    const single = {itad: itadOk(overview(current(20, 10, {price: money(20, "SGD")}), null))};
    const three = more => ({...single, offers: {allkeyshop: offer(28.76, {currency: "EUR", coupon: "AKS12", ...more})}, lowest: []});
    let r = show({account: "SGD", chosen: "USD"}, three());
    assert.deepEqual(r.shops, ["当前最低： S$20.00 ($15.00) -10% 在 Current Shop"]);
    assert.deepEqual(r.keys, ["AllKeyShop： 28,76€ ($35.95) 优惠码 AKS12"]);
    r = show({account: "SGD"}, three());
    assert.deepEqual(r.shops, ["当前最低： S$20.00 -10% 在 Current Shop"]);
    assert.deepEqual(r.keys, ["AllKeyShop： 28,76€ (S$43.14) 优惠码 AKS12"]);

    // Already in the chosen currency
    r = show({account: "SGD", chosen: "EUR"}, three());
    assert.deepEqual(r.keys, ["AllKeyShop： 28,76€ 优惠码 AKS12"]);
    r = show({chosen: "USD"}, {itad: itadOk(overview(current(10, 0, {price: money(10, "USD")}), null)), offers: {ggdeals: offer(9, {currency: "USD"})}});
    assert.deepEqual([...r.shops, ...r.keys], ["当前最低： $10.00 在 Current Shop", "GG.deals： $9.00"]);
    console.log("PASS chosen currency: one pair of brackets, and none if the price is in that currency");

    // No rates at all, not for the choice, not for the offer, or a currency that doesn't exist
    for (const [rates, chosen] of [
        [undefined, "USD"], [{}, "USD"], [{CNY: {}}, "USD"], [{CNY: {USD: null}}, "USD"], [{CNY: {SGD: 0.2}}, "USD"],
        [{EUR: {USD: 1.25}}, "USD"], [RATES, "JPY"], [RATES, "XXX"], [{CNY: {XXX: 2}}, "XXX"]
    ]) {
        r = show({rates, chosen});
        assert.deepEqual([r.shops, r.keys], [auto.shops, auto.keys], `${chosen} ${JSON.stringify(rates)}`);
        assert.doesNotMatch(clean(r.body), /NaN|undefined|null|\(/);
    }
    // Not loaded yet
    assert.deepEqual(show({chosen: "USD"}, {hasRates: false}).keys, auto.keys);
    // An offer in a currency that Steam doesn't have
    r = show({chosen: "USD"}, {offers: {allkeyshop: offer(5, {currency: "XXX"})}, lowest: []});
    assert.deepEqual(r.keys, ["AllKeyShop： 5.00 XXX"]);
    console.log("PASS chosen currency: only the original price without a rate");
}

function testLowest() {
    const {getLowest, parsePrice} = openPage("").ui;
    const itad = itadOk(overview(current(110), low(90)));
    const lowest = more => [...getLowest({
        itad,
        offers: {steampy: offer(99, {subid: 7}), cdkeynogap: offer(108)},
        steam: currency => currency === "CNY" ? 12950 : null,
        standardSubid: 7,
        ...more
    })];

    assert.deepEqual(lowest(), ["steampy"]);
    assert.deepEqual(lowest({offers: {steampy: offer(99, {subid: 7}), cdkeynogap: offer(99)}}), ["steampy", "cdkeynogap"]);
    assert.deepEqual(lowest({offers: {steampy: notFound, cdkeynogap: offer(108)}}), ["cdkeynogap"]);
    assert.deepEqual(lowest({offers: {steampy: auth, cdkeynogap: offer(108)}}), ["cdkeynogap"]);

    // Cheaper than only one of Steam and IsThereAnyDeal, or as expensive
    assert.deepEqual(lowest({itad: itadOk(overview(current(98), null))}), []);
    assert.deepEqual(lowest({itad: itadOk(overview(current(99), null))}), []);
    assert.deepEqual(lowest({steam: () => 9900}), []);

    // Something to compare with is missing
    assert.deepEqual(lowest({steam: () => null}), []);
    for (const none of [undefined, null, error, {status: "not_found"}, itadOk(overview(null, low(200)))]) {
        assert.deepEqual(lowest({itad: none}), []);
    }
    assert.deepEqual(lowest({offers: {steampy: undefined, cdkeynogap: offer(50)}}), []);
    assert.deepEqual(lowest({offers: {steampy: offer(50, {subid: 7}), cdkeynogap: undefined}}), []);

    // Different currencies
    assert.deepEqual(lowest({itad: itadOk(overview(current(110, 0, {price: money(110, "USD")}), null))}), []);
    assert.deepEqual(lowest({offers: {steampy: offer(99, {subid: 7}), cdkeynogap: offer(9, {currency: "USD"})}}), []);

    // Another edition is not marked, and neither is a source that is more expensive than it
    assert.deepEqual(lowest({standardSubid: 8}), []);
    assert.deepEqual(lowest({standardSubid: null}), []);
    assert.deepEqual(lowest({offers: {steampy: offer(99), cdkeynogap: offer(108)}}), []);
    assert.deepEqual(lowest({standardSubid: 8, offers: {steampy: offer(99, {subid: 7}), cdkeynogap: offer(98)}}), ["cdkeynogap"]);
    assert.deepEqual(lowest({standardSubid: undefined}), ["steampy"]); // wishlist
    console.log("PASS only keys cheaper than both Steam and IsThereAnyDeal are marked");
}

function testParsePrice() {
    const {parsePrice} = openPage("").ui;

    // As Steam's store service writes them, 2026-12-30. Together these are the currencies of all
    // countries that GG.deals has prices for: Denmark and Sweden have euros on Steam.
    const written = {
        CNY: {"¥110.40": 11040, "¥138.00": 13800, "¥1,129.50": 112950},
        USD: {"$31.99": 3199, "$999.00": 99900, "$1,299.99": 129999},
        GBP: {"£27.99": 2799, "£1,299.99": 129999},
        EUR: {"27,29€": 2729, "34,00€": 3400, "0,99€": 99, "1 299,99€": 129999},
        CHF: {"CHF 31.92": 3192, "CHF 1 200.00": 120000},
        PLN: {"119,99 zł": 11999, "4 300,00 zł": 430000},
        BRL: {"R$95,99": 9599, "R$4.600,00": 460000},
        NOK: {"359,20 kr": 35920, "1.042,20 kr": 104220},
        CAD: {"C$ 41.59": 4159, "C$ 1,500.00": 150000, "CDN$ 41.59": 4159},
        AUD: {"A$ 47.19": 4719, "A$ 1,700.00": 170000},
    };
    for (const [currency, prices] of Object.entries(written)) {
        for (const [text, cents] of Object.entries(prices)) {
            const variants = [text, text.replaceAll(" ", ""), text.replaceAll(" ", "\u00a0"), text.replaceAll(" ", "\u202f"),
                `\n ${text}\t`, text.replace(/^([^\d]+?) ?(?=\d)/, "$1 "), text.replace(/(\d) ?([^\d]+)$/, "$1\u00a0$2")];
            for (const variant of variants) {
                assert.equal(parsePrice(variant, currency), cents, `${JSON.stringify(variant)} in ${currency}`);
            }
            // The same text is not a price in any of the others
            for (const other of [...Object.keys(written), "JPY", "SGD", "HKD", "NZD", "TWD", "SEK", "DKK"]) {
                if (other !== currency) {
                    assert.equal(parsePrice(text, other), null, `${text} in ${other}`);
                }
            }
        }
    }

    // Whole euros
    for (const text of ["27,--€", "27,-- €", "27,--\u00a0€"]) {
        assert.equal(parsePrice(text, "EUR"), 2700);
    }
    assert.equal(parsePrice("1 299,--€", "EUR"), 129900);
    assert.equal(parsePrice("¥110.--", "CNY"), null);

    // Yen has the sign of yuan, but no decimals
    for (const text of ["¥ 1,234", "¥1,234", "¥ 1234", "¥1234", "¥ 110", "¥110"]) {
        assert.equal(parsePrice(text, "CNY"), null, text);
    }
    assert.equal(parsePrice("¥3,872", "JPY"), 387200);
    assert.equal(parsePrice("¥110.40", "JPY"), null);

    // Other dollars, and texts that are no price or more than one
    for (const text of ["S$23.80", "A$ 47.19", "C$ 41.59", "CDN$ 41.59", "HK$ 198.40", "NZ$ 41.59", "NT$ 623.00", "R$95,99",
        "$31.99 USD", "$31,99", "$31.9", "$1299.99", "31.99", "$", "", "Free", "免费", "$31.99$27.99", "$31.99 $27.99"]) {
        assert.equal(parsePrice(text, "USD"), null, text);
    }
    for (const text of ["27.29€", "27,2€", "27€", "27,-€", "27,--", "€27,29", "1.299,99€", "27,29€20,49€", "27,29 kr"]) {
        assert.equal(parsePrice(text, "EUR"), null, text);
    }
    assert.equal(parsePrice("¥110.40", "XXX"), null);
    console.log("PASS Steam prices are read with and without spaces, and only in their own currency");
}

const purchaseBox = (subid, title, cents) => `
    <div class="game_area_purchase_game_wrapper"><div class="game_area_purchase_game">
        <form><input type="hidden" name="subid" value="${subid}"></form>
        <h2 class="title">购买 ${title}</h2>
        <div class="game_purchase_action"><div class="discount_block" data-price-final="${cents}"></div></div>
    </div></div>`;
const storePage = `<div id="game_area_purchase">
    ${purchaseBox(8, "Game 豪华版", 22960)}
    ${purchaseBox(7, "Game", 18760)}
    <div class="game_area_purchase_game_wrapper" data-ds-bundleid="5"><div class="game_area_purchase_game"></div></div>
</div><div id="after"></div>`;

const user = {storeCountry: "CN"};
const context = ({sources = ["steampy", "cdkeynogap"], ...more} = {}) => ({
    appid: 1, appName: "Game", itadReady: Promise.resolve(), sources: Promise.resolve(sources), user, language: null, ...more
});

async function testStorePage() {
    const itad = () => ({
        prices: {
            "sub/7": overview(current(187.6, 30), low(168, 37)),
            "sub/8": overview(current(229.6, 30), low(229.6, 30)),
            "bundle/5": overview(current(300), low(300)),
        },
        bundles: []
    });
    const prices = {steampy: offer(170, {subid: 7, stock: 3}), cdkeynogap: offer(177.6)};
    const boxBefore = (window, selector) => {
        const node = window.document.querySelector(selector).closest(".game_area_purchase_game_wrapper").previousElementSibling;
        return node?.matches(".spp-prices") ? read(node) : null;
    };
    const open = async (options, more, body = storePage) => {
        const window = openPage(body, {prices, itad, ...options});
        await new window.ui.FStorePrices(context(more)).apply();
        await wait(20);
        window.ui.flushSync();
        return window;
    };

    let window = await open();
    assert.deepEqual([...window.itadRequests[0].subs], [8, 7]);
    assert.deepEqual([...window.itadRequests[0].bundles], [5]);
    let main = boxBefore(window, "[value='7']");
    assert.equal(main.shops.length, 2);
    assert.deepEqual(main.keys, ["SteamPY： ¥ 170.00 最低 库存 3", "CdkeyNoGap： ¥ 177.60"]);
    assert.deepEqual(boxBefore(window, "[value='8']"), {shops: ["新历史最低： ¥ 229.60 -30% 在 Current Shop"], keys: []});
    assert.equal(boxBefore(window, "[data-ds-bundleid]").shops.length, 1);
    assert.equal(window.document.querySelectorAll(".spp-prices").length, 3);

    // The purchase area is replaced
    const container = window.document.querySelector(".spp-prices[data-appid]");
    window.document.querySelector("#game_area_purchase").outerHTML = storePage;
    await wait(60);
    assert.equal(window.document.querySelectorAll(".spp-prices").length, 3);
    assert.equal(window.document.querySelector(".spp-prices[data-appid]"), container);
    assert.deepEqual(boxBefore(window, "[value='7']"), main);
    assert.equal(boxBefore(window, "[value='8']").shops.length, 1);
    assert.equal(window.requests.length, 2);
    console.log("PASS store page: keys next to the standard edition, put back when the page is rebuilt");

    // Another package than the one on the page
    window = await open({prices: {...prices, steampy: offer(170, {subid: 8})}});
    assert.doesNotMatch(boxBefore(window, "[value='7']").keys.join(), /最低/);

    // IsThereAnyDeal turned off, failing, without data
    window = await open({settings: {showlowestprice: false}});
    assert.deepEqual(window.itadRequests, []);
    assert.deepEqual(boxBefore(window, "[value='7']"), {shops: [], keys: ["SteamPY： ¥ 170.00 库存 3", "CdkeyNoGap： ¥ 177.60"]});
    assert.equal(window.document.querySelectorAll(".spp-prices").length, 1);

    window = await open({itad: () => ({prices: {}, bundles: []})});
    assert.equal(boxBefore(window, "[value='7']").shops.length, 0);
    assert.equal(boxBefore(window, "[value='7']").keys.length, 2);

    window = openPage(storePage, {prices, itad: () => { throw new Error("offline"); }});
    await assert.rejects(new window.ui.FStorePrices(context()).apply(), /offline/); // logged by applyFeature()
    await wait(20);
    window.ui.flushSync();
    main = boxBefore(window, "[value='7']");
    assert.match(main.shops.join(), /^当前最低： 错误：.*offline$/);
    assert.equal(main.keys.length, 2);

    // Nothing at all
    window = await open({itad: () => ({prices: {}, bundles: []}), prices: {steampy: notFound, cdkeynogap: notFound}});
    assert.equal(window.document.querySelector(".spp-prices").style.display, "none");
    console.log("PASS store page: the sources don't depend on each other");

    // Sub and bundle pages
    window = await open({}, {appid: null}, `<div class="game_area_purchase_game"><input name="subid" value="7"></div>`);
    const box = window.document.querySelector(".spp-prices");
    assert.ok(box.nextElementSibling.matches(".game_area_purchase_game"));
    assert.equal(read(box).shops.length, 2);
    assert.equal(box.querySelector(".keys"), null);
    assert.deepEqual(window.requests, []);
    console.log("PASS sub and bundle pages only have IsThereAnyDeal");
}

/** The currency chosen in the options only adds brackets: nothing else on the pages is different */
async function testChosenCurrencyOnPages() {
    const tiers = [
        {price: money(12, "USD"), games: [{title: "Other"}]},
        {price: money(80, "CNY"), games: [{title: "Game"}]},
    ];
    const itad = ({apps}) => ({
        prices: {
            "sub/7": overview(current(187.6, 30), low(168, 37)),
            // Would not be equal if converted and rounded prices were compared, or if the currency was
            "sub/8": overview(current(229.6, 30), low(229.61, 30)),
            "bundle/5": overview(current(300), low(240)),
            ...Object.fromEntries(apps.map(id => [`app/${id}`, overview(current(113.96, 56), low(95.59, 63))])),
        },
        bundles: apps.length > 0 ? [] : [{page: {name: "Shop"}, title: "Bundle", url: "https://example.test/b", details: "https://example.test/d", expiry: null, tiers}]
    });
    const settings = {rates: RATES, itad, prices: {steampy: offer(170, {subid: 7, stock: 3}), cdkeynogap: offer(177.6)}};
    const boxes = window => [...window.document.querySelectorAll(".spp-prices")].map(read);
    const open = async (body, options, more) => {
        const window = openPage(body, {...settings, ...options});
        await new window.ui.FStorePrices(context(more)).apply();
        await wait(20);
        window.ui.flushSync();
        return window;
    };
    const plain = ({shops, keys}) => ({shops: withoutBrackets(shops), keys: withoutBrackets(keys)});
    const requests = window => JSON.stringify([window.requests, window.itadRequests]);

    const auto = await open(`<div class="apphub_AppName">Game</div>${storePage}`);
    const usd = await open(`<div class="apphub_AppName">Game</div>${storePage}`, {chosen: "USD"});
    assert.deepEqual(boxes(usd).map(plain), boxes(auto));
    assert.equal(requests(usd), requests(auto));
    const [deluxe, main, bundle] = boxes(usd);
    assert.deepEqual(deluxe.shops, ["新历史最低： ¥ 229.60 ($28.70) -30% 在 Current Shop"]);
    assert.match(main.shops[0], /¥ 187\.60 \(\$23\.45\)/);
    assert.match(main.shops[1], /¥ 168\.00 \(\$21\.00\)/);
    assert.deepEqual(main.keys, ["SteamPY： ¥ 170.00 ($21.25) 最低 库存 3", "CdkeyNoGap： ¥ 177.60 ($22.20)"]);
    assert.match(bundle.shops[0], /¥ 300\.00 \(\$37\.50\)/);
    assert.equal(usd.document.querySelectorAll(".lowest:not(.price)").length, 1);

    // Without rates everything is as before
    for (const rates of [undefined, {CNY: {SGD: 1}}]) {
        assert.deepEqual(boxes(await open(storePage, {chosen: "USD", rates})), boxes(auto));
    }
    console.log("PASS chosen currency on store pages: the same requests, lowest price and new low");

    // The list of bundles used to have converted prices only
    const listed = window => [clean(window.document.querySelector(".package_contents")), clean(window.document.querySelector(".game_purchase_price"))];
    let [tierText, price] = listed(auto);
    assert.match(tierText, /（¥ 96\.00）.*（¥ 80\.00）/);
    assert.equal(price, "¥ 80.00");
    [tierText, price] = listed(usd);
    assert.match(tierText, /（\$12\.00）.*（¥ 80\.00 \(\$10\.00\)）/);
    assert.equal(price, "¥ 80.00 ($10.00)");
    [tierText, price] = listed(await open(`<div class="apphub_AppName">Game</div>${storePage}`, {chosen: "USD", rates: undefined}));
    assert.match(tierText, /（\$12\.00）.*（¥ 80\.00）/);
    assert.equal(price, "¥ 80.00");
    console.log("PASS chosen currency in the list of bundles");

    // Sub and bundle pages
    for (const [body, expected] of [
        [`<div class="game_area_purchase_game"><input name="subid" value="7"></div>`, "¥ 187.60 ($23.45)"],
        [`<div class="game_area_purchase_game" data-ds-bundleid="5"></div>`, "¥ 300.00 ($37.50)"],
    ]) {
        const more = {appid: null};
        const [before] = boxes(await open(body, {}, more));
        const [after] = boxes(await open(body, {chosen: "USD"}, more));
        assert.ok(after.shops[0].includes(expected), after.shops[0]);
        assert.deepEqual(plain(after), before);
        assert.deepEqual(boxes(await open(body, {chosen: "USD", rates: {}}, more)), [before]);
    }
    console.log("PASS chosen currency on sub and bundle pages");

    // Wishlist
    const hover = async options => {
        const window = openPage(`<div id="list"></div>`, {...settings, prices: {steampy: offer(99, {stock: 3}), cdkeynogap: offer(108)}, ...options});
        const {wishlist} = window.ui.SelectorMap;
        const classes = selector => selector.split(",")[0].replace(/\[.*/, "").replace(/^a/, "").split(".").filter(Boolean).join(" ");
        window.document.querySelector("#list").innerHTML = `<div data-index="1"><div class="${classes(wishlist.game)}">
            <a class="${classes(wishlist.titleNode)}" href="https://store.steampowered.com/app/1/x">Game</a>
            <div class="${classes(wishlist.prices.parent)}"><div class="${classes(wishlist.prices.current)}">¥129.50</div></div>
        </div></div>`;
        await new window.ui.FWishlistPriceSources(context()).apply();
        window.document.querySelector("[data-index] a").dispatchEvent(new window.MouseEvent("mouseover", {bubbles: true}));
        await wait(220);
        window.ui.flushSync();
        return window;
    };
    const [rowAuto, rowUsd, rowNoRates] = await Promise.all([hover({}), hover({chosen: "USD"}), hover({chosen: "USD", rates: {}})]);
    const [row] = boxes(rowUsd);
    assert.match(row.shops[0], /^当前最低： ¥ 113\.96 \(\$14\.24\) -56%/);
    assert.deepEqual(row.keys, ["SteamPY： ¥ 99.00 ($12.38) 最低 库存 3", "CdkeyNoGap： ¥ 108.00 ($13.50)"]);
    assert.deepEqual([plain(row)], boxes(rowAuto));
    assert.deepEqual(boxes(rowNoRates), boxes(rowAuto));
    assert.equal(requests(rowUsd), requests(rowAuto));
    console.log("PASS chosen currency on the wishlist: the same requests and lowest price");
}

/** Accounts without other sources than IsThereAnyDeal, or with GG.deals */
async function testCountries() {
    const itad = () => ({prices: {"sub/7": overview(current(25), low(20))}, bundles: []});
    const prices = {steampy: offer(1), cdkeynogap: offer(1)};
    const open = async (sources, options) => {
        const window = openPage(storePage, {prices, itad, ...options});
        await new window.ui.FStorePrices(context({sources})).apply();
        const box = window.document.querySelector(".spp-prices[data-appid]");
        window.ui.flushSync();
        const first = clean(box);
        await wait(20);
        window.ui.flushSync();
        return {window, box, first};
    };

    let {window, box, first} = await open([]);
    assert.doesNotMatch(first, /SteamPY|CdkeyNoGap|GG\.deals/); // not even as loading
    assert.equal(read(box).shops.length, 2);
    assert.equal(box.querySelector(".keys"), null);
    assert.ok(box.querySelector(".shops.alone"));
    assert.notEqual(box.style.display, "none");
    assert.deepEqual([...window.requests], []);

    for (const options of [{settings: {showlowestprice: false}}, {itad: () => ({prices: {}, bundles: []})}]) {
        ({window, box} = await open([], options));
        assert.equal(box.querySelector("*:not(style)"), null);
        assert.equal(box.style.display, "none");
        assert.deepEqual([...window.requests], []);
    }

    ({window, box} = await open(undefined));
    assert.equal(read(box).keys.length, 2);
    assert.deepEqual([...window.requests].sort(), ["cdkeynogap/1", "steampy/1"]);
    console.log("PASS without other sources there is only IsThereAnyDeal, and no empty box");

    const url = "https://gg.deals/game/x/";
    const withGgDeals = async (ggdeals, options) => {
        const page = await open(["ggdeals"], {prices: {ggdeals}, ...options});
        return {...page, keys: read(page.box).keys};
    };
    let keys;
    ({window, keys} = await withGgDeals(undefined));
    assert.deepEqual(keys, ["GG.deals： 加载中…"]);
    assert.deepEqual([...window.requests], ["ggdeals/1"]);

    // Cheaper than Steam (187.60) and IsThereAnyDeal (25.00) or not, or another currency
    for (const [result, expected] of [
        [offer(24, {url}), "¥ 24.00 最低"],
        [offer(25, {url}), "¥ 25.00"],
        [offer(24, {url, currency: "EUR"}), "24,00€"],
        [offer(1234.5, {url, currency: "PLN"}), "1 234,50 zł"],
    ]) {
        ({box, keys} = await withGgDeals(result));
        assert.deepEqual(keys, [`GG.deals： ${expected}`]);
        assert.deepEqual([...box.querySelectorAll(".keys a")].map(a => a.href), [url, url]);
    }

    for (const [reason, expected] of [["invalid_key", "密钥无效"], ["unconfirmed_email", "请先验证账号邮箱"]]) {
        ({box, keys} = await withGgDeals({status: "auth_required", reason}));
        assert.deepEqual(keys, [`GG.deals： ${expected} 前往设置`]);
        assert.equal(box.querySelector(".auth a").href, "https://example.test/options");
    }
    for (const nothing of [notFound, {status: "auth_required", reason: "not_set_up"}]) {
        ({box, keys} = await withGgDeals(nothing));
        assert.deepEqual(keys, []);
        assert.equal(box.querySelector(".keys"), null);
        ({box} = await withGgDeals(nothing, {settings: {showlowestprice: false}}));
        assert.equal(box.style.display, "none");
    }
    console.log("PASS GG.deals: offers, the lowest price, a wrong key and nothing to show");
}

async function testWishlist() {
    const itad = ({apps}) => ({
        prices: Object.fromEntries(apps.filter(id => id !== 3).map(id => [`app/${id}`, overview(current(113.96, 56), low(95.59, 63))])),
        bundles: []
    });
    const prices = {steampy: offer(99, {stock: 3}), cdkeynogap: offer(108)};
    const classes = selector => selector.split(",")[0].replace(/\[.*/, "").replace(/^a/, "").split(".").filter(Boolean).join(" ");
    const open = async ({sources, ...options} = {}) => {
        const window = openPage(`<div id="list"></div><p id="outside"></p>`, {prices, itad, ...options});
        const {wishlist} = window.ui.SelectorMap;
        const row = id => `<div data-index="${id}"><div class="${classes(wishlist.game)}" style="margin-bottom: 14px">
            <a class="${classes(wishlist.titleNode)}" href="https://store.steampowered.com/app/${id}/x">Game ${id}</a>
            <div class="${classes(wishlist.prices.parent)}"><div class="${classes(wishlist.prices.current)}">¥129.50</div></div>
        </div></div>`;
        window.document.querySelector("#list").innerHTML = [1, 2, 3].map(row).join("");
        await new window.ui.FWishlistPriceSources(context({sources})).apply();
        return {
            window,
            row: id => window.document.querySelector(`[data-index="${id}"]`),
            boxes: () => [...window.document.querySelectorAll(".spp-prices")],
            over: selector => window.document.querySelector(selector)
                .dispatchEvent(new window.MouseEvent("mouseover", {bubbles: true})),
        };
    };

    let {window, row, boxes, over} = await open();
    await wait(80);
    assert.equal(boxes().length, 0);
    assert.deepEqual([window.requests, window.itadRequests], [[], []]);

    over("[data-index='1'] a");
    await wait(90);
    window.ui.flushSync();
    assert.equal(boxes().length, 1);
    let [box] = boxes();
    assert.equal(row(1).lastElementChild, box);
    assert.equal(box.style.display, "");
    assert.deepEqual([box.style.marginTop, box.style.marginBottom], ["-14px", "14px"]);
    assert.deepEqual(read(box).keys, ["SteamPY： 加载中…", "CdkeyNoGap： 加载中…"]);
    assert.deepEqual([...window.itadRequests[0].apps], [1, 2, 3]); // the whole page at once
    assert.deepEqual([...window.requests], []);

    await wait(120);
    window.ui.flushSync();
    assert.equal(read(box).shops.length, 2);
    assert.deepEqual(read(box).keys, ["SteamPY： ¥ 99.00 最低 库存 3", "CdkeyNoGap： ¥ 108.00"]);

    // Stays open under the pointer, and moves on with it
    over(".spp-prices .keys");
    assert.equal(boxes()[0], box);
    over("[data-index='2'] a");
    assert.equal(row(1).querySelector(".spp-prices"), null);
    assert.equal(boxes().length, 1);
    over("#outside");
    assert.equal(boxes().length, 0);

    // Back to a game that is known, and out of the window
    over("[data-index='1'] a");
    await wait(20);
    window.ui.flushSync();
    assert.equal(read(boxes()[0]).keys[0], "SteamPY： ¥ 99.00 最低 库存 3");
    window.document.documentElement.dispatchEvent(new window.MouseEvent("mouseleave"));
    assert.equal(boxes().length, 0);
    await wait(200);
    assert.deepEqual([...window.requests], ["steampy/1", "cdkeynogap/1"]); // nothing for rows that were only passed
    console.log("PASS wishlist: the box is only there while the pointer is on the row");

    over("[data-index='1'] a");
    [box] = boxes();
    box.remove();
    await wait(60);
    assert.equal(row(1).lastElementChild, box);
    row(1).querySelector("a").href = "https://store.steampowered.com/app/2/";
    row(1).append(window.document.createElement("i"));
    await wait(60);
    assert.equal(boxes()[0].dataset.appid, "2");
    window.document.querySelector("#list").innerHTML = "";
    await wait(60);
    window.document.querySelector("#outside").append("x");
    assert.equal(boxes().length, 0);
    console.log("PASS wishlist: the box follows when the list is rebuilt");

    // No IsThereAnyDeal prices for this game: opens when there is something to show
    ({window, row, boxes, over} = await open());
    over("[data-index='3'] a");
    await wait(100);
    window.ui.flushSync();
    assert.equal(boxes()[0].style.display, "none");
    await wait(120);
    window.ui.flushSync();
    assert.equal(boxes()[0].style.display, "");
    assert.deepEqual(read(boxes()[0]), {shops: [], keys: ["SteamPY： ¥ 99.00 库存 3", "CdkeyNoGap： ¥ 108.00"]});

    for (const [settings, prices, shown] of [
        [{showlowestprice_onwishlist: false}, {steampy: auth, cdkeynogap: offer(108)}, true],
        [{showlowestprice_onwishlist: false}, {steampy: notFound, cdkeynogap: notFound}, false],
    ]) {
        ({window, boxes, over} = await open({settings, prices}));
        over("[data-index='1'] a");
        await wait(220);
        window.ui.flushSync();
        assert.deepEqual(window.itadRequests, []);
        assert.equal(boxes()[0].style.display, shown ? "" : "none");
        assert.equal(boxes()[0].querySelectorAll(".keys > .label").length, shown ? 2 : 0);
    }
    console.log("PASS wishlist: SteamPY and CdkeyNoGap don't depend on IsThereAnyDeal");

    ({window, boxes, over} = await open({sources: []}));
    over("[data-index='3'] a"); // not on IsThereAnyDeal
    await wait(220);
    window.ui.flushSync();
    assert.equal(boxes()[0].style.display, "none");
    assert.equal(boxes()[0].querySelector("*:not(style)"), null);

    over("[data-index='1'] a");
    await wait(220);
    window.ui.flushSync();
    box = boxes().find(box => box.style.display !== "none");
    assert.equal(read(box).shops.length, 2);
    assert.equal(box.querySelector(".keys"), null);
    assert.deepEqual([...window.requests], []);
    console.log("PASS wishlist: without other sources there is only IsThereAnyDeal, and no empty box");

    ({window, boxes, over} = await open({sources: ["ggdeals"], prices: {ggdeals: offer(99)}}));
    over("[data-index='1'] a");
    over("[data-index='2'] a");
    await wait(100);
    assert.deepEqual([...window.requests], []);
    await wait(120);
    window.ui.flushSync();
    assert.deepEqual([...window.requests], ["ggdeals/2"]);
    assert.deepEqual(read(boxes()[0]).keys, ["GG.deals： ¥ 99.00 最低"]);
    console.log("PASS wishlist: GG.deals is asked for the row that the pointer stays on");

    // AllKeyShop only for a game that the user looks at for half a second
    ({boxes, over, window} = await open({sources: ["ggdeals", "allkeyshop"], prices: {ggdeals: offer(99), allkeyshop: offer(98)}}));
    over("[data-index='1'] a");
    await wait(400);
    assert.deepEqual([...window.requests], ["ggdeals/1"]);
    over("[data-index='2'] a");
    await wait(400);
    assert.deepEqual([...window.requests], ["ggdeals/1", "ggdeals/2"]);
    await wait(200);
    window.ui.flushSync();
    assert.deepEqual([...window.requests], ["ggdeals/1", "ggdeals/2", "allkeyshop/2"]);
    assert.deepEqual(read(boxes()[0]).keys, ["GG.deals： ¥ 99.00", "AllKeyShop： ¥ 98.00 最低"]);
    console.log("PASS wishlist: AllKeyShop is asked after half a second");
}

// The country comes from the user's choice, a signed-in page or the last one of
// those. Steam's first page can be a signed-out one for another country.
async function testAccountCountry() {
    const upstream = {
        "webextension-polyfill": "export default globalThis.browserStub;",
        "@Core/Localization/Localization": "export default {init: async () => {}};",
        "@Core/Localization/LanguageFactory": "export default class { createFromLegacy() { return null; } }",
        "@Core/Storage/Settings.svelte": `
            export const SettingsStore = {init: async () => {}};
            export default {override_price: globalThis.overridePrice, showallstores: true, excluded_stores: [], showlowestpricecoupon: true};
        `,
        "@Content/Modules/Context/Context": `
            export default class { constructor(params) { this.user = params.user; } }
            export class ContextParams { constructor(mode, language, user) { this.user = user; } }
        `,
        "@Content/Facades/AugmentedSteamApiFacade": `export default {
            getRates: async to => { globalThis.requests.rates.push(to); return {}; },
            fetchPrices: async country => { globalThis.requests.countries.push(country); return {prices: {}, bundles: []}; },
        };`,
        "@Content/Facades/SteamStoreApiFacade": "export default {getCurrency: async () => 'SGD'};",
        "@Content/Facades/ITADApiFacade": "export default {};",
        "@Core/Environment": "export default {}; export const ContextType = {};",
        "@Core/Background": `export default {
            send: async (action, params) => { globalThis.requests.sources.push(params); return {status: "not_found"}; },
        };`,
        "@Core/ExtensionResources": "export default {};",
    };
    const bundle = await build({
        stdin: {
            contents: `
                export {PriceContext} from "./bootstrap";
                export {fetchPrice} from "./fetchPrice";
                export {default as CurrencyManager} from "@Content/Modules/Currency/CurrencyManager";
                export {default as Prices} from "@Content/Modules/Prices/Prices";
            `,
            resolveDir: here,
        },
        bundle: true,
        write: false,
        format: "iife",
        globalName: "boot",
        footer: {js: "window.boot = boot;"}, // the bundle is strict
        tsconfig: path.join(here, "../../../../tsconfig.json"),
        plugins: [{
            name: "upstream",
            setup(b) {
                b.onResolve({filter: /^(@(Core|Content)\/|webextension-polyfill$)/}, args => upstream[args.path]
                    ? {path: args.path, namespace: "upstream"}
                    : undefined);
                b.onLoad({filter: /.*/, namespace: "upstream"}, args => ({contents: upstream[args.path]}));
            }
        }],
        logLevel: "silent",
    });
    const hydration = await readFile(path.join(here, "../../../scriptlets/PriceHydration.js"), "utf8");

    const storePage = (country, signedIn, currency = "SGD") => ({
        body: `<div id="application_config"
                data-config='{"COUNTRY":"${country}"}'
                data-userinfo='{"logged_in":${signedIn},"country_code":"${country}"}'></div>
            <meta itemprop="priceCurrency" content="${currency}">`,
    });
    // The wishlist's data is only in variables of the page, see PriceHydration.js
    const wishlist = (country, signedIn) => ({
        page: {
            SSR: {hydrated: true},
            Config: {COUNTRY: country, LANGUAGE: "english"},
            UserConfig: {logged_in: signedIn, country_code: country, steamid: "1"},
        },
    });

    let sources; // of the last page
    let overridePrice = "auto"; // the currency chosen in the options
    async function open(stored, {body = "", page, query = ""}) {
        const {window: win} = new JSDOM(`<!doctype html><body>${body}</body>`, {
            runScripts: "outside-only",
            url: `https://store.steampowered.com/app/2050650/${query}`,
        });
        if (page) {
            Object.assign(win, page);
            win.eval(hydration);
            await new Promise(resolve => setTimeout(resolve, 70));
            assert.doesNotMatch(win.document.documentElement.dataset.sppHydrated, /steamid/);
        }
        win.requests = {rates: [], countries: [], sources: []};
        win.overridePrice = overridePrice;
        win.browserStub = {storage: {local: {
            get: async keys => Object.fromEntries([keys].flat().filter(k => k in stored).map(k => [k, stored[k]])),
            set: async items => { Object.assign(stored, items); },
        }}};
        win.eval(bundle.outputFiles[0].text);
        const {PriceContext, fetchPrice, CurrencyManager, Prices} = win.boot;

        const context = new PriceContext(0);
        await context.itadReady;
        await new Prices(context.user).load({apps: [2050650]});
        await fetchPrice("cdkeynogap", {appid: 2050650, title: "x"});

        sources = [...await context.sources];
        const {storeCurrency, customCurrency} = CurrencyManager;
        assert.equal(customCurrency, overridePrice === "auto" ? storeCurrency : overridePrice);
        assert.deepEqual(win.requests.rates.map(to => [...to]), [[...new Set([storeCurrency, customCurrency])]]);
        const result = [win.requests.sources[0].country, win.requests.countries[0], storeCurrency];
        win.close();
        return result;
    }

    const CHOICE = "accountCountryChoice";
    const SEEN = "accountCountrySeen";

    // Signed in: used and remembered
    for (const [country, currency] of [["CN", "CNY"], ["SG", "SGD"], ["DE", "EUR"], ["TR", "USD"], ["CH", "CHF"]]) {
        for (const page of [storePage(country, true), wishlist(country, true)]) {
            const stored = {};
            assert.deepEqual(await open(stored, page), [country, country, currency]);
            assert.deepEqual(stored, {[SEEN]: country});
        }
    }

    // Signed out: the last signed-in country, whatever the page says
    for (const page of [
        storePage("SG", false),
        wishlist("SG", false),
        {...storePage("US", false, "USD"), query: "?cc=us"},
        {...storePage("US", true, "USD"), query: "?cc=us"},
        {body: `<div id="application_config" data-userinfo='{'></div>`},
        {},
    ]) {
        const stored = {[SEEN]: "CN"};
        assert.deepEqual(await open(stored, page), ["CN", "CN", "CNY"]);
        assert.deepEqual(stored, {[SEEN]: "CN"});
    }

    // Never signed in: not known. IsThereAnyDeal has the default of Augmented Steam.
    for (const page of [storePage("SG", false), wishlist("SG", false), {}]) {
        const stored = {};
        assert.deepEqual(await open(stored, page), [null, "US", "USD"]);
        assert.deepEqual(stored, {});
    }

    // The user's own choice comes first; another account is still remembered
    for (const page of [storePage("SG", true), storePage("SG", false), {}]) {
        assert.deepEqual(await open({[CHOICE]: "DE", [SEEN]: "CN"}, page), ["DE", "DE", "EUR"]);
    }
    const stored = {[CHOICE]: "DE", [SEEN]: "CN"};
    await open(stored, storePage("SG", true));
    assert.deepEqual(stored, {[CHOICE]: "DE", [SEEN]: "SG"});
    console.log("PASS the account country is the choice, a signed-in page or the last one of those");

    // The chosen currency doesn't change which prices are looked up
    for (overridePrice of ["USD", "CNY", "auto"]) {
        assert.deepEqual(await open({}, storePage("CN", true)), ["CN", "CN", "CNY"]);
        assert.deepEqual(await open({[CHOICE]: "SG"}, wishlist("CN", false)), ["SG", "SG", "SGD"]);
    }
    console.log("PASS prices are for the account's country whatever currency is chosen in the options");

    const ggdealsApiKey = "made-up";
    const allkeyshopEnabled = true;
    for (const [stored, expected] of [
        [{[CHOICE]: "CN"}, ["steampy", "cdkeynogap"]],
        [{[CHOICE]: "CN", ggdealsApiKey}, ["steampy", "cdkeynogap"]],
        [{[CHOICE]: "DE"}, []],
        [{[CHOICE]: "DE", ggdealsApiKey}, ["ggdeals"]],
        [{[CHOICE]: "SG", ggdealsApiKey}, []],
        [{ggdealsApiKey}, []],
        [{[CHOICE]: "SG", allkeyshopEnabled}, ["allkeyshop"]],
        [{[CHOICE]: "DE", allkeyshopEnabled, ggdealsApiKey}, ["ggdeals", "allkeyshop"]],
        [{[CHOICE]: "SG", allkeyshopEnabled, allkeyshopPausedUntil: Date.now() + 60000}, []],
        [{[CHOICE]: "SG", allkeyshopEnabled, allkeyshopPausedUntil: Date.now() - 1}, ["allkeyshop"]],
        [{[CHOICE]: "CN", allkeyshopEnabled}, ["steampy", "cdkeynogap"]],
        [{allkeyshopEnabled}, []],
    ]) {
        await open(stored, {});
        assert.deepEqual(sources, expected);
    }
    console.log("PASS the sources depend on the account country, GG.deals on the user's key and AllKeyShop on being turned on");
}

testShopLines();
testKeyLines();
testEnglish();
testConverted();
testChosenCurrency();
testLowest();
testParsePrice();
await testStorePage();
await testChosenCurrencyOnPages();
await testCountries();
await testWishlist();
await testAccountCountry();
console.log("ALL TESTS PASSED");
process.exit(0); // the pages are still open: closing one makes jsdom fail in its next animation frame
