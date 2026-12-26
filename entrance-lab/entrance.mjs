import {art,members,scenes,words} from './content.mjs';
import {allowed,Gate,OpeningEffects,URLS,Visit,openingReview} from './engine.mjs';

const el=id=>document.getElementById(id);
if(allowed(location,window.top===window)){
  start();
}else{
  el('blocked').textContent=words.blocked[/^ko(-|$)/i.test(navigator.language)?0:1];
}

function start(){
  const server=openingReview(location);
  const storage=key=>{try{return window[key];}catch{return null;}};
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const visit=new Visit(storage('localStorage'),storage('sessionStorage'),navigator.language,media.matches);
  const effects=new OpeningEffects(storage('localStorage'));
  const switches=[el('opening-sfx'),el('story-sfx')];
  const syncEffects=()=>switches.forEach(input=>{input.checked=effects.enabled;});
  for(const input of switches)input.addEventListener('change',event=>{
    if(event.isTrusted)effects.setEnabled(input.checked);
    syncEffects();
  });
  syncEffects();
  const gate=new Gate((url,options)=>fetch(url,options),visit.tab,window.crypto,()=>!document.hidden);
  const app=el('app'),dialog=el('story');
  let screen=null,owner=null,anchor=null,leaving=false,frame=0;
  const lang=()=>visit.locale==='ko'?0:1;
  const t=key=>words[key][lang()];
  const element=(tag,text)=>{
    const node=document.createElement(tag);
    node.textContent=text;
    return node;
  };

  const loads=new WeakMap();
  function picture(id,file,alt){
    const target=el(id);
    target.hidden=false;
    if(target.dataset.file===file && target.dataset.alt===alt && target.childElementCount)return;
    const prior=loads.get(target);
    if(prior)clearTimeout(prior.timer);
    const pending={};
    loads.set(target,pending);
    target.dataset.file=file;
    target.dataset.alt=alt;
    const box=document.createElement('figcaption');
    const note=element('strong',t('pending'));
    box.append(note,element('span',alt));
    target.dataset.image='loading';
    target.replaceChildren(box);
    const image=new Image();
    image.alt=alt;
    image.decoding='sync';
    const failed=()=>{
      if(loads.get(target)!==pending)return;
      clearTimeout(pending.timer);
      loads.delete(target);
      note.textContent=t('missing');
      target.dataset.image='fallback';
      target.replaceChildren(box);
    };
    pending.timer=setTimeout(failed,9000);
    image.onerror=failed;
    image.onload=async()=>{
      try{
        if(image.decode)await image.decode();
        if(!image.naturalWidth||!image.naturalHeight){failed();return;}
        if(loads.get(target)!==pending)return;
        clearTimeout(pending.timer);
        target.replaceChildren(image);
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          if(loads.get(target)===pending&&target.firstElementChild===image){
            target.dataset.image='ready';
            loads.delete(target);
          }
        }));
      }catch{failed();}
    };
    image.src=(server?'./art/':'/entrance-review-art/')+file;
  }

  function revealMember(){
    const card=el('friends').querySelector('.companion');
    const top=el('members').getBoundingClientRect().top;
    const bottom=card.getBoundingClientRect().bottom;
    const bar=document.querySelector('.bar').getBoundingClientRect().bottom;
    if(top>=bar&&bottom<=innerHeight-8)return;
    const room=innerHeight-bar-24;
    const sectionTop=el('friends').getBoundingClientRect().top;
    // Keep the selected row and description visible together on small vertical screens.
    const start=bottom-sectionTop<=room?sectionTop:top;
    window.scrollTo(0,Math.max(0,scrollY+start-bar-12));
  }

  function member(){
    const row=members.find(row=>row[0]===visit.member);
    app.dataset.member=row[0];
    const pair=row[1+lang()]+' × '+row[3+lang()];
    el('pair').textContent=pair;
    el('bio').textContent=row[5+lang()];
    picture('portrait','entry-characters-v2.webp',pair);
    for(const b of el('members').children){
      const m=members.find(row=>row[0]===b.dataset.member);
      b.setAttribute('aria-pressed',String(m===row));
      b.replaceChildren(element('span',m[1+lang()]),element('small',m[3+lang()]));
    }
  }
  for(const row of members){
    const b=document.createElement('button');
    b.type='button';b.dataset.member=row[0];
    el('members').append(b);
  }

  function refresh(){
    document.documentElement.lang=visit.locale;
    document.title=t('title');
    el('lang').value=visit.locale;
    document.querySelectorAll('[data-text]').forEach(node=>{
      const key=node.dataset.text;
      node.textContent=t(key==='preview' && visit.previewed?'again':key);
    });
    document.querySelectorAll('[data-label]').forEach(node=>node.setAttribute('aria-label',t(node.dataset.label)));
    for(const key of ['planet','group','door']){
      const asset=art[key];
      picture(key,asset[0],asset[1+lang()]);
    }
    member();
    if(screen)render(false);
  }
  function reduce(){
    el('reduce').checked=visit.reduce||media.matches;
    el('reduce').disabled=media.matches;
    document.documentElement.classList.toggle('still',el('reduce').checked);
  }
  media.addEventListener?.('change',reduce);
  el('reduce').addEventListener('change',event=>{
    visit.reduce=event.target.checked;
    reduce();visit.remember(scrollY);
  });
  function language(value){
    visit.language(value);
    refresh();
  }
  el('lang').addEventListener('change',e=>language(e.target.value));

  function remember(){
    if(!screen&&!leaving)visit.remember(scrollY);
  }
  function restore(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{if(!screen)scrollTo(0,visit.y);});
  }
  function open(trigger){
    if(screen||leaving||document.hidden)return false;
    cancelAnimationFrame(frame);
    remember();
    anchor=trigger;
    document.documentElement.classList.add('watching');
    dialog.showModal();
    return true;
  }
  function close(){
    effects.stop();
    gate.stop();
    screen=owner=null;
    dialog.close();
    document.documentElement.classList.remove('watching');
    el('actions').replaceChildren();
    el('story-title').textContent='';
    el('story-body').textContent='';
    anchor?.focus({preventScroll:true});
    anchor=null;
    restore();
  }
  function go(destination){
    if(leaving||document.hidden||!Object.values(URLS).includes(destination))return;
    leaving=true;
    effects.stop();
    gate.stop();
    owner=null;
    location.assign(server?'/entry-lab/?signup=resume&unizOpening=review':destination);
  }
  function controls(...options){
    el('actions').replaceChildren(...options.filter(Boolean).map(([action,label,primary])=>{
      const b=element('button',t(label));
      b.type='button';
      b.dataset.action=action;
      b.className=primary?'primary':'light';
      return b;
    }));
  }
  function present(kind,index=0,gesture=null){
    effects.stop();
    screen={kind,index};
    render(true);
    if(kind==='preview'||kind==='arrive')void effects.play(scenes[index][0],gesture);
  }
  function render(moveFocus){
    const {kind,index}=screen;
    const story=kind==='preview'||kind==='arrive';
    const waiting=kind==='loading'||kind==='checking';
    dialog.dataset.stage=kind;
    dialog.dataset.screen=story?'B003':kind==='home'?'B04':'B03';
    dialog.setAttribute('aria-busy',String(waiting));
    el('mode').textContent=t(story?kind==='preview'?'preview':'arrive':kind==='home'?'arrive':'auth');
    el('change-language').textContent=lang()?'한국어':'English';
    el('story-art').hidden=true;
    el('scene-tools').hidden=!story;
    el('counter').textContent='';
    el('story-title').textContent=t(kind);
    el('story-body').textContent=t('local');
    delete dialog.dataset.scene;
    if(story){
      const row=scenes[index],last=index===scenes.length-1;
      dialog.dataset.scene=row[0];
      picture('story-art',row[1],row[6+lang()]);
      el('counter').textContent=String(index+1).padStart(2,'0')+' / '+String(scenes.length).padStart(2,'0');
      el('story-title').textContent=row[2+lang()];
      el('story-body').textContent=row[4+lang()];
      controls(index>0&&['prev','prev'],!last&&['skip','skip'],
        last?['finish',kind==='preview'?'leave':'done',true]:['next','next',true]);
    }else if(kind==='home'){
      picture('story-art',art.room[0],art.room[1+lang()]);
      el('story-body').textContent=t('rehearsal');
      controls(['close','leave'],['launch','launch',true]);
    }else if(waiting){
      controls(['close','close']);
    }else if(kind==='missingBuild'){
      el('story-body').textContent=t('needsBuild');
      controls(['account','account'],['close','leave'],['launch','retry',true]);
    }else{
      controls(['account','account'],['retry','retry',true]);
    }
    if(moveFocus){
      dialog.scrollTop=0;
      el('story-title').focus({preventScroll:true});
    }
  }

  async function verify(purpose,gesture=null){
    if(gate.active||leaving||document.hidden)return;
    if(purpose==='enter')owner=null;
    present(purpose==='launch'?'checking':'loading');
    const intent=screen;
    const result=await gate.check(purpose,owner);
    if(!result||screen!==intent||leaving||document.hidden)return;
    if(result.error){
      if(result.error!=='missingBuild')owner=null;
      if(result.error==='expired'&&purpose==='enter')go(URLS.entry);
      else present(result.error);
      return;
    }
    owner=result.key;
    if(purpose==='launch'){go(URLS.unity);return;}
    if(purpose==='finish')visit.finish(owner);
    present(visit.arrived(owner)?'home':'arrive',0,gesture);
  }
  app.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||button.disabled||leaving||document.hidden)return;
    const action=button.dataset.action;
    if(screen){
      if(!dialog.contains(button))return;
      if(action==='close'){close();return;}
      if(action==='language'){language(lang()?'ko':'en');return;}
      if(gate.active)return;
      const {kind,index}=screen;
      if(kind==='preview'||kind==='arrive'){
        if(action==='next'&&index+1<scenes.length)present(kind,index+1,effects.arm(event));
        if(action==='prev'&&index>0)present(kind,index-1,effects.arm(event));
        if(action==='skip'||action==='finish'){
          if(kind==='preview')close();
          else verify('finish');
        }
      }else if(action==='launch'&&owner&&(kind==='home'||kind==='missingBuild'))verify('launch');
      else if(action==='account')go(URLS.entry);
      else if(action==='retry')verify('enter',effects.arm(event));
      return;
    }
    if(dialog.contains(button))return;
    if(button.dataset.member){
      if(!members.some(m=>m[0]===button.dataset.member))return;
      visit.member=button.dataset.member;
      member();revealMember();remember();
    }else if(action==='jump'){
      el('portal').scrollIntoView({behavior:el('reduce').checked?'instant':'smooth'});
      el('portal').querySelector('[data-action=enter]').focus({preventScroll:true});
    }else if(action==='preview'&&open(button)){
      visit.previewed=true;visit.remember(visit.y);
      document.querySelectorAll('[data-text=preview]').forEach(node=>node.textContent=t('again'));
      present('preview',0,effects.arm(event));
    }else if(action==='enter'&&open(button)){
      visit.language(visit.locale);
      // In server mode B010 verifies the profile and Unity owns the first visit.
      if(server)go(URLS.entry);
      else verify('enter',effects.arm(event));
    }
  });

  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  window.addEventListener('scroll',()=>{
    if(screen||leaving)return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(remember);
  },{passive:true});
  function suspend(){
    effects.stop();
    if(screen)close();else remember();
    gate.stop();owner=null;
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)suspend();
  });
  window.addEventListener('pagehide',suspend);
  window.addEventListener('pageshow',event=>{
    syncEffects();
    if(event.persisted){
      leaving=false;
      refresh();
    }
    restore();
  });
  history.scrollRestoration='manual';
  el('blocked').hidden=true;
  app.hidden=false;
  refresh();
  reduce();
  restore();
}
