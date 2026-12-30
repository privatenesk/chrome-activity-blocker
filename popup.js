const els = {
  visitCount: document.getElementById("visit-count"),
  summaryLine: document.getElementById("summary-line"),
  btnDashboard: document.getElementById("btn-dashboard"),
  currentTitle: document.getElementById("current-title"),
  currentUrl: document.getElementById("current-url"),
  blockMenu: document.getElementById("block-menu"),
  blockedMenu: document.getElementById("blocked-menu"),
  blockMenuCopy: document.getElementById("block-menu-copy"),
  siteHint: document.getElementById("site-hint"),
  actionStatus: document.getElementById("action-status"),
  btnBlock: document.getElementById("btn-block"),
  btnSkip: document.getElementById("btn-skip"),
  btnUnblockCurrent: document.getElementById("btn-unblock-current"),
  unblockConfirm: document.getElementById("unblock-confirm"),
  btnKeepBlock: document.getElementById("btn-keep-block"),
  btnConfirmUnblock: document.getElementById("btn-confirm-unblock"),
  unblockConfirmCopy: document.getElementById("unblock-confirm-copy"),
  pauseSeconds: document.getElementById("pause-seconds"),
  passMinutes: document.getElementById("pass-minutes"),
  weeklyGoal: document.getElementById("weekly-goal"),
  btnSaveSettings: document.getElementById("btn-save-settings"),
  focusSetup: document.getElementById("focus-setup"),
  focusForm: document.getElementById("focus-form"),
  focusTask: document.getElementById("focus-task"),
  focusStep: document.getElementById("focus-step"),
  focusMinutes: document.getElementById("focus-minutes"),
  focusActive: document.getElementById("focus-active"),
  focusLabel: document.getElementById("focus-label"),
  focusActiveTask: document.getElementById("focus-active-task"),
  focusActiveStep: document.getElementById("focus-active-step"),
  focusProgress: document.getElementById("focus-progress"),
  focusTime: document.getElementById("focus-time"),
  btnFocusExtend: document.getElementById("btn-focus-extend"),
  btnFocusEnd: document.getElementById("btn-focus-end"),
  thoughtForm: document.getElementById("thought-form"),
  thoughtInput: document.getElementById("thought-input"),
  thoughts: document.getElementById("thoughts"),
  thoughtCount: document.getElementById("thought-count"),
  thoughtList: document.getElementById("thought-list"),
  calmMode: document.getElementById("calm-mode"),
  resetIdeas: document.getElementById("reset-ideas"),
  redirectUrl: document.getElementById("redirect-url"),
  btnSaveRedirect: document.getElementById("btn-save-redirect"),
  redirectHint: document.getElementById("redirect-hint"),
  blocklist: document.getElementById("blocklist"),
  blockCount: document.getElementById("block-count"),
  blocklistEmpty: document.getElementById("blocklist-empty"),
  visitList: document.getElementById("visit-list"),
  visitsEmpty: document.getElementById("visits-empty"),
  btnClearVisits: document.getElementById("btn-clear-visits")
};

let popupState = null;
let promptDismissed = false;
let redirectDirty = false;
let settingsDirty = false;
let pendingUnblockHost = "";
let pendingUnblockMode = "pass";
let statusTimer = null;

function send(message) {
  return chrome.runtime.sendMessage(message);
}

function cleanThought(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 280);
}

async function readThoughts(thoughts) {
  if (Array.isArray(thoughts)) return thoughts;
  const data = await chrome.storage.local.get("thoughts");
  return Array.isArray(data.thoughts) ? data.thoughts : [];
}

async function addThought(text) {
  const result = await send({ type: "ADD_THOUGHT", text });
  if (result?.ok || result?.error !== "Unbekannte Nachricht.") return result;

  const cleaned = cleanThought(text);
  if (!cleaned) return { ok: false, error: "Der Gedanke ist noch leer." };

  const thoughts = await readThoughts();
  if (thoughts.length >= 100) {
    return { ok: false, error: "Der Parkplatz ist voll (100). Hak erst ein paar Gedanken ab." };
  }

  const thought = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: cleaned,
    at: Date.now()
  };
  await chrome.storage.local.set({ thoughts: [thought, ...thoughts] });
  return { ok: true, thought };
}

async function removeThought(id) {
  const result = await send({ type: "REMOVE_THOUGHT", id });
  if (result?.ok || result?.error !== "Unbekannte Nachricht.") return result;
  const thoughts = await readThoughts();
  await chrome.storage.local.set({ thoughts: thoughts.filter((thought) => thought.id !== id) });
  return { ok: true };
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours} Std ${minutes} Min`;
  if (minutes) return `${minutes} Min ${seconds} Sek`;
  return `${seconds} Sek`;
}

function formatTimestamp(value) {
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function setHidden(element, hidden) {
  element.classList.toggle("hidden", hidden);
}

function showStatus(text, kind = "ok") {
  els.actionStatus.textContent = text;
  els.actionStatus.className = `status ${kind}`;
  setHidden(els.actionStatus, !text);
  clearTimeout(statusTimer);
  // Errors stay until the next action, confirmations make room again.
  if (text && kind === "ok") statusTimer = setTimeout(() => setHidden(els.actionStatus, true), 5000);
}

function askUnblock(host, mode = "pass") {
  pendingUnblockHost = host;
  pendingUnblockMode = mode;
  els.unblockConfirmCopy.textContent = mode === "remove"
    ? "Zum Entfernen dieselben Spiele lösen. Danach ist die Seite nicht mehr geblockt."
    : "Zum Freischalten Spiele lösen. Danach 3 Minuten frei. Mit jedem Mal werden es mehr Spiele.";
  els.btnConfirmUnblock.textContent = mode === "remove" ? "Spiele starten · danach entfernen" : "Spiele starten · 3 Min frei";
  setHidden(els.unblockConfirm, false);
  els.unblockConfirm.scrollIntoView({ block: "center" });
}

function renderFocus(focus) {
  setHidden(els.focusSetup, Boolean(focus));
  setHidden(els.focusActive, !focus);
  if (!focus) return;

  els.focusActiveTask.textContent = focus.task;
  els.focusActiveStep.textContent = focus.step ? `Nächster kleiner Schritt: ${focus.step}` : "";
  const timed = Boolean(focus.endsAt);
  const left = timed ? focus.endsAt - Date.now() : 0;
  const ended = timed && left <= 0;
  els.focusLabel.textContent = ended ? "Fokuszeit ist um" : "Gerade dran";
  setHidden(els.focusProgress, !timed);
  setHidden(els.focusTime, !timed);
  setHidden(els.btnFocusExtend, !ended);
  if (!timed) return;
  els.focusProgress.value = Math.min(1, (Date.now() - focus.startedAt) / (focus.endsAt - focus.startedAt));
  // Whole minutes only: ticking seconds pull attention away from the task.
  els.focusTime.textContent = ended
    ? "Kurz trinken, strecken, auf Toilette? Danach neu entscheiden."
    : `Noch ${Math.ceil(left / 60000)} Min, bis ${new Date(focus.endsAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`;
}

function renderThoughts(thoughts) {
  const items = Array.isArray(thoughts) ? thoughts : [];
  els.thoughtList.innerHTML = "";
  setHidden(els.thoughts, !items.length);
  els.thoughtCount.textContent = items.length === 1
    ? "1 geparkter Gedanke"
    : `${items.length} geparkte Gedanken`;
  for (const thought of items) {
    const item = document.createElement("li");
    item.className = "row";
    const text = document.createElement("div");
    text.className = "row-main thought-text";
    text.textContent = thought.text;
    const done = document.createElement("button");
    done.type = "button";
    done.className = "btn btn-ghost";
    done.textContent = "Erledigt";
    done.setAttribute("aria-label", `Erledigt: ${thought.text}`);
    done.addEventListener("click", async () => {
      const result = await removeThought(thought.id);
      showStatus(result?.ok ? "Gedanke abgehakt." : result?.error || "Das hat nicht geklappt.", result?.ok ? "ok" : "error");
      await refresh();
    });
    item.append(text, done);
    els.thoughtList.append(item);
  }
}

function renderSummary(summary) {
  const today = summary?.todayParked || 0;
  const week = summary?.weekDays || 0;
  els.summaryLine.textContent = `Heute: ${today}× umgelenkt · Woche: ${week} von 7`;
}

function renderCurrentSite(tab) {
  setHidden(els.blockMenu, true);
  setHidden(els.blockedMenu, true);
  setHidden(els.siteHint, true);
  els.siteHint.textContent = "";

  if (!tab) {
    els.currentTitle.textContent = "Keine aktive Seite";
    els.currentUrl.textContent = "";
    els.siteHint.textContent = "Es konnte kein aktiver Tab gelesen werden.";
    setHidden(els.siteHint, false);
    return;
  }

  els.currentTitle.textContent = tab.title || tab.hostname || "Unbenannte Seite";
  els.currentUrl.textContent = tab.url || "";

  if (tab.extensionPage) {
    els.siteHint.textContent = "Add-on-Seiten können nicht geblockt werden.";
    setHidden(els.siteHint, false);
    return;
  }

  if (!tab.trackable) {
    els.siteHint.textContent = "Diese Seite kann nicht getrackt oder geblockt werden.";
    setHidden(els.siteHint, false);
    return;
  }

  if (tab.blocked) {
    setHidden(els.blockedMenu, false);
    return;
  }

  if (!promptDismissed) {
    els.blockMenuCopy.textContent = `${tab.hostname || "Diese Seite"} samt Subdomains in die Blockliste aufnehmen.`;
    setHidden(els.blockMenu, false);
  } else {
    els.siteHint.textContent = "Diese Seite bleibt ungeblockt.";
    setHidden(els.siteHint, false);
  }
}

function renderBlocklist(blocklist) {
  els.blocklist.innerHTML = "";
  els.blockCount.textContent = String(blocklist.length);
  setHidden(els.blocklistEmpty, blocklist.length > 0);

  for (const entry of blocklist) {
    const item = document.createElement("li");
    item.className = "row";

    const main = document.createElement("div");
    main.className = "row-main";

    const title = document.createElement("div");
    title.className = "row-title";
    title.textContent = entry.host;

    const meta = document.createElement("div");
    meta.className = "row-meta";
    meta.textContent = `Seit ${formatTimestamp(entry.addedAt)}`;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-ghost";
    remove.textContent = "Entfernen";
    remove.addEventListener("click", () => askUnblock(entry.host, "remove"));

    main.append(title, meta);
    item.append(main, remove);
    els.blocklist.append(item);
  }
}

function currentVisitFromSessions(state) {
  if (!state.tab?.id) return null;
  const session = state.activeSessions?.[String(state.tab.id)];
  if (!session) return null;
  return {
    ...session,
    durationMs: Date.now() - session.startedAt,
    live: true
  };
}

function renderVisits(state) {
  const live = currentVisitFromSessions(state);
  const visits = live ? [live, ...state.visits] : state.visits;

  els.visitList.innerHTML = "";
  els.visitCount.textContent = state.visits.length === 1
    ? "1 Besuch"
    : `${state.visits.length} Besuche`;
  setHidden(els.visitsEmpty, visits.length > 0);

  for (const visit of visits.slice(0, 40)) {
    const item = document.createElement("li");
    item.className = "row";

    const main = document.createElement("div");
    main.className = "row-main";

    const title = document.createElement("div");
    title.className = "row-title";
    title.textContent = visit.title || visit.hostname || visit.url;

    const meta = document.createElement("div");
    meta.className = "row-meta";
    const prefix = visit.live ? "Läuft · " : "";
    meta.textContent = `${prefix}${formatTimestamp(visit.startedAt)} · ${formatDuration(visit.durationMs)}`;

    const url = document.createElement("div");
    url.className = "row-meta";
    url.textContent = visit.hostname || visit.url;

    main.append(title, meta, url);
    item.append(main);
    els.visitList.append(item);
  }
}

function renderSettings(settings, defaultBlockedUrl) {
  if (!redirectDirty) {
    els.redirectUrl.value = settings.redirectUrl || "";
  }
  if (!settingsDirty) {
    els.pauseSeconds.value = String(settings.pauseSeconds || 6);
    els.passMinutes.value = String(settings.passMinutes || 5);
    els.weeklyGoal.value = String(settings.weeklyGoalDays || 5);
    els.calmMode.checked = settings.calmMode;
    els.resetIdeas.value = settings.resetIdeas.join("\n");
  }
  els.redirectHint.textContent = settings.redirectUrl
    ? `Gespeichert: ${settings.redirectUrl}. Die Hilfe bleibt trotzdem auf ${defaultBlockedUrl}.`
    : "Geblockte Aufrufe landen auf der lokalen Hilfeseite, damit Pause und Ausweg erhalten bleiben.";
}

function render(state) {
  popupState = state;
  document.body.classList.toggle("calm", state.settings.calmMode);
  renderSummary(state.summary);
  renderFocus(state.focus);
  renderThoughts(state.thoughts || []);
  renderCurrentSite(state.tab);
  renderSettings(state.settings, state.defaultBlockedUrl);
  renderBlocklist(state.blocklist);
  renderVisits(state);
}

async function refresh() {
  const state = await send({ type: "GET_POPUP_STATE" });
  if (!state?.ok) {
    showStatus(state?.error || "Popup konnte nicht geladen werden.", "error");
    return;
  }
  state.thoughts = await readThoughts(state.thoughts);
  render(state);
}

async function run(message, successText) {
  const result = await send(message);
  showStatus(result?.ok ? successText : result?.error || "Das hat nicht geklappt.", result?.ok ? "ok" : "error");
  await refresh();
  return Boolean(result?.ok);
}

els.focusForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const started = await run({
    type: "START_FOCUS",
    task: els.focusTask.value,
    step: els.focusStep.value,
    minutes: Number(els.focusMinutes.value)
  }, "Gemerkt. Du musst es nicht im Kopf behalten.");
  if (!started) return;
  els.focusForm.reset();
  els.focusSetup.open = false;
});

els.btnFocusExtend.addEventListener("click", () => run({ type: "EXTEND_FOCUS", minutes: 10 }, "Noch 10 Minuten."));
els.btnFocusEnd.addEventListener("click", () => run({ type: "END_FOCUS" }, "Fokus beendet."));

els.thoughtForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = await addThought(els.thoughtInput.value);
  showStatus(result?.ok ? "Gedanke geparkt." : result?.error || "Das hat nicht geklappt.", result?.ok ? "ok" : "error");
  if (result?.ok) els.thoughtInput.value = "";
  await refresh();
});

els.btnDashboard.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
});

els.btnBlock.addEventListener("click", async () => {
  if (!popupState?.tab?.hostname) return;
  const result = await send({
    type: "BLOCK_HOST",
    host: popupState.tab.hostname,
    url: popupState.tab.url
  });
  if (!result?.ok) {
    showStatus(result?.error || "Blocken fehlgeschlagen.", "error");
    return;
  }
  showStatus("Seite wurde zur Blockliste hinzugefügt.");
  promptDismissed = false;
  await refresh();
});

els.btnSkip.addEventListener("click", () => {
  promptDismissed = true;
  showStatus("");
  renderCurrentSite(popupState?.tab || null);
});

els.btnUnblockCurrent.addEventListener("click", () => {
  if (!popupState?.tab?.hostname) return;
  askUnblock(popupState.tab.blockedHost || popupState.tab.hostname);
});

els.btnKeepBlock.addEventListener("click", () => {
  pendingUnblockHost = "";
  pendingUnblockMode = "pass";
  setHidden(els.unblockConfirm, true);
});

els.btnConfirmUnblock.addEventListener("click", async () => {
  if (!pendingUnblockHost) return;
  const host = pendingUnblockHost;
  const mode = pendingUnblockMode;
  pendingUnblockHost = "";
  pendingUnblockMode = "pass";
  setHidden(els.unblockConfirm, true);
  const params = new URLSearchParams({ host, mode });
  if (popupState?.tab?.url) params.set("from", popupState.tab.url);
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`unblock.html?${params.toString()}`)
  });
});

els.btnSaveSettings.addEventListener("click", async () => {
  const result = await send({
    type: "SET_SETTINGS",
    settings: {
      pauseSeconds: Number(els.pauseSeconds.value),
      passMinutes: Number(els.passMinutes.value),
      weeklyGoalDays: Number(els.weeklyGoal.value),
      calmMode: els.calmMode.checked,
      resetIdeas: els.resetIdeas.value.split("\n")
    }
  });
  if (!result?.ok) {
    showStatus(result?.error || "Einstellungen konnten nicht gespeichert werden.", "error");
    return;
  }
  settingsDirty = false;
  showStatus("Einstellungen gespeichert.");
  await refresh();
});

els.pauseSeconds.addEventListener("input", () => {
  settingsDirty = true;
});
els.passMinutes.addEventListener("input", () => {
  settingsDirty = true;
});
els.weeklyGoal.addEventListener("input", () => {
  settingsDirty = true;
});
els.calmMode.addEventListener("change", () => {
  settingsDirty = true;
});
els.resetIdeas.addEventListener("input", () => {
  settingsDirty = true;
});

els.btnSaveRedirect.addEventListener("click", async () => {
  const result = await send({
    type: "SET_REDIRECT_URL",
    redirectUrl: els.redirectUrl.value.trim()
  });
  if (!result?.ok) {
    showStatus(result?.error || "Weiterleitung konnte nicht gespeichert werden.", "error");
    return;
  }
  redirectDirty = false;
  showStatus("Weiterleitungsziel gespeichert.");
  await refresh();
});

els.redirectUrl.addEventListener("input", () => {
  redirectDirty = true;
});

els.btnClearVisits.addEventListener("click", async () => {
  await send({ type: "CLEAR_VISITS" });
  await refresh();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    refresh();
  }
});

refresh();
setInterval(() => {
  if (popupState) {
    renderVisits(popupState);
    renderFocus(popupState.focus);
  }
}, 1000);
