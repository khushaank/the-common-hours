import { escape } from "./text.js";

export const pollHeading = question => String(question || "").replace(/^Alternative\s+(?=Discussion Questions\s*$)/i, "");

// Readable before JavaScript loads. The reader replaces this with the voting form.
export function readerDiscussion(post) {
  const prompt = post.reader_prompt && !post.is_note ? '<p class="reader-prompt">' + escape(post.reader_prompt) + '</p>' : '';
  const poll = post.poll;
  if (!poll?.question || !Array.isArray(poll.options)) return prompt;
  return '<section class="reader-poll" aria-label="Reader poll">' + prompt + '<h2>' + escape(pollHeading(poll.question)) + '</h2><ul>' +
    poll.options.map(option => '<li>' + escape(option) + '</li>').join('') + '</ul><p class="status">Enable JavaScript to vote.</p></section>';
}
