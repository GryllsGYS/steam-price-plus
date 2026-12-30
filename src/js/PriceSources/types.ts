// Shared contract between the price sources and the UI.
//
// Each source exports a PriceProvider from its own folder:
//   src/js/PriceSources/SteamPY/index.ts
//   src/js/PriceSources/CdkeyNoGap/index.ts
//   src/js/PriceSources/GGdeals/index.ts
//   src/js/PriceSources/AllKeyShop/index.ts
// Providers run in the background context (they do the network requests).

export interface PriceQuery {
    appid: number;
    title: string; // Steam store title, for sources that can only search by name
    country: string; // of the user's Steam account, e.g. "CN"
}

export type PriceResult =
    | {
          status: "ok";
          price: number;
          currency: string; // e.g. "EUR", always "CNY" for accounts in China
          // The account's country, e.g. "CN". Keys that don't activate there are
          // left out.
          region: string;
          stock: number | null; // null when the source does not say
          url: string; // page where the offer can be seen
          subid?: number; // Steam package that was looked up, if the source goes by package
          coupon?: string; // that the price needs
          fetchedAt: number; // ms since epoch
      }
    | {status: "not_found"; url?: string; subid?: number} // no offer for the account's country
    // The user has to do something in the options. Without a reason: no token, or
    // the token expired. A source that is not set up is not shown.
    | {status: "auth_required"; reason?: "not_set_up" | "invalid_key" | "unconfirmed_email"}
    | {status: "error"; message: string};

export interface PriceProvider {
    id: "steampy" | "cdkeynogap" | "ggdeals" | "allkeyshop";
    label: string;
    getPrice(query: PriceQuery): Promise<PriceResult>;
}

// browser.storage.local key holding the user's SteamPY accessToken.
// The token must never be synced, logged or sent anywhere but steampy.com.
export const STEAMPY_TOKEN_KEY = "steampyAccessToken";

// The same for the user's GG.deals API key, which must only be sent to gg.deals.
export const GGDEALS_STORAGE_KEY = "ggdealsApiKey";
