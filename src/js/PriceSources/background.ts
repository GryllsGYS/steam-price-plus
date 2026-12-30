import browser from "webextension-polyfill";
import {EAction} from "@Background/EAction";
import IndexedDB from "@Background/Db/IndexedDB";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import AugmentedSteamApi from "@Background/Modules/AugmentedSteam/AugmentedSteamApi";
import ITADApi from "@Background/Modules/IsThereAnyDeal/ITADApi";
import Environment, {ContextType} from "@Core/Environment";
import PriceSourcesApi from "./PriceSourcesApi";

Environment.CurrentContext = ContextType.Background;

const augmentedSteamApi = new AugmentedSteamApi();

// The API classes can do more than this, but nothing else is reachable: this
// extension runs next to Augmented Steam and must not repeat its work.
const handlers = new Map<string, MessageHandlerInterface>([
    [EAction.Prices, augmentedSteamApi],
    [EAction.Rates, augmentedSteamApi],
    [EAction.StoreList, new ITADApi()],
    [EAction.PriceSources_Get, new PriceSourcesApi()]
]);

// sender.tab is not checked, Extendium/CEF may omit it for content scripts.
browser.runtime.onMessage.addListener((message: any): undefined|Promise<any> => {
    const handler = handlers.get(message?.action);
    if (!handler) {
        return;
    }

    return (async () => {
        try {
            if (message.action !== EAction.PriceSources_Get) {
                await IndexedDB.init(); // cache of the upstream APIs
            }
            return await handler.handle(message, undefined);
        } catch (err) {
            console.error(`Failed to execute "${message.action}"`, err);
            throw new Error(String(err));
        }
    })();
});
