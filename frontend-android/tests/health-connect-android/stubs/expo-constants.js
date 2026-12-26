module.exports = {
  __esModule: true,
  default: {
    appOwnership: null,
    executionEnvironment: "standalone",
    get expoConfig() { return { version: "1.0.0", android: { versionCode: global.__build || "1" } }; },
  },
};
