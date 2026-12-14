// Logic test of patternscan/worker.js with a fake KV and container. Run: sed the import (see CLAUDE.md OPS Dec 13 2026) into /tmp/wt/worker.mjs, then node this file there.
import W, { Scanner } from './worker.mjs';
let fails=0; const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m); if(!c)fails++;};
function mkKV(){const m=new Map();return {m,
  async get(k,t){const v=m.get(k);if(v==null)return null;return t==='json'?JSON.parse(v):t==='arrayBuffer'?v:v;},
  async put(k,v){m.set(k,typeof v==='string'?v:v);}, async delete(k){m.delete(k);} };}
// fake container: jobs map
function mkCont(){const jobs={};return {jobs, alive:true,
  async fetch(req){ if(!this.alive) throw new Error('down'); const u=new URL(req.url||req);
    if(u.pathname==='/run'){const b=JSON.parse(await req.text());jobs[b.sym]={state:'running',phase:'scanning',day:b.day,t:Date.now()};return new Response('{}',{status:202});}
    if(u.pathname==='/status'){const j=jobs[u.searchParams.get('sym')];return Response.json(j||{state:'idle'});}
    if(u.pathname==='/jobs'){return Response.json(Object.entries(jobs).map(([sym,j])=>({sym,state:j.state,day:j.day})));}
    if(u.pathname==='/ack'){const s=u.searchParams.get('sym');if(jobs[s]&&jobs[s].state!=='running')delete jobs[s];return Response.json({ok:true});}
  }};}
const img=btoa('RIFFxxxxWEBP');
const done=(day)=>({state:'done',seconds:40,day,result:{run:{x:1},md:'#'},images:{trendlines:{b64:img,w:10,h:10}}});
const realFetch=globalThis.fetch;
globalThis.fetch=async(u,o)=>{ if(String(u).includes('get_app_client_keys'))return Response.json([{key:'alpaca_key',value:'AK'},{key:'alpaca_secret',value:'S'}]); return realFetch(u,o);};
let NOW=Date.parse('2026-12-14T03:00:00Z'); // 22:00 ET Dec 13
Date.now=()=>NOW;
const env=(kv,c)=>({KV:kv,DAILY_LIMIT:'50',SB_URL:'https://x',SB_ANON_KEY:'k',SCANNER:{getByName:()=>c}});
const ORIGIN='https://alpha-quant-analytics.alcharles1980.workers.dev';
const post=(e,sym,again)=>W.fetch(new Request('https://w/api/scan',{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({sym,again})}),e).then(r=>r.json());
const get=(e,sym)=>W.fetch(new Request('https://w/api/scan?sym='+sym),e).then(r=>r.json());
function scannerDO(e,c){const s=new Scanner(); s.env=e; s.containerFetch=(u,o)=>c.fetch(new Request(u,o)); return s;}

// 1 normal
{const kv=mkKV(),c=mkCont(),e=env(kv,c);
 let r=await post(e,'NVDA'); ok(r.state==='running','1 post starts');
 ok(c.jobs.NVDA.day==='2026-12-13','1 day passed to container');
 r=await get(e,'NVDA'); ok(r.state==='running','1 running');
 c.jobs.NVDA=done('2026-12-13'); r=await get(e,'NVDA'); ok(r.state==='done'&&r.day==='2026-12-13','1 done collected');
 ok(!c.jobs.NVDA,'1 container job acked'); ok(!kv.m.has('job:2026-12-13:NVDA'),'1 job key gone');
 r=await get(e,'NVDA'); ok(r.state==='done','1 kept result'); }
// 2 phone away: finished, container goes to sleep -> stored before stop
{const kv=mkKV(),c=mkCont(),e=env(kv,c); await post(e,'AMZN'); c.jobs.AMZN=done('2026-12-13');
 const d=scannerDO(e,c); await d.onActivityExpired(); ok(d.stopped,'2 stopped after collecting'); ok(kv.m.has('r:2026-12-13:AMZN'),'2 result stored by sleep hook');
 c.alive=false; NOW+=600e3; const r=await get(e,'AMZN'); ok(r.state==='done','2 user back: result shown, no wake'); }
// 3 still running at expiry -> stays awake
{const kv=mkKV(),c=mkCont(),e=env(kv,c); await post(e,'TSLA'); const d=scannerDO(e,c); await d.onActivityExpired();
 ok(!d.stopped&&d.renewed===1,'3 running scan keeps it awake'); }
// 4 error while away
{const kv=mkKV(),c=mkCont(),e=env(kv,c); await post(e,'ZZZZ'); c.jobs.ZZZZ={state:'error',error:'no daily bars for ZZZZ',day:'2026-12-13'};
 const d=scannerDO(e,c); await d.onActivityExpired(); ok(d.stopped,'4 stopped'); c.jobs={};
 let r=await get(e,'ZZZZ'); ok(r.state==='error'&&/no daily bars/.test(r.error),'4 error reported later'); r=await get(e,'ZZZZ'); ok(r.state==='none','4 then cleared'); }
// 5 crosses 4 am ET
{NOW=Date.parse('2026-12-14T08:58:00Z'); // 03:58 ET -> day 12-13
 const kv=mkKV(),c=mkCont(),e=env(kv,c); await post(e,'MU'); NOW=Date.parse('2026-12-14T09:01:00Z'); // 04:01 ET
 let r=await get(e,'MU'); ok(r.state==='running','5 job found across 4 am'); c.jobs.MU=done('2026-12-13');
 r=await get(e,'MU'); ok(r.state==='done'&&r.day==='2026-12-14','5 stored under new day'); ok(!kv.m.has('job:2026-12-13:MU'),'5 old job key gone'); }
// 6 rescan lost by restart: must not silently show the old result
{NOW=Date.parse('2026-12-14T03:00:00Z'); const kv=mkKV(),c=mkCont(),e=env(kv,c); await post(e,'AAPL'); c.jobs.AAPL=done('2026-12-13'); await get(e,'AAPL');
 NOW+=60e3; let r=await post(e,'AAPL',true); ok(r.state==='running','6 rescan started'); delete c.jobs.AAPL; NOW+=30e3;
 r=await get(e,'AAPL'); console.log(JSON.stringify(r).slice(0,200));ok(r.state==='error'&&/interrupted/.test(r.error),'6 lost rescan reported, old result not passed off'); }
// 7 sleep hook when container lists nothing -> stop
{const kv=mkKV(),c=mkCont(),e=env(kv,c); const d=scannerDO(e,c); await d.onActivityExpired(); ok(d.stopped,'7 idle container stops'); }
console.log(fails?fails+' FAILED':'all pass');
