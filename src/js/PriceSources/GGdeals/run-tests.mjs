// Offline tests for the GG.deals prices, with a made-up key and made-up answers
// in the format of the API. Run with: node src/js/PriceSources/GGdeals/run-tests.mjs

import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = "https://api.gg.deals/*";
const KEY = "Made+Up/Key 123"; // changed when it is put in an address
const APPID = 1245620;
const MINUTE = 60 * 1000;

const state = globalThis.state = {stored: {}, origins: new Set(), listeners: []};
const change = items => {
    Object.assign(state.stored, items);
    state.listeners.forEach(listener => listener(items, "local"));
};
globalThis.browserStub = {
    storage: {
        onChanged: {addListener: listener => state.listeners.push(listener)},
        local: {
            get: async keys => Object.fromEntries(
                [keys].flat().filter(key => key in state.stored).map(key => [key, state.stored[key]])
            ),
            set: async items => change(items),
        },
    },
    permissions: {contains: async ({origins}) => origins.every(origin => state.origins.has(origin))},
};

// Simulated clock: waiting for the request queue takes no real time
let clock = Date.now();
Date.now = () => clock;
const {setTimeout: realSetTimeout, clearTimeout: realClearTimeout} = globalThis;
globalThis.setTimeout = (fn, delay = 0) => delay < 1000
    ? setImmediate(() => { clock += delay; fn(); })
    : realSetTimeout(fn, delay);
globalThis.clearTimeout = timer => timer?.constructor?.name === "Immediate" ? clearImmediate(timer) : realClearTimeout(timer);

const logged = [];
for (const level of ["log", "info", "warn", "error", "debug"]) {
    const original = console[level];
    console[level] = (...args) => {
        logged.push(args.map(String).join(" "));
        original(...args);
    };
}

const bundle = await build({
    stdin: {
        contents: `
            export {default as Api} from "./PriceSourcesApi";
            export {EAction} from "@Background/EAction";
            export {SOURCES, sourcesFor} from "./sources";
            export {getGgDealsUrl, getPauseEnd} from "./GGdeals";
        `,
        resolveDir: path.join(here, ".."),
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
const {Api, EAction, SOURCES, sourcesFor, getGgDealsUrl, getPauseEnd} = await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
);

const game = (prices, more = {}) => ({
    title: "ELDEN RING",
    url: "https://gg.deals/game/elden-ring/",
    prices: {
        currentRetail: "38.99", currentKeyshops: "28.51", historicalRetail: "35.99", historicalKeyshops: "20.00", currency: "EUR",
        ...prices
    },
    ...more
});
const answer = (body, status = 200, headers = {}) => () => new Response(
    typeof body === "string" ? body : JSON.stringify(body), {status, headers}
);
const found = (...args) => answer({success: true, data: {[APPID]: game(...args)}});
const refusal = (status, message, headers) => answer({success: false, data: {code: status, message}}, status, headers);

let requests = [];
/** A new background, as after a restart */
function start({key = KEY, origins = [ORIGIN], reply = found(), stored = {}} = {}) {
    state.stored = {...(key ? {ggdealsApiKey: key} : {}), ...stored};
    state.origins = new Set(origins);
    state.listeners = [];
    requests = [];
    globalThis.fetch = async (url, init) => {
        requests.push({url: String(url), init, time: Date.now()});
        return reply(url);
    };
    return restart();
}
function restart() {
    const api = new Api();
    return (country = "DE", {provider = "ggdeals", appid = APPID} = {}) => api.handle({
        action: EAction.PriceSources_Get,
        params: {provider, appid, title: "ELDEN RING", country},
    });
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("a price of key shops, with the link and currency of the answer", async () => {
    const get = start();
    assert.deepEqual(await get(), {
        status: "ok", price: 28.51, currency: "EUR", region: "DE", stock: null,
        url: "https://gg.deals/game/elden-ring/", fetchedAt: Date.now(),
    });
    const url = new URL(requests[0].url);
    assert.equal(url.origin + url.pathname, "https://api.gg.deals/v1/prices/by-steam-app-id/");
    assert.deepEqual(Object.fromEntries(url.searchParams), {ids: String(APPID), key: KEY, region: "de"});
    assert.deepEqual(requests[0].init, {
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    });

    // Cached by country, for half an hour
    await get();
    assert.equal(requests.length, 1);
    await get("GB");
    assert.equal(new URL(requests[1].url).searchParams.get("region"), "gb");
    clock += 31 * MINUTE;
    await get();
    assert.equal(requests.length, 3);

    // Also if it is a number
    assert.equal((await start({reply: found({currentKeyshops: 7.5, currency: "PLN"})})("PL")).price, 7.5);
});

test("no key price: not found, official shops are not used instead", async () => {
    for (const reply of [
        found({currentKeyshops: null}),
        found({currentKeyshops: ""}),
        found({currentKeyshops: "0.00"}),
        answer({success: true, data: {[APPID]: null}}),
        answer({success: true, data: {}}),
        answer({success: true, data: []}),
    ]) {
        assert.deepEqual(await start({reply})(), {status: "not_found"});
    }
});

test("wrong key, unconfirmed account: shown in the options, and not cached", async () => {
    for (const [reply, reason] of [
        [refusal(400, "Invalid key"), "invalid_key"],
        [refusal(400, "Invalid API key provided."), "invalid_key"],
        [refusal(401, "Unauthorized"), "invalid_key"],
        [answer({success: false}, 403), "invalid_key"],
        [refusal(400, "Please confirm your email address to use the key"), "unconfirmed_email"],
    ]) {
        const get = start({reply});
        assert.deepEqual(await get(), {status: "auth_required", reason});
        await get();
        assert.equal(requests.length, 2);
    }
});

test("429: no requests until the time in the answer, also after a restart", async () => {
    const seconds = Math.floor(clock / 1000);
    for (const [headers, minutes] of [
        [{"x-ratelimit-reset": String(seconds + 40 * 60)}, 40],
        [{"retry-after": "120", "x-ratelimit-reset": String(seconds + 40 * 60)}, 2],
        [{}, 10],
        [{"x-ratelimit-reset": String(seconds - 60)}, 10],
        [{"x-ratelimit-reset": "soon"}, 10],
        [{"x-ratelimit-reset": "99999999999"}, 24 * 60],
    ]) {
        const end = getPauseEnd(new Headers(headers), seconds * 1000);
        assert.equal(end - seconds * 1000, minutes * MINUTE, JSON.stringify(headers));
    }

    let reply = refusal(429, "Too many requests", {"x-ratelimit-reset": String(Math.floor(clock / 1000) + 40 * 60)});
    let get = start({reply: () => reply()});
    for (let i = 0; i < 2; i++) {
        const result = await get("DE", {appid: APPID});
        assert.equal(result.status, "error");
        assert.match(result.message, /上限/);
    }
    get = restart();
    clock += 39 * MINUTE;
    await get();
    assert.equal(requests.length, 1);
    reply = found();
    clock += MINUTE;
    assert.equal((await get()).status, "ok");
});

test("one request after the other, at least 0.7 s apart", async () => {
    const get = start({reply: url => answer({success: true, data: {[new URL(url).searchParams.get("ids")]: game()}})()});
    await Promise.all([1, 2, 3, 3].map(appid => get("DE", {appid})));
    assert.equal(requests.length, 3);
    requests.slice(1).forEach(({time}, i) => assert.ok(time - requests[i].time >= 700));
});

test("only for countries that GG.deals has prices for, never for China", async () => {
    const {countries} = SOURCES.find(({id}) => id === "ggdeals");
    assert.equal(countries.join(" "), "AU BE BR CA CH DE DK ES FI FR GB IE IT NL NO PL SE US");
    assert.ok(sourcesFor("DE").includes("ggdeals"));
    assert.deepEqual(sourcesFor("CN"), ["steampy", "cdkeynogap"]);
    const get = start();
    for (const country of ["CN", "SG", "HK", "TW", "JP", "AT", "TR", "EU", null, "", "Germany"]) {
        assert.deepEqual(await get(country), {status: "not_found"}, country);
    }
    assert.deepEqual(requests, []);
});

test("nothing is requested without a key or the permission", async () => {
    for (const options of [{key: ""}, {origins: []}, {key: "", origins: []}]) {
        const get = start(options);
        assert.deepEqual(await get(), {status: "auth_required", reason: "not_set_up"});
        assert.deepEqual(requests, []);
    }

    const {permissions} = globalThis.browserStub;
    delete globalThis.browserStub.permissions;
    try {
        assert.equal((await start()()).reason, "not_set_up");
        assert.deepEqual(requests, []);
    } finally {
        globalThis.browserStub.permissions = permissions;
    }
});

test("a new key is used at once, and prices of the old one are forgotten", async () => {
    const get = start();
    await get();
    change({ggdealsApiKey: "other"});
    await get();
    assert.deepEqual(requests.map(({url}) => new URL(url).searchParams.get("key")), [KEY, "other"]);
    change({steampyAccessToken: "x"});
    await get();
    assert.equal(requests.length, 2);
});

test("only links to GG.deals", async () => {
    for (const url of ["https://gg.deals/game/x/", "https://www.gg.deals/game/x/?a=b"]) {
        assert.equal(getGgDealsUrl(url), url);
    }
    for (const url of [
        "https://evil.test/gg.deals", "https://gg.deals.evil.test/", "https://evilgg.deals/", "https://gg.deals@evil.test/",
        "https://user@gg.deals/", "https://gg.deals:8443/", "http://gg.deals/", "javascript:alert(1)//gg.deals", "//gg.deals/x",
        "/game/x/", "", null, undefined, {},
    ]) {
        assert.equal(getGgDealsUrl(url), null, String(url));
        assert.equal((await start({reply: found({}, {url})})()).status, "error");
    }
});

test("unexpected answers are errors", async () => {
    for (const reply of [
        answer("<html>Just a moment...</html>"),
        answer("<html>Just a moment...</html>", 403),
        answer({success: false, data: {message: "x"}}),
        answer({data: {[APPID]: game()}}),
        answer("null"),
        answer("", 500),
        refusal(400, "Invalid region"),
        refusal(404, "Invalid key"),
        found({currentKeyshops: "1,234.50"}),
        found({currentKeyshops: "-1"}),
        found({currentKeyshops: "free"}),
        found({currency: undefined}),
        found({currency: "<b>"}),
    ]) {
        const result = await start({reply})();
        assert.equal(result.status, "error");
        assert.match(result.message, /[^\s]/);
    }
});

test("neither the key nor the address get into results, the log or the storage", async () => {
    const address = `https://api.gg.deals/v1/prices/by-steam-app-id/?${new URLSearchParams({ids: APPID, key: KEY, region: "de"})}`;
    const secrets = [KEY, encodeURIComponent(KEY), new URLSearchParams({key: KEY}).toString(), "?ids="];
    for (const reply of [
        found(),
        () => { throw new TypeError(`Failed to fetch ${address}`); },
        refusal(400, `Invalid key ${KEY}`),
        refusal(400, `Bad request ${address}`),
        refusal(429, address),
        answer(address, 500),
        found({currentKeyshops: address}),
        found({currency: KEY}),
        found({}, {url: address.replace("api.gg.deals", "evil.test")}),
    ]) {
        const get = start({reply});
        const output = JSON.stringify([await get(), Object.keys(state.stored), {...state.stored, ggdealsApiKey: ""}]);
        for (const secret of secrets) {
            assert.ok(!output.includes(secret), output);
        }
    }
    for (const secret of secrets) {
        assert.ok(!logged.some(line => line.includes(secret)));
    }
});

test("the access to GG.deals is optional", async () => {
    const {default: manifest} = await import("../../../../scripts/tools/manifest.mjs");
    assert.ok(manifest.optional_host_permissions.includes(ORIGIN));
    assert.ok(!manifest.host_permissions.some(origin => origin.includes("gg.deals")));
});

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
console.log(`${tests.length - failed}/${tests.length} tests passed`);
process.exit(failed ? 1 : 0); // timeouts of the requests are still running
