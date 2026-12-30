import {optionalAccess} from "../optionalAccess";

// Asked for when the user turns AllKeyShop on
export const {hasAccess, requestAccess, removeAccess} = optionalAccess("https://www.allkeyshop.com/*");
