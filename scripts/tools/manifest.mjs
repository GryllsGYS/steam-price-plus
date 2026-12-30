
export default {
    name: "Steam Price Plus",
    short_name: "SPP",
    description: "Shows IsThereAnyDeal, SteamPY, CdkeyNoGap, GG.deals and AllKeyShop prices on Steam store and wishlist pages",
    icons: {
        128: "img/logo/as128.png",
        48: "img/logo/as48.png",
        32: "img/logo/as32.png"
    },
    manifest_version: 3,
    options_ui: {
        page: "html/price-options.html",
        open_in_tab: true
    },
    permissions: [
        "storage",
        "declarativeNetRequestWithHostAccess"
    ],
    declarative_net_request: {
        rule_resources: [
            {
                id: "cdkeynogap_origin",
                enabled: true,
                path: "rules/cdkeynogap-origin.json"
            }
        ]
    },
    host_permissions: [
        "https://store.steampowered.com/*", // app details, used by SteamPY
        "https://steampy.com/*",
        "https://www.cdkeynogap.com/*"
    ],
    optional_permissions: [],
    // Asked for in the options, see src/js/PriceSources/optionalAccess.ts. Never make
    // these required: updated extensions are disabled until that is accepted.
    optional_host_permissions: [
        "https://api.gg.deals/*",
        "https://www.allkeyshop.com/*"
    ],
    web_accessible_resources: [
        {
            resources: [
                "html/price-options.html",
                "img/ico_external_link.gif",
                "img/itad.png",
                "localization/compiled/*"
            ],
            matches: [
                "*://*.steampowered.com/*"
            ]
        }
    ],
    background: {},
    content_scripts: [
        {
            matches: [
                "*://*.steampowered.com/wishlist*",
                "*://*.steampowered.com//wishlist*"
            ],
            js: [
                "scriptlets/PriceHydration.js"
            ],
            run_at: "document_end",
            world: "MAIN"
        }
    ]
};
