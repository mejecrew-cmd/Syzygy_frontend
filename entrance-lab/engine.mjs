import {members} from './content.mjs';
export const URLS = Object.freeze({ entry:'/entry-lab/', unity:'/?unizMeal=review' });
const localHosts=['127.0.0.1','localhost','[::1]'];
export const openingReview=where=>where.search==='?unizOpening=review';
export function allowed(where, topLevel){
  return topLevel && localHosts.includes(where.hostname) &&
    ['http:','https:'].includes(where.protocol) && (!where.search||openingReview(where)) && !where.hash &&
    !where.username && !where.password && ['/entrance-lab/','/entrance-lab/index.html'].includes(where.pathname);
}
function read(storage,key){
  try{return storage?.getItem(key);}catch{return null;}
}
function put(storage,key,value){
  try{storage?.setItem(key,value);}catch{ /* Private mode keeps the in-memory visit. */ }
}
const langKey='uniz-entrance-language', tabKey='uniz.entrance.preview.v1';
export class Visit{
  constructor(local,tab,system,reduce){
    this.local=local;this.tab=tab;
    this.locale=['ko','en'].includes(read(local,langKey))?read(local,langKey):(/^ko(-|$)/i.test(system)?'ko':'en');
    let state;
    try{state=JSON.parse(read(tab,tabKey));}catch{ /* Corrupt navigation data is not an account. */ }
    this.member=members.some(m=>m[0]===state?.member)?state.member:members[0][0];
    this.reduce=!!reduce || state?.reduce===true;
    this.y=Number.isFinite(state?.y)&&state.y>=0&&state.y<100000?state.y:0;
    this.previewed=state?.previewed===true;
    this.finished=new Set();
  }
  language(id){
    if(!['ko','en'].includes(id))return;
    this.locale=id;put(this.local,langKey,id);
  }
  remember(y){
    if(Number.isFinite(y)&&y>=0)this.y=y;
    put(this.tab,tabKey,JSON.stringify({member:this.member,reduce:this.reduce,y:this.y,previewed:this.previewed}));
  }
  arrived(key){return this.finished.has(key) || read(this.tab,tabKey+'.seen.'+key)==='yes';}
  finish(key){
    if(!key)return;
    this.finished.add(key);
    put(this.tab,tabKey+'.seen.'+key,'yes');
  }
}

// A per-tab digest separates test profiles without storing raw IDs or credentials.
// The marker only hides the art preview. It never authorizes a transition or an award.
export async function checkProfile(response,tab,crypto){
  if(response.status===401 || response.status===403)throw Error('expired');
  if(!response.ok)throw Error('offline');
  const user=(await response.json())?.user;
  if(user?.provider!=='qa'||(user.deactivated!==undefined&&user.deactivated!==false)||
    typeof user._id!=='string'||!/^[a-f\d]{24}$/i.test(user._id))throw Error('invalid');
  const toHex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  let salt=read(tab,tabKey+'.salt');
  if(!/^[a-f\d]{32}$/.test(salt || '')){
    salt=toHex(crypto.getRandomValues(new Uint8Array(16)));
    put(tab,tabKey+'.salt',salt);
  }
  const raw=new TextEncoder().encode(salt+'/'+user._id.toLowerCase());
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)));
}

const buildFiles=[
  ['loader.js',/javascript|ecmascript/],['framework.js',/javascript|ecmascript/],
  ['data',/octet-stream|binary|unity/],['wasm',/wasm|octet-stream/]
];
export async function gameFilesReady(request,signal){
  const response=await request('/index.html',{method:'GET',mode:'same-origin',
    credentials:'omit',cache:'no-store',redirect:'error',signal});
  if(!response.ok||response.status!==200||!/^text\/html/i.test(response.headers.get('content-type')||''))return false;
  const shell=await response.text();
  const names=['Web','Syzygy_frontend'].filter(name=>
    buildFiles.every(([file])=>shell.includes('Build/'+name+'.'+file)));
  return names.length===1&&loaderReady(request,signal,names[0]);
}
export async function loaderReady(request,signal,name='Syzygy_frontend'){
  if(name!=='Syzygy_frontend'&&name!=='Web')return false;
  for(const [file,mime] of buildFiles){
    if(signal.aborted)return false;
    const response=await request('/Build/'+name+'.'+file,{method:'HEAD',mode:'same-origin',
      credentials:'omit',cache:'no-store',redirect:'error',signal});
    const type=response.headers.get('content-type')||'';
    if(!response.ok || response.status!==200 || !mime.test(type.toLowerCase()) ||
      response.headers.get('content-length')==='0')return false;
  }
  return true;
}

// Only one pending intent. Closing the dialog invalidates even a late response that ignored abort.
export class Gate{
  constructor(request,tab,crypto,visible){
    this.request=request;this.crypto=crypto;this.visible=visible;this.active=null;
    // Storage may be disabled. Keep a stable in-memory per-tab salt for the current view.
    const volatile=new Map();
    this.tab={getItem:key=>volatile.get(key)??read(tab,key),
      setItem:(key,value)=>{volatile.set(key,value);put(tab,key,value);}};
  }
  stop(){
    const old=this.active;
    this.active=null;
    old?.abort();
  }
  async check(purpose,expected=null){
    if(this.active||!this.visible()||!['enter','finish','launch'].includes(purpose))return null;
    if(purpose!=='enter'&&!expected)return {error:'invalid'};
    const op=new AbortController();
    this.active=op;
    const deadline=setTimeout(()=>op.abort(),9000);
    const stale=()=>this.active!==op||!this.visible();
    try{
      if(purpose==='launch'){
        const ready=await loaderReady(this.request,op.signal);
        if(stale())return null;
        if(!ready)throw Error('missingBuild');
      }
      const response=await this.request('/user/me',{method:'GET',mode:'same-origin',credentials:'same-origin',
        cache:'no-store',redirect:'error',signal:op.signal});
      if(stale())return null;
      const key=await checkProfile(response,this.tab,this.crypto);
      if(stale())return null;
      if(op.signal.aborted)throw Error('offline');
      if(expected && expected!==key)return {error:'switch'};
      return {key};
    }catch(error){
      if(stale())return null;
      const reason=['expired','invalid','missingBuild'].includes(error.message)?error.message:'offline';
      return {error:reason};
    }finally{
      clearTimeout(deadline);
      if(this.active===op)this.active=null;
    }
  }
}

// Local preference only. The preview and the QA arrival share two cues, never
// the account, first-visit marker, WebGL mixer or any authentication request.
const soundKey='uniz.entrance.effects.v1';
const cues=new Map([['fridge','FridgeKnock.wav'],['arrival','SnowGust.wav']]);

export class OpeningEffects{
  constructor(local,env=globalThis){
    this.env=env;
    this.local=local;
    this.buffers=new Map();
    this.enabled=false;
    try{this.enabled=local?.getItem(soundKey)==='on';}catch{}
  }
  setEnabled(value){
    this.enabled=value===true;
    if(!this.enabled)this.stop();
    try{this.local?.setItem(soundKey,this.enabled?'on':'off');}catch{}
  }
  // Unlock audio in the actual click, before any asynchronous profile check.
  // Enabling the switch, opening a tab, restoring the page or repainting the
  // current scene never calls this method. No sound files are prefetched.
  arm(event){
    if(!event?.isTrusted||!this.enabled||this.env.document.hidden)return null;
    try{
      const Audio=this.env.AudioContext||this.env.webkitAudioContext;
      if(!Audio)return null;
      if(!this.context||this.context.state==='closed')this.context=new Audio();
      const ctx=this.context;
      const ready=ctx.state==='running'?true:ctx.resume().then(()=>true,()=>false);
      return {ctx,ready,at:this.env.performance.now(),used:false};
    }catch{return null;}
  }
  stop(){
    const request=this.active;
    this.active=null;
    if(!request)return;
    request.controller.abort();
    if(request.source){
      request.source.onended=null;
      try{request.source.stop();}catch{}
      try{request.source.disconnect();}catch{}
    }
  }
  async play(scene,gesture){
    const file=cues.get(scene);
    if(!file||!gesture||gesture.used||!this.enabled||this.env.document.hidden)return;
    gesture.used=true;
    if(this.env.performance.now()-gesture.at>3000)return;
    this.stop();
    let job;
    try{
      job={controller:new AbortController()};
      this.active=job;
      const ctx=gesture.ctx;
      let buffer=this.buffers.get(file);
      if(!buffer){
        const response=await this.env.fetch(new URL('./sfx/'+file,import.meta.url),{
          credentials:'omit',mode:'same-origin',redirect:'error',signal:job.controller.signal
        });
        if(!response.ok||this.active!==job)return;
        const bytes=await response.arrayBuffer();
        if(this.active!==job)return;
        buffer=await ctx.decodeAudioData(bytes);
        if(this.active!==job)return;
        this.buffers.set(file,buffer);
      }
      if(!await gesture.ready||this.active!==job||!this.enabled||this.env.document.hidden||
        ctx.state!=='running'||this.env.performance.now()-gesture.at>3000)return;
      const source=ctx.createBufferSource();
      job.source=source;
      source.buffer=buffer;
      source.connect(ctx.destination);
      source.onended=()=>{
        if(this.active===job)this.active=null;
        source.disconnect();
      };
      source.start();
    }catch{
      // A blocked audio device or a missing WAV cannot delay the story.
      if(job&&this.active===job)this.stop();
    }finally{
      if(job&&this.active===job&&!job.source)this.active=null;
    }
  }
}
