import OptionsPage from "./OptionsPage.svelte";
import Environment, {ContextType} from "@Core/Environment";
import Language from "@Core/Localization/Language";
import Localization from "@Core/Localization/Localization";
import {SettingsStore} from "@Core/Storage/Settings.svelte";
import {mount} from "svelte";

Environment.CurrentContext = ContextType.Options;

document.addEventListener("DOMContentLoaded", async () => {
    await SettingsStore.init();
    await Localization.init(new Language("schinese")); // like the rest of the page
    mount(OptionsPage, {
        target: document.querySelector("#options")!
    });
});
