(function (root) {
  const DAY_MS = 24 * 60 * 60 * 1000;

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function dayKey(timestamp = Date.now()) {
    const date = new Date(timestamp);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function startOfDay(timestamp = Date.now()) {
    const date = new Date(timestamp);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  function emptyDay() {
    return {
      attempts: 0,
      redirected: 0,
      reset: 0,
      passed: 0,
      closed: 0,
      bypassed: 0,
      unknown: 0,
      byHost: {},
      byReason: {},
      autopilot: 0,
      focusMinutesEstimate: 0,
      passMinutes: 0,
      byHour: Array(24).fill(0)
    };
  }

  function ensureDay(dailyStats, key) {
    if (!dailyStats[key]) dailyStats[key] = emptyDay();
    const day = dailyStats[key];
    if (!Array.isArray(day.byHour) || day.byHour.length !== 24) day.byHour = Array(24).fill(0);
    day.byHost = day.byHost || {};
    day.byReason = day.byReason || {};
    return day;
  }

  function addAttemptToDay(dailyStats, attempt) {
    const day = ensureDay(dailyStats, dayKey(attempt.at));
    day.attempts += 1;
    day.unknown += 1;
    day.byHost[attempt.host] = (day.byHost[attempt.host] || 0) + 1;
    day.byHour[new Date(attempt.at).getHours()] += 1;
    if ((attempt.autopilotScore || 0) >= 0.5) day.autopilot += 1;
    return day;
  }

  function applyOutcomeToDay(dailyStats, attempt, previousOutcome) {
    const day = ensureDay(dailyStats, dayKey(attempt.at));
    if (previousOutcome && day[previousOutcome] > 0) day[previousOutcome] -= 1;
    const outcome = attempt.outcome || "unknown";
    day[outcome] = (day[outcome] || 0) + 1;
    if (attempt.reason) {
      day.byReason[attempt.reason] = (day.byReason[attempt.reason] || 0) + 1;
    }
    if (outcome === "redirected" || outcome === "reset" || outcome === "closed") {
      day.focusMinutesEstimate += attempt.focusMinutesEstimate || 0;
    }
    if (outcome === "passed") {
      day.passMinutes += attempt.passMinutes || 0;
    }
    return day;
  }

  function lastNDays(count, from = Date.now()) {
    // Calendar arithmetic instead of fixed 24h steps, because DST days have 23 or 25 hours.
    const date = new Date(from);
    return Array.from({ length: count }, (_, index) =>
      dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - (count - 1 - index)).getTime())
    );
  }

  function sumDays(dailyStats, keys) {
    return keys.reduce((acc, key) => {
      const day = dailyStats[key] || emptyDay();
      acc.attempts += day.attempts || 0;
      acc.redirected += (day.redirected || 0) + (day.reset || 0) + (day.closed || 0);
      acc.passed += day.passed || 0;
      acc.bypassed += day.bypassed || 0;
      acc.focusMinutesEstimate += day.focusMinutesEstimate || 0;
      acc.passMinutes += day.passMinutes || 0;
      acc.autopilot += day.autopilot || 0;
      return acc;
    }, {
      attempts: 0,
      redirected: 0,
      passed: 0,
      bypassed: 0,
      focusMinutesEstimate: 0,
      passMinutes: 0,
      autopilot: 0
    });
  }

  function redirectRate(summary) {
    if (!summary.attempts) return 0;
    return Math.round((summary.redirected / summary.attempts) * 100);
  }

  function consistencyDays(dailyStats, keys) {
    return keys.filter((key) => {
      const day = dailyStats[key];
      if (!day) return false;
      return (day.redirected || 0) + (day.reset || 0) + (day.closed || 0) > 0;
    }).length;
  }

  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  function estimateFocusMinutes(visits, host) {
    const durations = (visits || [])
      .filter((visit) => visit.hostname === host && visit.durationMs > 0)
      .map((visit) => visit.durationMs);
    const medianMs = median(durations);
    if (medianMs == null) return 10;
    return Math.max(1, Math.round(medianMs / 60000));
  }

  function formatMinutes(total) {
    const minutes = Math.max(0, Math.round(total || 0));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours && rest) return `${hours} Std ${rest} Min`;
    if (hours) return `${hours} Std`;
    return `${rest} Min`;
  }

  function weekKey(timestamp = Date.now()) {
    const date = new Date(timestamp);
    const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((utc - yearStart) / DAY_MS) + 1) / 7);
    return `${utc.getUTCFullYear()}-W${pad(week)}`;
  }

  root.BlockerStats = {
    dayKey,
    startOfDay,
    emptyDay,
    ensureDay,
    addAttemptToDay,
    applyOutcomeToDay,
    lastNDays,
    sumDays,
    redirectRate,
    consistencyDays,
    estimateFocusMinutes,
    formatMinutes,
    weekKey
  };
})(globalThis);
