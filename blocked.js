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
  afterPassCopy: document.getElementById("after-pass-copy"),
  mainTitle: document.getElementById("main-title"),
  chips: document.getElementById("reason-chips"),
  context: document.getElementById("context-line"),
  quote: document.getElementById("quote"),
  method: document.getElementById("method"),
  reasonHelp: document.getElementById("reason-help"),
  back: document.getElementById("btn-back"),
  reset: document.getElementById("btn-reset"),
  pass: document.getElementById("btn-pass"),
  resetBox: document.getElementById("reset-box"),
  resetTimer: document.getElementById("reset-timer"),
  resetCopy: document.getElementById("reset-copy"),
  otherIdea: document.getElementById("btn-other-idea"),
  anchor: document.getElementById("anchor"),
  anchorTask: document.getElementById("anchor-task"),
  anchorStep: document.getElementById("anchor-step"),
  parkForm: document.getElementById("park-form"),
  parkInput: document.getElementById("park-input"),
  parkStatus: document.getElementById("park-status"),
  dayLine: document.getElementById("day-line"),
  confirm: document.getElementById("confirm"),
  confirmCopy: document.getElementById("confirm-copy")
};

const state = {
  attempt: null,
  settings: { pauseSeconds: 6, passMinutes: 5 },
  summary: { todayParked: 0, weekDays: 0 },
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

function setHidden(element, hidden) {
  element.classList.toggle("hidden", hidden);
}

function renderSupport(reason) {
  const item = window.supportForReason
    ? window.supportForReason(reason, state.summary.todayParked)
    : (window.AUDHD_SUPPORT || [])[0];
  if (!item) return;
  els.quote.textContent = item.quote;
  els.method.textContent = item.method;
}

function renderDayLine() {
  els.dayLine.textContent = `Heute schon ${state.summary.todayParked}× umgelenkt · Diese Woche ${state.summary.weekDays} von 7 Tagen`;
}

function renderContext() {
  const prev = state.attempt?.prevHost;
  if (prev) {
    els.context.textContent = `Du warst gerade auf ${prev}. Ein kleiner Schritt zurück?`;
  } else {
    els.context.textContent = "Ein kleiner Schritt zurück?";
  }
  if ((state.attempt?.autopilotScore || 0) >= 0.5) {
    els.context.textContent += " Sah nach Auto-Pilot aus.";
  }
}

function renderAnchor(anchor) {
  setHidden(els.anchor, !anchor);
  if (!anchor) return;
  els.anchorTask.textContent = anchor.task;
  els.anchorStep.textContent = anchor.step ? `Nächster kleiner Schritt: ${anchor.step}` : "";
}

function resetIdeas() {
  return state.settings.resetIdeas?.length ? state.settings.resetIdeas : ["Wasser holen"];
}

function renderIdea() {
  const ideas = resetIdeas();
  els.resetCopy.textContent = ideas[state.ideaIndex % ideas.length];
  setHidden(els.otherIdea, ideas.length < 2);
}

function showMain() {
  setHidden(els.pause, true);
  setHidden(els.main, false);
  if (afterPass) {
    els.mainTitle.textContent = "Weiter zurück oder nochmal kurz?";
    document.getElementById("after-pass-label").textContent = "Pass beendet";
    els.afterPassCopy.hidden = true;
  }
}

function startPause() {
  const seconds = state.pauseSeconds || 6;
  const calm = Boolean(state.settings.calmMode);
  let left = seconds;
  if (calm) {
    // No breathing prompts here: a fixed, announced wait is easier to predict.
    els.breathCopy.textContent = `Du musst nichts tun. In ${seconds} Sekunden geht es weiter.`;
  } else {
    els.breath.style.animationDuration = `${seconds}s`;
    els.breath.classList.add("running");
    els.breathCopy.textContent = "Einatmen …";
  }
  const tick = setInterval(() => {
    left -= 1;
    if (!calm) els.breathCopy.textContent = left > seconds / 2 ? "Einatmen …" : "Ausatmen …";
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
  els.confirmCopy.textContent = `Heute schon ${parked}×`;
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
    settings: { pauseSeconds: 6, passMinutes: 5 },
    pauseSeconds: 6,
    anchor: { task: "Rechnung schreiben", step: "Vorlage öffnen" },
    summary: { todayParked: 3, weekDays: 5 }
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
    state.tabId = result.tabId;
  }

  document.body.classList.toggle("calm", Boolean(state.settings.calmMode));
  state.ideaIndex = state.summary.todayParked;
  renderAnchor(result?.anchor);
  els.pass.textContent = `${state.settings.passMinutes || 5} Min bewusst ansehen`;
  renderSupport("");
  renderContext();
  renderDayLine();
  startPause();
}

els.skip.addEventListener("click", showMain);

els.chips.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-reason]");
  if (!button) return;
  state.reason = button.dataset.reason;
  [...els.chips.querySelectorAll(".chip")].forEach((chip) => {
    chip.classList.toggle("active", chip === button);
    chip.setAttribute("aria-pressed", String(chip === button));
  });
  const help = window.AUDHD_REASON_HELP?.[state.reason] || "";
  els.reasonHelp.textContent = help.replace("[vorherige Seite]", state.attempt?.prevHost || "deine Aufgabe");
  setHidden(els.reasonHelp, !help);
  renderSupport(state.reason);
  if (state.attempt?.id) {
    await send({ type: "RECORD_DECISION", attemptId: state.attempt.id, reason: state.reason });
  }
});

els.back.addEventListener("click", () => {
  parkAndLeave(state.resetUsed ? "reset" : "redirected");
});

els.reset.addEventListener("click", () => {
  state.resetUsed = true;
  els.reset.disabled = true;
  renderIdea();
  setHidden(els.resetBox, false);
  const endsAt = Date.now() + 2 * 60 * 1000;
  const tick = () => {
    const left = endsAt - Date.now();
    els.resetTimer.textContent = formatTimer(left);
    if (left <= 0) {
      els.resetTimer.textContent = "Geschafft";
      els.resetCopy.textContent = "Zwei Minuten sind um. Wähl jetzt neu: zurück zur Aufgabe, noch ein Reset oder ein bewusster Pass.";
      els.reset.textContent = "Noch ein 2-Min-Reset";
      els.reset.disabled = false;
      setHidden(els.otherIdea, true);
      state.ideaIndex += 1;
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
  const result = await send({ type: "ADD_THOUGHT", text: els.parkInput.value });
  if (result?.ok) els.parkInput.value = "";
  els.parkStatus.textContent = result?.ok
    ? "Geparkt. Du findest ihn später im Popup."
    : result?.error || "Das Parken hat nicht geklappt.";
});

els.pass.addEventListener("click", async () => {
  await send({
    type: "START_PASS",
    attemptId: state.attempt?.id,
    url: from,
    minutes: state.settings.passMinutes,
    reason: state.reason
  });
});

loadContext();
