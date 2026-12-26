import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { mediaId, markdownMarker } from '../shared/text.js';
import { mediaReferences } from '../shared/rich.js';
const source=(await readFile(new URL('./media-catalog.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('export ','');
const {loadCatalog, groupedCatalog, addedDate}=runInNewContext(source+'\n({loadCatalog, groupedCatalog, addedDate})',{allRows:(api,path)=>api(path),mediaId,markdownMarker,mediaReferences,missingColumn:e=>e.code==='42703',missingFeature:()=>false});
test('media sorts newest first across types and modern uploads do not load entry bodies',async()=>{
 const old='11111111-1111-4111-a111-111111111111', newer='22222222-2222-4222-a222-222222222222', file='33333333-3333-4333-a333-333333333333';
 const seen=[];
 const api=async path=>{
  seen.push(path);
  if(path.startsWith('media?'))return [{id:old,alt:'A',created_at:'2026-01-01'},{id:newer,alt:'Z',created_at:'2026-12-01'}];
  if(path.startsWith('asset_details?'))return [{kind:'file',asset_id:file,original_name:'voice.mp3',title:'Audio'}];
  return [];
 };
 const catalog=await loadCatalog(api,async()=>[{name:file,created_at:'2026-12-15'}]);
 assert.deepEqual(Array.from(catalog,item=>item.id),[file,newer,old]);
 assert.equal(catalog[0].type,'audio');
 assert.ok(!seen.some(path=>path.startsWith('posts?')||path.startsWith('working_drafts?')));
});

test('carousel photos appear only inside their groups while standalone images remain available', () => {
 const entries = [
  {kind:'image', id:'standalone'},
  {kind:'carousel', id:'album', created_at:'2026-01-15T12:00:00Z', photos:[{id:'member'}]},
  {kind:'image', id:'member'},
  {kind:'carousel', id:'second', photos:[{id:'member'}]},
 ];
 assert.deepEqual(Array.from(groupedCatalog(entries), item => item.id), ['standalone','album','second']);
 assert.ok(addedDate(entries[1].created_at).includes('2026'));
 assert.equal(addedDate(undefined), '');
});
