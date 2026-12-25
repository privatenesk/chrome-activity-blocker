(() => {
  if (window !== window.top) return;

  let countdownTimer = null;
  let badge = null;

  const notify = () => {
    try {
      chrome.runtime.sendMessage({
        type: "PAGE_LOADED",
        url: location.href
      }).then((result) => {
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
      badge.textContent = `Bewusster Pass · noch ${minutes}:${seconds}`;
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

  notify();
  window.addEventListener("pageshow", notify);
})();
