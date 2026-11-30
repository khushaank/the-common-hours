(() => {
  const notice = document.querySelector("#site-notice");
  const text = notice.querySelector("p");
  let shown = false;

  function javascriptFailed() {
    if (shown) return;
    shown = true;
    const content = document.querySelector("#content");
    const waiting = navigator.onLine && !document.documentElement.hasAttribute("data-offline-copy") &&
      content?.hasAttribute("data-check-publication");
    if (waiting) {
      content.querySelector(".published-copy")?.remove();
      document.querySelector("#sidebar")?.replaceChildren();
    }
    if (content) {
      content.removeAttribute("data-check-publication");
      content.removeAttribute("data-refresh-pending");
      content.setAttribute("aria-busy", "false");
    }
    text.textContent = waiting ? "The journal’s JavaScript could not load. Reload to see the latest entries." :
      "The journal’s JavaScript could not load. You can still read and browse.";
    notice.hidden = false;
  }

  function hide() { notice.hidden = true; }
  notice.querySelector("button").addEventListener("click", hide);
  window.addEventListener("error", event => {
    if (event.target?.id === "journal-start" ||
        !document.documentElement.hasAttribute("data-interactive") && event.filename?.startsWith(location.origin + "/")) javascriptFailed();
  }, true);
})();
