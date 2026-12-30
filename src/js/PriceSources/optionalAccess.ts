import browser from "webextension-polyfill";

export interface OptionalAccess {
    hasAccess(): Promise<boolean>;
    /** Has to be called directly from a click, browsers only ask for permissions then */
    requestAccess(): Promise<boolean>;
    removeAccess(): Promise<void>;
}

/**
 * Access to a site that the user allows in the options: requiring it would make
 * browsers disable the extension on update until the user accepts. The origins are
 * also listed in scripts/tools/manifest.mjs.
 */
export function optionalAccess(origin: string): OptionalAccess {
    const permission = {origins: [origin]};
    return {
        async hasAccess() {
            try {
                return await browser.permissions.contains(permission);
            } catch {
                return false; // no permissions API
            }
        },
        requestAccess: () => browser.permissions.request(permission),
        async removeAccess() {
            try {
                await browser.permissions.remove(permission);
            } catch {
                // Sources that are turned off request nothing, even if the browser keeps the access
            }
        }
    };
}
