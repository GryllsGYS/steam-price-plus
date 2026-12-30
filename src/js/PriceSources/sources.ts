import {CHINA} from "./countries";
import type {PriceProvider} from "./types";

export type ProviderId = PriceProvider["id"];

interface Source {
    id: ProviderId;
    label: string;
    countries: string[] | null; // of the accounts it is asked for, null: all but China
    /** The prices are not always in the currency of the account, so they are converted too */
    convert?: boolean;
}

/**
 * The price sources besides IsThereAnyDeal, in the order in which they are shown.
 *
 * SteamPY and CdkeyNoGap have keys for China: SteamPY by its platform rules, and
 * CdkeyNoGap says that all keys it lists can be activated there, see
 * CdkeyNoGap/index.ts.
 *
 * GG.deals has prices for these countries only. Its region "eu" is not used for
 * others, as prices are never those of another region than the account's.
 *
 * AllKeyShop is for all other accounts, and only shows what it says can be activated
 * in the country.
 */
export const SOURCES: Source[] = [
    {id: "steampy", label: "SteamPY", countries: [CHINA]},
    {id: "cdkeynogap", label: "CdkeyNoGap", countries: [CHINA]},
    {
        id: "ggdeals",
        label: "GG.deals",
        countries: "AU BE BR CA CH DE DK ES FI FR GB IE IT NL NO PL SE US".split(" ")
    },
    {id: "allkeyshop", label: "AllKeyShop", countries: null, convert: true}
];

/** None if the country is not known */
export function sourcesFor(country: string|null): ProviderId[] {
    return SOURCES.filter(({countries}) => country !== null
        && (countries ? countries.includes(country) : country !== CHINA)).map(({id}) => id);
}
