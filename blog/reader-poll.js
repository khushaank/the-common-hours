import { escape, request } from "./common.js";
import { pollHeading } from "./reader-discussion.js";

const voterKey = "common-hours:poll-voter";
let voter;

function savedVoter() {
  try { return localStorage.getItem(voterKey); } catch { return null; }
}

export function mountReaderPoll(article, post) {
  article.querySelector(":scope > .reader-poll")?.remove();
  const poll = post?.poll;
  article.querySelector(":scope > .reader-prompt")?.remove();
  if (!poll?.question || !Array.isArray(poll.options) || poll.options.length < 2 || poll.options.length > 6) {
    if (post?.reader_prompt) {
      const prompt = document.createElement("p");
      prompt.className = "reader-prompt";
      prompt.textContent = post.reader_prompt;
      article.append(prompt);
    }
    return;
  }
  const section = document.createElement("section");
  section.className = "reader-poll";
  section.setAttribute("aria-label", "Reader poll");
  const prompt = post.is_note || !post.reader_prompt ? "" :
    '<p class="reader-prompt">' + escape(post.reader_prompt) + "</p>";
  section.innerHTML = prompt + '<form method="post"><fieldset><legend>' + escape(pollHeading(poll.question)) + '</legend>' +
    poll.options.map((option, index) => '<label><input type="radio" name="choice" value="' + (index + 1) +
      '" required><span>' + escape(option) + '</span></label>').join("") +
    '</fieldset><button type="submit">Vote</button></form><p class="status" role="status"></p>';
  article.append(section);

  const form = section.querySelector("form");
  const status = section.querySelector("[role=status]");
  const submit = form.querySelector("button");
  const voteKey = voterKey + ":" + post.id;
  let revision = 0;
  const read = (id, choice) => request("/rest/v1/rpc/qmargin_b74_reader_poll", {
    method: "POST", body: { p_post: post.id, p_poll: poll, p_voter: id, p_choice: choice },
  });

  function showTally(result) {
    if (!result?.counts || !Array.isArray(result.counts) || result.counts.length !== poll.options.length || !section.isConnected) return;
    const total = result.counts.reduce((sum, count) => sum + count, 0);
    const results = document.createElement("div");
    results.className = "poll-results";
    results.innerHTML = '<h2>' + escape(pollHeading(poll.question)) + '</h2><ul>' +
      poll.options.map((option, index) => {
        const count = Math.max(0, Number(result.counts[index]) || 0);
        return '<li><div class="poll-result-heading"><span>' + escape(option) +
          (result.choice === index + 1 ? ' <small>· Your vote</small>' : '') + '</span></div>' +
          '<div class="poll-result-track" aria-hidden="true"><span class="poll-result-bar" data-share="' + (total ? count / total : 0) + '"></span></div></li>';
      }).join("") + '</ul><button class="poll-clear" type="button">Clear selection</button>';
    const clear = results.querySelector(".poll-clear");
    clear.addEventListener("click", async () => {
      clear.disabled = true;
      const clearing = ++revision;
      status.textContent = "Clearing your vote…";
      try {
        const id = voter || savedVoter();
        const result = id && await read(id, 0);
        if (!result || result.choice !== null) throw new Error("Unable to clear vote");
        if (clearing !== revision || !results.isConnected) return;
        try { localStorage.removeItem(voteKey); } catch { /* Storage is optional. */ }
        form.reset();
        results.replaceWith(form);
        status.textContent = "Selection cleared. Choose an option to vote.";
        form.querySelector('input[name="choice"]')?.focus();
      } catch { status.textContent = "Your vote could not be cleared. Try again."; }
      finally { clear.disabled = false; }
    });
    const current = section.querySelector("form, .poll-results");
    if (!current) return;
    const restoreFocus = current.contains(document.activeElement);
    current.replaceWith(results);
    requestAnimationFrame(() => results.querySelectorAll(".poll-result-bar").forEach(bar => { bar.style.setProperty("--share", bar.dataset.share); }));
    try { localStorage.setItem(voteKey, JSON.stringify({ poll, result })); } catch { /* Optional offline results. */ }
    status.textContent = "Vote recorded.";
    if (restoreFocus) {
      status.tabIndex = -1;
      status.focus();
    }
  }

  const previous = voter || savedVoter();
  try {
    const saved = localStorage.getItem(voteKey);
    if (saved && saved !== "1") {
      try {
        const cached = JSON.parse(saved);
        if (JSON.stringify(cached.poll) === JSON.stringify(poll)) showTally(cached.result);
        else localStorage.removeItem(voteKey);
      } catch { localStorage.removeItem(voteKey); }
    }
    if (previous && saved) {
      const checking = revision;
      void read(previous, null).then(result => {
        if (checking !== revision) return;
        if (result) showTally(result);
        else localStorage.removeItem(voteKey);
      }).catch(() => {});
    }
  } catch { /* The current page can still accept a vote. */ }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const selection = new FormData(form).get("choice");
    if (!selection) return;
    ++revision;
    submit.disabled = true;
    status.textContent = "Saving your vote…";
    try {
      voter ||= savedVoter() || crypto.randomUUID();
      try { localStorage.setItem(voterKey, voter); } catch { /* Keep this vote for the current page. */ }
      const result = await read(voter, Number(selection));
      if (result) {
        try { localStorage.setItem(voteKey, "1"); } catch { /* Keep this vote for the current page. */ }
        showTally(result);
      }
      else status.textContent = "This poll changed. Reload the page to vote.";
    } catch { status.textContent = "Your vote could not be saved. Try again."; }
    finally { submit.disabled = false; }
  });
}
