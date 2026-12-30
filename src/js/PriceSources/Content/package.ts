import {EBootstrapMode} from "@Content/Modules/Context/EBootstrapMode";
import FStorePrices from "./FStorePrices";
import {applyFeature, claimPage, PriceContext} from "./bootstrap";
import "./content.css";

/**
 * SteamPY and CdkeyNoGap are looked up by app, so packages only have IsThereAnyDeal prices
 *
 * @contentScript
 * @match *://*.steampowered.com/sub/*
 * @match *://*.steampowered.com/bundle/*
 */
export function run(): void {
    if (!claimPage()) {
        return;
    }
    const context = new PriceContext(EBootstrapMode.Legacy);
    applyFeature(new FStorePrices(context));
}
