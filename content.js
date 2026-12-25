(() => {
  if (window !== window.top) return;

  const notify = () => {
    try {
      chrome.runtime.sendMessage({
        type: "PAGE_LOADED",
        url: location.href
      });
    } catch {
      // Extension context can be unavailable during reloads.
    }
  };

  notify();
  window.addEventListener("pageshow", notify);
})();
