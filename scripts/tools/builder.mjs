import esbuild from "esbuild"
import pluginSvelte from "esbuild-svelte";
import path from "path";
import fs from "node:fs/promises";
import {sveltePreprocess} from "svelte-preprocess";
import ManifestBuilder from "./manifestBuilder.mjs";
import {process} from "./manifestPreprocess.mjs";

const __dirname = import.meta.dirname;

function* contentScripts(srcDir, distDir, metafile, contentScriptsMap) {
    let outputMap = new Map();
    for (let [outfilePath, output] of Object.entries(metafile.outputs)) {
        if (!output.entryPoint) {
            continue;
        }

        outputMap.set(path.relative(srcDir, output.entryPoint), {
            js: [path.relative(distDir, outfilePath).replaceAll("\\", "/")],
            css: output.cssBundle ? [path.relative(distDir, output.cssBundle).replaceAll("\\", "/")] : []
        });
    }

    for (let [srcfilePath, settings] of contentScriptsMap.entries()) {
        srcfilePath = path.relative(srcDir, srcfilePath)
        if (!outputMap.has(srcfilePath)) {
            continue;
        }

        let {matches, excludes, run_at} = settings;
        let {js, css} = outputMap.get(srcfilePath);

        yield {
            matches,
            excludes,
            js: [...js],
            css: [...css],
            run_at
        };
    }
}

/** Not that of changelog.yml, which is the one of Augmented Steam that this is based on */
async function getVersion(path) {
    return JSON.parse(await fs.readFile(path, "utf8")).version;
}

export default async function(options) {
    const rootDir = path.resolve(__dirname, "../../");
    const srcDir = path.resolve(rootDir, "src");
    const distDir = path.resolve(rootDir, `dist/${options.dev ? "dev" : "prod"}.${options.browser}`);
    const tmpDir = path.resolve(rootDir, `${distDir}/.tmp`);

    try {
        await fs.rm(distDir, {recursive: true});
    } catch {}

    await fs.mkdir(distDir, {recursive: true});

    // Only what the price features use, see also web_accessible_resources in manifest.mjs
    for (let asset of [
        "html/price-options.html",
        "img/ico_external_link.gif",
        "img/itad.png",
        "img/logo",
        "localization/compiled",
        "rules",
        "scriptlets/PriceHydration.js"
    ]) {
        await fs.cp(`${srcDir}/${asset}`, `${distDir}/${asset}`, {recursive: true});
    }
    await fs.cp(`${rootDir}/LICENSE`, `${distDir}/LICENSE`);

    // Price-only build: meant to run next to the store version of Augmented Steam,
    // so none of the upstream content scripts, styles or background jobs are included.
    const pages = {
        "store/app": "app.ts",
        "store/package": "package.ts",
        "store/wishlist": "wishlist.ts",
    };

    let manifestMap = new Map();
    let contentEntryPoints = [];
    try {
        await fs.rm(tmpDir, {recursive: true})
    } catch {}
    for (const [out, file] of Object.entries(pages)) {
        const tmpOut = `${tmpDir}/${out}.ts`;
        try {
            await fs.mkdir(path.dirname(tmpOut), {recursive: true});
        } catch {}

        const importPath = path.normalize(`${srcDir}/js/PriceSources/Content/${file}`).replaceAll("\\", "\\\\");
        await fs.writeFile(tmpOut, `import {run} from "${importPath}";\nrun();\n`);
        contentEntryPoints.push({out, in: tmpOut});

        const manifestConfig = await process(importPath);
        if (manifestConfig) {
            manifestMap.set(tmpOut, manifestConfig);
        } else {
            // TODO warning or error or something
        }
    }

    let result = await esbuild.build({
        target: ["es2023", "firefox115"],
        entryPoints: [
            // options
            {out: "options", in: `${srcDir}/js/PriceSources/Options/options.ts`},
            // background
            {out: "background", in: `${srcDir}/js/PriceSources/background.ts`},
            // content
            ...contentEntryPoints,
        ],
        globalName: "_spp",
        format: "iife",
        outdir: distDir,
        outbase: srcDir,
        entryNames: "[ext]/[dir]/[name]",
        assetNames: "[dir]/[name]",
        keepNames: true, // needed so we have proper feature names in overview modal
        bundle: true,
        minify: !options.dev,
        sourcemap: true,
        splitting: false,
        mainFields: ["svelte", "browser", "module", "main"],
        conditions: ["svelte", "browser"],
        metafile: true,
        logLevel: "warning",
        plugins: [
            pluginSvelte({
                preprocess: sveltePreprocess({
                    sourceMap: true
                }),
                compilerOptions: {
                    css: "external",
                    // The default hash is the same as in the store version of Augmented Steam,
                    // whose styles would then also apply to our copies of its components
                    cssHash: ({hash, css}) => `spp-${hash(css)}`,
                    dev: options.dev
                }
            }),
            {
                name: "extension-assets",
                setup(build) {
                    build.onResolve({ filter: /extension:\/\// }, args => {
                        return {
                            path: options.browser === "firefox"
                                ? args.path.replace("extension://", "moz-extension://__MSG_@@extension_id__/")
                                : args.path.replace("extension://", "chrome-extension://__MSG_@@extension_id__/"),
                            external: true
                        }
                    })
                },
            },
            // manifestPlugin.plugin
        ],
        define: {
            "__FIREFOX": JSON.stringify(options.browser === "firefox"),
            "__CHROME": JSON.stringify(options.browser === "chrome"),
            "__EDGE": JSON.stringify(options.browser === "edge")
        },
        loader: {
            ".svg": "file",
            ".png": "file",
            // ".gif": "file",
            // ".jpg": "file"
        }
    });

    // clean tmpDir
    try {
        await fs.rm(tmpDir, {recursive: true})
    } catch {}

    /**
     * Build manifest
     */
    let builder = new ManifestBuilder();
    builder.version(await getVersion(`${rootDir}/package.json`));
    for (let script of contentScripts(srcDir, distDir, result.metafile, manifestMap)) {
        builder.contentScript(script);
    }
    let manifest = builder.build({
        dev: options.dev,
        browser: options.browser
    });

    await fs.writeFile(`${distDir}/manifest.json`, JSON.stringify(manifest, null, 2));
}
