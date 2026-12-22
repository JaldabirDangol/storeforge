// babel-preset-expo adds the react-native-worklets plugin (Reanimated 4) by itself when the
// package is installed, so no plugin is listed here.
module.exports = function (api) {
  api.cache(true);
  return { presets: ['babel-preset-expo'] };
};
