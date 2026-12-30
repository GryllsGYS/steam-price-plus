import {optionalAccess} from "../optionalAccess";

// Asked for when the user saves a key
export const {hasAccess, requestAccess, removeAccess} = optionalAccess("https://api.gg.deals/*");
