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
  const badge = { text: "" };
  const sent = [];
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
      async sendMessage(id, message) {
        sent.push({ id, message });
      },
      onCreated: event, onActivated: event, onUpdated: event, onRemoved: event
    },
    webNavigation: { onBeforeNavigate: event, onCommitted: event, onHistoryStateUpdated: event },
    alarms: { create: async () => {}, clear: async () => true, onAlarm: event },
    action: {
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async ({ text }) => {
        badge.text = text;
      }
    }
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
    badge,
    sent,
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

async function solveChallenge(worker, sender = { tab: { id: 1 } }) {
  let guard = 0;
  while (worker.storage.unblockChallenge && guard < 8) {
    const challenge = worker.storage.unblockChallenge;
    const game = challenge.queue[challenge.index];
    const result = await worker.send({
      type: "FINISH_UNBLOCK_CHALLENGE",
      challengeId: challenge.id,
      answers: game.secret.answers
    }, sender);
    guard += 1;
    if (result.ok || !result.nextGame) return result;
  }
  throw new Error("challenge did not finish");
}

test("Subdomain: Popup nennt den geblockten Host, Pass gilt für die ganze Domain, Spiele schalten 3 Minuten frei", async () => {
  const worker = await loadWorker({
    tabs: [{ id: 1, active: true, url: "https://m.bad.test/" }],
    local: { blocklist: blocked("bad.test") }
  });
  const popup = await worker.send({ type: "GET_POPUP_STATE" });
  assert.equal(popup.tab.blockedHost, "bad.test");
  await worker.send({ type: "START_PASS", url: "https://m.bad.test/" }, { tab: { id: 1 } });
  assert.ok(worker.context.activePass(worker.storage.passes, 1, "bad.test"));
  const blockedUnblock = await worker.send({ type: "UNBLOCK_HOST", host: popup.tab.blockedHost });
  assert.equal(blockedUnblock.ok, false);
  assert.equal(worker.storage.blocklist.length, 1);
  const challenge = await worker.send({
    type: "START_UNBLOCK_CHALLENGE",
    host: popup.tab.blockedHost,
    from: "https://m.bad.test/",
    mode: "pass"
  }, { tab: { id: 1 } });
  assert.equal(challenge.ok, true);
  assert.equal(challenge.gameCount, 1);
  const failed = await worker.send({
    type: "FINISH_UNBLOCK_CHALLENGE",
    challengeId: challenge.challengeId,
    answers: []
  }, { tab: { id: 1 } });
  assert.equal(failed.ok, false);
  assert.equal(worker.storage.blocklist.length, 1);
  const solved = await solveChallenge(worker);
  assert.equal(solved.ok, true);
  assert.equal(worker.storage.blocklist.length, 1);
  assert.equal(worker.storage.passes.length, 1);
  assert.ok(worker.storage.passes[0].expiresAt - worker.storage.passes[0].startedAt <= 3 * 60 * 1000 + 50);
  assert.equal(worker.storage.unlockPenalty.streak, 1);
  assert.equal(worker.storage.unlockPenalty.todayUnlocks, 1);
});

test("Jedes Freischalten erhöht die Spielzahl, nach 30 Minuten sinkt sie wieder", async () => {
  const worker = await loadWorker({
    tabs: [{ id: 1, active: true, url: "https://bad.test/" }],
    local: { blocklist: blocked("bad.test") }
  });
  const first = await worker.send({
    type: "START_UNBLOCK_CHALLENGE",
    host: "m.bad.test",
    from: "https://bad.test/",
    mode: "pass"
  }, { tab: { id: 1 } });
  assert.equal(first.ok, true);
  assert.equal(first.host, "bad.test");
  assert.equal(first.gameCount, 1);
  assert.equal(first.secret, undefined);
  const wrong = await worker.send({
    type: "FINISH_UNBLOCK_CHALLENGE",
    challengeId: first.challengeId,
    answers: ["falsch"]
  }, { tab: { id: 1 } });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.retry, true);
  assert.equal(wrong.challengeId, first.challengeId);
  const done = await solveChallenge(worker);
  assert.equal(done.ok, true);
  assert.equal(worker.storage.blocklist.length, 1);

  const second = await worker.send({
    type: "START_UNBLOCK_CHALLENGE",
    host: "bad.test",
    from: "https://bad.test/",
    mode: "pass"
  }, { tab: { id: 1 } });
  assert.equal(second.gameCount, 2);
  assert.equal(worker.storage.unblockChallenge.queue.length, 2);

  worker.storage.unlockPenalty = {
    ...worker.storage.unlockPenalty,
    streak: 2,
    lastUnlockAt: Date.now() - 31 * 60 * 1000,
    lastDecayAt: Date.now() - 31 * 60 * 1000
  };
  const context = await worker.send({ type: "GET_BLOCK_CONTEXT", from: "https://bad.test/" }, { tab: { id: 1 } });
  assert.equal(context.unlock.gameCount, 2);
  assert.equal(context.unlock.streak, 1);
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

test("Fokus-Anker: Restzeit am Symbol, Aufgabe auf der Hilfeseite, Beenden räumt auf", async () => {
  const worker = await loadWorker();
  assert.equal((await worker.send({ type: "START_FOCUS", task: "  ", minutes: 25 })).ok, false);
  await worker.send({ type: "START_FOCUS", task: " Rechnung  schreiben ", step: "Vorlage öffnen", minutes: 25 });
  assert.equal(worker.badge.text, "25");
  const { anchor } = await worker.send({ type: "GET_BLOCK_CONTEXT", from: "https://bad.test/" });
  assert.deepEqual({ ...anchor }, { task: "Rechnung schreiben", step: "Vorlage öffnen" });
  await worker.send({ type: "END_FOCUS" });
  assert.equal(worker.badge.text, "");
  assert.equal(worker.storage.focus, null);
  assert.equal((await worker.send({ type: "EXTEND_FOCUS" })).ok, false);
});

test("Fokus ohne Timer endet nicht und zeigt keine Restzeit", async () => {
  const worker = await loadWorker();
  const { focus } = await worker.send({ type: "START_FOCUS", task: "Lesen", minutes: 0 });
  assert.equal(focus.endsAt, null);
  assert.equal(worker.badge.text, "");
});

test("Ende der Fokuszeit wird genau einmal und ohne Aufgabentext gemeldet, Verlängern startet neu", async () => {
  const worker = await loadWorker({
    tabs: [{ id: 1, active: true, url: "https://good.test/" }],
    local: { focus: { task: "Geheim", step: "", startedAt: Date.now() - 600000, endsAt: Date.now() - 1000, notified: false } }
  });
  await worker.context.syncFocus();
  assert.equal(worker.sent.length, 1);
  assert.doesNotMatch(JSON.stringify(worker.sent), /Geheim/);
  assert.equal(worker.badge.text, "✓");
  await worker.send({ type: "EXTEND_FOCUS", minutes: 10 });
  assert.equal(worker.badge.text, "10");
  assert.equal(worker.storage.focus.notified, false);
});

test("Alter Fokus-Anker erscheint nicht mehr auf der Hilfeseite", async () => {
  const startedAt = Date.now() - 13 * 60 * 60 * 1000;
  const worker = await loadWorker({ local: { focus: { task: "Gestern", startedAt, endsAt: startedAt + 60000, notified: false } } });
  assert.equal((await worker.send({ type: "GET_BLOCK_CONTEXT" })).anchor, null);
  assert.equal(worker.sent.length, 0);
});

test("Gedanken lassen sich parken, abhaken und überstehen das Löschen der Statistik", async () => {
  const worker = await loadWorker();
  assert.equal((await worker.send({ type: "ADD_THOUGHT", text: " " })).ok, false);
  const { thought } = await worker.send({ type: "ADD_THOUGHT", text: "Lena schreiben" });
  await worker.send({ type: "ADD_THOUGHT", text: "Milch" });
  await worker.send({ type: "CLEAR_STATS" });
  assert.equal(worker.storage.thoughts.length, 2);
  await worker.send({ type: "REMOVE_THOUGHT", id: thought.id });
  assert.deepEqual(worker.storage.thoughts.map((item) => item.text), ["Milch"]);
});

test("Alte Einstellungen bekommen Standardwerte, eigene Reset-Ideen werden bereinigt", async () => {
  const worker = await loadWorker({ local: { settings: { passMinutes: 7 } } });
  assert.equal(worker.storage.settings.passMinutes, 7);
  assert.equal(worker.storage.settings.calmMode, false);
  assert.equal(worker.storage.settings.resetIdeas.length, 3);
  const { settings } = await worker.send({ type: "SET_SETTINGS", settings: { calmMode: true, resetIdeas: [" Schaukeln ", ""] } });
  assert.equal(settings.calmMode, true);
  assert.deepEqual([...settings.resetIdeas], ["Schaukeln"]);
});
