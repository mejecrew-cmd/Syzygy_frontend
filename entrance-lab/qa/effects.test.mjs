import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {OpeningEffects} from '../engine.mjs';
const trusted={isTrusted:true};
const fixture=()=>{
  const prefs=new Map();
  const local={getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)};
  const trace={loads:[],starts:[],stops:0,closes:0};
  const clock={now:0};
  class MockAudio{
    state='running';
    async decodeAudioData(data){return data;}
    createBufferSource(){
      return {connect(){},disconnect(){trace.closes++;},start(){trace.starts.push(this.buffer);},stop(){trace.stops++;}};
    }
  }
  const env={AudioContext:MockAudio,document:{hidden:false},performance:{now:()=>clock.now},
    fetch:async(url,opt)=>{
      trace.loads.push({url,opt});
      return {ok:true,arrayBuffer:async()=>url.pathname.split('/').at(-1)};
    }};
  return {s:new OpeningEffects(local,env),env,local,prefs,trace,clock};
};
test('Both original PCM samples match the provided input bytes',()=>{
  for(const [name,sha] of [
    ['FridgeKnock','5d6eb49bfab80933ef069d020c72b9be42b8d6c7c4e4b2c79f3f705417d17d4a'],
    ['SnowGust','45ce514e6946265f01596802662b1d380db9e174fb5b28d945c252ce6d7c2dcd']
  ]){
    const data=readFileSync(new URL('../sfx/'+name+'.wav',import.meta.url));
    assert.equal(data.toString('ascii',0,4),'RIFF');
    assert.equal(data.toString('ascii',8,12),'WAVE');
    assert.equal(createHash('sha256').update(data).digest('hex'),sha);
  }
});
test('Muted by default, stored opt-in never plays on construction, synthetic gesture or idle',async()=>{
  const {s,env,local,prefs,trace}=fixture();
  assert.equal(s.enabled,false);assert.equal(s.arm(trusted),null);assert.equal(prefs.size,0);
  s.setEnabled(true);
  const restored=new OpeningEffects(local,env);
  assert(restored.enabled);assert.equal(restored.arm({isTrusted:false}),null);
  await restored.play('fridge',null);
  assert.equal(prefs.size,1);assert.equal(trace.loads.length,0);assert.equal(restored.context,undefined);
  restored.setEnabled(false);assert.equal(new OpeningEffects(local,env).enabled,false);
});
test('Five scenes, two local files, one request per file and no account data',async()=>{
  const {s,trace}=fixture();s.setEnabled(true);
  for(const scene of ['fridge','arrival','key','dinner','rooms','unknown','arrival']){
    s.stop();const token=s.arm(trusted);
    await s.play(scene,token);await s.play(scene,token);
  }
  assert.deepEqual(trace.starts,['FridgeKnock.wav','SnowGust.wav','SnowGust.wav']);
  assert.equal(trace.loads.length,2);
  for(const {url,opt} of trace.loads){
    assert.match(url.pathname,/\/entrance-lab\/sfx\/(FridgeKnock|SnowGust)\.wav$/);
    assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');assert.equal(opt.mode,'same-origin');
    assert(!url.search&&!url.hash&&!opt.body);
  }
  s.setEnabled(false);s.stop();
  assert.equal(trace.stops,3);assert.equal(trace.closes,3);
});
test('A cut change aborts a slow request and its late answer cannot play over the next scene',async()=>{
  const {s,env,trace}=fixture();s.setEnabled(true);
  const original=env.fetch;
  let release,signal;
  env.fetch=(u,opt)=>{signal=opt.signal;return new Promise(ok=>{release=ok;});};
  const pending=s.play('fridge',s.arm(trusted));
  s.stop();assert(signal.aborted);
  env.fetch=original;await s.play('arrival',s.arm(trusted));
  release({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});await pending;
  assert.deepEqual(trace.starts,['SnowGust.wav']);assert.equal(trace.stops,0);
  s.stop();assert.equal(trace.stops,1);
});
test('Changing scene while the WAV decodes never restarts the stale cue',async()=>{
  const {s,env,trace}=fixture();s.setEnabled(true);
  let release,notify;
  const decoding=new Promise(resolve=>{notify=resolve;});
  env.AudioContext.prototype.decodeAudioData=()=>new Promise(ok=>{release=ok;notify();});
  const pending=s.play('fridge',s.arm(trusted));await decoding;
  s.setEnabled(false);s.setEnabled(true);release('late');await pending;
  assert.deepEqual(trace.starts,[]);assert.equal(s.active,null);
});
test('No gesture survives a long account wait, hidden page or unsupported audio',async()=>{
  const {s,env,trace,clock}=fixture();s.setEnabled(true);
  const ticket=s.arm(trusted);clock.now=3500;
  await s.play('fridge',ticket);
  env.document.hidden=true;assert.equal(s.arm(trusted),null);
  env.document.hidden=false;env.AudioContext=null;assert.equal(s.arm(trusted),null);
  assert.equal(trace.loads.length,0);
});
test('Denied storage, missing source, decode error, and device failure are non-blocking',async()=>{
  const {env,trace}=fixture();
  const s=new OpeningEffects({getItem(){throw Error();},setItem(){throw Error();}},env);
  assert(!s.enabled);s.setEnabled(true);assert(s.enabled);
  for(const f of [async()=>({ok:false}),async()=>{throw Error();},async()=>({ok:true,arrayBuffer:async()=>{throw Error();}})]){
    env.fetch=f;await s.play('fridge',s.arm(trusted));assert.equal(s.active,null);
  }
  env.AudioContext=null;assert.equal(s.arm(trusted),null);assert.deepEqual(trace.starts,[]);
});
