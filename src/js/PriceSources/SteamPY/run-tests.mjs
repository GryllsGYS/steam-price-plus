import assert from "node:assert/strict";
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, dirname} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {build} from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));

async function loadModule(entry, options = {}) {
    const result = await build({
        ...options,
        entryPoints: [join(here, entry)],
        bundle: true,
        format: "cjs",
        platform: "node",
        target: "node18",
        write: false,
        logLevel: "silent",
    });
    const dir = mkdtempSync(join(tmpdir(), "steampy-test-"));
    const file = join(dir, "core.cjs");
    writeFileSync(file, result.outputFiles[0].text);
    try {
        return await import(pathToFileURL(file).href);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
}

function fixture(name) {
    return readFileSync(join(here, "fixtures", name), "utf8");
}

function jsonResponse(body, {status = 200} = {}) {
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: {"content-type": "application/json"},
    });
}

function makeFetch(routes, calls) {
    return async (url, init) => {
        const parsed = new URL(url);
        calls.push({
            url,
            host: parsed.host,
            path: parsed.pathname,
            params: parsed.searchParams,
            headers: init?.headers ?? {},
        });
        if (parsed.host === "store.steampowered.com" && parsed.pathname === "/api/appdetails") {
            if (!routes.appDetails) {
                throw new Error("unexpected appdetails request");
            }
            return routes.appDetails(parsed);
        }
        if (parsed.host !== "steampy.com") {
            throw new Error(`unexpected host ${parsed.host}`);
        }
        if (parsed.pathname === "/xboot/common/plugIn/getGame") {
            if (!routes.game) {
                throw new Error("unexpected getGame request");
            }
            return routes.game(parsed);
        }
        if (parsed.pathname === "/xboot/steamKeySale/listSale") {
            if (!routes.list) {
                throw new Error("unexpected listSale request");
            }
            return routes.list(parsed);
        }
        throw new Error(`unexpected path ${parsed.pathname}`);
    };
}

const core = await loadModule("core.ts");
const {selectSubId} = await loadModule("selectPackage.ts");
const APPID = 2701440;
const SUBID = "967334";
const GAME_ID = "9001031978256022491136";
const EXPECTED_URL = `https://steampy.com/cdkDetail?name=cn&gameId=${GAME_ID}`;
const query = {appid: APPID, title: "灵视异闻 FILE38 伊势人鱼物语"};
const TOKEN = "secret-test-token-value";

function baseRoutes(overrides = {}) {
    return {
        appDetails: () => jsonResponse(fixture("steamAppDetails.json")),
        game: () => jsonResponse(fixture("getGame.json")),
        list: () => jsonResponse(fixture("listSale.cn.json")),
        ...overrides,
    };
}

function assertNoTokenLeak(calls) {
    for (const call of calls) {
        assert.equal(call.url.includes(TOKEN), false);
    }
}

async function testAppDetailsSubIdAndRealShapes() {
    const calls = [];
    const fetchFn = makeFetch(baseRoutes(), calls);
    const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn, now: () => 1700000000000});
    assert.deepEqual(result, {
        status: "ok",
        price: 88,
        currency: "CNY",
        region: "CN",
        stock: 1,
        url: EXPECTED_URL,
        subid: Number(SUBID),
        fetchedAt: 1700000000000,
    });
    assert.equal(calls.length, 3);
    assertNoTokenLeak(calls);
    // Token is only sent to SteamPY's listSale, never to Steam or getGame.
    assert.equal(calls[0].host, "store.steampowered.com");
    assert.equal(calls[0].path, "/api/appdetails");
    assert.equal(calls[0].params.get("appids"), String(APPID));
    assert.equal(calls[0].headers.accessToken, undefined);
    assert.equal(calls[1].host, "steampy.com");
    assert.equal(calls[1].path, "/xboot/common/plugIn/getGame");
    assert.equal(calls[1].headers.accessToken, undefined);
    assert.equal(calls[1].params.get("subId"), SUBID);
    assert.equal(calls[1].params.get("appId"), String(APPID));
    assert.equal(calls[1].params.get("type"), "subid");
    assert.equal(calls[2].host, "steampy.com");
    assert.equal(calls[2].path, "/xboot/steamKeySale/listSale");
    assert.equal(calls[2].headers.accessToken, TOKEN);
    assert.equal(calls[2].params.get("pageNumber"), "1");
    assert.equal(calls[2].params.get("pageSize"), "20");
    assert.equal(calls[2].params.get("sort"), "keyPrice");
    assert.equal(calls[2].params.get("order"), "asc");
    assert.equal(calls[2].params.get("gameId"), GAME_ID);
    assert.equal(calls[2].params.has("startDate"), false);
    assert.equal(calls[2].params.has("endDate"), false);
    console.log("PASS appdetails subId, getGame three params, real listSale shape, cn region");
}

async function testExplicitQuerySubId() {
    const calls = [];
    const fetchFn = makeFetch(baseRoutes(), calls);
    const result = await core.fetchSteamPyPrice({...query, subId: Number(SUBID)}, {token: TOKEN, fetchFn});
    assert.equal(result.status, "ok");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].path, "/xboot/common/plugIn/getGame");
    assert.equal(calls[0].params.get("subId"), SUBID);
    assert.equal(calls[1].path, "/xboot/steamKeySale/listSale");
    console.log("PASS explicit query subId skips Steam appdetails");
}

async function testStockFilteringAndNotFound() {
    {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse(fixture("listSale.zeroStock.json")),
        }), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.deepEqual(result, {
            status: "ok",
            price: 90,
            currency: "CNY",
            region: "CN",
            stock: 2,
            url: EXPECTED_URL,
            subid: Number(SUBID),
            fetchedAt: result.fetchedAt,
        });
        assert.equal(typeof result.fetchedAt, "number");
    }
    for (const name of ["listSale.empty.json", "listSale.noStock.json"]) {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse(fixture(name)),
        }), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.deepEqual(result, {status: "not_found", url: EXPECTED_URL, subid: Number(SUBID)});
        assert.equal(calls.length, 3);
    }
    console.log("PASS lowest keyPrice with stock > 0; empty/no-stock list is not_found");
}

async function testMissingToken() {
    const calls = [];
    const fetchFn = makeFetch(baseRoutes(), calls);
    const result = await core.fetchSteamPyPrice(query, {token: "   ", fetchFn});
    assert.deepEqual(result, {status: "auth_required"});
    assert.equal(calls.length, 0);
    console.log("PASS missing token");
}

async function testMissingSubId() {
    const calls = [];
    const fetchFn = makeFetch(baseRoutes({
        appDetails: () => jsonResponse(fixture("steamAppDetails.noSub.json")),
    }), calls);
    const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
    assert.deepEqual(result, {status: "not_found"});
    assert.equal(calls.length, 1);
    console.log("PASS appdetails without a package is not_found, no SteamPY request");
}

async function testGetGameNotFound() {
    const calls = [];
    const fetchFn = makeFetch(baseRoutes({
        game: () => jsonResponse(fixture("getGame.notFound.json")),
    }), calls);
    const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
    assert.deepEqual(result, {status: "not_found", subid: Number(SUBID)});
    assert.equal(calls.length, 2);
    assert.equal(calls.some(call => call.path === "/xboot/steamKeySale/listSale"), false);
    console.log("PASS getGame code 203 is not_found");
}

async function testExpiredToken() {
    {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse(fixture("listSale.expired.json")),
        }), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.deepEqual(result, {status: "auth_required"});
        assert.equal(calls.length, 3);
    }
    {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse("", {status: 401}),
        }), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.deepEqual(result, {status: "auth_required"});
    }
    {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({
            game: () => jsonResponse({code: 401, success: false, message: "请先登录"}),
        }), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.deepEqual(result, {status: "auth_required"});
        assert.equal(calls.length, 2);
    }
    console.log("PASS expired token code 401 / HTTP 401 -> auth_required");
}

async function testBadResponses() {
    for (const appDetails of [
        () => jsonResponse({[APPID]: {success: false}}),
        () => jsonResponse({[APPID]: {success: true}}),
        () => jsonResponse({}),
        () => jsonResponse("server boom", {status: 500}),
        () => {
            throw new TypeError("Failed to fetch");
        },
    ]) {
        const calls = [];
        const fetchFn = makeFetch(baseRoutes({appDetails}), calls);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
        assert.equal(calls.length, 1);
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            appDetails: () => jsonResponse("{not valid json"),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            game: () => jsonResponse({code: 200, success: true, result: {keyPrice: 73}}),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            game: () => jsonResponse({code: 500, success: false, message: "缺少必须输入的参数"}),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse("{not valid json"),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse(fixture("listSale.bad.json")),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    {
        const fetchFn = makeFetch(baseRoutes({
            list: () => jsonResponse("server boom", {status: 500}),
        }), []);
        const result = await core.fetchSteamPyPrice(query, {token: TOKEN, fetchFn});
        assert.equal(result.status, "error");
    }
    console.log("PASS bad responses");
}

// Items are [subid, option text], as Steam's appdetails returned them for China on
// 2026-12-30 (prices left out), unless noted
function appDetails(name, packages, items, {type = "game", group = "default"} = {}) {
    return {
        type,
        name,
        packages,
        package_groups: items.length === 0 ? [] : [{
            name: group,
            subs: items.map(([packageid, option_text]) => ({packageid, option_text})),
        }],
    };
}

// SteamPY has no record of 405536, the first of the app's packages, which is not sold
function monsterHunterRoutes() {
    return baseRoutes({
        appDetails: () => jsonResponse(fixture("steamAppDetails.monsterHunterWorld.json")),
        game: url => url.searchParams.get("subId") === "281619"
            ? jsonResponse(fixture("getGame.json"))
            : jsonResponse(fixture("getGame.notFound.json")),
    });
}

async function testMonsterHunterWorld() {
    const {data} = JSON.parse(fixture("steamAppDetails.monsterHunterWorld.json"))["582010"];
    assert.equal(data.packages[0], 405536);

    const calls = [];
    const fetchFn = makeFetch(monsterHunterRoutes(), calls);
    const result = await core.fetchSteamPyPrice({appid: 582010, title: "Monster Hunter: World"}, {token: TOKEN, fetchFn});
    assert.equal(result.status, "ok");
    assert.equal(result.subid, 281619);
    assert.equal(calls[1].params.get("subId"), "281619");
    assertNoTokenLeak(calls);
    console.log("PASS Monster Hunter: World is looked up by the package on sale, not packages[0]");
}

function testPackageSelection() {
    for (const [expected, why, data] of [
        ["36", "commercial license skipped", appDetails("Half-Life 2", [36, 289444, 469], [
            [36, "Half-Life 2"], [469, "The Orange Box"], [289444, "Half-Life 2 - Commercial License"],
        ])],
        ["4109", "edition of the app name itself", appDetails(
            "Batman: Arkham Asylum Game of the Year Edition", [4109, 320795],
            [[4109, "Batman: Arkham Asylum GOTY"], [320795, "Batman: Arkham Collection"]]
        )],
        ["110687", "another edition than the app name's", appDetails(
            "The Elder Scrolls V: Skyrim Special Edition", [626153, 110687],
            [ // order swapped
                [626153, "The Elder Scrolls V: Skyrim Anniversary Edition"],
                [110687, "The Elder Scrolls V: Skyrim Special Edition"],
            ]
        )],
        ["440408", "Chinese edition names, order swapped", appDetails("艾尔登法环", [1010506, 1010505, 440408], [
            [1010506, "艾尔登法环 黄金树幽影 数字豪华版"], [1010505, "艾尔登法环 黄金树幽影版"], [440408, "艾尔登法环"],
        ])],
        ["2", "standard edition named as such (made up)", appDetails("Game", [1, 2], [
            [1, "Game Deluxe Edition"], [2, "Game Standard Edition"],
        ])],
        ["614726", "upgrade is not the game, order swapped", appDetails("Starfield", [863878, 614726], [
            [863878, "Starfield Digital Premium Edition Upgrade"], [614726, "Starfield"],
        ])],
        ["1932380", "only sold as an edition", appDetails("生化奇兵：无限", [1932380], [
            [1932380, "BioShock Infinite: Legacy Edition"],
        ])],
        ["1240212", "no standard edition: first one", appDetails("彩虹六号：围攻", [1240212, 1534823], [
            [1240212, "《彩虹六号®：围攻》- 精英版"], [1534823, "《彩虹六号：围攻》- 终极版"],
        ])],
        ["1010513", "a DLC has its own package", appDetails("艾尔登法环 黄金树幽影", [1010513, 1010505, 1010506], [
            [1010513, "艾尔登法环 黄金树幽影"], [1010505, "艾尔登法环 黄金树幽影版"],
        ], {type: "dlc"})],
        ["3", "add-on words do not rule out a DLC (made up)", appDetails("Game: Story", [3], [
            [3, "Game: Story - DLC"],
        ], {type: "dlc"})],
        ["392522", "pulled from sale: unlisted package, not the license", appDetails(
            "Horizon Zero Dawn™ Complete Edition", [654387, 392522], // order swapped
            [[654387, "Horizon Zero Dawn - Commercial License"]]
        )],
        ["405536", "no purchase group at all (made up)", appDetails("Game", [405536, 281619], [])],
        [null, "in-game currency only", appDetails("使命召唤®", [777136, 777139], [
            [777136, "200点使命召唤点数"], [777139, "500点使命召唤点数"],
        ], {group: "CoDPoints"})],
        [null, "DLC bundles only (made up)", appDetails("Game", [4], [[4, "Game - DLC Collection"]])],
    ]) {
        assert.equal(selectSubId(data), expected, why);
    }
    console.log("PASS package selection: standard edition first, then what is sold, then unlisted packages");
}

// The background only passes on the fields it knows
// The background's PriceSourcesApi, with `stored` as the extension's storage
async function loadApi(stored) {
    globalThis.browserStub = {
        storage: {
            onChanged: {addListener() {}},
            local: {
                get: async key => key in stored ? {[key]: stored[key]} : {},
                set: async items => { Object.assign(stored, items); },
                remove: async () => {},
            },
        },
    };
    const api = await loadModule("../PriceSourcesApi.ts", {
        tsconfig: join(here, "../../../../tsconfig.json"),
        plugins: [{
            name: "browser",
            setup(b) {
                b.onResolve({filter: /^webextension-polyfill$/}, args => ({path: args.path, namespace: "stub"}));
                b.onLoad({filter: /.*/, namespace: "stub"}, () => ({contents: "export default globalThis.browserStub;"}));
            },
        }],
    });
    const {EAction} = await loadModule("../../Background/EAction.ts");
    const PriceSourcesApi = api.default.default ?? api.default;
    return () => {
        const handler = new PriceSourcesApi();
        return (appid, country, provider = "steampy", title = "") => handler.handle({
            action: EAction.PriceSources_Get,
            params: {provider, appid, title, country},
        });
    };
}

async function testApiPassesSubid() {
    const createApi = await loadApi({steampyAccessToken: TOKEN});
    const realFetch = globalThis.fetch;
    try {
        const calls = [];
        globalThis.fetch = makeFetch(monsterHunterRoutes(), calls);
        const get = createApi();
        const result = await get(582010, "CN");
        assert.equal(result.status, "ok");
        assert.equal(result.region, "CN");
        assert.equal(result.subid, 281619);
        assert.deepEqual(await get(582010, "CN"), result);
        assert.equal(calls.length, 3); // the second one is cached

        // Only for accounts in China, also when there is a cached result
        for (const country of ["SG", "DE", "HK", "TW", null, undefined, "", "China"]) {
            assert.deepEqual(await get(582010, country), {status: "not_found"});
            assert.deepEqual(await createApi()(APPID, country), {status: "not_found"});
        }
        assert.equal(calls.length, 3);

        globalThis.fetch = makeFetch(baseRoutes({
            game: () => jsonResponse(fixture("getGame.notFound.json")),
        }), []);
        assert.deepEqual(await createApi()(APPID, "CN"), {status: "not_found", subid: Number(SUBID)});
    } finally {
        globalThis.fetch = realFetch;
    }

    // Without a token, only accounts in China are asked for one
    const get = (await loadApi({}))();
    assert.deepEqual(await get(APPID, "CN"), {status: "auth_required"});
    assert.deepEqual(await get(APPID, "SG"), {status: "not_found"});
    console.log("PASS SteamPY is only asked for accounts in China, and the subid is passed on");
}

async function testApiCdkeyNoGapCountry() {
    const get = (await loadApi({}))();
    const read = country => get(526870, country, "cdkeynogap", "Satisfactory");
    const urls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url => {
        urls.push(String(url));
        return new URL(url).pathname === "/d/1" ? new Response(`<div id="detail">
            <a class="steam_url" href="https://store.steampowered.com/app/526870/"></a>
            <div class="detail_main_item">
                <img class="main_item_img" title="Satisfactory"><div class="main_item_cost">￥40</div>
                <a class="info_bottom_buy" href="https://shop.test/satisfactory">Go</a>
            </div></div>`) : jsonResponse({code: 0, data: {list: [{id: 1, name: "Satisfactory"}]}});
    };
    try {
        const {status, price, currency, region} = await read("CN");
        assert.deepEqual({status, price, currency, region}, {status: "ok", price: 40, currency: "CNY", region: "CN"});
        // The search and the game's page, but not the shop
        assert.deepEqual(urls.map(url => new URL(url).host), ["www.cdkeynogap.com", "www.cdkeynogap.com"]);

        // Also when there is a cached result
        for (const country of ["SG", "DE", "HK", "TW", null, undefined, "", "China"]) {
            assert.deepEqual(await read(country), {status: "not_found"});
        }
        assert.equal(urls.length, 2);
    } finally {
        globalThis.fetch = realFetch;
    }
    console.log("PASS CdkeyNoGap is only asked for accounts in China");
}

await testAppDetailsSubIdAndRealShapes();
await testMonsterHunterWorld();
testPackageSelection();
await testApiPassesSubid();
await testApiCdkeyNoGapCountry();
await testExplicitQuerySubId();
await testStockFilteringAndNotFound();
await testMissingToken();
await testMissingSubId();
await testGetGameNotFound();
await testExpiredToken();
await testBadResponses();
console.log("ALL TESTS PASSED");
