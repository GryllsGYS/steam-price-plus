import Environment, {ContextType} from "@Core/Environment";
import LanguageFactory from "@Core/Localization/LanguageFactory";
import Localization from "@Core/Localization/Localization";
import {SettingsStore} from "@Core/Storage/Settings.svelte";
import Context, {ContextParams} from "@Content/Modules/Context/Context";
import {EBootstrapMode} from "@Content/Modules/Context/EBootstrapMode";
import type Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import ReactUser from "@Content/Modules/User/ReactUser";
import {currencyOf} from "../countries";
import type {ProviderId} from "../sources";
import {getAccountCountry} from "./pageAccount";
import {getSources} from "./pageSources";

// Price-only replacement for Content/bootstrap.ts, which refuses to run twice
// on a page (body[data-augmented]) and builds the Augmented Steam menu.

Environment.CurrentContext = ContextType.ContentScript;

// IsThereAnyDeal prices are for the country of the user's account, whatever the
// page says: the first page Steam opens can be a signed-out one for another
// country (seen: Singapore), before the account's page is loaded. This is the
// default of Augmented Steam and IsThereAnyDeal while the country is not known.
const DEFAULT_COUNTRY = "US";

interface SteamConfig {
    LANGUAGE?: string;
}

function readSteamConfig(): SteamConfig {
    try {
        const config = document.documentElement.dataset.sppHydrated // React, from scriptlets/PriceHydration.js
            ?? document.querySelector<HTMLElement>("#webui_config, #application_config")?.dataset.config; // legacy
        if (config) {
            return JSON.parse(config);
        }
    } catch (e) {
        console.error("Steam Price Plus: failed to read Steam config", e);
    }
    return {};
}

export class PriceContext extends Context {

    /** Settled when prices from IsThereAnyDeal can be requested and formatted */
    readonly itadReady: Promise<unknown>;

    /** Country of the user's Steam account, null when it is not known */
    readonly accountCountry: Promise<string|null> = getAccountCountry();

    /** Sources to ask besides IsThereAnyDeal */
    readonly sources: Promise<ProviderId[]> = this.accountCountry.then(getSources);

    constructor(
        mode: EBootstrapMode,
        readonly appid: number|null = null,
        readonly appName: string = ""
    ) {
        const language = (new LanguageFactory()).createFromLegacy(readSteamConfig().LANGUAGE);
        // Not LegacyUser, which takes the country from a ?cc= parameter
        const user = new ReactUser();
        super(new ContextParams(mode, language, user));

        this.itadReady = Promise.all([this.accountCountry, SettingsStore.init()]).then(([accountCountry]) => {
            const country = accountCountry ?? DEFAULT_COUNTRY;
            user.storeCountry = country;
            return Promise.all([
                Localization.init(language),
                CurrencyManager.init(currencyOf(country))
            ]);
        });
    }
}

/** False if this extension already runs on the page */
export function claimPage(): boolean {
    if (document.documentElement.dataset.steamPricePlus) {
        return false;
    }
    document.documentElement.dataset.steamPricePlus = "1";
    return true;
}

export async function applyFeature(feature: Feature<any>, ready?: Promise<unknown>): Promise<void> {
    try {
        await ready;
        if (await feature.isEnabled()) {
            await feature.apply();
        }
    } catch (e) {
        console.error(`Steam Price Plus: ${feature.name} failed`, e);
    }
}
