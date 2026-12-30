const params = new URLSearchParams(location.search);
const from = params.get("from") || "";
const afterPass = params.get("afterPass") === "1";
const attemptFromQuery = params.get("attempt") || "";

const els = {
  pause: document.getElementById("step-pause"),
  main: document.getElementById("step-main"),
  skip: document.getElementById("btn-skip"),
  breath: document.getElementById("breath"),
  breathCopy: document.getElementById("breath-copy"),
  pauseState: document.getElementById("pause-state"),
  afterPassCopy: document.getElementById("after-pass-copy"),
  pageState: document.getElementById("page-state"),
  mainTitle: document.getElementById("main-title"),
  nextLine: document.getElementById("next-line"),
  chips: document.getElementById("reason-chips"),
  moreReasons: document.getElementById("more-reasons"),
  moreButton: document.getElementById("btn-more-reasons"),
  context: document.getElementById("context-line"),
  quote: document.getElementById("quote"),
  method: document.getElementById("method"),
  reasonHelp: document.getElementById("reason-help"),
  back: document.getElementById("btn-back"),
  reset: document.getElementById("btn-reset"),
  pass: document.getElementById("btn-pass"),
  unlock: document.getElementById("btn-unlock"),
  unlockLine: document.getElementById("unlock-line"),
  resetBox: document.getElementById("reset-box"),
  resetTimer: document.getElementById("reset-timer"),
  resetCopy: document.getElementById("reset-copy"),
  resetNext: document.getElementById("reset-next"),
  otherIdea: document.getElementById("btn-other-idea"),
  anchor: document.getElementById("anchor"),
  anchorTask: document.getElementById("anchor-task"),
  anchorStep: document.getElementById("anchor-step"),
  parkForm: document.getElementById("park-form"),
  parkInput: document.getElementById("park-input"),
  parkStatus: document.getElementById("park-status"),
  dayLine: document.getElementById("day-line"),
  confirm: document.getElementById("confirm"),
  confirmKicker: document.querySelector(".confirm-kicker"),
  confirmCopy: document.getElementById("confirm-copy")
};

const NEXT_BY_REASON = {
  autopilot: { title: "Zurück zur Aufgabe", line: "Nächster Schritt: Zurück zur Aufgabe. Unter 1 Minute.", primary: "back" },
  overwhelm: { title: "2-Min-Reset", line: "Nächster Schritt: 2-Min-Reset. Danach neu wählen.", primary: "reset" },
  sensory: { title: "2-Min-Reset", line: "Nächster Schritt: 2-Min-Reset. Einen Reiz wegnehmen.", primary: "reset" },
  transition: { title: "Zurück zur Aufgabe", line: "Nächster Schritt: Zurück zur Aufgabe. Nur der erste Handgriff.", primary: "back" },
  boredom: { title: "2-Min-Reset", line: "Nächster Schritt: 2-Min-Reset. 2 Minuten Bewegung oder Musik.", primary: "reset" },
  break: { title: "Pass starten", line: "Nächster Schritt: bewusster Pass mit klarem Ende.", primary: "pass" },
  intentional: { title: "Pass starten", line: "Nächster Schritt: bewusster Pass mit klarem Ende.", primary: "pass" }
};

const state = {
  attempt: null,
  settings: { pauseSeconds: 6, passMinutes: 5 },
  summary: { todayParked: 0, weekDays: 0 },
  unlock: { gameCount: 1, todayUnlocks: 0, decayInMs: 0, streak: 0 },
  reason: "",
  pauseSeconds: 6,
  tabId: null,
  resetUsed: false,
  ideaIndex: 0
};

function send(message) {
  if (!globalThis.chrome?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false });
  }
  return chrome.runtime.sendMessage(message);
}

function cleanThought(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 280);
}

async function addThought(text) {
  if (!globalThis.chrome?.runtime?.sendMessage) {
    const cleaned = cleanThought(text);
    if (!cleaned) return { ok: false, error: "Der Gedanke ist noch leer." };
    return { ok: true };
  }
  const result = await send({ type: "ADD_THOUGHT", text });
  if (result?.ok || result?.error !== "Unbekannte Nachricht.") return result;
  if (!globalThis.chrome?.storage?.local) return result;

  const cleaned = cleanThought(text);
  if (!cleaned) return { ok: false, error: "Der Gedanke ist noch leer." };

  const data = await chrome.storage.local.get("thoughts");
  const thoughts = Array.isArray(data.thoughts) ? data.thoughts : [];
  if (thoughts.length >= 100) {
    return { ok: false, error: "Parkplatz voll (100). Erst einen Gedanken abhaken." };
  }

  const thought = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: cleaned,
    at: Date.now()
  };
  await chrome.storage.local.set({ thoughts: [thought, ...thoughts] });
  return { ok: true, thought };
}

function setHidden(element, hidden) {
  element.classList.toggle("hidden", hidden);
}

function passMinutes() {
  return state.settings.passMinutes || 5;
}

function renderButtons() {
  els.back.textContent = "1. Zurück zur Aufgabe · unter 1 Min";
  els.reset.textContent = state.resetUsed ? "2. Noch ein 2-Min-Reset · 2 Min" : "2. 2-Min-Reset · 2 Min";
  els.pass.textContent = `3. ${passMinutes()} Min bewusst ansehen · ${passMinutes()} Min`;
  const games = state.unlock.gameCount || 1;
  els.unlock.textContent = `4. 3 Min freischalten · ${games} ${games === 1 ? "Spiel" : "Spiele"}`;
}

function setPrimary(which) {
  const map = { back: els.back, reset: els.reset, pass: els.pass, unlock: els.unlock };
  for (const [key, button] of Object.entries(map)) {
    button.classList.toggle("btn-primary", key === which);
    button.classList.toggle("btn-ghost", key !== which);
  }
}

function renderNext(reason = state.reason) {
  const next = NEXT_BY_REASON[reason] || {
    title: afterPass ? "Zurück zur Aufgabe" : "Zurück zur Aufgabe",
    line: afterPass
      ? "Nächster Schritt: Zurück zur Aufgabe. Unter 1 Minute."
      : "Nächster Schritt: Zurück zur Aufgabe. Unter 1 Minute.",
    primary: "back"
  };
  els.mainTitle.textContent = next.title;
  els.nextLine.textContent = next.line;
  setPrimary(next.primary);
}

function renderSupport(reason) {
  if (!reason) {
    setHidden(els.quote, true);
    setHidden(els.method, true);
    return;
  }
  const item = window.supportForReason
    ? window.supportForReason(reason, state.summary.todayParked)
    : (window.AUDHD_SUPPORT || [])[0];
  if (!item) return;
  els.quote.textContent = item.quote;
  els.method.textContent = item.method;
  setHidden(els.quote, false);
  setHidden(els.method, false);
}

function renderDayLine() {
  els.dayLine.textContent = `Stand: heute ${state.summary.todayParked}× umgelenkt · Woche ${state.summary.weekDays} von 7`;
  const games = state.unlock.gameCount || 1;
  const decayMin = Math.ceil((state.unlock.decayInMs || 0) / 60000);
  const decay = state.unlock.streak > 0 && decayMin > 0 ? ` · Strafe sinkt in ${decayMin} Min` : "";
  els.unlockLine.textContent = `Freischalten: heute ${state.unlock.todayUnlocks || 0}× · nächste Runde ${games} ${games === 1 ? "Spiel" : "Spiele"}${decay}`;
}

function renderContext() {
  const prev = state.attempt?.prevHost;
  els.context.textContent = prev ? `Zuletzt: ${prev}` : "";
  setHidden(els.context, !prev);
}

function renderAnchor(anchor) {
  setHidden(els.anchor, !anchor);
  if (!anchor) return;
  els.anchorTask.textContent = anchor.task;
  els.anchorStep.textContent = anchor.step ? `Nächster kleiner Schritt: ${anchor.step}` : "";
}

function resetIdeas() {
  return state.settings.resetIdeas?.length
    ? state.settings.resetIdeas
    : ["Wasser holen", "Fenster öffnen", "Einmal den Raum wechseln"];
}

function renderIdea() {
  const ideas = resetIdeas();
  const idea = ideas[state.ideaIndex % ideas.length];
  els.resetCopy.textContent = idea;
  setHidden(els.otherIdea, ideas.length < 2);
  if (!els.resetBox.classList.contains("hidden") && els.reset.disabled) {
    els.nextLine.textContent = `Nächster Schritt: ${idea}. 2 Minuten.`;
  }
}

function showMain() {
  setHidden(els.pause, true);
  setHidden(els.main, false);
  if (afterPass) {
    els.pageState.textContent = "Schritt 3 von 3 · Pass beendet";
    els.afterPassCopy.hidden = false;
  } else {
    els.pageState.textContent = "Schritt 2 von 3 · Wählen";
  }
  renderButtons();
  renderNext();
}

function startPause() {
  const seconds = state.pauseSeconds || 6;
  const calm = Boolean(state.settings.calmMode);
  let left = seconds;
  els.pauseState.textContent = `Schritt 1 von 3 · Pause · ${seconds} Sekunden`;
  document.querySelector("#step-pause h1").textContent = `${seconds} Sekunden warten`;
  if (calm) {
    els.breathCopy.textContent = `Noch ${seconds} Sekunden. Danach: Zurück zur Aufgabe.`;
  } else {
    els.breath.style.animationDuration = `${seconds}s`;
    els.breath.classList.add("running");
    els.breathCopy.textContent = `Noch ${seconds} Sekunden. Danach: Zurück zur Aufgabe.`;
  }
  const tick = setInterval(() => {
    left -= 1;
    els.breathCopy.textContent = `Noch ${Math.max(left, 0)} Sekunden. Danach: Zurück zur Aufgabe.`;
    if (left <= 0) {
      clearInterval(tick);
      showMain();
    }
  }, 1000);
}

function formatTimer(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

async function parkAndLeave(outcome) {
  const result = await send({
    type: "RECORD_DECISION",
    attemptId: state.attempt?.id,
    outcome,
    reason: state.reason
  });
  const parked = result?.summary?.todayParked ?? state.summary.todayParked + 1;
  els.confirmKicker.textContent = `Heute schon ${parked}× umgelenkt`;
  els.confirmCopy.textContent = "Nächster Schritt: zurück zur Aufgabe.";
  setHidden(els.confirm, false);
  setTimeout(() => {
    send({
      type: "BACK_TO_TASK",
      attemptId: state.attempt?.id,
      prevUrl: state.attempt?.prevUrl || "",
      outcome,
      reason: state.reason
    });
  }, 1200);
}

async function loadContext() {
  const fallback = {
    ok: true,
    attempt: {
      id: "preview",
      prevHost: "github.com",
      prevUrl: "https://github.com/",
      autopilotScore: 0.5
    },
    settings: {
      pauseSeconds: 6,
      passMinutes: 5,
      resetIdeas: ["Wasser holen", "Fenster öffnen", "Einmal den Raum wechseln"]
    },
    pauseSeconds: 6,
    anchor: { task: "Rechnung schreiben", step: "Vorlage öffnen" },
    summary: { todayParked: 3, weekDays: 5 },
    unlock: { gameCount: 2, todayUnlocks: 1, decayInMs: 18 * 60 * 1000, streak: 1 }
  };

  const result = globalThis.chrome?.runtime?.sendMessage
    ? await send({
        type: "GET_BLOCK_CONTEXT",
        from,
        attemptId: attemptFromQuery,
        afterPass
      })
    : fallback;

  if (result?.ok) {
    state.attempt = result.attempt;
    state.settings = result.settings || state.settings;
    state.pauseSeconds = result.pauseSeconds || state.settings.pauseSeconds || 6;
    state.summary = result.summary || state.summary;
    state.unlock = result.unlock || state.unlock;
    state.tabId = result.tabId;
  }

  document.body.classList.toggle("calm", Boolean(state.settings.calmMode));
  state.ideaIndex = state.summary.todayParked;
  renderAnchor(result?.anchor);
  renderButtons();
  renderNext();
  renderContext();
  renderDayLine();
  if (afterPass) showMain();
  else startPause();
}

els.skip.addEventListener("click", showMain);

els.moreButton.addEventListener("click", () => {
  const open = els.moreReasons.classList.contains("hidden");
  setHidden(els.moreReasons, !open);
  els.moreButton.textContent = open ? "Weniger" : "Mehr";
});

function onReasonClick(event) {
  const button = event.target.closest("[data-reason]");
  if (!button) return;
  state.reason = button.dataset.reason;
  [...document.querySelectorAll("[data-reason]")].forEach((chip) => {
    chip.classList.toggle("active", chip === button);
    chip.setAttribute("aria-pressed", String(chip === button));
  });
  const help = window.AUDHD_REASON_HELP?.[state.reason] || "";
  els.reasonHelp.textContent = help.replace("[vorherige Seite]", state.attempt?.prevHost || "deine Aufgabe");
  setHidden(els.reasonHelp, !help);
  renderSupport(state.reason);
  renderNext(state.reason);
  if (state.attempt?.id) {
    send({ type: "RECORD_DECISION", attemptId: state.attempt.id, reason: state.reason });
  }
}

els.chips.addEventListener("click", onReasonClick);
els.moreReasons.addEventListener("click", onReasonClick);

els.back.addEventListener("click", () => {
  parkAndLeave(state.resetUsed ? "reset" : "redirected");
});

els.reset.addEventListener("click", () => {
  state.resetUsed = true;
  els.reset.disabled = true;
  setHidden(els.resetBox, false);
  renderIdea();
  els.pageState.textContent = afterPass
    ? "Schritt 3 von 3 · Reset läuft · 2 Min"
    : "Schritt 2 von 3 · Reset läuft · 2 Min";
  els.resetNext.textContent = "Danach: Zurück zur Aufgabe.";
  els.mainTitle.textContent = "2-Min-Reset";
  els.afterPassCopy.hidden = true;
  const endsAt = Date.now() + 2 * 60 * 1000;
  const tick = () => {
    const left = endsAt - Date.now();
    els.resetTimer.textContent = formatTimer(left);
    if (left <= 0) {
      els.resetTimer.textContent = "2:00 um";
      els.resetCopy.textContent = "Reset ist um.";
      els.resetNext.textContent = "Nächster Schritt: Zurück zur Aufgabe.";
      els.pageState.textContent = afterPass
        ? "Schritt 3 von 3 · Reset fertig"
        : "Schritt 2 von 3 · Reset fertig";
      if (afterPass) els.afterPassCopy.hidden = false;
      renderButtons();
      els.reset.disabled = false;
      setHidden(els.otherIdea, true);
      state.ideaIndex += 1;
      renderNext();
      return;
    }
    setTimeout(tick, 250);
  };
  tick();
});

els.otherIdea.addEventListener("click", () => {
  state.ideaIndex += 1;
  renderIdea();
});

els.parkForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = await addThought(els.parkInput.value);
  if (result?.ok) els.parkInput.value = "";
  els.parkStatus.textContent = result?.ok
    ? "Geparkt. Im Popup abhaken."
    : result?.error || "Parken fehlgeschlagen. Text prüfen und noch einmal Parken.";
});

els.pass.addEventListener("click", async () => {
  await send({
    type: "START_PASS",
    attemptId: state.attempt?.id,
    url: from,
    minutes: passMinutes(),
    reason: state.reason
  });
});

els.unlock.addEventListener("click", () => {
  const host = (() => {
    try {
      return new URL(from).hostname.replace(/^www\./i, "");
    } catch {
      return "";
    }
  })();
  const params = new URLSearchParams({
    host,
    from,
    attempt: state.attempt?.id || attemptFromQuery,
    mode: "pass"
  });
  location.href = `unblock.html?${params.toString()}`;
});

loadContext();
