Promise.all([import("./feedback.js"), import("./focus.js")]).then(([{ watchUnexpectedErrors }, { trackFocusInput }]) => {
  trackFocusInput();
  if (window.top === window.self) watchUnexpectedErrors("The Writing Desk ran into a problem. You can try your action again or reload.",
    () => !document.querySelector("#desk").hidden);

  document.addEventListener("dragstart", event => {
    if (event.target.closest("a, img")) event.preventDefault();
  });

  return import("./desk.js");
}).catch(() => {
  if (window.top !== window.self) return;
  document.querySelector("#desk-loading").hidden = true;
  document.querySelector("#desk-start-error").hidden = false;
});
