// Sherpa uses the local Kotlin API on Android.
module.exports = {
  dependencies: Object.fromEntries(require("./package.json").expo.autolinking.android.exclude.map(name => [name, { platforms: { android: null } }]))
};
