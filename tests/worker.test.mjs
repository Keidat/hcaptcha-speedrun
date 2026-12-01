import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{Arena} from '../worker/index.js';

const origin='https://player.example';
function setup(){
  const rows=new Map();let alarm=null, queue=Promise.resolve();
  const storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),getAlarm:async()=>alarm,setAlarm:async x=>{alarm=x;},list:async()=>new Map(rows),delete:async keys=>{for(const k of keys)rows.delete(k);}};
  const env={ALLOWED_ORIGINS:origin,ALLOWED_HOSTNAMES:'player.example',HCAPTCHA_SECRET:'secret-for-unit-test',HCAPTCHA_SITEKEY:'sitekey-for-unit-test'};
  const ctx={storage,blockConcurrencyWhile:fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;}};
  const arena=new Arena(ctx,env);env.ARENA={idFromName:()=>1,get:()=>arena};
  const call=async(path,body={},headers={})=>{const response=await worker.fetch(new Request('https://api.example'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...headers},body:JSON.stringify(body)}),env);return {status:response.status,data:await response.json(),headers:response.headers};};
  return {rows,arena,call,env};
}
test('server accepts exactly ten verified rounds and freezes final time',async()=>{
  const {call,rows}=setup();const original=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.hcaptcha.com/siteverify');assert.equal(options.body.get('sitekey'),'sitekey-for-unit-test');assert.equal(options.body.get('secret'),'secret-for-unit-test');return Response.json({success:true,hostname:'player.example'});};
  try{const {data:start}=await call('/start');for(let round=1;round<=10;round++){const g=rows.get('game:'+start.id);g.lastAttempt=0;const result=await call('/verify',{id:start.id,round,token:'unique-'+round});assert.equal(result.status,200);assert.equal(result.data.round,round);assert.equal(result.data.complete,round===10);}const end=await call('/status',{id:start.id});const extra=await call('/verify',{id:start.id,round:11,token:'extra'});assert.equal(extra.data.round,10);assert.equal(extra.data.elapsedMs,end.data.elapsedMs);}finally{globalThis.fetch=original;}
});
test('failed verdict, wrong hostname, and upstream failure never advance',async()=>{
  const {call,rows}=setup();const {data:g}=await call('/start');const original=globalThis.fetch;
  try{for(const [i,verdict] of [{success:false},{success:true,hostname:'attacker.example'},null].entries()){rows.get('game:'+g.id).lastAttempt=0;globalThis.fetch=async()=>{if(!verdict)throw new Error('offline');return Response.json(verdict);};const result=await call('/verify',{id:g.id,round:1,token:'rejected-'+i});assert.ok(result.status>=400);assert.equal(rows.get('game:'+g.id).round,0);}}finally{globalThis.fetch=original;}
});
test('concurrent duplicate submissions only advance once; replay across sessions rejected',async()=>{
  const {call,rows}=setup();const {data:g}=await call('/start');const original=globalThis.fetch;let count=0;
  globalThis.fetch=async()=>{count++;return Response.json({success:true,hostname:'player.example'});};
  try{const results=await Promise.all([call('/verify',{id:g.id,round:1,token:'same'}),call('/verify',{id:g.id,round:1,token:'same'})]);assert.deepEqual(results.map(x=>x.status),[200,409]);assert.equal(count,1);const {data:other}=await call('/start',{}, {'CF-Connecting-IP':'192.0.2.2'});const replay=await call('/verify',{id:other.id,round:1,token:'same'});assert.equal(replay.data.error,'token_reused');assert.equal(rows.get('game:'+other.id).round,0);}finally{globalThis.fetch=original;}
});
test('expired session, CORS, malformed body, rate limits and test-key guard fail closed',async()=>{
  const {call,rows,env}=setup();assert.equal((await call('/start',{}, {Origin:'https://evil.example'})).status,403);
  const started=await call('/start');assert.equal(started.headers.get('Access-Control-Allow-Origin'),origin);assert.equal((await call('/start')).status,429);
  assert.equal((await call('/verify',{id:started.data.id,round:5,token:'x'})).data.error,'round_conflict');
  rows.get('game:'+started.data.id).expires=0;assert.equal((await call('/status',{id:started.data.id})).status,410);
  assert.equal((await call('/verify',{token:'x'.repeat(21000)})).status,413);
  env.HCAPTCHA_SITEKEY='10000000-ffff-ffff-ffff-000000000001';assert.equal((await call('/start')).status,503);
});
test('preflight and durable cleanup',async()=>{const {env,rows,arena}=setup();const response=await worker.fetch(new Request('https://api.example/verify',{method:'OPTIONS',headers:{Origin:origin}}),env);assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Headers'),'Content-Type');rows.set('old',{expires:0});rows.set('new',{expires:Date.now()+100000});await arena.alarm();assert.equal(rows.has('old'),false);assert.equal(rows.has('new'),true);});
