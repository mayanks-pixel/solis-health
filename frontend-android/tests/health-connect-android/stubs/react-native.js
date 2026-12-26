// AppState is global-backed so the test and the copy esbuild inlines into the
// bundle observe the same value.
global.__appState = global.__appState || { value: "active" };
module.exports = {
  Platform: { OS: "android" },
  AppState: {
    get currentState() { return global.__appState.value; },
    addEventListener: () => ({ remove() {} }),
  },
  InteractionManager: { runAfterInteractions: (f) => { f(); return { cancel() {} }; } },
};
