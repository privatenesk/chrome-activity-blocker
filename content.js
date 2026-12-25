(() => {
  if (window !== window.top) return;

  let countdownTimer = null;
  let badge = null;
  let calmMode = false;

  const notify = () => {
    try {
      chrome.runtime.sendMessage({
        type: "PAGE_LOADED",
        url: location.href
      }).then((result) => {
        calmMode = Boolean(result?.calmMode);
        if (result?.pass?.expiresAt) {
          showPassCountdown(result.pass.expiresAt);
        }
      }).catch(() => {});
    } catch {
      // Extension context can be unavailable during reloads.
    }
  };

  function showPassCountdown(expiresAt) {
    if (!badge) {
      badge = document.createElement("div");
      badge.id = "chrome-activity-blocker-pass";
      badge.setAttribute("style", [
        "position:fixed",
        "right:16px",
        "bottom:16px",
        "z-index:2147483647",
        "padding:10px 12px",
        "border-radius:12px",
        "background:#1c1915",
        "color:#f7f1e6",
        "font:13px/1.3 sans-serif",
        "box-shadow:0 8px 24px rgba(0,0,0,.2)"
      ].join(";"));
      document.documentElement.append(badge);
    }

    const tick = () => {
      const left = Math.max(0, expiresAt - Date.now());
      const minutes = Math.floor(left / 60000);
      const seconds = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
      // Announce the end early so the switch does not come as a surprise.
      const label = left <= 60000 ? "Gleich Schluss" : "Bewusster Pass";
      const time = calmMode ? `${Math.ceil(left / 60000)} Min` : `${minutes}:${seconds}`;
      const text = `${label} · noch ${time}`;
      if (badge.textContent !== text) badge.textContent = text;
      if (left <= 0) {
        badge.remove();
        badge = null;
        clearInterval(countdownTimer);
      }
    };

    tick();
    clearInterval(countdownTimer);
    countdownTimer = setInterval(tick, 500);
  }

  // The host page can read this element, so it never contains the task itself.
  function showFocusEnded() {
    document.getElementById("chrome-activity-blocker-focus")?.remove();
    const hint = document.createElement("div");
    hint.id = "chrome-activity-blocker-focus";
    hint.setAttribute("role", "status");
    hint.setAttribute("style", [
      "position:fixed",
      "right:16px",
      "bottom:72px",
      "z-index:2147483647",
      "max-width:300px",
      "padding:14px 16px",
      "border-radius:12px",
      "background:#1c1915",
      "color:#f7f1e6",
      "font:15px/1.4 sans-serif"
    ].join(";"));
    const text = document.createElement("div");
    text.textContent = "Fokuszeit ist um. Kurz trinken, strecken, auf Toilette? Weitermachen geht über das Add-on-Symbol.";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Okay";
    close.setAttribute("style", "margin-top:10px;padding:8px 14px;border:0;border-radius:8px;background:#f7f1e6;color:#1c1915;font:inherit;cursor:pointer");
    close.addEventListener("click", () => hint.remove());
    hint.append(text, close);
    document.documentElement.append(hint);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "FOCUS_ENDED") showFocusEnded();
  });

  notify();
  window.addEventListener("pageshow", notify);
})();
