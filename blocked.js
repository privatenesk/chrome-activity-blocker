const params = new URLSearchParams(location.search);
const from = params.get("from") || "";

const els = {
  quote: document.getElementById("quote"),
  method: document.getElementById("method"),
  next: document.getElementById("btn-next"),
  fromUrl: document.getElementById("from-url"),
  statsTitle: document.getElementById("stats-title"),
  total: document.getElementById("stat-total"),
  today: document.getElementById("stat-today"),
  week: document.getElementById("stat-week"),
  last: document.getElementById("stat-last"),
  list: document.getElementById("attempt-list")
};

let supportIndex = 0;

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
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

function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function renderSupport(index) {
  const items = window.AUDHD_SUPPORT || [];
  if (!items.length) return;
  supportIndex = ((index % items.length) + items.length) % items.length;
  const item = items[supportIndex];
  els.quote.textContent = item.quote;
  els.method.textContent = item.method;
}

function renderStats(attempts, host) {
  const mine = attempts.filter((entry) => entry.host === host);
  const todayStart = startOfDay();
  const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const todayCount = mine.filter((entry) => entry.at >= todayStart).length;
  const weekCount = mine.filter((entry) => entry.at >= weekStart).length;

  els.statsTitle.textContent = host || "Diese Seite";
  els.total.textContent = String(mine.length);
  els.today.textContent = String(todayCount);
  els.week.textContent = String(weekCount);

  if (!mine.length) {
    els.last.textContent = "Noch kein früherer Versuch gespeichert.";
    els.list.innerHTML = "";
    return;
  }

  els.last.textContent = `Letzter Versuch: ${formatTimestamp(mine[0].at)}`;
  els.list.innerHTML = "";
  for (const entry of mine.slice(0, 8)) {
    const item = document.createElement("li");
    item.textContent = formatTimestamp(entry.at);
    els.list.append(item);
  }
}

async function loadStats() {
  const host = hostnameOf(from);
  els.fromUrl.textContent = from || "Die ursprüngliche Adresse wurde nicht übergeben.";

  if (!globalThis.chrome?.storage?.local) {
    renderStats([], host);
    return;
  }

  const data = await chrome.storage.local.get("blockAttempts");
  const attempts = Array.isArray(data.blockAttempts) ? data.blockAttempts : [];
  renderStats(attempts, host);

  const mine = attempts.filter((entry) => entry.host === host);
  renderSupport(Math.max(0, mine.length - 1));
}

els.next.addEventListener("click", () => {
  renderSupport(supportIndex + 1);
});

if (globalThis.chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.blockAttempts) {
      loadStats();
    }
  });
}

renderSupport(0);
loadStats();
