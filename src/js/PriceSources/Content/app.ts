import AppId from "@Content/Modules/GameId/AppId";
import {EBootstrapMode} from "@Content/Modules/Context/EBootstrapMode";
import FStorePrices from "./FStorePrices";
import {applyFeature, claimPage, PriceContext} from "./bootstrap";
import "./content.css";

/**
 * @contentScript
 * @match *://*.steampowered.com/app/*
 */
export function run(): void {
    // Error pages (e.g. region-locked, age-gated) have no prices
    if (document.getElementById("error_box") || !claimPage()) {
        return;
    }

    const context = new PriceContext(
        EBootstrapMode.Legacy,
        AppId.fromUrl(window.location.host + window.location.pathname),
        document.querySelector(".apphub_AppName")?.textContent ?? ""
    );

    applyFeature(new FStorePrices(context));
}
