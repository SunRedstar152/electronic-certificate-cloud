const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
function setup(responses) {
 const calls=[];
 const window={localStorage:{getItem:()=>null},setTimeout:fn=>setImmediate(fn),fetch:async(url)=>{
  calls.push(url); const value=responses.shift(); if(value instanceof Error) throw value;
  return {ok:true,status:200,json:async()=>value};
 }};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../static/js/api-client.js'),'utf8'),{window,Headers,FormData,URLSearchParams,Blob});
 return {api:window.api,calls};
}
test('chunks generation and coalesces duplicate clicks',async()=>{
 const {api,calls}=setup([{status:'processing'},{status:'completed'}]);
 const first=api.request('/batches/4/process',{method:'POST'});
 const second=api.request('/batches/4/process',{method:'POST'});
 assert.equal(first,second); assert.equal((await first).status,'completed');
 assert.deepEqual(calls,['/batches/4/process?chunk_size=5','/batches/4/process?chunk_size=5']);
});
test('lost response reads saved batch before sending another chunk',async()=>{
 const {api,calls}=setup([new TypeError('offline'),{status:'completed'}]);
 assert.equal((await api.request('/batches/4/process',{method:'POST'})).status,'completed');
 assert.deepEqual(calls,['/batches/4/process?chunk_size=5','/batches/4']);
});
test('upload failures are not blindly resubmitted',async()=>{
 const {api,calls}=setup([new TypeError('offline')]);
 await assert.rejects(api.request('/batches/preview',{method:'POST',body:new FormData()}));
 assert.equal(calls.length,1);
});