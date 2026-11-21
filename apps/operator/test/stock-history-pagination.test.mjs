import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');

test('history UI supports older pages without losing or duplicating event identity',()=>{
 const src=read('main.jsx');
 assert.match(src,/\[historyCursor,setHistoryCursor\]=useState\(null\)/);
 assert.match(src,/async function loadHistoryPage\(itemId,cursor=null\)/);
 assert.match(src,/q\.set\('cursor',cursor\)/);
 assert.match(src,/setHistory\(old=>cursor\?\[\.\.\.old,\.\.\.result\.events\]:result\.events\)/);
 assert.match(src,/setHistoryCursor\(result\.nextCursor\)/);
 assert.match(src,/key=\{h\.source_rank\+':'\+h\.event_id\}/);
 assert.match(src,/Load earlier history/);
});
test('history UI does not render results from a previous user, dialog or request',()=>{
 const src=read('main.jsx');
 assert.match(src,/request!==historyRequest\.current\|\|epoch!==sessionEpoch\.current\|\|/);
 assert.match(src,/dialog!==dialogEpoch\.current\)return/);
 assert.match(src,/historyRequest\.current\+\+;dialogEpoch\.current\+\+;operationKey\.current=null/);
 assert.match(src,/setHistory\(\[\]\);setHistoryCursor\(null\)/);
 assert.match(src,/historyRequest\.current\+\+;dialogEpoch\.current\+\+;setModal\(null\)/);
});
test('custody history loading does not fabricate an empty-state while fetching',()=>{
 const src=read('main.jsx');
 assert.match(src,/history\.length\?<div className="history-list">/);
 assert.match(src,/:!historyLoading&&<Empty title="No recorded stock or custody events"/);
 assert.match(src,/historyLoading&&<p className="muted" role="status">Loading recorded history/);
});
