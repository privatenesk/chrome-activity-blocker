const params = new URLSearchParams(location.search);
const host = params.get("host") || "";
const from = params.get("from") || "";
const attemptId = params.get("attempt") || "";
const mode = params.get("mode") === "remove" ? "remove" : "pass";

const els = {
  play: document.getElementById("play"),
  done: document.getElementById("done"),
  title: document.getElementById("game-title"),
  next: document.getElementById("next-line"),
  host: document.getElementById("host-line"),
  stats: document.getElementById("unlock-stats"),
  pageState: document.getElementById("page-state"),
  doneTitle: document.getElementById("done-title"),
  instruction: document.getElementById("instruction"),
  progress: document.getElementById("progress"),
  stage: document.getElementById("stage"),
  status: document.getElementById("status"),
  keep: document.getElementById("btn-keep"),
  doneCopy: document.getElementById("done-copy"),
  close: document.getElementById("btn-close")
};

const ARROWS = { up: "↑", right: "→", down: "↓", left: "←" };
const DIR_LABELS = { up: "Oben", right: "Rechts", down: "Unten", left: "Links" };

const state = {
  challenge: null,
  answers: [],
  index: 0,
  nextNumber: 1
};

function send(message) {
  if (!globalThis.chrome?.runtime?.sendMessage) {
    return Promise.resolve(previewMessage(message));
  }
  return chrome.runtime.sendMessage(message);
}

function previewChallenge() {
  return {
    ok: true,
    challengeId: "preview",
    host: host || "beispiel.test",
    game: "arrows",
    title: "Pfeilrichtung",
    instruction: "Weißer Pfeil: gleiche Richtung. Farbiger Pfeil: Gegenteil.",
    estimate: "ca. 1 Min",
    gameIndex: 1,
    gameCount: 1,
    unlockMinutes: 3,
    unlock: { todayUnlocks: 1, gameCount: 1, decayInMs: 0, streak: 0 },
    payload: {
      rounds: [
        { dir: "up", invert: false },
        { dir: "left", invert: true },
        { dir: "down", invert: false },
        { dir: "right", invert: true },
        { dir: "up", invert: true },
        { dir: "left", invert: false },
        { dir: "down", invert: true },
        { dir: "right", invert: false }
      ]
    },
    calmMode: false,
    previewAnswers: ["up", "right", "down", "left", "down", "left", "up", "right"]
  };
}

function previewMessage(message) {
  if (message.type === "START_UNBLOCK_CHALLENGE" || message.type === "GET_UNBLOCK_CHALLENGE") {
    return { ...previewChallenge(), mode };
  }
  if (message.type === "FINISH_UNBLOCK_CHALLENGE") {
    const expected = previewChallenge().previewAnswers;
    const ok = Array.isArray(message.answers) && message.answers.join() === expected.join();
    return ok
      ? { ok: true }
      : { ...previewChallenge(), ok: false, retry: true, error: "Noch nicht. Nochmal von vorn." };
  }
  return { ok: false, error: "Vorschau ohne Erweiterung." };
}

function setHidden(element, hidden) {
  element.classList.toggle("hidden", hidden);
}

function showStatus(text) {
  els.status.textContent = text || "";
}

function renderChallenge(challenge) {
  state.challenge = challenge;
  state.answers = [];
  state.index = 0;
  state.nextNumber = 1;
  document.body.classList.toggle("calm", Boolean(challenge.calmMode));
  const games = challenge.gameCount || 1;
  const index = challenge.gameIndex || 1;
  els.pageState.textContent = `Spiel ${index} von ${games}`;
  els.title.textContent = challenge.title;
  els.next.textContent = challenge.mode === "remove"
    ? `Nächster Schritt: ${challenge.title}. Danach Blockierung entfernen.`
    : `Nächster Schritt: ${challenge.title}. Danach ${challenge.unlockMinutes || 3} Minuten frei.`;
  els.host.textContent = challenge.host
    ? (challenge.mode === "remove" ? `Entfernen: ${challenge.host}` : `Freischalten: ${challenge.host}`)
    : "";
  const unlock = challenge.unlock || {};
  const decayMin = Math.ceil((unlock.decayInMs || 0) / 60000);
  const decay = unlock.streak > 0 && decayMin > 0 ? ` · Strafe sinkt in ${decayMin} Min` : "";
  const nextGames = unlock.gameCount || games;
  els.stats.textContent = `Heute ${unlock.todayUnlocks || 0}× freigeschaltet · nächste Runde ${nextGames} ${nextGames === 1 ? "Spiel" : "Spiele"}${decay}`;
  els.instruction.textContent = challenge.instruction;
  showStatus("");
  renderRound();
}

function renderRound() {
  const game = state.challenge?.game;
  els.stage.innerHTML = "";
  if (game === "arrows") renderArrows();
  else if (game === "numbers") renderNumbers();
  else if (game === "odd") renderOdd();
}

function renderArrows() {
  const rounds = state.challenge.payload.rounds;
  const round = rounds[state.index];
  els.progress.textContent = `Runde ${state.index + 1} von ${rounds.length}`;
  const card = document.createElement("div");
  card.className = `arrow-card${round.invert ? " invert" : ""}`;
  card.textContent = ARROWS[round.dir];
  card.setAttribute("aria-label", round.invert ? "Farbiger Pfeil, Gegenteil tippen" : "Weißer Pfeil, gleiche Richtung tippen");

  const pad = document.createElement("div");
  pad.className = "pad";
  const layout = ["", "up", "", "left", "", "right", "", "down", ""];
  for (const dir of layout) {
    if (!dir) {
      const spacer = document.createElement("div");
      spacer.className = "spacer";
      pad.append(spacer);
      continue;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dir";
    button.dataset.dir = dir;
    button.textContent = `${ARROWS[dir]} ${DIR_LABELS[dir]}`;
    button.addEventListener("click", () => chooseArrow(dir));
    pad.append(button);
  }
  els.stage.append(card, pad);
}

function expectedArrow(round) {
  const opposite = { up: "down", down: "up", left: "right", right: "left" };
  return round.invert ? opposite[round.dir] : round.dir;
}

function chooseArrow(dir) {
  const round = state.challenge.payload.rounds[state.index];
  state.answers.push(dir);
  if (dir !== expectedArrow(round)) {
    finish();
    return;
  }
  state.index += 1;
  if (state.index >= state.challenge.payload.rounds.length) {
    finish();
    return;
  }
  showStatus("");
  renderRound();
}

function renderNumbers() {
  els.progress.textContent = `Als Nächstes: ${state.nextNumber}`;
  const grid = document.createElement("div");
  grid.className = "grid";
  for (const value of state.challenge.payload.grid) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell";
    button.textContent = String(value);
    button.disabled = state.answers.includes(value);
    button.classList.toggle("done", button.disabled);
    button.addEventListener("click", () => chooseNumber(value));
    grid.append(button);
  }
  els.stage.append(grid);
}

function chooseNumber(value) {
  if (value !== state.nextNumber) {
    finish();
    return;
  }
  state.answers.push(value);
  state.nextNumber += 1;
  if (state.nextNumber > 9) {
    finish();
    return;
  }
  showStatus("");
  renderRound();
}

function renderOdd() {
  const rounds = state.challenge.payload.rounds;
  const round = rounds[state.index];
  els.progress.textContent = `Runde ${state.index + 1} von ${rounds.length}`;
  const grid = document.createElement("div");
  grid.className = "grid";
  round.cells.forEach((symbol, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell";
    button.textContent = symbol;
    button.setAttribute("aria-label", `Zeichen ${index + 1}: ${symbol}`);
    button.addEventListener("click", () => chooseOdd(index));
    grid.append(button);
  });
  els.stage.append(grid);
}

function oddIndex(cells) {
  const counts = {};
  for (const cell of cells) counts[cell] = (counts[cell] || 0) + 1;
  return cells.findIndex((cell) => counts[cell] === 1);
}

function chooseOdd(index) {
  const round = state.challenge.payload.rounds[state.index];
  state.answers.push(index);
  if (index !== oddIndex(round.cells)) {
    finish();
    return;
  }
  state.index += 1;
  if (state.index >= state.challenge.payload.rounds.length) {
    finish();
    return;
  }
  showStatus("");
  renderRound();
}

async function finish() {
  const result = await send({
    type: "FINISH_UNBLOCK_CHALLENGE",
    challengeId: state.challenge.challengeId,
    answers: state.answers
  });
  if (result?.nextGame && result.challengeId) {
    renderChallenge(result);
    return;
  }
  if (result?.ok) {
    setHidden(els.play, true);
    setHidden(els.done, false);
    if (state.challenge.mode === "remove") {
      els.doneTitle.textContent = "Blockierung entfernt";
      els.doneCopy.textContent = `${state.challenge.host} ist nicht mehr geblockt. Nächster Schritt: Tab schließen.`;
    } else {
      els.doneTitle.textContent = "3 Minuten frei";
      els.doneCopy.textContent = `${state.challenge.host} ist 3 Minuten frei. Danach kommt der Sperrbildschirm zurück.`;
    }
    return;
  }
  if (result?.retry && result.challengeId) {
    renderChallenge(result);
    showStatus(result.error || "Noch nicht. Dieses Spiel noch einmal.");
    return;
  }
  showStatus(result?.error || "Freischalten fehlgeschlagen. Auf dem Sperrbildschirm neu starten.");
}

async function load() {
  if (!host && globalThis.chrome?.runtime?.sendMessage) {
    showStatus("Kein Host angegeben. Auf dem Sperrbildschirm neu starten.");
    return;
  }
  const result = await send({
    type: "START_UNBLOCK_CHALLENGE",
    host,
    from,
    attemptId,
    mode
  });
  if (!result?.ok) {
    showStatus(result?.error || "Aufgabe konnte nicht starten.");
    return;
  }
  renderChallenge(result);
}

els.keep.addEventListener("click", () => {
  if (globalThis.chrome?.tabs?.getCurrent) {
    chrome.tabs.getCurrent((tab) => {
      if (tab?.id != null) chrome.tabs.remove(tab.id);
    });
    return;
  }
  showStatus("Blocker bleibt an.");
});

els.close.addEventListener("click", () => {
  if (globalThis.chrome?.tabs?.getCurrent) {
    chrome.tabs.getCurrent((tab) => {
      if (tab?.id != null) chrome.tabs.remove(tab.id);
    });
  }
});

document.addEventListener("keydown", (event) => {
  if (state.challenge?.game !== "arrows") return;
  const map = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
  const dir = map[event.key];
  if (!dir) return;
  event.preventDefault();
  chooseArrow(dir);
});

load();
