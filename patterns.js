(function (root) {
  const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

  function scoreAutopilot(context) {
    const signals = [];
    if (context.fromNewTab && context.msSinceTabCreated != null && context.msSinceTabCreated < 3000) {
      signals.push("new_tab_fast");
    }
    if (context.transitionType === "typed" || context.transitionType === "generated") {
      signals.push("typed");
    }
    if (context.boomerang) signals.push("boomerang");
    if ((context.tabSwitches30s || 0) >= 3) signals.push("tab_hopping");
    if (context.shortVisitChain) signals.push("short_visits");
    if (context.afterIdle) signals.push("after_idle");
    return {
      autopilotScore: Math.min(1, Number((signals.length * 0.25).toFixed(2))),
      autopilotSignals: signals
    };
  }

  function heatmap(attempts) {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const attempt of attempts) {
      const date = new Date(attempt.at);
      grid[date.getDay()][date.getHours()] += 1;
    }
    return grid;
  }

  function dangerWindows(attempts) {
    const buckets = new Map();
    for (const attempt of attempts) {
      const date = new Date(attempt.at);
      const startHour = date.getHours();
      const key = `${date.getDay()}-${startHour}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    return [...buckets.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([key, count]) => {
        const [day, hour] = key.split("-").map(Number);
        const end = (hour + 2) % 24;
        return {
          label: `${WEEKDAYS[day]} ca. ${String(hour).padStart(2, "0")}:00–${String(end).padStart(2, "0")}:00`,
          count
        };
      });
  }

  function jumpTable(attempts) {
    const rows = new Map();
    for (const attempt of attempts) {
      const from = attempt.prevHost || "unbekannt";
      const key = `${from}→${attempt.host}`;
      const row = rows.get(key) || {
        prevHost: from,
        host: attempt.host,
        count: 0,
        reasons: {}
      };
      row.count += 1;
      if (attempt.reason) row.reasons[attempt.reason] = (row.reasons[attempt.reason] || 0) + 1;
      rows.set(key, row);
    }
    return [...rows.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((row) => {
        const topReason = Object.entries(row.reasons).sort((a, b) => b[1] - a[1])[0];
        return { ...row, topReason: topReason ? topReason[0] : "" };
      });
  }

  function hourLine(attempts) {
    const hours = Array(24).fill(0);
    for (const attempt of attempts) hours[new Date(attempt.at).getHours()] += 1;
    return hours;
  }

  function weeklyReflection(attempts, dailyStats, statsApi) {
    const weekDays = statsApi.lastNDays(7);
    const prevDays = statsApi.lastNDays(14).slice(0, 7);
    const weekAttempts = attempts.filter((attempt) => weekDays.includes(statsApi.dayKey(attempt.at)));
    const summary = statsApi.sumDays(dailyStats, weekDays);
    const previous = statsApi.sumDays(dailyStats, prevDays);
    const windows = dangerWindows(weekAttempts);
    const jumps = jumpTable(weekAttempts);
    const patterns = [];

    if (windows[0]) {
      patterns.push(`Die meisten Impulse kamen ${windows[0].label} (${windows[0].count} von ${weekAttempts.length || 0}).`);
    }
    if (jumps[0]) {
      patterns.push(`${jumps[0].count} Aufrufe kamen von ${jumps[0].prevHost} zu ${jumps[0].host}.`);
    }
    patterns.push(`Du hast ${summary.redirected} von ${summary.attempts || 0} Impulsen umgelenkt, in der Woche davor waren es ${previous.redirected}.`);

    const experiment = jumps[0]
      ? `Wenn du von ${jumps[0].prevHost} abspringst, probier erst 2 Minuten aufstehen.`
      : "Wenn ein Impuls kommt, probier erst den 2-Minuten-Reset.";

    return {
      week: statsApi.weekKey(),
      patterns: patterns.slice(0, 3),
      experiment,
      createdAt: Date.now()
    };
  }

  root.BlockerPatterns = {
    WEEKDAYS,
    scoreAutopilot,
    heatmap,
    dangerWindows,
    jumpTable,
    hourLine,
    weeklyReflection
  };
})(globalThis);
