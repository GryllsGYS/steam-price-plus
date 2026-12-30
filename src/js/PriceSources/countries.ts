export const CHINA = "CN";

/** Upper case ISO 3166-1 alpha-2 code, null for anything else */
export function normalizeCountry(value: unknown): string|null {
    const code = typeof value === "string" ? value.trim().toUpperCase() : "";
    return /^[A-Z]{2}$/.test(code) ? code : null;
}

// Steam's currency by country of the account. Countries without a live currency
// pay in US dollars, or in euros when they are in Europe:
// https://partner.steamgames.com/doc/store/pricing/currencies
const COUNTRIES_BY_CURRENCY: Record<string, string> = {
    AED: "AE",
    AUD: "AU CC CX KI NF NR TV",
    BRL: "BR",
    CAD: "CA",
    CHF: "CH LI",
    CLP: "CL",
    CNY: "CN",
    COP: "CO",
    CRC: "CR",
    EUR: "AD AL AT AX BA BE BG CY CZ DE DK EE ES FI FO FR GF GP GR HR HU IE IS IT LT LU LV MC ME MF MK MQ MT NL PM PT "
        + "RE RO RS SE SI SK SM VA XK YT BL",
    GBP: "GB GG GI IM JE",
    HKD: "HK",
    IDR: "ID",
    ILS: "IL",
    INR: "IN",
    JPY: "JP",
    KRW: "KR",
    KWD: "KW",
    KZT: "KZ",
    MXN: "MX",
    MYR: "MY",
    NOK: "NO SJ",
    NZD: "NZ CK NU TK",
    PEN: "PE",
    PHP: "PH",
    PLN: "PL",
    QAR: "QA",
    RUB: "RU",
    SAR: "SA",
    SGD: "SG",
    THB: "TH",
    TWD: "TW",
    UAH: "UA",
    UYU: "UY",
    VND: "VN",
    ZAR: "ZA",
};

const CURRENCY_BY_COUNTRY = new Map<string, string>();
for (const [currency, countries] of Object.entries(COUNTRIES_BY_CURRENCY)) {
    for (const country of countries.split(" ")) {
        CURRENCY_BY_COUNTRY.set(country, currency);
    }
}

export function currencyOf(country: string): string {
    return CURRENCY_BY_COUNTRY.get(country) ?? "USD";
}
