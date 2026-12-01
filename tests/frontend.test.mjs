import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
function boot(config, api){
  const elements=new Map(), stored=new Map();
  const element=()=>({textContent:'',hidden:false,disabled:false,children:[],classList:{toggle(){}},append(x){this.children.push(x);},replaceChildren(...x){this.children=x;}});
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  let callbacks, resets=0;
  const context={window:{CAPTCHA_CONFIG:config},document:{getElementById:get,createElement:element,head:{append(){}}},localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},performance:{now:()=>10},requestAnimationFrame(){},matchMedia:()=>({matches:false}),AbortSignal,Date,fetch:api,hcaptcha:{render:(id,options)=>{callbacks=options;return 0;},reset:()=>{resets++;}}};
  vm.runInNewContext(source,context);
  return {get,stored,ready:()=>context.window.onHCaptchaReady(),solve:token=>callbacks.callback(token),resets:()=>resets};
}
const config={sitekey:'real-public-key',apiBase:'https://api.example'};
test('unconfigured frontend disables play and does not contact API',()=>{let called=false;const ui=boot({sitekey:'REPLACE'},()=>{called=true;});assert.equal(ui.get('action').disabled,true);assert.equal(called,false);});
test('frontend scores only server success and recovers lost responses without resubmitting tokens',async()=>{
  let round=0, fail=true, calls=[];
  const ui=boot(config,async(url,options)=>{const path=new URL(url).pathname, body=JSON.parse(options.body);calls.push({path,body});if(path==='/verify'){round++;if(fail){fail=false;throw new Error('connection lost');}}return Response.json({id:'session',round,elapsedMs:round*2000,complete:round===10,splits:[]});});
  ui.ready();await ui.get('action').onclick();await ui.solve('first');assert.equal(ui.get('round').textContent,'00 / 10');
  await ui.get('action').onclick();assert.equal(ui.get('round').textContent,'01 / 10');assert.equal(calls.filter(x=>x.path==='/verify').length,1);
  for(let i=2;i<=10;i++){await ui.get('action').onclick();await ui.solve('fresh-'+i);}
  assert.equal(ui.get('round').textContent,'10 / 10');assert.equal(ui.get('phase').textContent,'RUN COMPLETE');assert.equal(ui.stored.get('captcha-sprint.records.v1.best'),'20000');assert.equal(ui.resets(),9);
});
