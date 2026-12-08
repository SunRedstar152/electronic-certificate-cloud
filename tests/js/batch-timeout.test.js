const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
function setup(responses) {
 const calls=[]; const delays=[]; const requests=[];
 const window={localStorage:{getItem:()=>null},setTimeout:(fn,ms)=>{delays.push(ms);return setImmediate(fn);},fetch:async(url,options)=>{
  requests.push({url,options}); calls.push(url); const value=responses.shift(); if(value instanceof Error) throw value;
  return {ok:true,status:200,json:async()=>value};
 }};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../static/js/api-client.js'),'utf8'),{window,Headers,FormData,URLSearchParams,Blob});
 return {api:window.api,calls,delays,requests};
}
test('chunks generation and coalesces duplicate clicks',async()=>{
 const {api,calls}=setup([{status:'processing',success_count:5},{status:'completed',success_count:7},{status:'completed',rows:[]}]);
 const first=api.request('/batches/4/process',{method:'POST'});
 const second=api.request('/batches/4/process',{method:'POST'});
 assert.equal(first,second); assert.equal((await first).status,'completed');
 assert.deepEqual(calls,['/batches/4/process?chunk_size=5&compact=true','/batches/4/process?chunk_size=5&compact=true','/batches/4']);
});
test('lost response reads saved batch before sending another chunk',async()=>{
 const {api,calls}=setup([new TypeError('offline'),{status:'completed',rows:[]}]);
 assert.equal((await api.request('/batches/4/process',{method:'POST'})).status,'completed');
 assert.deepEqual(calls,['/batches/4/process?chunk_size=5&compact=true','/batches/4']);
});
test('upload failures are not blindly resubmitted',async()=>{
 const {api,calls}=setup([new TypeError('offline')]);
 await assert.rejects(api.request('/batches/preview',{method:'POST',body:new FormData()}));
 assert.equal(calls.length,1);
});
test('500 certificates use 100 chunks without artificial progress delays',async()=>{
 const responses=Array.from({length:100},(_,i)=>({status:i===99?'completed':'processing',success_count:(i+1)*5,failure_count:0}));
 responses.push({status:'completed',success_count:500,rows:[]});
 const {api,calls,delays}=setup(responses);
 assert.equal((await api.request('/batches/4/process',{method:'POST'})).success_count,500);
 assert.equal(calls.length,101); assert.equal(delays.length,0);
});
test('unchanged progress backs off rather than hammering a leased row',async()=>{
 const {api,delays}=setup([{status:'processing',success_count:0},{status:'completed',rows:[]}]);
 await api.request('/batches/4/process',{method:'POST'});
 assert.deepEqual(delays,[2000]);
});
test('all chunks preserve the same signature payload',async()=>{
 const {api,requests}=setup([{status:'processing',success_count:5},{status:'completed'},{status:'completed',rows:[]}]);
 const body={signatures:{signature:{signer_name:'ผู้ลงนาม',signer_position:'ผู้อำนวยการ',png_data_url:'data:image/png;base64,TEST'}}};
 await api.request('/batches/4/process',{method:'POST',body});
 const posts=requests.filter(r=>r.options.method==='POST');
 assert.equal(posts.length,2);
 for(const r of posts) assert.deepEqual(JSON.parse(r.options.body),body);
});