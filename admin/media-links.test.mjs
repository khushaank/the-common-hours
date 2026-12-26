import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const source = (await readFile(new URL('./media-links.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '').replaceAll('export ', '');
const { extractLinks, loadLinks, youtubeThumbnail } = runInNewContext(source + '\n({ extractLinks, loadLinks, youtubeThumbnail })', { URL, allRows: (api, path) => api(path), missingFeature: error => error.code === 'missing' });

test('collects existing and newly saved links from posts, drafts and references', async () => {
  const posts = [{ body: '[video](https://youtu.be/abcdefghijk) and https://example.com/a?one=1&two=2. <a href="https://linkedin.com/in/test">Profile</a> ![photo](https://example.com/picture.jpg)' }];
  const drafts = [{ fields: { body: 'www.example.org/path and https://youtu.be/abcdefghijk' } }];
  const references = [{ url: 'https://drive.google.com/file/d/123/view' }];
  const api = async path => path.startsWith('posts?') ? posts : path.startsWith('working_drafts?') ? drafts : references;
  let links = await loadLinks(api);
  assert.deepEqual(Array.from(links, link => link.url).sort(), ['https://drive.google.com/file/d/123/view', 'https://example.com/a?one=1&two=2', 'https://linkedin.com/in/test', 'https://www.example.org/path', 'https://youtu.be/abcdefghijk'].sort());
  posts.push({ body: 'https://new.example/test' });
  links = await loadLinks(api);
  assert.ok(links.some(link => link.url === 'https://new.example/test'));
  assert.equal(extractLinks('<img src="https://example.com/image.png">').length, 0);
});

test('recognizes YouTube video URLs for thumbnails', () => {
  for (const url of ['https://youtu.be/abcdefghijk', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) {
    assert.equal(youtubeThumbnail(url), 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
  }
  assert.equal(youtubeThumbnail('https://youtube.com/@channel'), '');
  assert.equal(youtubeThumbnail('https://youtube.com.evil.test/watch?v=abcdefghijk'), '');
});
