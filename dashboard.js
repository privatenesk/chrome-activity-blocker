const REASON_LABELS = {
  autopilot: "Auto-Pilot",
  overwhelm: "Überforderung",
  sensory: "Reizüberflutung",
  transition: "Übergang",
  boredom: "Langeweile",
  break: "Pause",
  intentional: "bewusst"
};

let dashboardData = null;
let rangeDays = 7;

function send(message) {
  return chrome.runtime.sendMessage(message);
}

function parked(day) {
  if (!day) return 0;
  return (day.redirected || 0) + (day.reset || 0) + (day.closed || 0);
}

function weekdayLabel(key) {
  const date = new Date(`${key}T12:00:00`);
  return date.toLocaleDateString("de-DE", { weekday: "short" });
}

function render(data) {
  dashboardData = data;
  const stats = BlockerStats;
  const weekDays = stats.lastNDays(7);
  const range = stats.lastNDays(rangeDays);
  const prevRange = stats.lastNDays(rangeDays * 2).slice(0, rangeDays);
  const weekSummary = stats.sumDays(data.dailyStats, weekDays);
  const rangeSummary = stats.sumDays(data.dailyStats, range);
  const prevSummary = stats.sumDays(data.dailyStats, prevRange);
  const rate = stats.redirectRate(rangeSummary);
  const prevRate = stats.redirectRate(prevSummary);
  const trend = rate === prevRate ? "→" : rate > prevRate ? "↑" : "↓";

  document.getElementById("redirect-rate").textContent = `${rate} %`;
  document.getElementById("redirect-trend").textContent = `${trend} gegenüber dem Zeitraum davor`;
  document.getElementById("focus-time").textContent = stats.formatMinutes(weekSummary.focusMinutesEstimate);
  const goalDays = Math.min(stats.consistencyDays(data.dailyStats, weekDays), data.settings.weeklyGoalDays);
  document.getElementById("goal-copy").textContent = `${goalDays} von ${data.settings.weeklyGoalDays} Zieltagen`;
  document.getElementById("goal-ring").innerHTML = BlockerCharts.ring(
    goalDays / data.settings.weeklyGoalDays
  );

  const dots = document.getElementById("week-dots");
  dots.innerHTML = "";
  weekDays.forEach((key) => {
    const dot = document.createElement("span");
    dot.className = `dot${parked(data.dailyStats[key]) ? " on" : ""}`;
    dot.title = key;
    dots.append(dot);
  });
  document.getElementById("week-copy").textContent =
    `${stats.consistencyDays(data.dailyStats, weekDays)} von 7 Tagen mit Umlenkung`;

  document.getElementById("outcome-chart").innerHTML = BlockerCharts.stackedBars(
    range.map((key) => {
      const day = data.dailyStats[key] || stats.emptyDay();
      return {
        label: rangeDays === 7 ? weekdayLabel(key) : key.slice(8),
        redirected: parked(day),
        passed: day.passed || 0,
        other: Math.max(0, (day.attempts || 0) - parked(day) - (day.passed || 0))
      };
    })
  );

  document.getElementById("focus-chart").innerHTML = BlockerCharts.lineChart(
    range.map((key) => (data.dailyStats[key] || stats.emptyDay()).focusMinutesEstimate || 0)
  );
  document.getElementById("pass-chart").innerHTML = BlockerCharts.lineChart(
    range.map((key) => (data.dailyStats[key] || stats.emptyDay()).passMinutes || 0)
  );

  const reasons = {};
  range.forEach((key) => {
    const byReason = data.dailyStats[key]?.byReason || {};
    Object.entries(byReason).forEach(([reason, count]) => {
      reasons[reason] = (reasons[reason] || 0) + count;
    });
  });
  document.getElementById("reason-chart").innerHTML = BlockerCharts.bars(
    Object.entries(REASON_LABELS).map(([key, label]) => ({
      label,
      value: reasons[key] || 0
    }))
  );

  const attempts = data.blockAttempts || [];
  document.getElementById("heatmap").innerHTML = BlockerCharts.heatmap(BlockerPatterns.heatmap(attempts));
  const windows = BlockerPatterns.dangerWindows(attempts);
  document.getElementById("danger-windows").innerHTML = windows.length
    ? windows.map((item) => `<li>${item.label}: ${item.count} ${item.count === 1 ? "Impuls" : "Impulse"}</li>`).join("")
    : "<li>Noch keine Zeitfenster erkennbar.</li>";
  document.getElementById("hour-chart").innerHTML = BlockerCharts.lineChart(BlockerPatterns.hourLine(attempts));

  const jumps = BlockerPatterns.jumpTable(attempts);
  document.getElementById("jump-table").innerHTML = jumps.length
    ? jumps.map((row) => `
        <tr>
          <td>${row.prevHost}</td>
          <td>${row.host}</td>
          <td>${row.count}</td>
          <td>${REASON_LABELS[row.topReason] || "–"}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="4">Noch keine Absprünge gespeichert.</td></tr>`;

  if (data.baseline) {
    const recent = stats.sumDays(data.dailyStats, stats.lastNDays(7));
    const recentAuto = recent.attempts ? recent.autopilot / recent.attempts : 0;
    const delta = data.baseline.autopilotShare
      ? Math.round(((data.baseline.autopilotShare - recentAuto) / data.baseline.autopilotShare) * 100)
      : 0;
    document.getElementById("baseline-copy").textContent =
      `${delta >= 0 ? "−" : "+"}${Math.abs(delta)} % Auto-Pilot-Aufrufe gegenüber deinem Startzeitraum ${data.baseline.from} bis ${data.baseline.to}.`;
    document.getElementById("baseline-chart").innerHTML = BlockerCharts.bars([
      { label: "Start", value: Math.round((data.baseline.autopilotShare || 0) * 100) },
      { label: "Jetzt", value: Math.round(recentAuto * 100) }
    ]);
  }

  const milestones = data.milestones || [];
  document.getElementById("milestones").innerHTML = milestones.length
    ? milestones.map((item) => `<li>${item.label || item.id}</li>`).join("")
    : "<li>Noch keine Meilensteine. Der erste kommt mit den ersten geparkten Impulsen.</li>";

  const reflection = (data.weeklyReflections || [])[0];
  if (reflection) {
    document.getElementById("reflection-title").textContent = `Dein Wochen-Spiegel · ${reflection.week}`;
    document.getElementById("reflection-patterns").innerHTML =
      (reflection.patterns || []).map((line) => `<li>${line}</li>`).join("");
    document.getElementById("reflection-experiment").textContent =
      `Kleines Experiment für nächste Woche: ${reflection.experiment}`;
  }
}

async function load() {
  const data = await send({ type: "GET_DASHBOARD_DATA" });
  if (data?.ok) render(data);
}

document.querySelectorAll("[data-range]").forEach((button) => {
  button.addEventListener("click", () => {
    rangeDays = Number(button.dataset.range);
    document.querySelectorAll("[data-range]").forEach((chip) => {
      chip.classList.toggle("active", chip === button);
    });
    if (dashboardData) render(dashboardData);
  });
});

document.getElementById("btn-export").addEventListener("click", async () => {
  const result = await send({ type: "EXPORT_DATA" });
  if (!result?.ok) return;
  const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `chrome-activity-blocker-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
});

document.getElementById("btn-clear").addEventListener("click", async () => {
  const confirmed = window.confirm("Statistiken wirklich löschen? Blockliste, Einstellungen, Fokus und geparkte Gedanken bleiben.");
  if (!confirmed) return;
  await send({ type: "CLEAR_STATS" });
  await load();
});

load();
