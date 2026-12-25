const MAX_VISITS = 500;
const MIN_VISIT_MS = 500;
const IDLE_SECONDS = 60;

const DEFAULT_SETTINGS = {
  redirectUrl: ""
};

let writeChain = Promise.resolve();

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

function isExtensionUrl(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL(""));
}

function blockedPageUrl(fromUrl) {
  const base = chrome.runtime.getURL("blocked.html");
  if (!fromUrl) return base;
  return `${base}?from=${encodeURIComponent(fromUrl)}`;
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

async function getState() {
  const data = await chrome.storage.local.get([
    "visits",
    "blocklist",
    "settings",
    "activeSessions",
    "blockAttempts"
  ]);
  return {
    visits: Array.isArray(data.visits) ? data.visits : [],
    blocklist: Array.isArray(data.blocklist) ? data.blocklist : [],
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    activeSessions: data.activeSessions && typeof data.activeSessions === "object"
      ? data.activeSessions
      : {},
    blockAttempts: Array.isArray(data.blockAttempts) ? data.blockAttempts : []
  };
}

async function setState(partial) {
  await chrome.storage.local.set(partial);
}

function findBlockEntry(url, blocklist) {
  const host = hostnameOf(url);
  if (!host) return null;
  return blocklist.find((entry) => normalizeHost(entry.host) === host) || null;
}

async function resolveRedirectTarget(originalUrl, settings, blocklist) {
  const custom = (settings.redirectUrl || "").trim();
  if (custom && isValidRedirectUrl(custom) && !findBlockEntry(custom, blocklist)) {
    return custom;
  }
  return blockedPageUrl(originalUrl);
}

const recentAttempts = new Map();
const ATTEMPT_DEDUPE_MS = 4000;
const MAX_ATTEMPTS = 1000;

async function recordBlockAttempt(tabId, url) {
  const host = hostnameOf(url);
  if (!host) return;

  const key = `${tabId}:${host}`;
  const stamped = now();
  const previous = recentAttempts.get(key);
  if (previous && stamped - previous < ATTEMPT_DEDUPE_MS) {
    return;
  }
  recentAttempts.set(key, stamped);

  return enqueue(async () => {
    const state = await getState();
    const blockAttempts = [
      { host, url, at: stamped },
      ...state.blockAttempts
    ].slice(0, MAX_ATTEMPTS);
    await setState({ blockAttempts });
  });
}

async function maybeRedirect(tabId, url) {
  if (tabId == null || tabId < 0 || !isHttpUrl(url) || isBlockedPage(url)) {
    return false;
  }

  const { blocklist, settings } = await getState();
  if (!findBlockEntry(url, blocklist)) {
    return false;
  }

  const target = await resolveRedirectTarget(url, settings, blocklist);
  if (!target || target === url) {
    return false;
  }

  try {
    await chrome.tabs.update(tabId, { url: target });
    await recordBlockAttempt(tabId, url);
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
    url: session.url,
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

async function ensureDefaults() {
  return enqueue(async () => {
    const data = await chrome.storage.local.get([
      "visits",
      "blocklist",
      "settings",
      "activeSessions",
      "blockAttempts"
    ]);
    const patch = {};
    if (!Array.isArray(data.visits)) patch.visits = [];
    if (!Array.isArray(data.blocklist)) patch.blocklist = [];
    if (!Array.isArray(data.blockAttempts)) patch.blockAttempts = [];
    if (!data.settings || typeof data.settings !== "object") {
      patch.settings = { ...DEFAULT_SETTINGS };
    }
    if (!data.activeSessions || typeof data.activeSessions !== "object") {
      patch.activeSessions = {};
    }
    if (Object.keys(patch).length) {
      await setState(patch);
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  ensureDefaults().then(syncFocusedTab);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  syncFocusedTab();
});

chrome.idle.setDetectionInterval(IDLE_SECONDS);
ensureDefaults().then(syncFocusedTab);

chrome.idle.onStateChanged.addListener((state) => {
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

chrome.tabs.onActivated.addListener(() => {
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
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url);
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url);
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId !== 0) return;
  maybeRedirect(details.tabId, details.url).then((redirected) => {
    if (redirected) return;
    getFocusedActiveTab().then((tab) => {
      if (tab && tab.id === details.tabId) {
        chrome.tabs.get(details.tabId).then(startSession).catch(() => {});
      }
    });
  });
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
        return { ok: true, redirected };
      }
      return { ok: true, redirected: false };
    }

    case "GET_POPUP_STATE": {
      const [state, tab] = await Promise.all([getState(), getActiveTab()]);
      const currentUrl = tab?.url || "";
      const currentHost = hostnameOf(currentUrl);
      return {
        ok: true,
        tab: tab
          ? {
              id: tab.id,
              url: currentUrl,
              title: tab.title || "",
              hostname: currentHost,
              trackable: isHttpUrl(currentUrl),
              blocked: Boolean(findBlockEntry(currentUrl, state.blocklist)),
              extensionPage: isExtensionUrl(currentUrl)
            }
          : null,
        visits: state.visits,
        blocklist: state.blocklist,
        settings: state.settings,
        activeSessions: state.activeSessions,
        defaultBlockedUrl: chrome.runtime.getURL("blocked.html")
      };
    }

    case "BLOCK_HOST": {
      const host = normalizeHost(message.host);
      if (!host) {
        return { ok: false, error: "Kein gültiger Hostname." };
      }

      return enqueue(async () => {
        const state = await getState();
        if (!state.blocklist.some((entry) => normalizeHost(entry.host) === host)) {
          state.blocklist.unshift({
            host,
            addedAt: now(),
            sampleUrl: message.url || ""
          });
          await setState({ blocklist: state.blocklist });
        }

        const tab = await getActiveTab();
        if (tab?.id != null && hostnameOf(tab.url) === host) {
          await maybeRedirect(tab.id, tab.url);
        }

        return { ok: true, blocklist: state.blocklist };
      });
    }

    case "UNBLOCK_HOST": {
      const host = normalizeHost(message.host);
      return enqueue(async () => {
        const state = await getState();
        const blocklist = state.blocklist.filter((entry) => normalizeHost(entry.host) !== host);
        await setState({ blocklist });
        return { ok: true, blocklist };
      });
    }

    case "SET_REDIRECT_URL": {
      const redirectUrl = String(message.redirectUrl || "").trim();
      if (!isValidRedirectUrl(redirectUrl)) {
        return { ok: false, error: "Bitte eine gültige http- oder https-URL angeben." };
      }
      return enqueue(async () => {
        const state = await getState();
        const settings = { ...state.settings, redirectUrl };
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

    default:
      return { ok: false, error: "Unbekannte Nachricht." };
  }
}
