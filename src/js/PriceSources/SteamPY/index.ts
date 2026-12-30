import browser from "webextension-polyfill";
import {STEAMPY_TOKEN_KEY, type PriceProvider} from "../types";
import {fetchSteamPyPrice} from "./core";

const provider: PriceProvider = {
    id: "steampy",
    label: "SteamPY",
    getPrice: async (query) => {
        let token: unknown;
        try {
            const stored = await browser.storage.local.get(STEAMPY_TOKEN_KEY);
            token = stored[STEAMPY_TOKEN_KEY];
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {status: "error", message: `Could not read SteamPY token: ${message}`};
        }

        if (typeof token !== "string" || token.trim() === "") {
            return {status: "auth_required"};
        }

        return fetchSteamPyPrice(query, {token});
    },
};

export default provider;
