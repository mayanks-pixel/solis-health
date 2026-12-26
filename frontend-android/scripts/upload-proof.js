// Proof for src/utils/upload.ts on the native path (Platform.OS = "ios").
// Stubs react-native + api, records what goes into FormData/XHR, and fails
// if anything builds a Blob or sets Content-Type.
const ts = require("/app/frontend/node_modules/typescript");
const fs = require("fs");
const Module = require("module");

const src = fs.readFileSync("/app/frontend/src/utils/upload.ts", "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;

const log = { appended: [], headers: {}, sent: null, blobCalls: 0, fetchCalls: 0 };
global.Blob = class { constructor() { log.blobCalls++; throw new Error("Creating blobs from 'ArrayBuffer' and 'ArrayBufferView' are not supported"); } };
global.fetch = async () => { log.fetchCalls++; throw new Error("fetch must not be used on native"); };
global.FormData = class { append(k, v, n) { log.appended.push([k, v, n]); } };
global.XMLHttpRequest = class {
  open(m, u) { this.m = m; this.u = u; }
  setRequestHeader(k, v) { log.headers[k] = v; }
  send(body) { log.sent = body; this.status = 200; this.responseText = '{"ok":true}'; setTimeout(() => this.onload(), 0); }
};

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === "react-native") return { Platform: { OS: "ios" } };
  if (req === "@/src/lib/api") return { BASE: "https://example.test", getUserId: async () => "uid-1" };
  return origLoad.call(this, req, ...rest);
};
const m = new Module("upload"); m._compile(js, "upload.js");

(async () => {
  for (const [path, file, fields] of [
    ["/v1/vision/scan", { uri: "file:///var/mobile/label.jpg", name: "label.jpg", type: "image/jpeg" }, {}],
    ["/v1/voice-log", { uri: "file:///var/mobile/voice.m4a", name: "voice-note.m4a", type: "audio/m4a" }, { date: "2026-06-01" }],
    ["/v1/chat/image", { uri: "file:///var/mobile/photo.jpg", name: "photo.jpg", type: "image/jpeg" }, { text: "hi" }],
  ]) {
    log.appended = []; log.headers = {};
    const r = await m.exports.uploadForm(path, file, fields);
    const part = log.appended[0];
    const ok = r.ok && typeof part[1] === "object" && part[1].uri === file.uri && part[1].name && part[1].type
      && !("Content-Type" in log.headers) && log.headers["X-User-Id"] === "uid-1";
    console.log(`${ok ? "PASS" : "FAIL"} ${path}: field=${part[0]} part=${JSON.stringify(part[1])} headers=${JSON.stringify(log.headers)}`);
    if (!ok) process.exitCode = 1;
  }
  console.log(`Blob constructed: ${log.blobCalls} times, fetch used: ${log.fetchCalls} times`);
  if (log.blobCalls || log.fetchCalls) process.exitCode = 1;
})();
