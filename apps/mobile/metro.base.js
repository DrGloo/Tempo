const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");
const extraThemes = require("./generated-uniwind-theme-names.json");

/** @type {import("expo/metro-config").MetroConfig} */
const config = getDefaultConfig(__dirname);
const workspaceRoot = path.resolve(__dirname, "../..");
const generatedLicenseModuleRoot = path.join(__dirname, ".generated", "third-party-licenses");
const escapedWorkspaceRoot = workspaceRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const generatedDeviceStreamRoot = path.join(__dirname, ".generated", "device-stream");
const generatedPreviewStreamRoot = path.join(__dirname, ".generated", "preview-stream");
const generatedBuildInfoRoot = path.join(__dirname, ".generated", "build-info");

// Inline requires defer each import of our own sources to its first use so cold boot evaluates
// fewer modules before first paint. Side-effect imports (`import "x"`) still run in place.
// App.tsx stays inlined so deferred services and unused paths do not evaluate pre-splash.
const inlinedSourceRoots = [path.join(__dirname, "src"), path.join(workspaceRoot, "packages")];
const eagerSources = new Set([path.join(__dirname, "index.ts")]);
const isInlinedSource = (filePath) =>
  /\.tsx?$/.test(filePath) &&
  !filePath.includes(`${path.sep}node_modules${path.sep}`) &&
  !eagerSources.has(filePath) &&
  inlinedSourceRoots.some((root) => filePath.startsWith(root + path.sep));

config.transformer = {
  ...config.transformer,
  getTransformOptions: async () => ({
    transform: {
      experimentalImportSupport: true,
      inlineRequires: {
        // Metro tests `filePath in blockList`, so a `has` trap selects the files to inline.
        blockList: new Proxy(
          {},
          { has: (_target, filePath) => !isInlinedSource(String(filePath)) },
        ),
      },
      nonInlinedRequires: [
        // Metro's defaults, which this list replaces.
        "React",
        "react",
        "react/jsx-dev-runtime",
        "react/jsx-runtime",
        "react-compiler-runtime",
        "react-native",
        // Importing these installs handlers or native state.
        "expo",
        "expo-asset",
        "expo-task-manager",
        "expo-notifications",
        "react-native-gesture-handler",
        "react-native-reanimated",
        "react-native-worklets",
      ],
    },
  }),
};

config.watchFolders = [...new Set([...(config.watchFolders ?? []), workspaceRoot])];
config.resolver = {
  ...config.resolver,
  blockList: [
    ...(Array.isArray(config.resolver?.blockList)
      ? config.resolver.blockList
      : config.resolver?.blockList
        ? [config.resolver.blockList]
        : []),
    new RegExp(`${escapedWorkspaceRoot}[/\\\\]\\.tempo[/\\\\].*`),
  ],
  extraNodeModules: {
    ...config.resolver?.extraNodeModules,
    "@drgloo/mobile-third-party-licenses": generatedLicenseModuleRoot,
    "@drgloo/mobile-device-stream": generatedDeviceStreamRoot,
    "@drgloo/mobile-preview-stream": generatedPreviewStreamRoot,
    "@drgloo/mobile-build-info": generatedBuildInfoRoot,
  },
};

// Load a module where it is first used, so a launch evaluates what Home needs and no other screen.
// What acts when it loads needs a bare import (`import "./x"`) in a file that imports nothing else
// from it, or Metro joins the two. Packages load as before: some depend on it, and a lookup at each
// use slows Effect's hot loops by 40%.
const installedPackages = `${path.sep}node_modules${path.sep}`;
const { getTransformOptions } = config.transformer;
config.transformer = {
  ...config.transformer,
  getTransformOptions: async (...args) => {
    const options = await getTransformOptions(...args);
    return {
      ...options,
      transform: {
        ...options.transform,
        // Metro only asks whether a file's path is in the list.
        inlineRequires: {
          blockList: new Proxy({}, { has: (_list, file) => file.includes(installedPackages) }),
        },
      },
    };
  },
  // Our sources resolve every require as an ESM import, as before inlining. An alias inlined
  // twice (`export const a = imported.b`) loses its import location, so Metro would resolve it
  // with the `require` condition, which our packages do not export.
  resolveRequest: (context, moduleName, platform) =>
    context.resolveRequest(
      isInlinedSource(context.originModulePath) ? { ...context, isESMImport: true } : context,
      moduleName,
      platform,
    ),
};

module.exports = withUniwindConfig(config, {
  cssEntryFile: "./global.css",
  extraThemes,
  polyfills: { rem: 14 },
});
