const mem = new Map();
global.__mem = mem;
module.exports = { storage: {
  async getItem(k, d) { return mem.has(k) ? mem.get(k) : d; },
  async setItem(k, v) { mem.set(k, v); },
  async secureGet(k, d) { return mem.has(k) ? mem.get(k) : d; },
  async secureSet(k, v) { mem.set(k, v); },
}};
