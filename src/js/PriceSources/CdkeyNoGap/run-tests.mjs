// Offline fixture tests for the CdkeyNoGap price provider.
// Run with: node src/js/PriceSources/CdkeyNoGap/run-tests.mjs
// Uses the esbuild already present in node_modules; no network access needed.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "../../../../node_modules/esbuild/lib/main.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = (name) => path.join(here, "fixtures", name);
const fixture = (name) => fs.readFileSync(fixturePath(name), "utf8");

const bundle = await build({
    entryPoints: [path.join(here, "index.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2021",
    logLevel: "silent",
});
const code = bundle.outputFiles[0].text;
const mod = await import(
    "data:text/javascript;base64," + Buffer.from(code, "utf8").toString("base64")
);
const provider = mod.default;

function stubFetch(routes) {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input) => {
        const url = typeof input === "string" ? input : input.url;
        calls.push(url);
        for (const [part, response] of routes) {
            if (url.includes(part)) {
                const value = typeof response === "function" ? response(url) : response;
                if (value instanceof Error) {
                    throw value;
                }
                const status = typeof value === "object" && value !== null ? (value.status ?? 200) : 200;
                const body = typeof value === "object" && value !== null ? (value.body ?? "") : String(value);
                return new Response(body, {status});
            }
        }
        throw new Error(`unexpected fetch: ${url}`);
    };
    return {
        calls,
        restore() {
            globalThis.fetch = originalFetch;
        },
    };
}

async function withFetch(routes, fn) {
    const stub = stubFetch(routes);
    try {
        return await fn(stub);
    } finally {
        stub.restore();
    }
}

const tests = [];
const test = (name, fn) => tests.push({name, fn});

test("provider metadata", () => {
    assert.equal(provider.id, "cdkeynogap");
    assert.equal(provider.label, "CdkeyNoGap");
    assert.equal(typeof provider.getPrice, "function");
});

test("parseSearchResponse: valid and bad responses", () => {
    const candidates = mod.parseSearchResponse(fixture("search-resident-evil-4.json"));
    assert.equal(candidates.length, 3);
    assert.deepEqual(candidates[0], {
        id: 12282,
        name: "生化危机4重制版",
        cnname: "生化危机4重制版",
        enname: "Resident Evil 4",
    });
    assert.throws(() => mod.parseSearchResponse(fixture("bad-search-not-json.txt")), /invalid JSON/);
    assert.throws(() => mod.parseSearchResponse(fixture("bad-search-code.json")), /CdkeyNoGap search error/);
    assert.throws(() => mod.parseSearchResponse('{"code":0,"data":{}}'), /missing data\.list/);
});

test("parseDetailPage: appid, title, decimal price and member percentage", () => {
    const detail = mod.parseDetailPage(
        fixture("detail-resident-evil-4.html"),
        "https://www.cdkeynogap.com/d/12282"
    );
    assert.equal(detail.appid, 2050650);
    assert.equal(detail.title, "生化危机4重制版");
    assert.equal(detail.offers.length, 3);
    assert.equal(detail.offers[0].site, "Fhyx");
    assert.equal(detail.offers[0].title, "生化危机4：重制版 PC版 大陆版key");
    assert.equal(detail.offers[0].price, 49.5);
    assert.equal(detail.offers[1].site, "Steam");
    assert.equal(detail.offers[1].price, 30);
    assert.equal(detail.offers[2].price, 313);

    const hades = mod.parseDetailPage(fixture("detail-hades.html"), "https://www.cdkeynogap.com/d/10026");
    assert.equal(hades.offers[0].price, 7.97);
    assert.throws(
        () => mod.parseDetailPage(fixture("bad-detail.html"), "https://www.cdkeynogap.com/d/1"),
        /unexpected format/
    );
});

test("all offers are used that name no other region", () => {
    const classify = (title, href, game = "Some Game") =>
        mod.classifyOffer({site: "Seller", title, price: 10, href}, game);

    // Titles as they are on the site
    for (const [title, href] of [
        ["Some Game PC Steam CD Key", "https://www.kinguin.net/en/category/34325/some-game-pc-steam-cd-key?countryCode=US"],
        ["Some Game", "https://www.gamivo.com/product/some-game-pc-steam-global"],
        ["Some Game (PC) - Steam Key - GLOBAL", "https://www.g2a.com/some-game-pc-steam-key-global-i10000280403002"],
        ["Some Game Steam Key GLOBAL", "https://k4g.com/product/some-game-steam-key-global-1"],
        ["Some Game", "https://2game.com/cn/some-game-pc-steam"],
        ["某游戏", "https://www.sonkwo.hk/sku/20947?rcode=1"],
        ["某游戏 PC版 标准版", "https://nogap.fhyx.hk/item/7637.html"],
        ["某游戏 PC版 大陆版key", "https://nogap.fhyx.com/item/7637.html"],
        ["某游戏", "https://chinaplay.store/detail/some-game/a1?utm_source=partnership"],
        ["CdkeyNogap", "https://item.taobao.com/item.htm?ft=t&id=1"],
        ["Some Game (Global) (PC) - Steam - Digital Key", "https://www.driffle.com/some-game-p1"],
        ["Some Game CN key", "https://shop.test/some-game"],
        ["Some Game", ""],
    ]) {
        assert.equal(classify(title, href).accepted, true, href);
    }

    // Another region, or China excluded
    for (const title of [
        "Some Game (Europe) (PC) - Steam - Digital Key",
        "Some Game (RU/CIS) Steam CD Key",
        "Some Game EU key",
        "某游戏 土耳其区",
        "Some Game (Global, excl. China) Steam CD Key",
        "Some Game Steam CD Key - China excluded",
        "Some Game 全球版 中国除外",
        "Some Game 非国区激活码",
    ]) {
        const result = classify(title, "https://shop.test/some-game");
        assert.equal(result.accepted, false, title);
        assert.match(result.reason, /region/);
    }
    assert.equal(classify("Some Game Steam CD Key", "https://shop.test/some-game-europe-steam-key").accepted, false);

    // Not a region: a country in the name of the game
    assert.equal(
        classify("Among Us PC Steam CD Key", "https://shop.test/among-us-pc-steam-cd-key", "Among Us").accepted,
        true
    );
});

test("offer filtering: official Steam store, accounts, gifts and other platforms", () => {
    const offer = (title, site, href) => ({site, title, price: 1, href});
    const classify = (o) => mod.classifyOffer(o, "Hades");

    assert.equal(classify(offer("Hades", "Steam", "https://store.steampowered.com/app/1145360/Hades/")).accepted, false);
    assert.equal(
        classify(offer("Hades (Global) (PC / Mac) - Steam Account", "Driffle", "https://www.driffle.com/hades-global-pc-mac-steam-account-p9943439")).accepted,
        false
    );
    assert.equal(
        classify(offer("Hades PC Epic Games Account", "Kinguin", "https://www.kinguin.net/en/category/287124/hades-pc-epic-games-account")).accepted,
        false
    );
    assert.equal(
        classify(offer("Hades II (Global) (PC) - Steam Gift", "Driffle", "https://www.driffle.com/hades-ii-global-pc-steam-gift-p9945674")).accepted,
        false
    );
    assert.equal(
        classify(offer("Hades Steam CD Key", "Shop", "https://nogap.fhyx.hk/hades-global-pc-steam-gift-p123")).accepted,
        false
    );
});

test("edition and DLC matching", () => {
    const offer = (title, href = "https://nogap.fhyx.hk/item/1") => ({
        site: "Driffle",
        title,
        price: 10,
        href,
    });

    const baseVsDeluxe = mod.classifyOffer(
        offer("Black Myth Wukong Digital Deluxe Edition (Global) (PC) - Steam - Digital Key"),
        "Black Myth: Wukong"
    );
    assert.equal(baseVsDeluxe.accepted, false);
    assert.match(baseVsDeluxe.reason, /edition/);

    const pathDeluxe = mod.classifyOffer(
        offer("Black Myth WuKong", "https://gameboost.com/keys/black-myth-wukong-deluxe-edition-steam-global?cmpid=206"),
        "Black Myth: Wukong"
    );
    assert.equal(pathDeluxe.accepted, false);

    const dlc = mod.classifyOffer(
        offer("Cyberpunk 2077: Phantom Liberty DLC PC Steam CD Key"),
        "Cyberpunk 2077"
    );
    assert.equal(dlc.accepted, false);

    const gotyOffer = offer("Sekiro Shadows Die Twice GOTY Edition (Global) (PC) - Steam - Digital Key");
    const gotyForGoty = mod.classifyOffer(gotyOffer, "Sekiro™: Shadows Die Twice - GOTY Edition");
    assert.equal(gotyForGoty.accepted, true);

    const gotyForBase = mod.classifyOffer(gotyOffer, "Sekiro: Shadows Die Twice");
    assert.equal(gotyForBase.accepted, false);

    const standardForGoty = mod.classifyOffer(
        offer("只狼：影逝二度 PC版 标准版"),
        "Sekiro™: Shadows Die Twice - GOTY Edition"
    );
    assert.equal(standardForGoty.accepted, false);

    // "重制版" (remake) is part of the game identity for Resident Evil 4, not an edition mismatch.
    const re4 = mod.classifyOffer(offer("生化危机4：重制版 PC版 大陆版key"), "Resident Evil 4");
    assert.equal(re4.accepted, true);

    // A country word at the start of a title (Euro Truck) is not a region tag.
    const euroTruck = mod.classifyOffer(offer("欧洲卡车模拟2 PC版 标准版"), "Euro Truck Simulator 2");
    assert.equal(euroTruck.accepted, true);
});

test("getPrice: CN-labeled offer is returned for China", async () => {
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-resident-evil-4.json")],
            ["/d/12282", fixture("detail-resident-evil-4.html")],
        ],
        async (stub) => {
            const result = await provider.getPrice({appid: 2050650, title: "Resident Evil 4", country: "CN"});
            assert.equal(result.status, "ok");
            assert.equal(result.price, 49.5);
            assert.equal(result.currency, "CNY");
            assert.equal(result.region, "CN");
            assert.equal(result.stock, null);
            assert.equal(result.url, "https://www.cdkeynogap.com/d/12282");
            assert.equal(typeof result.fetchedAt, "number");
            assert.equal(stub.calls.length, 2);
            assert.match(stub.calls[0], /search\/simple\/list\?index=1&q=Resident%20Evil%204$/);
        }
    );
});

test("getPrice: other-region offers are excluded", async () => {
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-elden-ring.json")],
            ["/d/10129", fixture("detail-elden-ring.html")],
        ],
        async () => {
            const result = await provider.getPrice({appid: 1245620, title: "ELDEN RING", country: "CN"});
            assert.equal(result.status, "ok");
            assert.equal(result.price, 193.7);
            assert.equal(result.region, "CN");
        }
    );

    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-elden-ring.json")],
            ["/d/10129", fixture("detail-elden-ring-other-region-only.html")],
        ],
        async () => {
            const result = await provider.getPrice({appid: 1245620, title: "ELDEN RING", country: "CN"});
            assert.equal(result.status, "not_found");
            assert.equal(result.url, "https://www.cdkeynogap.com/d/10129");
        }
    );
});

test("getPrice: wrong edition offers are skipped and exact appid candidate wins", async () => {
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-black-myth-wukong.json")],
            ["/d/13696", fixture("detail-black-myth-wukong.html")],
        ],
        async (stub) => {
            const result = await provider.getPrice({appid: 2358720, title: "Black Myth: Wukong", country: "CN"});
            assert.equal(result.status, "ok");
            assert.equal(result.price, 177.6);
            assert.equal(result.region, "CN");
            assert.equal(result.url, "https://www.cdkeynogap.com/d/13696");
            assert.equal(stub.calls.length, 2);
        }
    );

    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-black-myth-wukong.json")],
            ["/d/13696", fixture("detail-black-myth-wukong-deluxe-only.html")],
        ],
        async () => {
            const result = await provider.getPrice({appid: 2358720, title: "Black Myth: Wukong", country: "CN"});
            assert.equal(result.status, "not_found");
            assert.equal(result.url, "https://www.cdkeynogap.com/d/13696");
        }
    );
});

test("getPrice: candidate for a DLC with another appid is never accepted", async () => {
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-cyberpunk-2077.json")],
            ["/d/13715", fixture("detail-cyberpunk-2077-dlc.html")],
            ["/d/13788", fixture("detail-cyberpunk-2077-dlc.html")],
        ],
        async (stub) => {
            const result = await provider.getPrice({appid: 1091500, title: "Cyberpunk 2077", country: "CN"});
            assert.equal(result.status, "not_found");
            assert.equal(result.url, undefined);
            assert.equal(stub.calls.length, 3);
        }
    );
});

test("getPrice: only excluded offers (account/gift/Steam store) yields not_found", async () => {
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-hades.json")],
            ["/d/10026", fixture("detail-hades.html")],
        ],
        async () => {
            const result = await provider.getPrice({appid: 1145360, title: "Hades", country: "CN"});
            assert.equal(result.status, "not_found");
            assert.equal(result.url, "https://www.cdkeynogap.com/d/10026");
        }
    );
});

test("getPrice: not found when search returns no candidates", async () => {
    await withFetch(
        [["/api/v1/nogap/search/simple/list", fixture("search-not-found.json")]],
        async (stub) => {
            const result = await provider.getPrice({appid: 999999, title: "No Such Game 12345", country: "CN"});
            assert.deepEqual(result, {status: "not_found"});
            assert.equal(stub.calls.length, 1);
        }
    );
});

test("getPrice: bad responses and network errors return error", async () => {
    await withFetch(
        [["/api/v1/nogap/search/simple/list", fixture("bad-search-not-json.txt")]],
        async () => {
            const result = await provider.getPrice({appid: 10, title: "X", country: "CN"});
            assert.equal(result.status, "error");
            assert.match(result.message, /invalid JSON/);
        }
    );
    await withFetch(
        [["/api/v1/nogap/search/simple/list", fixture("bad-search-code.json")]],
        async () => {
            const result = await provider.getPrice({appid: 10, title: "X", country: "CN"});
            assert.equal(result.status, "error");
            assert.match(result.message, /CdkeyNoGap search error/);
        }
    );
    await withFetch(
        [["/api/v1/nogap/search/simple/list", {status: 500, body: "boom"}]],
        async () => {
            const result = await provider.getPrice({appid: 10, title: "X", country: "CN"});
            assert.equal(result.status, "error");
            assert.match(result.message, /HTTP 500/);
        }
    );
    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-resident-evil-4.json")],
            ["/d/12282", fixture("bad-detail.html")],
        ],
        async () => {
            const result = await provider.getPrice({appid: 2050650, title: "Resident Evil 4", country: "CN"});
            assert.equal(result.status, "error");
            assert.match(result.message, /unexpected format/);
        }
    );
    await withFetch(
        [["/api/v1/nogap/search/simple/list", new Error("network down")]],
        async () => {
            const result = await provider.getPrice({appid: 10, title: "X", country: "CN"});
            assert.equal(result.status, "error");
            assert.match(result.message, /request failed: network down/);
        }
    );
});

test("offer filtering: AlterGift is a gift, not a key", () => {
    const classify = (title, href = "https://nogap.fhyx.hk/item/1") =>
        mod.classifyOffer({site: "Driffle", title, price: 265.97, href}, "It Takes Two");

    // Live /d/10005 offer: the title says "Digital Key", only the slug says altergift.
    const slugOnly = classify(
        "It Takes Two (Global) (PC) - Steam - Digital Key",
        "https://www.driffle.com/it-takes-two-steam-altergift-p53426?currency=CNY"
    );
    assert.equal(slugOnly.accepted, false);
    assert.match(slugOnly.reason, /not a Steam key/);

    for (const title of [
        "It Takes Two Steam Altergift",
        "It Takes Two Steam AlterGift",
        "It Takes Two Steam Alter Gift",
        "It Takes Two Steam Alter-Gift",
    ]) {
        assert.equal(classify(title).accepted, false, title);
    }

    // No false positive: a normal key, and a query string mentioning the word.
    assert.equal(classify("It Takes Two Steam CD Key").accepted, true);
    assert.equal(classify("It Takes Two Steam CD Key", "https://nogap.fhyx.hk/it-takes-two?ref=altergift").accepted, true);
});

test("offer filtering: plural, joined and Chinese gift wordings are rejected", () => {
    const classify = (title, href = "https://nogap.fhyx.hk/item/1") =>
        mod.classifyOffer({site: "Shop", title, price: 100, href}, "It Takes Two");

    for (const title of [
        "It Takes Two Steam Gifts",
        "It Takes Two Gifts",
        "It Takes Two SteamGift",
        "It Takes Two SteamGifts",
        "It Takes Two Altergifts",
        "It Takes Two Alter Gifts",
        "It Takes Two Alter-Gifts",
        "It Takes Two Giftcard",
        "It Takes Two Steam礼物",
        "It Takes Two 好友礼物",
        "It Takes Two 礼物链接",
    ]) {
        assert.equal(classify(title).accepted, false, title);
    }
    for (const slug of [
        "gift", "gifts", "steam-gift", "steam-gifts", "steamgift", "steamgifts",
        "alter-gift", "alter-gifts", "altergift", "altergifts", "giftcard", "gift-cards",
    ]) {
        const result = classify("It Takes Two Steam CD Key", `https://nogap.fhyx.hk/it-takes-two-${slug}-p1`);
        assert.equal(result.accepted, false, slug);
        assert.match(result.reason, /not a Steam key/);
    }

    // Only whole gift words count
    assert.equal(classify("It Takes Two Steam CD Key", "https://nogap.fhyx.hk/gifted-it-takes-two").accepted, true);
});

test("offer filtering: accounts and purchasing services, plural and Chinese", () => {
    const classify = (title, href = "https://nogap.fhyx.hk/item/1") =>
        mod.classifyOffer({site: "Shop", title, price: 100, href}, "Hades");

    for (const title of [
        "Hades Steam Accounts",
        "Hades SteamAccount",
        "Hades Offline Account",
        "Hades Steam账号",
        "Hades 帐号",
        "Hades 帳號",
        "Hades 离线账号",
        "Hades 成品号",
        "Hades 白号",
        "Hades 租号",
        "Hades 国区代购",
        "Hades 代充",
    ]) {
        const result = classify(title);
        assert.equal(result.accepted, false, title);
        assert.match(result.reason, /not a Steam key/);
    }
    for (const slug of ["account", "accounts", "steam-accounts", "steamaccounts", "offline-account"]) {
        assert.equal(classify("Hades Steam CD Key", `https://nogap.fhyx.hk/hades-${slug}-p1`).accepted, false, slug);
    }
    assert.equal(classify("哈迪斯 PC版 标准版").accepted, true);
});

test("offer filtering: the site's own Taobao listing counts as China region", async () => {
    const html = fixture("detail-palworld.html");
    const {offers} = mod.parseDetailPage(html, "https://www.cdkeynogap.com/d/14006");
    assert.deepEqual(offers.map(({site, title, price}) => [site, title, price]), [
        ["CdkeyNogap", "CdkeyNogap", 65.8],
        ["Fhyx", "幻兽帕鲁 PC版 标准版", 71.82],
        ["Chinaplay", "幻兽帕鲁", 73.34],
    ]);

    const classify = (changes) => mod.classifyOffer({...offers[0], ...changes}, "Palworld / 幻兽帕鲁");
    assert.equal(classify({}).accepted, true);
    // The other filters still apply to it
    for (const title of ["CdkeyNogap Steam Gift", "CdkeyNogap 好友礼物", "CdkeyNogap 账号", "CdkeyNogap 代购"]) {
        assert.equal(classify({title}).accepted, false, title);
    }
    for (const slug of ["altergift", "steam-gifts", "accounts"]) {
        assert.equal(classify({href: `https://nogap.fhyx.hk/palworld-${slug}`}).accepted, false, slug);
    }

    await withFetch(
        [
            ["/api/v1/nogap/search/simple/list", fixture("search-palworld.json")],
            ["/d/14006", html],
        ],
        async () => {
            const result = await provider.getPrice({appid: 1623730, title: "Palworld / 幻兽帕鲁", country: "CN"});
            assert.equal(result.status, "ok");
            assert.equal(result.price, 65.8);
            assert.equal(result.region, "CN");
        }
    );
});

test("the manifest gives access to the price sources and to no shop", async () => {
    const {default: manifest} = await import("../../../../scripts/tools/manifest.mjs");
    assert.deepEqual(manifest.optional_host_permissions, ["https://api.gg.deals/*", "https://www.allkeyshop.com/*"]);
    assert.deepEqual(manifest.host_permissions, [
        "https://store.steampowered.com/*",
        "https://steampy.com/*",
        "https://www.cdkeynogap.com/*",
    ]);
});

let failed = 0;
for (const {name, fn} of tests) {
    try {
        await fn();
        console.log(`PASS ${name}`);
    } catch (error) {
        failed++;
        console.log(`FAIL ${name}`);
        console.log(error instanceof Error ? error.stack : String(error));
    }
}
console.log(`${tests.length - failed}/${tests.length} tests passed`);
if (failed > 0) {
    process.exitCode = 1;
}
