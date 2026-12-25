const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");

function storageArea(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    async get(keys) {
      return structuredClone(Object.fromEntries([].concat(keys).filter((key) => key in data).map((key) => [key, data[key]])));
    },
    async set(patch) {
      Object.assign(data, structuredClone(patch));
    }
  };
}

async function loadWorker({ tabs = [], local = {} } = {}) {
  const event = { addListener() {} };
  const updates = [];
  const storage = storageArea(local);
  const chrome = {
    runtime: { getURL: (file) => `chrome-extension://test/${file}`, onInstalled: event, onStartup: event, onMessage: event },
    storage: { local: storage, session: storageArea() },
    idle: { setDetectionInterval() {}, queryState: async () => "active", onStateChanged: event },
    windows: { WINDOW_ID_NONE: -1, getLastFocused: async () => ({ id: 1, focused: false }), onFocusChanged: event },
    tabs: {
      async get(id) {
        const tab = tabs.find((item) => item.id === id);
        if (!tab) throw new Error("no tab");
        return tab;
      },
      query: async () => tabs.filter((tab) => tab.active),
      async update(id, { url }) {
        updates.push({ id, url });
        tabs.find((tab) => tab.id === id).url = url;
      },
      onCreated: event, onActivated: event, onUpdated: event, onRemoved: event
    },
    webNavigation: { onBeforeNavigate: event, onCommitted: event, onHistoryStateUpdated: event },
    alarms: { create: async () => {}, onAlarm: event }
  };
  const context = vm.createContext({ chrome, URL, URLSearchParams, console, structuredClone });
  const run = (file) => vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), context, { filename: file });
  context.importScripts = (...files) => files.forEach(run);
  run("background.js");
  await new Promise((resolve) => setTimeout(resolve, 20));
  return {
    context,
    storage: storage.data,
    updates,
    send: (message, sender = {}) => context.handleMessage(message, sender)
  };
}

const blocked = (...hosts) => hosts.map((host) => ({ host, addedAt: 1 }));

test("BLOCK_HOST antwortet, leitet um und blockiert die Queue nicht", { timeout: 2000 }, async () => {
  const worker = await loadWorker({ tabs: [{ id: 1, active: true, url: "https://bad.test/a?token=x" }] });
  const result = await worker.send({ type: "BLOCK_HOST", host: "bad.test", url: "https://bad.test/a?token=x" });
  assert.equal(result.ok, true);
  assert.match(worker.updates[0].url, /blocked\.html\?from=.*&attempt=\d+/);
  assert.equal(worker.storage.blockAttempts.length, 1);
  assert.equal(worker.storage.blockAttempts[0].url, "https://bad.test/a");
  assert.equal(worker.storage.blocklist[0].sampleUrl, "https://bad.test/a");
  assert.equal((await worker.send({ type: "SET_SETTINGS", settings: { passMinutes: 4 } })).settings.passMinutes, 4);
});

test("abgelaufener Pass wird gelöscht und unterbricht nur die passende Seite", async () => {
  const expired = (tabId) => ({ host: "bad.test", tabId, url: "https://bad.test/", expiresAt: 1 });
  const worker = await loadWorker({
    tabs: [{ id: 1, url: "https://good.test/" }, { id: 2, url: "https://m.bad.test/" }],
    local: { blocklist: blocked("bad.test"), passes: [expired(1), expired(2)] }
  });
  assert.deepEqual(worker.updates.map((update) => update.id), [2]);
  assert.match(worker.updates[0].url, /afterPass=1/);
  assert.equal(worker.storage.passes.length, 0);
});

test("Subdomains sind geblockt, ähnliche Hosts nicht", async () => {
  const { context } = await loadWorker();
  const list = blocked("bad.test");
  for (const host of ["bad.test", "www.bad.test", "m.bad.test", "a.b.bad.test"]) {
    assert.ok(context.findBlockEntry(`https://${host}/`, list), host);
  }
  for (const host of ["notbad.test", "bad.test.example", "test"]) {
    assert.equal(context.findBlockEntry(`https://${host}/`, list), null, host);
  }
});

test("Subdomain: Popup nennt den geblockten Host, Pass gilt für die ganze Domain, Aufheben löscht ihn", async () => {
  const worker = await loadWorker({
    tabs: [{ id: 1, active: true, url: "https://m.bad.test/" }],
    local: { blocklist: blocked("bad.test") }
  });
  const popup = await worker.send({ type: "GET_POPUP_STATE" });
  assert.equal(popup.tab.blockedHost, "bad.test");
  await worker.send({ type: "START_PASS", url: "https://m.bad.test/" }, { tab: { id: 1 } });
  assert.ok(worker.context.activePass(worker.storage.passes, 1, "bad.test"));
  await worker.send({ type: "UNBLOCK_HOST", host: popup.tab.blockedHost });
  assert.equal(worker.storage.blocklist.length, 0);
  assert.equal(worker.storage.passes.length, 0);
});

test("gleichzeitige Runtime-Updates gehen nicht verloren", async () => {
  const { context } = await loadWorker();
  await Promise.all(Array.from({ length: 20 }, () => context.updateRuntime((runtime) => runtime.tabSwitches.push(1))));
  assert.equal((await context.getRuntime()).tabSwitches.length, 20);
});

test("Wochen-Spiegel der laufenden Woche wird aktualisiert, alte Wochen bleiben", async () => {
  const worker = await loadWorker();
  const week = worker.context.BlockerStats.weekKey();
  worker.storage.weeklyReflections = [{ week, patterns: ["alt"] }, { week: "2020-W01", patterns: ["früher"] }];
  const { weeklyReflections } = await worker.send({ type: "GET_DASHBOARD_DATA" });
  assert.deepEqual(Array.from(weeklyReflections, (item) => item.week), [week, "2020-W01"]);
  assert.notEqual(weeklyReflections[0].patterns[0], "alt");
  assert.equal(weeklyReflections[1].patterns[0], "früher");
});

test("Export enthält keine Query-Parameter", async () => {
  const url = "https://a.test/p?token=geheim#x";
  const worker = await loadWorker({
    local: { visits: [{ url }], blocklist: [{ host: "a.test", sampleUrl: url }], blockAttempts: [{ url, prevUrl: url, at: 1 }] }
  });
  const { data } = await worker.send({ type: "EXPORT_DATA" });
  assert.doesNotMatch(JSON.stringify(data), /geheim/);
});
