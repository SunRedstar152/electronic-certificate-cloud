const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function setup(request = async()=>({status:"completed",success_count:500,total_count:500})){
 const elements={};
 class Element {
  constructor(){this.children=[];this.style={};this.classList={toggle(){}};this.textContent='';}
  appendChild(x){this.children.push(x);return x;}
  replaceChildren(){this.children=[];}
  addEventListener(k,v){this[k]=v;}
  setAttribute(){}
 }
 const document={getElementById:()=>({}),querySelector:k=>elements[k]??=new Element(),createElement:()=>new Element()};
 const calls=[]; const window={api:{request:async (...args)=>{calls.push(args);return request(...args);}}};
 const code=fs.readFileSync(path.join(__dirname,'../../static/js/dashboard.js'),'utf8').replace('    bootstrap();','    requestConfirmation=async()=>({confirmed:true}); fetchTemplates=async()=>{}; requestTransientSignature=async()=>null; loadBatches=async()=>{}; toast=()=>{}; window.testing={state,renderBatches,renderBulkResult,processBatchFromHistory};');
 vm.runInNewContext(code,{document,window,location:new URL('https://example.test/dashboard'),URLSearchParams,Intl});
 return {...window.testing,elements,calls};
}
test('499 of 500 is unfinished and offers resume',()=>{
 const app=setup();app.renderBulkResult({status:'processing',total_count:500,success_count:499,failure_count:0});
 assert.equal(app.elements['#bulk-processing-title'].textContent,'ยังประมวลผลไม่ครบ');
 assert.equal(app.elements['#bulk-retry-button'].hidden,false);
 assert.equal(app.elements['#bulk-retry-button'].textContent,'ทำต่อให้ครบ');
 assert.equal(app.elements['#bulk-progress'].style.width,'99%');
});
test('completed batch hides resume',()=>{
 const app=setup();app.renderBulkResult({status:'completed',total_count:500,success_count:500,failure_count:0});
 assert.equal(app.elements['#bulk-processing-title'].textContent,'ประมวลผลสำเร็จ');
 assert.equal(app.elements['#bulk-retry-button'].hidden,true);
});
test('processing history exposes resume on existing batch',()=>{
 const app=setup();app.state.templates=[{id:1,status:'active'}];
 app.state.batches=[{id:5,template_id:1,status:'processing',total_count:500,success_count:499,failure_count:0,issue_date:'2026-12-08',source_type:'xlsx'}];
 app.renderBatches();
 const texts=n=>[n.textContent,...n.children.flatMap(texts)];
 assert.ok(texts(app.elements['#batch-list']).includes('ทำต่อให้ครบ'));
});
test('resume sends existing batch process endpoint and blocks repeated clicks',async()=>{
 let finish;const app=setup(()=>new Promise(resolve=>{finish=resolve;}));
 app.state.templates=[{id:1,status:'active'}];
 const batch={id:5,template_id:1,status:'processing'}; const button={disabled:false};
 const first=app.processBatchFromHistory(batch,button);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(button.disabled,true);
 await app.processBatchFromHistory(batch,button);
 assert.equal(app.calls.length,1);
 assert.equal(app.calls[0][0],'/batches/5/process');
 assert.equal(app.calls[0][1].method,'POST');
 finish({status:'completed',success_count:500,total_count:500});await first;
 assert.equal(button.disabled,false);
});