import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { mediaReferences, renderMarkup, renderNoteBlocks } from "../shared/rich.js";
import { markdownMarker } from "../shared/text.js";
import { readerDiscussion } from "../shared/reader-discussion.js";

// Only these pure helpers are evaluated here; browser editing is verified separately.
const source = await readFile(new URL('./editor-extras.js',import.meta.url),'utf8');
const { literalMatches, pastedTitle } = runInNewContext(source.slice(source.indexOf('export function literalMatches'),source.indexOf('export function setupEditorExtras')).replaceAll('export ','')+'\n({literalMatches,pastedTitle})');
const id='11111111-1111-4111-a111-111111111111';
test('find treats metacharacters literally and preserves multiline and case behavior',()=>{
  assert.equal(literalMatches('A.* a.*','.*').length,2);
  assert.equal(literalMatches('One\nTwo One\nTwo','One\nTwo').length,2);
  assert.equal(literalMatches('One one','One',true).length,1);
  assert.equal(literalMatches('One one','One').length,2);
  assert.equal(literalMatches('abc','').length,0);
});
test('first multiline paste extracts a bounded title and retains the body',()=>{
  const parsed=pastedTitle('# An entry\r\n\r\nFirst paragraph.\r\nSecond paragraph.');
  assert.equal(parsed.title,'An entry'); assert.equal(parsed.body,'First paragraph.\nSecond paragraph.');
  assert.equal(pastedTitle('One line'),null);
  assert.equal(pastedTitle('x'.repeat(181)+'\nBody'),null);
  assert.equal(pastedTitle('https://example.com\nBody'),null);
});
test('desk media stays compact and audio references remain authorized standard attachments',()=>{
  const audio='::audio [voice.mp3](attachment:'+id+')';
  const body='![River](media:'+id+' "River photo")\n\n::video https://youtu.be/dQw4w9WgXcQ\n\n'+audio;
  const html=renderMarkup(body,{editable:true});
  assert.equal((html.match(/data-media-preview/g)||[]).length,3);
  assert.doesNotMatch(html,/<img|<iframe|<audio|video-poster/);
  assert.match(html,/River photo/);
  assert.match(renderMarkup(audio),/<audio controls preload="none"/);
  assert.deepEqual(mediaReferences(markdownMarker+audio),[{id,kind:'file',title:'voice.mp3'}]);
  assert.doesNotMatch(renderMarkup('::audio [Bad](javascript:alert(1))'),/<audio|href="javascript:/);
  assert.doesNotMatch(renderMarkup('::audio [Bad](data:text/html,test)'),/<audio/);
});
test('notes render book quotes and fenced code while escaping raw HTML',()=>{
  const html=renderNoteBlocks('> A quotation\n> — *A Book*\n\n```html\n<script>alert(1)</script>\n```');
  assert.match(html,/<blockquote>/);assert.match(html,/<em>A Book<\/em>/);
  assert.match(html,/<pre><code class="language-html">/);assert.doesNotMatch(html,/<script>/);
});
test('reader prompts and poll questions exist in the initial readable entry HTML',()=>{
  const html=readerDiscussion({reader_prompt:'What do you think?',poll:{question:'Choose <one>',options:['A','B']}});
  assert.match(html,/What do you think/);assert.match(html,/Choose &lt;one&gt;/);assert.match(html,/<li>A<\/li>/);
  assert.match(readerDiscussion({reader_prompt:'Reply here'}),/Reply here/);
});
