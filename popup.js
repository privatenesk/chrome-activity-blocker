const els = {
  visitCount: document.getElementById("visit-count"),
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

function send(message) {
  return chrome.runtime.sendMessage(message);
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
    els.blockMenuCopy.textContent = `${tab.hostname || "Diese Seite"} in die Blockliste aufnehmen.`;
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
    remove.addEventListener("click", async () => {
      const result = await send({ type: "UNBLOCK_HOST", host: entry.host });
      if (result?.ok) {
        showStatus("Seite wurde von der Blockliste entfernt.");
        await refresh();
      }
    });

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
  els.redirectHint.textContent = settings.redirectUrl
    ? `Aktuell: ${settings.redirectUrl}`
    : `Standard: ${defaultBlockedUrl}`;
}

function render(state) {
  popupState = state;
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
  render(state);
}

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

els.btnUnblockCurrent.addEventListener("click", async () => {
  if (!popupState?.tab?.hostname) return;
  const result = await send({ type: "UNBLOCK_HOST", host: popupState.tab.hostname });
  if (!result?.ok) {
    showStatus(result?.error || "Aufheben fehlgeschlagen.", "error");
    return;
  }
  showStatus("Blockierung aufgehoben.");
  await refresh();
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
  }
}, 1000);
