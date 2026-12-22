// Metro for a Bun workspaces monorepo (Expo SDK 58).
//
// Since SDK 52, `expo/metro-config` detects the workspace root by itself and sets what the
// monorepo guide used to ask for by hand:
//   - watchFolders: the workspace root (so packages/* and the root node_modules are watched);
//   - resolver.nodeModulesPaths: [apps/mobile/node_modules, <root>/node_modules].
// Bun's isolated installs link every package from node_modules/.bun, and Metro follows those
// symlinks, so @storeforge/contracts and @storeforge/api-client resolve to packages/*/dist.
// Do not add disableHierarchicalLookup or extraNodeModules: they break the isolated layout.
// Run `EXPO_DEBUG=1 bunx expo export` to print the folders Metro uses.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
