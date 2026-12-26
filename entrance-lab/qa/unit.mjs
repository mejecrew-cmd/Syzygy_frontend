import assert from 'node:assert/strict';
import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {allowed,Gate,Visit,URLS} from '../engine.mjs';
import {members,scenes,art,words} from '../content.mjs';

const utf=rel=>readFileSync(new URL('../'+rel,import.meta.url),'utf8');
const html=utf('index.html');
const client=utf('entrance.mjs');
const model=utf('engine.mjs');
const data=utf('content.mjs');
const css=utf('entrance.css');
const store=()=>{const map=new Map();return {getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),dump:()=>JSON.stringify([...map])};};
const qa=(n=1,extra={})=>({status:200,ok:true,json:async()=>({user:{
  provider:'qa',_id:String(n).repeat(24),deactivated:false,displayName:'PRIVATE_FIXTURE',...extra}})});
const readOnly=(url,opt)=>{
  assert.equal(url,'/user/me');assert.equal(opt.method,'GET');
  assert.equal(opt.credentials,'same-origin');assert.equal(opt.cache,'no-store');
  assert.equal(opt.mode,'same-origin');assert.equal(opt.redirect,'error');
  assert(!opt.body);assert(opt.signal);
};

test('Code-only candidate and constrained runtime paths',()=>{
  assert.doesNotMatch(html+client+model+css+data,/https?:\/\/|javascript:|eval\s*\(|innerHTML|postMessage|sendBeacon|document\.cookie|window\.open|location\.search\s*=|method:\s*['"](?:POST|PUT|DELETE|PATCH)/i);
  assert.match(html,/default-src 'none'/);
  assert.match(html,/form-action 'none'/);
  assert.deepEqual(URLS,{entry:'/entry-lab/',unity:'/?unizMeal=review'});
  for(const key of html.matchAll(/data-(?:label|text)="([^"]+)"/g))assert(key[1] in words,key[1]);
  for(const pair of Object.values(words))assert(pair.length===2&&pair.every(x=>x?.trim()));
  for(const match of client.matchAll(/\bel\('([^']+)'\)/g))assert(html.includes('id="'+match[1]+'"'),match[1]);
  for(const w of html.matchAll(/id="([^"]+)"/g))assert.equal((html.match(new RegExp('id="'+w[1]+'"','g'))||[]).length,1);
});
test('Only loopback main-window entrance URLs',()=>{
  for(const origin of ['http://127.0.0.1:8123','https://localhost','http://[::1]']){
    const valid=new URL(origin+'/entrance-lab/');
    assert(allowed(valid,true));assert(!allowed(valid,false));
    assert(allowed(new URL('index.html',valid),true));
    for(const bad of ['?redirect=anything','#qa','../','extra','//other/entrance-lab/'])
      assert(!allowed(new URL(bad,valid),true));
  }
  assert(!allowed(new URL('file:///entrance-lab/'),true));
  assert(!allowed(new URL('http://user@localhost/entrance-lab/'),true));
});
test('Five stable IDs, bilingual descriptions and five ordered scenes',()=>{
  assert.deepEqual(members.map(m=>m[0]),['DOLBO','SEYO','KONO','KIKY','AII']);
  assert.deepEqual(members.map(m=>m[3]),['히티','세요','쿠쿠','키키','아이']);
  assert.deepEqual(scenes.map(row=>row[0]),['fridge','arrival','key','dinner','rooms']);
  for(const m of members)assert(m.length===7&&m.every(Boolean));
  for(const scene of scenes)assert(scene.length===8&&scene.every(Boolean));
  const rows=JSON.parse(utf('qa/art-list.json'));
  const required=new Set([...scenes.map(row=>row[1]),...Object.values(art).map(row=>row[0]),'entry-characters-v2.webp']);
  assert.equal(required.size,10);
  assert.deepEqual(required,new Set(rows.map(row=>row.name)));
});
test('Device default, explicit locale, member, position, motion and replay survive reload',()=>{
  const local=store(),tab=store();
  const visit=new Visit(local,tab,'de-DE',false);
  assert.equal(visit.locale,'en');
  visit.language('ko');visit.member='AII';visit.previewed=true;visit.reduce=true;visit.remember(863);
  const again=new Visit(local,tab,'en',false);
  assert.equal(again.locale,'ko');assert.equal(again.member,'AII');assert.equal(again.y,863);
  assert(again.previewed&&again.reduce);assert(!local.dump().includes('AII'));
  assert(!again.arrived('x'));again.language('bad');assert.equal(again.locale,'ko');
  assert.equal(new Visit(null,null,'ko-KR',false).locale,'ko');
});
test('Invalid storage and denied writes cannot fabricate a profile',()=>{
  const denied={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');}};
  const visit=new Visit(denied,denied,'ko',true);
  visit.language('en');visit.remember(11);assert.equal(visit.locale,'en');assert(!visit.arrived('x'));
  const bad=store();bad.setItem('uniz.entrance.preview.v1','{"member":"FAKE","reduce":2,"y":-100}');
  const next=new Visit(bad,bad,'en',false);assert.equal(next.y,0);assert.equal(next.member,'DOLBO');
});
test('One click in flight, a dismissed late answer cannot continue',async()=>{
  let release,calls=0;
  const gate=new Gate((url,opt)=>{readOnly(url,opt);calls++;return new Promise(ok=>{release=ok;});},store(),webcrypto,()=>true);
  const pending=gate.check('enter');
  assert.equal(await gate.check('enter'),null);assert.equal(calls,1);
  gate.stop();release(qa());assert.equal(await pending,null);
});
test('A new attempt remains authoritative when an old reply arrives last',async()=>{
  let release,calls=0;
  const gate=new Gate(()=>++calls===1?new Promise(ok=>{release=ok;}):Promise.resolve(qa(2)),store(),webcrypto,()=>true);
  const old=gate.check('enter');gate.stop();const current=await gate.check('enter');release(qa(1));
  assert.equal(await old,null);assert(current.key);assert.equal((await gate.check('finish',current.key)).key,current.key);
});
test('Hidden screens cannot start or finish a visit',async()=>{
  let visible=false;
  const gate=new Gate(async()=>{visible=false;return qa();},store(),webcrypto,()=>visible);
  assert.equal(await gate.check('enter'),null);visible=true;
  assert.equal(await gate.check('enter'),null);
});
for(const [name,reply,error] of [
  ['guest',{ok:false,status:401},'expired'],['forbidden',{ok:false,status:403},'expired'],
  ['offline',{ok:false,status:502},'offline'],['wrong provider',qa(1,{provider:'not-qa'}),'invalid'],
  ['inactive',qa(1,{deactivated:true}),'invalid'],['invalid flag',qa(1,{deactivated:'false'}),'invalid'],
  ['missing id',qa(1,{_id:null}),'invalid'],['bad id',qa(1,{_id:'not-an-account'}),'invalid']
]){
  test('Profile rejected '+name,async()=>{
    const gate=new Gate(async(url,opt)=>{readOnly(url,opt);return reply;},store(),webcrypto,()=>true);
    assert.deepEqual(await gate.check('enter'),{error});
  });
}
test('Recheck account at completion. A, B, A never mix their arrival flags',async()=>{
  const tab=store(),local=store(),visit=new Visit(local,tab,'ko',false);
  let profile=1;
  const request=async(url,opt)=>{readOnly(url,opt);return qa(profile);};
  const gate=new Gate(request,tab,webcrypto,()=>true);
  const a=await gate.check('enter');assert(!visit.arrived(a.key));
  profile=2;assert.deepEqual(await gate.check('finish',a.key),{error:'switch'});
  const b=await gate.check('enter');assert.notEqual(a.key,b.key);assert(!visit.arrived(b.key));
  profile=1;const done=await gate.check('finish',a.key);visit.finish(done.key);
  const restored=new Visit(local,tab,'en',false);
  const same=await new Gate(request,tab,webcrypto,()=>true).check('enter');
  assert(restored.arrived(same.key));assert(!restored.arrived(b.key));
  assert.doesNotMatch(tab.dump()+local.dump(),/PRIVATE_FIXTURE|1{24}|2{24}/);
});
test('No storage still supports the current visit',async()=>{
  const gate=new Gate(async()=>qa(),null,webcrypto,()=>true);
  const first=await gate.check('enter');
  assert.equal((await gate.check('finish',first.key)).key,first.key);
});
test('Missing WebGL and SPA fallback to HTML never navigate',async()=>{
  for(const status of [404,200]){
    let count=0;
    const gate=new Gate(async(url,opt)=>{
      count++;assert.equal(opt.method,'HEAD');
      return {ok:status===200,status,headers:new Headers({'content-type':'text/html'})};
    },store(),webcrypto,()=>true);
    assert.deepEqual(await gate.check('launch','x'),{error:'missingBuild'});assert.equal(count,1);
  }
});
test('Four local HEAD checks and final profile read before B03',async()=>{
  let profile=1;
  const requests=[];
  const gate=new Gate(async(url,opt)=>{
    if(url==='/user/me'){readOnly(url,opt);return qa(profile);}
    assert.equal(opt.method,'HEAD');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
    assert.match(url,/^\/Build\/Syzygy_frontend\.(loader\.js|framework\.js|wasm|data)$/);
    requests.push(url);
    return {ok:true,status:200,headers:new Headers({'content-type':url.endsWith('.js')?'text/javascript':'application/octet-stream'})};
  },store(),webcrypto,()=>true);
  const first=await gate.check('enter');
  assert.equal((await gate.check('launch',first.key)).key,first.key);assert.equal(new Set(requests).size,4);
  profile=2;assert.equal((await gate.check('launch',first.key)).error,'switch');
});

test('Only one language chooser is present and both locales have a star',()=>{
  assert.equal((html.match(/id="lang"/g)||[]).length,1);
  assert.doesNotMatch(html,/data-locale|class="start"/);
  assert.equal((html.match(/<option value="(?:ko|en)">★/g)||[]).length,2);
});
test('Artwork waits for decoding, keeps a caption on failure, and validates the selected row',()=>{
  assert.match(client,/await image.decode\(\)/);
  assert.match(client,/image\.naturalWidth/);
  assert.match(client,/loads\.get\(target\)!==pending/);
  assert.match(client,/target\.dataset\.image='fallback'/);
  assert.match(client,/member\(\);revealMember\(\);remember\(\)/);
});
test('Portable QA outputs and art never live inside the frontend repository',async()=>{
  const qa=(await import('./prepare-art.cjs')).default;
  assert.throws(()=>qa.external(qa.root));
  assert.throws(()=>qa.external(qa.root+'/qa/output'));
  assert.equal(qa.verifiedArt().size,0);
  assert.equal(qa.options(['--qa','--art','art']).art,'art');
  assert.equal(qa.rows.length,10);
});
