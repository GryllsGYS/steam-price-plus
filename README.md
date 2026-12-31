# Steam Price Plus

> **非官方修改版。** 本项目基于 [Augmented Steam](https://github.com/IsThereAnyDeal/AugmentedSteam) 6.0.2（GPL-3.0）修改，修改始于 2026-12-30，版本号从 1.0.0 起自行编排。它与 Augmented Steam、IsThereAnyDeal、SteamPY、CdkeyNoGap、GG.deals、AllKeyShop、Valve 均无隶属关系，也未获其认可。**本扩展的问题请不要反馈给上游。**

在 Steam 商店页和愿望单上按账号地区显示价格。它只做价格，不包含 Augmented Steam 的其他功能，可以和商店版 Augmented Steam 一起用。

*English: an unofficial, price-only modification of Augmented Steam 6.0.2 (GPL-3.0). It shows regional prices on Steam store and wishlist pages. See [English summary](#english-summary).*

<p align="center">
  <img src="docs/screenshots/store-prices.png" width="680" alt="Steam 商店页《雾锁王国》（Enshrouded）的购买区域：购买框上方的价格框左边是当前最低 ¥110.40 和历史最低 ¥73.50，右边是 SteamPY ¥109.99 和标着“最低”的 CdkeyNoGap ¥98.00">
</p>
<p align="center">
  <sub>国区商店页：价格框在标准版购买选项上方，左边一组是 IsThereAnyDeal 的当前最低和历史最低，右边一组是 SteamPY 和 CdkeyNoGap（SteamPY 价格需要先<a href="#设置-steampy-token">填入自己的 token</a>）。最便宜的 Key 同时低于 Steam 现价和当前最低时，会标上“最低”。<br>截图摄于 2026-12-31，图中价格只代表当时的报价。</sub>
</p>

<p align="center">
  <img src="docs/screenshots/wishlist.png" width="680" alt="Steam 愿望单节选：鼠标停在中间的《雾锁王国》（Enshrouded）上，它下方展开价格框，CdkeyNoGap ¥98.00 标着“最低”；上下相邻的 FINAL FANTASY RESONANCE 和 Castlevania: Belmont's Curse 没有价格框">
</p>
<p align="center">
  <sub>国区愿望单（节选）：鼠标停在哪个游戏上，哪个游戏下方才展开价格框，移开就收起。图中停在《雾锁王国》上，上下两个游戏没有展开。<br>截图摄于 2026-12-31，图中价格只代表当时的报价。</sub>
</p>

<p align="center">
  <a href="#安装">安装</a> ·
  <a href="#设置-steampy-token">设置 SteamPY token</a> ·
  <a href="#网络请求与隐私">网络请求与隐私</a> ·
  <a href="#english-summary">English</a>
</p>

## 价格来源

| 来源 | 显示什么 | 需要凭据或授权 |
| --- | --- | --- |
| **IsThereAnyDeal** | 各授权商店的当前最低价和史低 | 否 |
| **SteamPY（国区）** | 有库存卖家的 CDKey 最低价（人民币）和该卖家库存 | 是，需要自己填 token |
| **CdkeyNoGap（国区）** | 比价站上列出的 Steam CDKey 最低价（人民币） | 否 |
| **GG.deals** | 支持地区的 Key 商店报价 | 需要 API key 和站点权限 |
| **AllKeyShop** | 非国区账号所在地区可激活的标准版 Steam Key | 默认关闭，需主动开启并授权 |

地区优先采用选项页的手动设置，其次是 Steam 登录账号的地区，最后是本地记住的上次登录地区。若都未知，IsThereAnyDeal 按美国和美元查询，其他来源不查询。[地区与来源对照表](src/js/PriceSources/sources.ts)列出了 GG.deals 支持的地区。

- 游戏页：每个购买选项上方是 IsThereAnyDeal 价格，标准版上方还有 Key 商店价格。两者左右并排，位置不够宽时上下排列。
- 愿望单：鼠标移到游戏条目上时，在它下方展开同样的价格框，移开就收起。
- 最便宜的 Key 同时低于 Steam 现价和 IsThereAnyDeal 当前最低时，会标上“最低”。
- 礼包和捆绑包页（`/sub/`、`/bundle/`）：只有 IsThereAnyDeal。
- 选项页的“以此货币查看”默认是“自动检测”，按账号货币显示。选了别的货币时，每个价格先显示原价，后面用括号附上换算价，例如 `¥ 110.40 ($15.20)`。换算只影响显示：查哪个地区、哪个价格最低都仍按账号货币算。取不到汇率时只显示原价。改动后刷新 Steam 页面生效。
- 查不到报价的来源会整行隐藏。SteamPY、CdkeyNoGap 和 GG.deals 的报价最多缓存 30 分钟，AllKeyShop 的查价结果缓存 1 小时（没找到对应游戏时 6 小时），下单前请以来源网站为准。
- GG.deals 和 AllKeyShop 默认不查询。在选项页填入自己的 GG.deals API key 并允许访问 `api.gg.deals`，或点“开启” AllKeyShop 并允许访问 `www.allkeyshop.com`。选项页按账号地区显示对应的设置项。

## 安装

先从本仓库的 Releases 页下载 `steam-price-plus-<版本>.zip`，**解压**到一个固定的文件夹。装好后不要移动或删除这个文件夹。

### Edge / Chrome

1. 打开 `edge://extensions` 或 `chrome://extensions`。
2. 打开“开发人员模式”（Chrome 叫“开发者模式”）。
3. 点“加载解压缩的扩展”（Chrome 叫“加载未打包的扩展程序”），选择解压后的文件夹，也就是直接包含 `manifest.json` 的那一层。

### Steam 客户端（Millennium + Extendium）

1. 安装 [Millennium](https://steambrew.app/) 和 [Extendium](https://github.com/BossSloth/Extendium) 插件，并在 Millennium 里启用 Extendium。
2. 在 Steam 里点地址栏右侧的拼图图标 → **Manage extensions** → **Advanced extension management**，会打开 `chrome://extensions`。
3. 打开 **Developer mode**，点 **Load unpacked**，选择解压后的文件夹。

浏览器和 Steam 客户端的设置互相独立，SteamPY token、GG.deals API key 和 AllKeyShop 开关需要各设一次。

### 更新

用新版本的内容替换原文件夹，再到扩展管理页点“重新加载”。

## 设置 SteamPY token

不填 token 时，SteamPY 一行会提示需要登录，其他来源不受影响。

1. 在浏览器里登录 [steampy.com](https://steampy.com/)，取得你自己账号的 accessToken。请用电脑版网页登录后的 token，手机版登录拿到的 token 在本扩展里无效，会显示需要登录。
2. 打开本扩展的选项页，粘贴到“SteamPY accessToken”，点“保存”。这一项只在账号地区是中国时显示。

<p align="center">
  <img src="docs/screenshots/options.png" width="700" alt="Steam Price Plus 选项页：账号地区选为中国；SteamPY accessToken 显示未配置，旁边是保存和清除按钮；下面是 IsThereAnyDeal 价格的开关和货币选项">
</p>
<p align="center">
  <sub>选项页（账号地区为中国，尚未配置 token）：从上到下是账号地区、SteamPY token 和 IsThereAnyDeal 价格的开关。其他地区不显示 SteamPY 一栏，改为显示 AllKeyShop 和（支持的地区）GG.deals 的设置。<br>截图摄于 2026-12-30。</sub>
</p>

- token 由你自己填写，只存在本机的扩展存储（`browser.storage.local`）里，不会同步。
- 扩展只在向 `https://steampy.com` 查询卖家列表时，把 token 放进请求头发送，不会发给其他网站。
- 选项页的“清除”按钮可以随时删除它。
- **token 等同于登录凭证。不要发给别人，也不要贴到 issue 或截图里。**

## 和商店版 Augmented Steam 一起用

两个扩展都会显示 IsThereAnyDeal 价格。为避免重复，请在**商店版 Augmented Steam** 的选项里关掉两个开关：

**选项 → 价格 → 来自 IsThereAnyDeal 的价格信息**

- **在商店页面显示**：关
- **在愿望单中显示**：关

商店版的其他功能不受影响。本扩展的选项页里有同名开关，那两个保持打开。

## “国区”标签的依据

标签依据的是两个网站自己的规则，**没有逐一核实每个卖家的 Key**：

- **SteamPY**：使用的是该站的国区市场接口，按平台规则标为国区。卖家数据里没有区域字段。
- **CdkeyNoGap**：标题或链接写明其他地区、或写明排除中国的条目会被排除，其余标为国区。该站的[激活区域说明](https://www.cdkeynogap.com/help/area.html)称所列 cdkey 都能在国区使用；但[帮助页](https://www.cdkeynogap.com/help)的一句说法是“**基本上**……都是可以在国区激活的”，其[条款](https://www.cdkeynogap.com/help/private.html)也不作保证。

购买前请在卖家页面确认激活区域。本扩展不销售任何商品，也不对 Key 的有效性或激活区域作保证。

## 网络请求与隐私

本扩展没有自己的服务器，也没有统计代码。查价时会直接访问：

| 网站 | 用途 | 发送的内容 |
| --- | --- | --- |
| `api.augmentedsteam.com` | IsThereAnyDeal 价格和汇率（上游的服务器） | 地区代码、游戏或礼包 ID、商店和优惠券筛选设置；查汇率时发送账号货币和所选货币的代码 |
| `api.isthereanydeal.com` | 商店列表 | 无游戏信息 |
| `store.steampowered.com` | 为 SteamPY 查询游戏对应的 Steam 包 ID；为 AllKeyShop 查询游戏英文名、开发和发行商、发行日期 | 游戏 ID |
| `steampy.com` | SteamPY 价格 | 游戏 ID、Steam 包 ID；查询卖家列表时带 token |
| `www.cdkeynogap.com` | CdkeyNoGap 价格 | 游戏名称 |
| `api.gg.deals` | 可选的 Key 商店报价 | 游戏 ID、地区和本地保存的 API key |
| `www.allkeyshop.com` | 授权开启后在后台搜索并读取公开页面，不执行网页脚本 | 游戏名、商品页面路径（英美使用对应语言路径），不带 Cookie，激活地区在本地筛选 |

**Origin 请求头改写：** 扩展会把自己发往 `https://www.cdkeynogap.com/` 的请求的 `Origin` 头改写为 `https://www.cdkeynogap.com`。原因是 Steam 客户端里扩展请求的 `Origin` 是 `null`，会被该站拒绝。规则见 [`src/rules/cdkeynogap-origin.json`](src/rules/cdkeynogap-origin.json)，不影响你正常浏览该网站。

AllKeyShop 从网页源码提取 JSON 报价，按账号地区和商家限制筛选标准版 Steam Key，排除礼物和账号。网页格式变化或无法确认激活地区时不显示报价。英国账号取英镑价，美国账号取美元价，其他取欧元价，和账号货币不同时在括号里附换算价（选了“以此货币查看”就换算成所选货币）。查价结果缓存 1 小时；拒绝访问或连接失败后会暂停查询至少 1 小时，暂停期间不显示 AllKeyShop。

## 已知限制

- SteamPY 按 Steam 购买选项里挑出的标准版包查询，挑不出时改用其他版本或不在购买选项里的包，多版本游戏可能对应到别的版本。
- CdkeyNoGap 和 AllKeyShop 靠解析网页取价，网站改版后可能失效。
- GG.deals 只支持部分地区，报价里的 Key 能否在该地区激活由 GG.deals 决定，扩展不核对。
- 在 Edge 和 Steam 客户端（Extendium）里实际用过；Chrome 使用相同的构建，没有单独实测。
- 构建脚本也能生成 Firefox 版，但没有实测，不随 Release 提供。

## 自己构建

需要 Node.js 24。

```sh
npm ci
npm run build -- chrome --production
```

输出在 `dist/prod.chrome`，Edge、Chrome 和 Steam 客户端都可以加载。

检查和测试：

```sh
npm run check
node src/js/PriceSources/SteamPY/run-tests.mjs
node src/js/PriceSources/CdkeyNoGap/run-tests.mjs
node src/js/PriceSources/Content/run-tests.mjs
node src/js/PriceSources/GGdeals/run-tests.mjs
node src/js/PriceSources/AllKeyShop/run-tests.mjs
```

本项目新增的代码主要在 [`src/js/PriceSources/`](src/js/PriceSources/)。

## 致谢与许可证

- 上游项目：[Augmented Steam](https://github.com/IsThereAnyDeal/AugmentedSteam)，由 [IsThereAnyDeal](https://isthereanydeal.com/) 开发，主页 [augmentedsteam.com](https://augmentedsteam.com/)。想支持原作者，请前往上游项目。
- Augmented Steam 是 [Enhanced Steam](https://github.com/jshackles/Enhanced_Steam) 的分支和后继者。Enhanced Steam is Copyright 2012-2018 Jason Shackles.
- 感谢[历次提交的贡献者](CONTRIBUTORS.md)。提交改动前请运行上面的检查和测试，并在本仓库说明涉及的地区及页面。
- 图标沿用自 Augmented Steam。

本项目以 GNU General Public License v3 或更新版本发布，全文见 [LICENSE](LICENSE) 或 <https://www.gnu.org/licenses/gpl-3.0.html>。软件按“原样”提供，不附带任何担保。

## English summary

Steam Price Plus is a **modified, unofficial** build of [Augmented Steam](https://github.com/IsThereAnyDeal/AugmentedSteam) 6.0.2 (GPL-3.0; modified since 2026-12-30). It has its own version numbers, starting with 1.0.0. It is not affiliated with or endorsed by Augmented Steam, IsThereAnyDeal, SteamPY, CdkeyNoGap, GG.deals, AllKeyShop or Valve. Please do not report its bugs upstream.

- **What it does:** shows IsThereAnyDeal prices (current and historical low) on Steam store and wishlist pages, next to key prices for the account's country: SteamPY and CdkeyNoGap in China, GG.deals (supported countries) and AllKeyShop elsewhere. On the wishlist, the price box opens only under the game you point at. Package and bundle pages have IsThereAnyDeal prices only.
- **Account country:** the one chosen in the options page, otherwise that of the signed-in Steam account, otherwise the last one seen. When it is unknown, IsThereAnyDeal shows US prices in USD and the other sources are not queried.
- **View in currency:** by default prices are in the account's currency. If you choose another one in the options page ("以此货币查看"), every price is followed by the converted one in brackets, e.g. `¥ 110.40 ($15.20)`. Only the display changes: prices are still looked up and compared for the account's country. Without an exchange rate only the original price is shown.
- **"最低" (lowest) mark:** the cheapest key is marked when it is cheaper than both the Steam price and the current low on IsThereAnyDeal.
- **Install:** extract the release zip, then use "Load unpacked" in Edge or Chrome. In the Steam client, do the same through Millennium's [Extendium](https://github.com/BossSloth/Extendium) plugin.
- **SteamPY token:** you enter it yourself in the options page. It is stored locally and sent only to steampy.com. Treat it like a password.
- **GG.deals:** not queried by default. It needs your own API key, entered in the options page, and permission to access api.gg.deals. The key is stored locally and sent only to api.gg.deals. The extension does not check whether the keys GG.deals lists can be activated in your country.
- **AllKeyShop:** off by default. You have to turn it on in the options page and allow access to www.allkeyshop.com. The extension then reads its public pages in the background and shows only standard edition Steam keys that the page lists as activatable in your country, not gifts or accounts.
- **Privacy:** the extension has no server of its own and no analytics. The sites it contacts are listed in [网络请求与隐私](#网络请求与隐私) (in Chinese).
- **With the store version of Augmented Steam:** turn off its two switches under Options → Price (show on store page, show in wishlist) to avoid duplicate prices.
- **"China region" (国区) label:** based on the two sites' own rules. Individual sellers' keys were not verified, and CdkeyNoGap's terms give no guarantee.
- **Origin header:** the extension rewrites the `Origin` header of its own requests to www.cdkeynogap.com.
