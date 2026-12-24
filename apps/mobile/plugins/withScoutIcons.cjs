const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withXcodeProject,
} = require("expo/config-plugins");
const {
  SCOUT_ICON_FACE_SCALE,
  scoutColors,
  scoutExpressions,
  scoutPath,
} = require("../../../packages/shared/src/scout.ts");

const variants = Object.entries(scoutColors).flatMap(([color, palette]) =>
  Object.keys(scoutExpressions).map((expression) => ({
    name: `scout_${color}_${expression}`,
    ...palette,
    shape: scoutPath(expression),
  })),
);
const alternatives = variants.filter(({ name }) => name !== "scout_mint_classic");

function withAppleIcons(config) {
  return withXcodeProject(config, async (cfg) => {
    const project = cfg.modResults;
    const target = project.getFirstTarget().firstTarget;
    const configurations = project.pbxXCConfigurationList()[target.buildConfigurationList];
    for (const { value } of configurations.buildConfigurations) {
      const settings = project.pbxXCBuildConfigurationSection()[value].buildSettings;
      settings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${alternatives.map((v) => v.name).join(" ")}"`;
    }
    const catalog = path.join(
      cfg.modRequest.platformProjectRoot,
      cfg.modRequest.projectName,
      "Images.xcassets",
    );
    // Use the same rasterizer as the repository's Android icon exporter.
    const sharp = createRequire(require.resolve("../../../scripts/package.json"))("sharp");
    for (const { name, background, ink, shape } of alternatives) {
      const dir = path.join(catalog, name + ".appiconset");
      fs.mkdirSync(dir, { recursive: true });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100"><rect width="100" height="100" fill="${background}"/><path transform="translate(50 50) scale(${SCOUT_ICON_FACE_SCALE}) translate(-50 -50)" fill="${ink}" fill-rule="evenodd" d="${shape}"/></svg>`;
      await sharp(Buffer.from(svg)).removeAlpha().png().toFile(path.join(dir, "icon.png"));
      fs.writeFileSync(
        path.join(dir, "Contents.json"),
        JSON.stringify({
          images: [
            { idiom: "universal", platform: "ios", size: "1024x1024", filename: "icon.png" },
          ],
          info: { version: 1, author: "xcode" },
        }),
      );
    }
    return cfg;
  });
}

function withLauncherAliases(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const main = app.activity.find((item) => item.$["android:name"].endsWith(".MainActivity"));
    const isLauncher = (filter) =>
      filter.category?.some(
        (item) => item.$["android:name"] === "android.intent.category.LAUNCHER",
      );
    const aliases = app["activity-alias"] ?? [];
    const isScout = (alias) => alias.$["android:name"].startsWith(".scout_");
    const launcher =
      main["intent-filter"].find(isLauncher) ?? aliases.find(isScout)?.["intent-filter"]?.[0];
    if (!launcher) throw new Error("Missing Tempo launcher intent");
    // Keep deep links on MainActivity. Only launcher aliases are ever disabled.
    main["intent-filter"] = main["intent-filter"].filter((filter) => !isLauncher(filter));
    app["activity-alias"] = [
      ...aliases.filter((alias) => !isScout(alias)),
      ...variants.map(({ name }) => {
        const primary = name === "scout_mint_classic";
        return {
          $: {
            "android:name": "." + name,
            "android:targetActivity": main.$["android:name"],
            "android:enabled": String(primary),
            "android:exported": "true",
            "android:icon": primary ? app.$["android:icon"] : "@drawable/" + name,
          },
          "intent-filter": [launcher],
        };
      }),
    ];
    return cfg;
  });
}

function withAndroidArtwork(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res");
      for (const folder of ["drawable", "drawable-anydpi-v26"])
        fs.mkdirSync(path.join(res, folder), { recursive: true });
      for (const { name, background, ink, shape } of alternatives) {
        const vector = (
          scale,
          offset,
          back,
        ) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="100" android:viewportHeight="100">
${back ? `<path android:fillColor="${background}" android:pathData="M0,0H100V100H0Z"/>` : ""}
<group android:scaleX="${scale}" android:scaleY="${scale}" android:translateX="${offset}" android:translateY="${offset}">
<path android:fillColor="${ink}" android:fillType="evenOdd" android:pathData="${shape}"/>
</group></vector>`;
        fs.writeFileSync(path.join(res, "drawable", name + ".xml"), vector(1, 0, true));
        fs.writeFileSync(path.join(res, "drawable", name + "_face.xml"), vector(0.62, 19, false));
        fs.writeFileSync(
          path.join(res, "drawable-anydpi-v26", name + ".xml"),
          `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="${background}"/><foreground android:drawable="@drawable/${name}_face"/></adaptive-icon>`,
        );
      }
      return cfg;
    },
  ]);
}
module.exports = (config) => withAndroidArtwork(withLauncherAliases(withAppleIcons(config)));
