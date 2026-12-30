importScripts("stats.js", "patterns.js");

const MAX_VISITS = 500;
const MIN_VISIT_MS = 500;
const IDLE_SECONDS = 60;
const SCHEMA_VERSION = 2;
const ATTEMPT_DEDUPE_MS = 4000;
const MAX_ATTEMPTS = 1000;
const BOOMERANG_MS = 2 * 60 * 1000;
const TAB_SWITCH_WINDOW_MS = 30 * 1000;
const SHORT_VISIT_MS = 10 * 1000;

const MAX_THOUGHTS = 100;
// An anchor from yesterday would confuse more than it helps on the block page.
const ANCHOR_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const FOCUS_HINT_MAX_DELAY_MS = 10 * 60 * 1000;

const DEFAULT_SETTINGS = {
  redirectUrl: "",
  pauseSeconds: 6,
  passMinutes: 5,
  weeklyGoalDays: 5,
  calmMode: false,
  resetIdeas: ["Wasser holen", "Fenster öffnen", "Einmal den Raum wechseln"]
};

const REASONS = new Set(["autopilot", "overwhelm", "sensory", "transition", "boredom", "break", "intentional"]);
const OUTCOMES = new Set(["redirected", "reset", "passed", "bypassed", "closed", "unknown"]);

let writeChain = Promise.resolve();
let runtimeChain = Promise.resolve();
const recentAttempts = new Map();

// Tasks must never await another enqueue() call: the inner task would wait for the outer one forever.
function enqueue(task) {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => {});
  return run;
}

function now() {
  return Date.now();
}

function isHttpUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function normalizeHost(value) {
  return String(value || "")
    .trim()
    .replace(/^www\./i, "")
    .toLowerCase();
}

function hostMatches(host, blockedHost) {
  const base = normalizeHost(blockedHost);
  return Boolean(host && base) && (host === base || host.endsWith(`.${base}`));
}

const UNBLOCK_CHALLENGE_MS = 10 * 60 * 1000;
const UNLOCK_PASS_MINUTES = 3;
const UNLOCK_DECAY_MS = 30 * 60 * 1000;
const UNLOCK_MAX_GAMES = 5;
const ARROW_DIRS = ["up", "right", "down", "left"];
const ARROW_OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };
const ODD_SYMBOLS = ["●", "■", "▲", "◆", "★"];

function randomInt(max) {
  return Math.floor(Math.random() * max);
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function blockedEntryFor(host, blocklist) {
  const needle = normalizeHost(host);
  if (!needle) return null;
  return blocklist.find((entry) => hostMatches(needle, entry.host)) || null;
}

function createGame() {
  const game = ["arrows", "numbers", "odd"][randomInt(3)];
  const estimate = "ca. 1 Min";

  if (game === "arrows") {
    const rounds = Array.from({ length: 8 }, () => ({
      dir: ARROW_DIRS[randomInt(4)],
      invert: Math.random() < 0.4
    }));
    return {
      game,
      title: "Pfeilrichtung",
      instruction: "Weißer Pfeil: gleiche Richtung. Farbiger Pfeil: Gegenteil.",
      estimate,
      payload: { rounds },
      secret: {
        answers: rounds.map((round) => (round.invert ? ARROW_OPPOSITE[round.dir] : round.dir))
      }
    };
  }

  if (game === "numbers") {
    return {
      game,
      title: "Zahlen tippen",
      instruction: "Tippe 1 bis 9 der Reihe nach.",
      estimate,
      payload: { grid: shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]) },
      secret: { answers: [1, 2, 3, 4, 5, 6, 7, 8, 9] }
    };
  }

  const rounds = Array.from({ length: 5 }, () => {
    const [common, odd] = shuffle(ODD_SYMBOLS);
    const oddIndex = randomInt(9);
    return {
      cells: Array.from({ length: 9 }, (_, index) => (index === oddIndex ? odd : common)),
      oddIndex
    };
  });
  return {
    game: "odd",
    title: "Einzelstück",
    instruction: "Finde das Zeichen, das nur einmal vorkommt.",
    estimate,
    payload: { rounds: rounds.map((round) => ({ cells: round.cells })) },
    secret: { answers: rounds.map((round) => round.oddIndex) }
  };
}

function emptyUnlockPenalty() {
  return {
    streak: 0,
    lastUnlockAt: 0,
    lastDecayAt: 0,
    todayKey: "",
    todayUnlocks: 0,
    totalUnlocks: 0
  };
}

function normalizeUnlockPenalty(raw) {
  const base = emptyUnlockPenalty();
  if (!raw || typeof raw !== "object") return base;
  return {
    streak: Math.max(0, Math.round(Number(raw.streak) || 0)),
    lastUnlockAt: Number(raw.lastUnlockAt) || 0,
    lastDecayAt: Number(raw.lastDecayAt) || 0,
    todayKey: String(raw.todayKey || ""),
    todayUnlocks: Math.max(0, Math.round(Number(raw.todayUnlocks) || 0)),
    totalUnlocks: Math.max(0, Math.round(Number(raw.totalUnlocks) || 0))
  };
}

function decayUnlockPenalty(raw, at = now()) {
  const penalty = normalizeUnlockPenalty(raw);
  const today = BlockerStats.dayKey(at);
  if (penalty.todayKey !== today) {
    penalty.todayKey = today;
    penalty.todayUnlocks = 0;
  }
  const anchor = Math.max(penalty.lastUnlockAt, penalty.lastDecayAt);
  if (penalty.streak > 0 && anchor > 0) {
    const steps = Math.floor((at - anchor) / UNLOCK_DECAY_MS);
    if (steps > 0) {
      penalty.streak = Math.max(0, penalty.streak - steps);
      penalty.lastDecayAt = anchor + steps * UNLOCK_DECAY_MS;
    }
  }
  return penalty;
}

function unlockGameCount(penalty) {
  return Math.min(UNLOCK_MAX_GAMES, 1 + (penalty.streak || 0));
}

function unlockSummary(penalty, at = now()) {
  const decayed = decayUnlockPenalty(penalty, at);
  const anchor = Math.max(decayed.lastUnlockAt, decayed.lastDecayAt);
  const decayInMs = decayed.streak > 0 && anchor > 0
    ? Math.max(0, UNLOCK_DECAY_MS - (at - anchor))
    : 0;
  return {
    gameCount: unlockGameCount(decayed),
    streak: decayed.streak,
    todayUnlocks: decayed.todayUnlocks,
    totalUnlocks: decayed.totalUnlocks,
    decayInMs,
    penalty: decayed
  };
}

function createUnblockChallenge(host, options = {}) {
  const gameCount = Math.max(1, Number(options.gameCount) || 1);
  return {
    id: `${now()}-${Math.random().toString(36).slice(2, 8)}`,
    host,
    mode: options.mode === "remove" ? "remove" : "pass",
    fromUrl: options.fromUrl || "",
    attemptId: options.attemptId || "",
    tabId: options.tabId ?? null,
    createdAt: now(),
    expiresAt: now() + UNBLOCK_CHALLENGE_MS,
    index: 0,
    queue: Array.from({ length: gameCount }, () => createGame())
  };
}

function currentGame(challenge) {
  return challenge?.queue?.[challenge.index] || null;
}

function publicChallenge(challenge, calmMode, unlock) {
  const game = currentGame(challenge);
  const gameCount = challenge.queue.length;
  return {
    ok: true,
    challengeId: challenge.id,
    host: challenge.host,
    mode: challenge.mode,
    game: game.game,
    title: game.title,
    instruction: game.instruction,
    estimate: game.estimate,
    payload: game.payload,
    gameIndex: challenge.index + 1,
    gameCount,
    unlockMinutes: UNLOCK_PASS_MINUTES,
    unlock: unlock || null,
    calmMode: Boolean(calmMode)
  };
}

function answersMatch(expected, given) {
  if (!Array.isArray(expected) || !Array.isArray(given) || given.length !== expected.length) return false;
  return expected.every((value, index) => String(given[index]) === String(value));
}

async function readUnblockChallenge() {
  const data = await chrome.storage.local.get("unblockChallenge");
  return data.unblockChallenge && typeof data.unblockChallenge === "object" ? data.unblockChallenge : null;
}

async function readUnlockPenalty() {
  const data = await chrome.storage.local.get("unlockPenalty");
  return decayUnlockPenalty(data.unlockPenalty);
}

async function grantUnlockPass(challenge, sender) {
  const tabId = sender.tab?.id ?? challenge.tabId;
  const url = challenge.fromUrl || `https://${challenge.host}/`;
  if (tabId == null || !isHttpUrl(url)) {
    return { ok: false, error: "Freigabe konnte nicht starten." };
  }
  const pass = {
    host: challenge.host,
    tabId,
    url,
    attemptId: challenge.attemptId || "",
    startedAt: now(),
    expiresAt: now() + UNLOCK_PASS_MINUTES * 60 * 1000
  };
  if (challenge.attemptId) {
    await resolveAttempt(challenge.attemptId, {
      outcome: "passed",
      passMinutes: UNLOCK_PASS_MINUTES
    });
  }
  const penalty = await readUnlockPenalty();
  const today = BlockerStats.dayKey();
  const nextPenalty = {
    ...penalty,
    streak: penalty.streak + 1,
    lastUnlockAt: now(),
    lastDecayAt: now(),
    todayKey: today,
    todayUnlocks: (penalty.todayKey === today ? penalty.todayUnlocks : 0) + 1,
    totalUnlocks: penalty.totalUnlocks + 1
  };
  await enqueue(async () => {
    const latest = await getState();
    const passes = [pass, ...latest.passes.filter((entry) => !(entry.tabId === tabId && entry.host === challenge.host))];
    await setState({ passes, unlockPenalty: nextPenalty, unblockChallenge: null });
  });
  await schedulePassAlarm(pass);
  await chrome.tabs.update(tabId, { url });
  return { ok: true, pass, unlock: unlockSummary(nextPenalty) };
}

async function unblockHost(host) {
  const { blocklist, open } = await enqueue(async () => {
    const state = await getState();
    const remaining = state.blocklist.filter((entry) => normalizeHost(entry.host) !== host);
    await setState({
      blocklist: remaining,
      passes: state.passes.filter((pass) => normalizeHost(pass.host) !== host),
      unblockChallenge: null
    });
    return {
      blocklist: remaining,
      open: state.blockAttempts.filter((attempt) =>
        hostMatches(attempt.host, host) &&
        !remaining.some((entry) => hostMatches(attempt.host, entry.host)) &&
        (!attempt.outcome || attempt.outcome === "unknown")
      )
    };
  });
  for (const attempt of open) {
    await resolveAttempt(attempt.id, { outcome: "bypassed" });
  }
  return { ok: true, blocklist };
}

// Query and fragment can carry tokens or search terms, so they are not kept in the history.
function stripUrl(url) {
  if (!isHttpUrl(url)) return "";
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
}

function isExtensionUrl(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL(""));
}

function blockedPageUrl(fromUrl, extra = {}) {
  const base = chrome.runtime.getURL("blocked.html");
  const params = new URLSearchParams();
  if (fromUrl) params.set("from", fromUrl);
  for (const [key, value] of Object.entries(extra)) {
    if (value != null && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

function isBlockedPage(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL("blocked.html"));
}

function isValidRedirectUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function cleanText(value, maxLength) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function normalizeResetIdeas(value) {
  const ideas = (Array.isArray(value) ? value : [])
    .map((idea) => cleanText(idea, 120))
    .filter(Boolean)
    .slice(0, 12);
  return ideas.length ? ideas : [...DEFAULT_SETTINGS.resetIdeas];
}

function normalizeSettings(settings) {
  const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  return {
    redirectUrl: String(merged.redirectUrl || "").trim(),
    pauseSeconds: clampNumber(merged.pauseSeconds, 5, 8, 6),
    passMinutes: clampNumber(merged.passMinutes, 3, 10, 5),
    weeklyGoalDays: clampNumber(merged.weeklyGoalDays, 1, 7, 5),
    calmMode: merged.calmMode === true,
    resetIdeas: normalizeResetIdeas(merged.resetIdeas)
  };
}

function emptyRuntime() {
  return {
    tabCreated: {},
    tabPrev: {},
    lastHttpByTab: {},
    tabSwitches: [],
    lastIdleAt: null,
    lastIdleState: "active",
    recentAttempts: {},
    lastShortVisits: []
  };
}

async function getRuntime() {
  try {
    const data = await chrome.storage.session.get("runtimeContext");
    return { ...emptyRuntime(), ...(data.runtimeContext || {}) };
  } catch {
    const data = await chrome.storage.local.get("runtimeContext");
    return { ...emptyRuntime(), ...(data.runtimeContext || {}) };
  }
}

async function setRuntime(runtime) {
  try {
    await chrome.storage.session.set({ runtimeContext: runtime });
  } catch {
    await chrome.storage.local.set({ runtimeContext: runtime });
  }
}

function updateRuntime(mutator) {
  const run = runtimeChain.then(async () => {
    const runtime = await getRuntime();
    mutator(runtime);
    await setRuntime(runtime);
    return runtime;
  });
  runtimeChain = run.catch(() => {});
  return run;
}

function migrateAttempt(attempt, index) {
  if (!attempt || typeof attempt !== "object") return null;
  return {
    id: attempt.id || `${attempt.at || now()}-${attempt.tabId || "x"}-${index}`,
    host: attempt.host || hostnameOf(attempt.url),
    url: attempt.url || "",
    at: attempt.at || now(),
    tabId: attempt.tabId ?? null,
    prevHost: attempt.prevHost || "",
    prevUrl: attempt.prevUrl || "",
    transitionType: attempt.transitionType || "",
    fromNewTab: Boolean(attempt.fromNewTab),
    msSinceTabCreated: attempt.msSinceTabCreated ?? null,
    idleState: attempt.idleState || "active",
    autopilotScore: attempt.autopilotScore || 0,
    autopilotSignals: Array.isArray(attempt.autopilotSignals) ? attempt.autopilotSignals : [],
    outcome: OUTCOMES.has(attempt.outcome) ? attempt.outcome : "unknown",
    reason: REASONS.has(attempt.reason) ? attempt.reason : "",
    resolvedAt: attempt.resolvedAt || null,
    focusMinutesEstimate: attempt.focusMinutesEstimate || 10,
    passMinutes: attempt.passMinutes || 0
  };
}

function rebuildDailyStats(attempts) {
  const dailyStats = {};
  for (const attempt of [...attempts].reverse()) {
    BlockerStats.addAttemptToDay(dailyStats, attempt);
    if (attempt.outcome && attempt.outcome !== "unknown") {
      BlockerStats.applyOutcomeToDay(dailyStats, attempt, "unknown");
    }
  }
  return dailyStats;
}

async function getState() {
  const data = await chrome.storage.local.get([
    "visits",
    "blocklist",
    "settings",
    "activeSessions",
    "blockAttempts",
    "dailyStats",
    "passes",
    "baseline",
    "milestones",
    "weeklyReflections",
    "focus",
    "thoughts",
    "unlockPenalty",
    "schemaVersion"
  ]);

  const blockAttempts = Array.isArray(data.blockAttempts)
    ? data.blockAttempts.map(migrateAttempt).filter(Boolean)
    : [];

  return {
    visits: Array.isArray(data.visits) ? data.visits : [],
    blocklist: Array.isArray(data.blocklist) ? data.blocklist : [],
    settings: normalizeSettings(data.settings),
    activeSessions: data.activeSessions && typeof data.activeSessions === "object"
      ? data.activeSessions
      : {},
    blockAttempts,
    dailyStats: data.dailyStats && typeof data.dailyStats === "object" ? data.dailyStats : {},
    passes: Array.isArray(data.passes) ? data.passes : [],
    baseline: data.baseline && typeof data.baseline === "object" ? data.baseline : null,
    milestones: Array.isArray(data.milestones) ? data.milestones : [],
    weeklyReflections: Array.isArray(data.weeklyReflections) ? data.weeklyReflections : [],
    focus: data.focus && typeof data.focus === "object" ? data.focus : null,
    thoughts: Array.isArray(data.thoughts) ? data.thoughts : [],
    unlockPenalty: decayUnlockPenalty(data.unlockPenalty),
    schemaVersion: Number(data.schemaVersion) || 1
  };
}

async function setState(partial) {
  await chrome.storage.local.set(partial);
}

function findBlockEntry(url, blocklist) {
  const host = hostnameOf(url);
  if (!host) return null;
  return blocklist.find((entry) => hostMatches(host, entry.host)) || null;
}

function activePass(passes, tabId, host) {
  const stamped = now();
  return (passes || []).find((pass) =>
    pass.tabId === tabId &&
    hostMatches(host, pass.host) &&
    pass.expiresAt > stamped
  ) || null;
}

function parkedCount(day) {
  if (!day) return 0;
  return (day.redirected || 0) + (day.reset || 0) + (day.closed || 0);
}

function summaryForPopup(state) {
  const today = BlockerStats.dayKey();
  const weekDays = BlockerStats.lastNDays(7);
  const todayDay = state.dailyStats[today] || BlockerStats.emptyDay();
  return {
    todayParked: parkedCount(todayDay),
    todayAttempts: todayDay.attempts || 0,
    weekDays: BlockerStats.consistencyDays(state.dailyStats, weekDays),
    weeklyGoalDays: state.settings.weeklyGoalDays
  };
}

function maybeUpdateBaseline(state) {
  if (state.baseline) return state.baseline;
  const keys = Object.keys(state.dailyStats).sort();
  if (keys.length < 14) return null;
  const window = keys.slice(0, 14);
  const summary = BlockerStats.sumDays(state.dailyStats, window);
  return {
    from: window[0],
    to: window[window.length - 1],
    attemptsPerDay: Number((summary.attempts / window.length).toFixed(2)),
    autopilotShare: summary.attempts ? Number((summary.autopilot / summary.attempts).toFixed(2)) : 0,
    redirectRate: BlockerStats.redirectRate(summary)
  };
}

function evaluateMilestones(state) {
  const reached = new Set(state.milestones.map((item) => item.id));
  const next = [...state.milestones];
  const parked = Object.values(state.dailyStats).reduce((sum, day) => sum + parkedCount(day), 0);
  const daysWithRedirect = Object.values(state.dailyStats).filter((day) => parkedCount(day) > 0).length;
  const keys = Object.keys(state.dailyStats).sort();
  const spanDays = keys.length
    ? Math.round((BlockerStats.startOfDay() - BlockerStats.startOfDay(new Date(keys[0]).getTime())) / 86400000) + 1
    : 0;

  const candidates = [
    { id: "parked_10", ok: parked >= 10, label: "Erste 10 geparkte Impulse" },
    { id: "days_7", ok: daysWithRedirect >= 7, label: "7 Tage mit Umlenkung" },
    { id: "month_1", ok: spanDays >= 30, label: "1. Monat geschafft" }
  ];

  for (const candidate of candidates) {
    if (candidate.ok && !reached.has(candidate.id)) {
      next.push({ id: candidate.id, label: candidate.label, reachedAt: now() });
    }
  }
  return next;
}

async function rememberHttpLocation(tabId, url) {
  if (tabId == null || !isHttpUrl(url) || isBlockedPage(url)) return;
  const host = hostnameOf(url);
  if (!host) return;
  await updateRuntime((runtime) => {
    const previous = runtime.lastHttpByTab[String(tabId)];
    if (previous && previous.url !== url) {
      runtime.tabPrev[String(tabId)] = previous;
    }
    runtime.lastHttpByTab[String(tabId)] = { url, host, at: now() };
  });
}

async function captureAttemptContext(tabId, url, details) {
  const host = hostnameOf(url);
  const runtime = await getRuntime();
  const state = await getState();
  const createdAt = runtime.tabCreated[String(tabId)] || null;
  const prev = runtime.tabPrev[String(tabId)] || runtime.lastHttpByTab[String(tabId)] || null;
  const prevIsSame = prev && prev.host === host;
  const previous = prevIsSame ? runtime.tabPrev[String(tabId)] : prev;
  const idleState = await chrome.idle.queryState(IDLE_SECONDS).catch(() => runtime.lastIdleState || "active");
  const lastAttempt = state.blockAttempts.find((attempt) => attempt.host === host);
  const recentVisits = (state.visits || []).slice(0, 3);
  const shortVisitChain = recentVisits.length >= 2 && recentVisits.every((visit) => visit.durationMs < SHORT_VISIT_MS);
  const tabSwitches30s = (runtime.tabSwitches || []).filter((stamp) => now() - stamp <= TAB_SWITCH_WINDOW_MS).length;
  const fromNewTab = Boolean(
    (createdAt && now() - createdAt < 15000 && (!previous || previous.host !== host)) ||
    details?.transitionType === "auto_bookmark"
  );
  const context = {
    prevHost: previous?.host || "",
    prevUrl: previous?.url || "",
    transitionType: details?.transitionType || "",
    fromNewTab,
    msSinceTabCreated: createdAt ? now() - createdAt : null,
    idleState,
    afterIdle: Boolean(runtime.lastIdleAt && now() - runtime.lastIdleAt < 60000),
    boomerang: Boolean(lastAttempt && now() - lastAttempt.at < BOOMERANG_MS),
    tabSwitches30s,
    shortVisitChain
  };
  const scored = BlockerPatterns.scoreAutopilot(context);
  return { ...context, ...scored, host };
}

async function recordBlockAttempt(tabId, url, details) {
  const host = hostnameOf(url);
  if (!host) return null;

  const key = `${tabId}:${host}`;
  const stamped = now();
  const runtime = await getRuntime();
  const previous = recentAttempts.get(key) || runtime.recentAttempts[key];
  if (previous && stamped - previous < ATTEMPT_DEDUPE_MS) {
    const state = await getState();
    return state.blockAttempts.find((attempt) => attempt.host === host && attempt.tabId === tabId) || null;
  }
  recentAttempts.set(key, stamped);
  await updateRuntime((next) => {
    next.recentAttempts[key] = stamped;
  });

  const context = await captureAttemptContext(tabId, url, details);

  return enqueue(async () => {
    const state = await getState();
    const attempt = {
      id: `${stamped}-${tabId}`,
      host,
      url: stripUrl(url),
      at: stamped,
      tabId,
      prevHost: context.prevHost,
      prevUrl: context.prevUrl,
      transitionType: context.transitionType,
      fromNewTab: context.fromNewTab,
      msSinceTabCreated: context.msSinceTabCreated,
      idleState: context.idleState,
      autopilotScore: context.autopilotScore,
      autopilotSignals: context.autopilotSignals,
      outcome: "unknown",
      reason: "",
      resolvedAt: null,
      focusMinutesEstimate: BlockerStats.estimateFocusMinutes(state.visits, host),
      passMinutes: 0
    };
    const dailyStats = { ...state.dailyStats };
    BlockerStats.addAttemptToDay(dailyStats, attempt);
    const blockAttempts = [attempt, ...state.blockAttempts].slice(0, MAX_ATTEMPTS);
    await setState({ blockAttempts, dailyStats });
    return attempt;
  });
}

async function resolveAttempt(attemptId, patch) {
  return enqueue(async () => {
    const state = await getState();
    const index = state.blockAttempts.findIndex((attempt) => attempt.id === attemptId);
    if (index < 0) return { ok: false, error: "Versuch nicht gefunden." };

    const current = state.blockAttempts[index];
    const previousOutcome = current.outcome || "unknown";
    const next = {
      ...current,
      ...patch,
      reason: REASONS.has(patch.reason) ? patch.reason : current.reason,
      outcome: OUTCOMES.has(patch.outcome) ? patch.outcome : current.outcome,
      resolvedAt: patch.outcome && patch.outcome !== "unknown" ? now() : current.resolvedAt
    };

    const dailyStats = { ...state.dailyStats };
    const day = BlockerStats.ensureDay(dailyStats, BlockerStats.dayKey(current.at));
    if (next.outcome !== previousOutcome) {
      if (previousOutcome && day[previousOutcome] > 0) day[previousOutcome] -= 1;
      day[next.outcome] = (day[next.outcome] || 0) + 1;
      const parked = new Set(["redirected", "reset", "closed"]);
      if (parked.has(next.outcome) && !parked.has(previousOutcome)) {
        day.focusMinutesEstimate += next.focusMinutesEstimate || 0;
      }
      if (next.outcome === "passed") {
        day.passMinutes += next.passMinutes || 0;
      }
    }
    if (next.reason && next.reason !== current.reason) {
      if (current.reason && day.byReason[current.reason] > 0) day.byReason[current.reason] -= 1;
      day.byReason[next.reason] = (day.byReason[next.reason] || 0) + 1;
    }

    const blockAttempts = [...state.blockAttempts];
    blockAttempts[index] = next;
    const nextState = { ...state, blockAttempts, dailyStats };
    const milestones = evaluateMilestones(nextState);
    const baseline = maybeUpdateBaseline({ ...nextState, milestones });
    await setState({ blockAttempts, dailyStats, milestones, baseline });
    return { ok: true, attempt: next, summary: summaryForPopup({ ...nextState, milestones, baseline }) };
  });
}

async function maybeRedirect(tabId, url, details) {
  if (tabId == null || tabId < 0 || !isHttpUrl(url) || isBlockedPage(url)) {
    return false;
  }

  const state = await getState();
  const host = hostnameOf(url);
  if (!findBlockEntry(url, state.blocklist)) {
    await rememberHttpLocation(tabId, url);
    return false;
  }

  if (activePass(state.passes, tabId, host)) {
    return false;
  }

  try {
    const attempt = await recordBlockAttempt(tabId, url, details);
    const target = blockedPageUrl(url, { attempt: attempt?.id || "" });
    if (!target || target === url) {
      return false;
    }
    await chrome.tabs.update(tabId, { url: target });
    return true;
  } catch {
    return false;
  }
}

function visitRecord(session, endedAt) {
  const durationMs = Math.max(0, endedAt - session.startedAt);
  return {
    id: `${session.startedAt}-${session.tabId}-${Math.random().toString(36).slice(2, 8)}`,
    tabId: session.tabId,
    url: stripUrl(session.url),
    title: session.title || session.hostname || session.url,
    hostname: session.hostname,
    startedAt: session.startedAt,
    endedAt,
    durationMs
  };
}

async function persistSessions(activeSessions) {
  await setState({ activeSessions });
}

async function endSession(tabId, endedAt = now()) {
  return enqueue(async () => {
    const state = await getState();
    const session = state.activeSessions[String(tabId)];
    if (!session) return;

    delete state.activeSessions[String(tabId)];
    await persistSessions(state.activeSessions);

    if (!isHttpUrl(session.url) || endedAt - session.startedAt < MIN_VISIT_MS) {
      return;
    }

    const visits = [visitRecord(session, endedAt), ...state.visits].slice(0, MAX_VISITS);
    await setState({ visits });
  });
}

async function startSession(tab) {
  if (!tab || tab.id == null || !isHttpUrl(tab.url) || isBlockedPage(tab.url)) {
    if (tab && tab.id != null) {
      await endSession(tab.id);
    }
    return;
  }

  const redirected = await maybeRedirect(tab.id, tab.url);
  if (redirected) {
    await endSession(tab.id);
    return;
  }

  await rememberHttpLocation(tab.id, tab.url);

  return enqueue(async () => {
    const state = await getState();
    const key = String(tab.id);
    const existing = state.activeSessions[key];
    const hostname = hostnameOf(tab.url);

    if (existing && existing.url === tab.url) {
      existing.title = tab.title || existing.title;
      state.activeSessions[key] = existing;
      await persistSessions(state.activeSessions);
      return;
    }

    if (existing) {
      delete state.activeSessions[key];
      await persistSessions(state.activeSessions);
      if (isHttpUrl(existing.url) && now() - existing.startedAt >= MIN_VISIT_MS) {
        const visits = [visitRecord(existing, now()), ...state.visits].slice(0, MAX_VISITS);
        await setState({ visits });
      }
    }

    const latest = await getState();
    latest.activeSessions[key] = {
      tabId: tab.id,
      url: tab.url,
      title: tab.title || hostname,
      hostname,
      startedAt: now()
    };
    await persistSessions(latest.activeSessions);
  });
}

async function getActiveTab({ requireFocus = false } = {}) {
  try {
    if (requireFocus) {
      const window = await chrome.windows.getLastFocused({ populate: false });
      if (!window || window.id === chrome.windows.WINDOW_ID_NONE || !window.focused) {
        return null;
      }
      const tabs = await chrome.tabs.query({ active: true, windowId: window.id });
      return tabs[0] || null;
    }

    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tabs[0] || null;
  } catch {
    return null;
  }
}

async function getFocusedActiveTab() {
  return getActiveTab({ requireFocus: true });
}

async function syncFocusedTab() {
  const idleState = await chrome.idle.queryState(IDLE_SECONDS);
  if (idleState !== "active") {
    const state = await getState();
    await Promise.all(Object.keys(state.activeSessions).map((tabId) => endSession(Number(tabId))));
    return;
  }

  const tab = await getFocusedActiveTab();
  const state = await getState();
  const activeIds = new Set(Object.keys(state.activeSessions));

  if (!tab) {
    await Promise.all([...activeIds].map((tabId) => endSession(Number(tabId))));
    return;
  }

  for (const tabId of activeIds) {
    if (Number(tabId) !== tab.id) {
      await endSession(Number(tabId));
    }
  }

  await startSession(tab);
}

async function expirePasses() {
  const { expired, blocklist } = await enqueue(async () => {
    const state = await getState();
    const stamped = now();
    const due = state.passes.filter((pass) => pass.expiresAt <= stamped);
    if (due.length) {
      await setState({ passes: state.passes.filter((pass) => pass.expiresAt > stamped) });
    }
    return { expired: due, blocklist: state.blocklist };
  });
  for (const pass of expired) {
    try {
      const tab = await chrome.tabs.get(pass.tabId);
      const currentUrl = tab?.pendingUrl || tab?.url || "";
      // Only interrupt the tab if it still shows the site the pass was for.
      if (hostMatches(hostnameOf(currentUrl), pass.host) && findBlockEntry(currentUrl, blocklist)) {
        await chrome.tabs.update(pass.tabId, {
          url: blockedPageUrl(pass.url, { afterPass: 1, attempt: pass.attemptId || "" })
        });
      }
    } catch {
      // Tab may already be gone.
    }
  }
}

async function schedulePassAlarm(pass) {
  const when = Math.max(now() + 1000, pass.expiresAt);
  await chrome.alarms.create(`pass:${pass.tabId}:${pass.host}`, { when });
}

async function restorePassAlarms() {
  await expirePasses();
  const latest = await getState();
  for (const pass of latest.passes) {
    await schedulePassAlarm(pass);
  }
}

function focusWithTimer(focus, minutes) {
  const startedAt = now();
  return {
    ...focus,
    startedAt,
    endsAt: minutes ? startedAt + minutes * 60 * 1000 : null,
    notified: false
  };
}

// Brings badge, alarms and the one-time end hint in line with the stored focus. Must run outside enqueue().
async function syncFocus() {
  const { focus, justEnded } = await enqueue(async () => {
    const { focus: current } = await getState();
    const ended = Boolean(current?.endsAt && current.endsAt <= now());
    if (!ended || current.notified) return { focus: current, justEnded: false };
    await setState({ focus: { ...current, notified: true } });
    return { focus: current, justEnded: now() - current.endsAt < FOCUS_HINT_MAX_DELAY_MS };
  });

  const left = focus?.endsAt ? focus.endsAt - now() : 0;
  if (left > 0) {
    await chrome.alarms.create("focus:end", { when: focus.endsAt });
    await chrome.alarms.create("focus:tick", { periodInMinutes: 1 });
  } else {
    await chrome.alarms.clear("focus:end");
    await chrome.alarms.clear("focus:tick");
  }
  await chrome.action.setBadgeBackgroundColor({ color: "#0f6e62" });
  await chrome.action.setBadgeText({
    text: left > 0 ? String(Math.ceil(left / 60000)) : focus?.endsAt ? "✓" : ""
  });

  if (justEnded) {
    const tab = await getActiveTab();
    // Pages without our content script (e.g. chrome://) only get the badge.
    if (tab?.id != null) await chrome.tabs.sendMessage(tab.id, { type: "FOCUS_ENDED" }).catch(() => {});
  }
}

function anchorForBlockPage(focus) {
  if (!focus?.task || now() - focus.startedAt > ANCHOR_MAX_AGE_MS) return null;
  return { task: focus.task, step: focus.step || "" };
}

function pauseSecondsForNow(settings, attempts) {
  const windows = BlockerPatterns.dangerWindows(attempts.slice(0, 200));
  const hour = new Date().getHours();
  const inDanger = windows.some((window) => {
    const match = window.label.match(/(\d{2}):00–(\d{2}):00/);
    if (!match) return false;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start < end) return hour >= start && hour < end;
    return hour >= start || hour < end;
  });
  return inDanger ? Math.min(8, settings.pauseSeconds + 2) : settings.pauseSeconds;
}

async function ensureDefaults() {
  return enqueue(async () => {
    const data = await chrome.storage.local.get([
      "visits",
      "blocklist",
      "settings",
      "activeSessions",
      "blockAttempts",
      "dailyStats",
      "passes",
      "baseline",
      "milestones",
      "weeklyReflections",
      "schemaVersion"
    ]);
    const patch = {};
    if (!Array.isArray(data.visits)) patch.visits = [];
    if (!Array.isArray(data.blocklist)) patch.blocklist = [];
    const attempts = Array.isArray(data.blockAttempts)
      ? data.blockAttempts.map(migrateAttempt).filter(Boolean)
      : [];
    if (!Array.isArray(data.blockAttempts) || data.schemaVersion !== SCHEMA_VERSION) {
      patch.blockAttempts = attempts;
    }
    if (!data.settings || typeof data.settings !== "object") {
      patch.settings = { ...DEFAULT_SETTINGS };
    } else {
      patch.settings = normalizeSettings(data.settings);
    }
    if (!data.activeSessions || typeof data.activeSessions !== "object") {
      patch.activeSessions = {};
    }
    if (!data.dailyStats || typeof data.dailyStats !== "object" || !Object.keys(data.dailyStats).length) {
      patch.dailyStats = rebuildDailyStats(attempts);
    }
    if (!Array.isArray(data.passes)) patch.passes = [];
    if (!Array.isArray(data.milestones)) patch.milestones = [];
    if (!Array.isArray(data.weeklyReflections)) patch.weeklyReflections = [];
    if (data.baseline === undefined) patch.baseline = null;
    if (data.schemaVersion !== SCHEMA_VERSION) patch.schemaVersion = SCHEMA_VERSION;
    if (Object.keys(patch).length) {
      await setState(patch);
    }
  });
}

async function markTabAttempts(tabId, outcome) {
  const state = await getState();
  const open = state.blockAttempts.filter((attempt) =>
    attempt.tabId === tabId && (!attempt.outcome || attempt.outcome === "unknown")
  );
  for (const attempt of open) {
    await resolveAttempt(attempt.id, { outcome });
  }
}

async function initialize() {
  await ensureDefaults();
  await restorePassAlarms();
  await syncFocus();
  await syncFocusedTab();
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  initialize();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  initialize();
});

chrome.idle.setDetectionInterval(IDLE_SECONDS);
initialize();

chrome.idle.onStateChanged.addListener((state) => {
  updateRuntime((runtime) => {
    runtime.lastIdleState = state;
    if (state !== "active") runtime.lastIdleAt = now();
  });
  if (state === "active") {
    syncFocusedTab();
  } else {
    getState().then((data) =>
      Promise.all(Object.keys(data.activeSessions).map((tabId) => endSession(Number(tabId))))
    );
  }
});

chrome.windows.onFocusChanged.addListener(() => {
  syncFocusedTab();
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab?.id == null) return;
  updateRuntime((runtime) => {
    runtime.tabCreated[String(tab.id)] = now();
  });
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  updateRuntime((runtime) => {
    runtime.tabSwitches = [...(runtime.tabSwitches || []), now()].filter((stamp) => now() - stamp <= 60000);
  });
  if (activeInfo?.tabId != null) {
    chrome.tabs.get(activeInfo.tabId).then((tab) => {
      if (tab?.url) rememberHttpLocation(tab.id, tab.url);
    }).catch(() => {});
  }
  syncFocusedTab();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === "complete" || changeInfo.title) {
    if (changeInfo.url) {
      maybeRedirect(tabId, changeInfo.url);
    }
    getFocusedActiveTab().then((active) => {
      if (active && active.id === tabId) {
        startSession(tab);
      }
    });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  endSession(tabId);
  markTabAttempts(tabId, "closed");
  updateRuntime((runtime) => {
    delete runtime.tabCreated[String(tabId)];
    delete runtime.tabPrev[String(tabId)];
    delete runtime.lastHttpByTab[String(tabId)];
  });
  enqueue(async () => {
    const state = await getState();
    const passes = state.passes.filter((pass) => pass.tabId !== tabId);
    if (passes.length !== state.passes.length) await setState({ passes });
  });
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url, details);
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url, details);
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url, details).then((redirected) => {
    if (redirected) return;
    getFocusedActiveTab().then((tab) => {
      if (tab && tab.id === details.tabId) {
        chrome.tabs.get(details.tabId).then(startSession).catch(() => {});
      }
    });
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name?.startsWith("focus:")) {
    syncFocus();
    return;
  }
  if (!alarm?.name?.startsWith("pass:")) return;
  expirePasses();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
  return true;
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case "PAGE_LOADED": {
      const tabId = sender.tab?.id;
      const url = message.url || sender.tab?.url;
      if (tabId != null && url) {
        const redirected = await maybeRedirect(tabId, url);
        const state = await getState();
        const pass = activePass(state.passes, tabId, hostnameOf(url));
        return {
          ok: true,
          redirected,
          pass: pass
            ? { host: pass.host, expiresAt: pass.expiresAt, remainingMs: Math.max(0, pass.expiresAt - now()) }
            : null,
          calmMode: state.settings.calmMode
        };
      }
      return { ok: true, redirected: false, pass: null };
    }

    case "GET_POPUP_STATE": {
      const [state, tab] = await Promise.all([getState(), getActiveTab()]);
      const currentUrl = tab?.url || "";
      const currentHost = hostnameOf(currentUrl);
      const blockEntry = findBlockEntry(currentUrl, state.blocklist);
      return {
        ok: true,
        tab: tab
          ? {
              id: tab.id,
              url: currentUrl,
              title: tab.title || "",
              hostname: currentHost,
              trackable: isHttpUrl(currentUrl),
              blocked: Boolean(blockEntry),
              blockedHost: blockEntry?.host || "",
              extensionPage: isExtensionUrl(currentUrl)
            }
          : null,
        visits: state.visits,
        blocklist: state.blocklist,
        settings: state.settings,
        activeSessions: state.activeSessions,
        focus: state.focus,
        thoughts: state.thoughts,
        defaultBlockedUrl: chrome.runtime.getURL("blocked.html"),
        summary: summaryForPopup(state)
      };
    }

    case "GET_BLOCK_CONTEXT": {
      const tab = sender.tab || await getActiveTab();
      const from = message.from || "";
      const host = hostnameOf(from) || message.host || "";
      const state = await getState();
      const attempt = state.blockAttempts.find((entry) =>
        (message.attemptId && entry.id === message.attemptId) ||
        (tab?.id != null && entry.tabId === tab.id && (!host || entry.host === host)) ||
        (host && entry.host === host)
      ) || null;
      const today = state.dailyStats[BlockerStats.dayKey()] || BlockerStats.emptyDay();
      const weekDays = BlockerStats.lastNDays(7);
      return {
        ok: true,
        tabId: tab?.id ?? null,
        attempt,
        anchor: anchorForBlockPage(state.focus),
        settings: state.settings,
        pauseSeconds: pauseSecondsForNow(state.settings, state.blockAttempts),
        afterPass: Boolean(message.afterPass),
        summary: {
          todayParked: parkedCount(today),
          weekDays: BlockerStats.consistencyDays(state.dailyStats, weekDays)
        },
        unlock: unlockSummary(state.unlockPenalty)
      };
    }

    case "RECORD_DECISION": {
      const attemptId = message.attemptId;
      if (!attemptId) return { ok: false, error: "Kein Versuch angegeben." };
      const patch = {};
      if (message.reason) patch.reason = message.reason;
      if (message.outcome) patch.outcome = message.outcome;
      return resolveAttempt(attemptId, patch);
    }

    case "BACK_TO_TASK": {
      const tabId = sender.tab?.id ?? message.tabId;
      const result = message.attemptId
        ? await resolveAttempt(message.attemptId, {
            outcome: message.outcome || "redirected",
            reason: message.reason
          })
        : { ok: true };
      const prevUrl = message.prevUrl || "";
      if (tabId != null && prevUrl && isHttpUrl(prevUrl) && !findBlockEntry(prevUrl, (await getState()).blocklist)) {
        await chrome.tabs.update(tabId, { url: prevUrl });
      } else if (tabId != null) {
        try {
          await chrome.tabs.remove(tabId);
        } catch {
          // Tab already closed.
        }
      }
      return result;
    }

    case "START_PASS": {
      const tabId = sender.tab?.id ?? message.tabId;
      const url = message.url || "";
      if (tabId == null || !hostnameOf(url) || !isHttpUrl(url)) {
        return { ok: false, error: "Pass konnte nicht gestartet werden." };
      }
      const state = await getState();
      const host = normalizeHost(findBlockEntry(url, state.blocklist)?.host) || hostnameOf(url);
      const minutes = clampNumber(message.minutes, 3, 10, state.settings.passMinutes);
      const pass = {
        host,
        tabId,
        url,
        attemptId: message.attemptId || "",
        startedAt: now(),
        expiresAt: now() + minutes * 60 * 1000
      };
      if (message.attemptId) {
        await resolveAttempt(message.attemptId, {
          outcome: "passed",
          reason: message.reason,
          passMinutes: minutes
        });
      }
      await enqueue(async () => {
        const latest = await getState();
        const passes = [pass, ...latest.passes.filter((entry) => !(entry.tabId === tabId && entry.host === host))];
        await setState({ passes });
      });
      await schedulePassAlarm(pass);
      await chrome.tabs.update(tabId, { url });
      return { ok: true, pass };
    }

    case "GET_DASHBOARD_DATA": {
      const { state, reflections, baseline } = await enqueue(async () => {
        const current = await getState();
        // The running week is recalculated on every visit, past weeks stay as they were.
        const reflection = BlockerPatterns.weeklyReflection(current.blockAttempts, current.dailyStats, BlockerStats);
        const weeklyReflections = [
          reflection,
          ...current.weeklyReflections.filter((item) => item.week !== reflection.week)
        ].slice(0, 26);
        const nextBaseline = maybeUpdateBaseline(current);
        await setState({ weeklyReflections, baseline: nextBaseline });
        return { state: current, reflections: weeklyReflections, baseline: nextBaseline };
      });
      return {
        ok: true,
        visits: state.visits,
        blocklist: state.blocklist,
        settings: state.settings,
        blockAttempts: state.blockAttempts,
        dailyStats: state.dailyStats,
        baseline,
        milestones: evaluateMilestones(state),
        weeklyReflections: reflections,
        summary: summaryForPopup(state)
      };
    }

    case "START_FOCUS": {
      const task = cleanText(message.task, 120);
      if (!task) return { ok: false, error: "Schreib kurz auf, woran du gerade bist." };
      const minutes = Number(message.minutes) ? clampNumber(message.minutes, 5, 90, 25) : 0;
      const focus = focusWithTimer({ task, step: cleanText(message.step, 120) }, minutes);
      await enqueue(() => setState({ focus }));
      await syncFocus();
      return { ok: true, focus };
    }

    case "EXTEND_FOCUS": {
      const minutes = clampNumber(message.minutes, 5, 90, 10);
      const focus = await enqueue(async () => {
        const state = await getState();
        if (!state.focus) return null;
        const next = focusWithTimer(state.focus, minutes);
        await setState({ focus: next });
        return next;
      });
      if (!focus) return { ok: false, error: "Es läuft gerade kein Fokus." };
      await syncFocus();
      return { ok: true, focus };
    }

    case "END_FOCUS": {
      await enqueue(() => setState({ focus: null }));
      await syncFocus();
      return { ok: true };
    }

    case "ADD_THOUGHT": {
      const text = cleanText(message.text, 280);
      if (!text) return { ok: false, error: "Der Gedanke ist noch leer." };
      return enqueue(async () => {
        const state = await getState();
        if (state.thoughts.length >= MAX_THOUGHTS) {
          return { ok: false, error: `Der Parkplatz ist voll (${MAX_THOUGHTS}). Hak erst ein paar Gedanken ab.` };
        }
        const thought = { id: `${now()}-${Math.random().toString(36).slice(2, 8)}`, text, at: now() };
        await setState({ thoughts: [thought, ...state.thoughts] });
        return { ok: true, thought };
      });
    }

    case "REMOVE_THOUGHT": {
      return enqueue(async () => {
        const state = await getState();
        await setState({ thoughts: state.thoughts.filter((thought) => thought.id !== message.id) });
        return { ok: true };
      });
    }

    case "SET_SETTINGS": {
      return enqueue(async () => {
        const state = await getState();
        const settings = normalizeSettings({ ...state.settings, ...(message.settings || {}) });
        if (!isValidRedirectUrl(settings.redirectUrl)) {
          return { ok: false, error: "Bitte eine gültige http- oder https-URL angeben." };
        }
        await setState({ settings });
        return { ok: true, settings };
      });
    }

    case "BLOCK_HOST": {
      const host = normalizeHost(message.host);
      if (!host) {
        return { ok: false, error: "Kein gültiger Hostname." };
      }

      const blocklist = await enqueue(async () => {
        const state = await getState();
        if (!state.blocklist.some((entry) => normalizeHost(entry.host) === host)) {
          state.blocklist.unshift({
            host,
            addedAt: now(),
            sampleUrl: stripUrl(message.url)
          });
          await setState({ blocklist: state.blocklist });
        }

        return state.blocklist;
      });

      // Outside the queue: maybeRedirect() enqueues its own write.
      const tab = await getActiveTab();
      if (tab?.id != null && hostMatches(hostnameOf(tab.url), host)) {
        await maybeRedirect(tab.id, tab.url);
      }

      return { ok: true, blocklist };
    }

    case "UNBLOCK_HOST": {
      return { ok: false, error: "Erst die Aufgabe lösen." };
    }

    case "START_UNBLOCK_CHALLENGE": {
      const state = await getState();
      const entry = blockedEntryFor(message.host, state.blocklist);
      if (!entry) return { ok: false, error: "Diese Seite ist nicht geblockt." };
      const unlock = unlockSummary(state.unlockPenalty);
      await chrome.storage.local.set({ unlockPenalty: unlock.penalty });
      const challenge = createUnblockChallenge(normalizeHost(entry.host), {
        mode: message.mode,
        fromUrl: message.from || entry.sampleUrl || `https://${normalizeHost(entry.host)}/`,
        attemptId: message.attemptId || "",
        tabId: sender.tab?.id ?? message.tabId ?? null,
        gameCount: unlock.gameCount
      });
      await chrome.storage.local.set({ unblockChallenge: challenge });
      return publicChallenge(challenge, state.settings.calmMode, unlock);
    }

    case "GET_UNBLOCK_CHALLENGE": {
      const state = await getState();
      const challenge = await readUnblockChallenge();
      if (!challenge || challenge.id !== message.challengeId) {
        return { ok: false, error: "Keine offene Aufgabe. Neu starten." };
      }
      if (challenge.expiresAt <= now()) {
        await chrome.storage.local.set({ unblockChallenge: null });
        return { ok: false, error: "Aufgabe abgelaufen. Neu starten." };
      }
      return publicChallenge(challenge, state.settings.calmMode, unlockSummary(state.unlockPenalty));
    }

    case "FINISH_UNBLOCK_CHALLENGE": {
      const state = await getState();
      const challenge = await readUnblockChallenge();
      if (!challenge || challenge.id !== message.challengeId) {
        return { ok: false, error: "Keine offene Aufgabe. Neu starten." };
      }
      if (challenge.expiresAt <= now()) {
        await chrome.storage.local.set({ unblockChallenge: null });
        return { ok: false, error: "Aufgabe abgelaufen. Neu starten." };
      }
      const game = currentGame(challenge);
      if (!game || !answersMatch(game.secret?.answers, message.answers)) {
        challenge.queue[challenge.index] = createGame();
        await chrome.storage.local.set({ unblockChallenge: challenge });
        return {
          ...publicChallenge(challenge, state.settings.calmMode, unlockSummary(state.unlockPenalty)),
          ok: false,
          retry: true,
          error: "Noch nicht. Dieses Spiel noch einmal."
        };
      }
      if (challenge.index < challenge.queue.length - 1) {
        challenge.index += 1;
        await chrome.storage.local.set({ unblockChallenge: challenge });
        return {
          ...publicChallenge(challenge, state.settings.calmMode, unlockSummary(state.unlockPenalty)),
          nextGame: true
        };
      }
      if (challenge.mode === "remove") {
        const penalty = await readUnlockPenalty();
        const today = BlockerStats.dayKey();
        await chrome.storage.local.set({
          unlockPenalty: {
            ...penalty,
            streak: penalty.streak + 1,
            lastUnlockAt: now(),
            lastDecayAt: now(),
            todayKey: today,
            todayUnlocks: (penalty.todayKey === today ? penalty.todayUnlocks : 0) + 1,
            totalUnlocks: penalty.totalUnlocks + 1
          }
        });
        return unblockHost(challenge.host);
      }
      return grantUnlockPass(challenge, sender);
    }

    case "SET_REDIRECT_URL": {
      const redirectUrl = String(message.redirectUrl || "").trim();
      if (!isValidRedirectUrl(redirectUrl)) {
        return { ok: false, error: "Bitte eine gültige http- oder https-URL angeben." };
      }
      return enqueue(async () => {
        const state = await getState();
        const settings = normalizeSettings({ ...state.settings, redirectUrl });
        await setState({ settings });
        return { ok: true, settings };
      });
    }

    case "CLEAR_VISITS": {
      return enqueue(async () => {
        await setState({ visits: [] });
        return { ok: true };
      });
    }

    case "EXPORT_DATA": {
      const state = await getState();
      return {
        ok: true,
        data: {
          exportedAt: new Date().toISOString(),
          schemaVersion: SCHEMA_VERSION,
          visits: state.visits.map((visit) => ({ ...visit, url: stripUrl(visit.url) })),
          blocklist: state.blocklist.map((entry) => ({ ...entry, sampleUrl: stripUrl(entry.sampleUrl) })),
          settings: state.settings,
          blockAttempts: state.blockAttempts.map((attempt) => ({
            ...attempt,
            url: stripUrl(attempt.url),
            prevUrl: stripUrl(attempt.prevUrl)
          })),
          dailyStats: state.dailyStats,
          baseline: state.baseline,
          milestones: state.milestones,
          weeklyReflections: state.weeklyReflections,
          focus: state.focus,
          thoughts: state.thoughts
        }
      };
    }

    case "CLEAR_STATS": {
      return enqueue(async () => {
        await setState({
          visits: [],
          blockAttempts: [],
          dailyStats: {},
          passes: [],
          baseline: null,
          milestones: [],
          weeklyReflections: []
        });
        return { ok: true };
      });
    }

    default:
      return { ok: false, error: "Unbekannte Nachricht." };
  }
}
