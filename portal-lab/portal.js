(() => {
'use strict';
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname) &&
  ['http:','https:'].includes(location.protocol) && window.top===window;
const api='/daily/portal', app=document.getElementById('app'), scene=document.getElementById('scene');
const sheet=document.getElementById('sheet'), notice=document.getElementById('notice');
const categories={all:'전체',stamp:'스탬프',card:'카드',diamond:'다이아',piece:'포토피스',keyring:'키링'};
const errors={
  PORTAL_PHOTO_INVALID:'사진 기록을 확인해 주세요.',
  PORTAL_PHOTO_INCOMPLETE:'이 사진의 조각을 더 모아 주세요.',
  PORTAL_PHOTO_UNAVAILABLE:'지금은 검수 보상을 받을 수 없어요.',
  PORTAL_PHOTO_RELOAD:'다른 곳에서 바뀐 기록을 불러왔어요. 이 사진을 다시 확인해 주세요.',
  PORTAL_PHOTO_ID_REUSED:'다른 사진에서 사용한 요청이에요.',
  PORTAL_COLLECTION_INVALID:'스티커 정보를 다시 확인해 주세요.',
  PORTAL_COLLECTION_NOT_OWNED:'아직 모으지 않은 스티커예요.',
  PORTAL_COLLECTION_RELOAD:'다른 곳의 변경 사항을 불러왔어요. 원하는 스티커를 다시 눌러 주세요.',
  PORTAL_COLLECTION_ID_REUSED:'이 요청은 이미 다른 스티커에 사용됐어요.',
  PORTAL_COLLECTION_UNAVAILABLE:'지금은 스티커 보상을 확인할 수 없어요.',
  PORTAL_RESERVED:'예약 조각은 다른 11단계 조각과만 합칠 수 있어요.',
  PORTAL_INVALID_DROP:'같은 숫자나 열린 빈칸으로 옮겨 주세요.',
  PORTAL_STORAGE_HIDDEN:'이 판에 맡긴 물건이 남아 있어 초기화하지 않았어요.',
  PORTAL_STORAGE_OFF:'판 설정이 바뀌었어요. 최신 상태를 확인해 주세요.',
  PORTAL_PRICE_UNSET:'현재 보관함을 확장할 수 없어요.',
  PORTAL_EMPTY:'이미 비어 있는 칸이에요.',
  PORTAL_UNKNOWN_CARD:'현재 판의 카드 목록을 확인해 주세요.',
  PORTAL_NO_ENERGY:'행동력이 부족해요. 여행 상자를 확인해 주세요.',
  PORTAL_NO_FUNDS:'다이아가 부족해요. 현재 잔액을 다시 확인해 주세요.',
  PORTAL_PRICE_CHANGED:'가격이 바뀌었어요. 새 금액을 확인해 주세요.',
  PORTAL_NO_BOX:'열 수 있는 여행 상자가 없어요.',
  PORTAL_ENERGY_FULL:'행동력이 가득 찼어요. 상자를 보관했어요.',
  PORTAL_LOCKED:'이전 여행에서 10단계 키링을 먼저 얻어 주세요.',
  PORTAL_FULL:'빈자리가 없습니다. 같은 물건을 합치거나 하나를 정리해 주세요.',
  PORTAL_ENERGY:'행동력이 부족해요. 여행 상자를 확인해 주세요.',
  PORTAL_RELOAD:'다른 곳에서 진행한 여행 기록을 불러왔어요.',
  PORTAL_MISMATCH:'현재 여행 기록과 달라요. 최신 판을 확인해 주세요.',
  PORTAL_INVALID:'지금은 그 동작을 할 수 없어요.',
  PORTAL_STORAGE_DISABLED:'판 설정이 바뀌었어요. 현재 판을 확인해 주세요.',
  PORTAL_STORAGE_FULL:'보관함이 가득 찼어요. 먼저 한 칸을 비워 주세요.',
  PORTAL_FUNDS:'다이아가 부족해요.',
  PORTAL_BOX:'여행 상자와 현재 행동력을 확인해 주세요.',
  PORTAL_COMPLETE:'이 판의 사진을 완성했어요.',
  VERSION:'여행 자료와 판의 버전이 달라요. 자료를 다시 읽어 주세요.'
};
let catalog=null, state=null, account=null, pending=null, busy=false, generation=0, checked=-1;
let page='home', memberId='', shot=0, selected=-1, multiple=1, drag=null, modal='', toastTimer, delayed;
let inspectSlot=-1;
let category='all', scrollAt=0, listY=0, levelScroll=0, afterCard='', cardId='';
const num=n=>Number.isSafeInteger(n)&&n>=0;
const esc=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const icon=(id,c='')=>`<svg aria-hidden="true" class="${c}" viewBox="0 0 24 24"><use href="#${id}"/></svg>`;
const button=(act,label,cls='',value='',disabled=false,attrs='')=>
  `<button type="button" data-action="${act}" data-value="${esc(value)}" class="${cls}" ${disabled?'disabled':''} ${attrs}>${label}</button>`;
const iconButton=(act,id,label,cls='')=>button(act,icon(id),cls,'',false,`aria-label="${label}" title="${label}"`);
const controls=(...items)=>`<div class="controls">${items.join('')}</div>`;
const body=text=>`<p>${text}</p>`;
const title=text=>`<h1>${text}</h1>`;
const cap=text=>`<span class="kicker">${text}</span>`;
const medal=kind=>`<span class="medal ${kind}">${icon(kind)}</span>`;
const symbol=n=>['','leaf','moon','star','orb','box','stamp','energy','card','diamond','keyring','piece','piece'][n];
const member=id=>catalog.members.find(m=>m.id===id);
const progress=id=>state.members.find(m=>m.id===id);
const board=()=>state.board;
const activeMember=()=>member(board().member);
const route=()=>activeMember().routes.find(r=>r.id===board().id);
const nextRoute=()=>activeMember().routes.find(r=>r.order===route().order+1);
const levelName=(r,n)=>n<=10?r.items[n-1]:n===11?'포토피스':'사진 완성';
const profile=m=>`<span class="avatar c${catalog.members.indexOf(m)+1}">${esc(m.name.slice(0,1))}</span>`;
const theme=r=>'sky theme'+Array.from(String(r.background||r.place)).reduce((a,c)=>(a*31+c.codePointAt(0))%5,0);
const free=()=>board().cells.some((c,i)=>i>0&&!c.covered&&!c.locked&&!c.level);
const canSelect=i=>{const c=board()?.cells[i];return !!c&&!board().complete&&!c.covered&&(i===0||!c.locked)&&c.level>0&&c.level<12;};
const movable=i=>i>0&&canSelect(i);
const canDrop=(i,j)=>{
  if(!canSelect(i)||i===j)return false;
  const src=board().cells[i],dst=board().cells[j];
  if(!dst||dst.covered)return false;
  if(i===0||j===0)return src.level===11&&dst.level===11;
  return (!dst.level&&!dst.locked)||(src.level===dst.level&&src.level<11);
};
function toast(text) {
  clearTimeout(toastTimer); notice.textContent=text;
  toastTimer=setTimeout(()=>notice.textContent='',3500);
}
function closeModal() {
  if(drawEnabled)delete sheet.dataset.screen;
  modal=''; if(sheet.open)sheet.close();
  sheet.replaceChildren();
}
function popup(name,heading,content,required=false) {
  modal=name; toast('');
  if(drawEnabled){
    const code=({'draw-box':'F094','draw-wait':'F094','draw-result':'F109',card:'F093'})[name];
    if(code)sheet.dataset.screen=code;else delete sheet.dataset.screen;
  }
  sheet.innerHTML=`<div class="stack"><div class="line"><h2 id="heading">${heading}</h2>${required?'':iconButton('close','close','닫기','plain')}</div>${content}</div>`;
  if(!sheet.open)sheet.showModal();
  sheet.scrollTop=0;
  sheet.querySelector('button:not([disabled])')?.focus({preventScroll:true});
}
function checkCatalog(c) {
  const ids=new Set(), routes=new Set();
  if(!c?.version||!Array.isArray(c.members)||c.members.length!==5)throw Error('VERSION');
  for(const m of c.members) {
    if(!m.id||ids.has(m.id)||!m.name||!m.routes?.length)throw Error('VERSION');
    ids.add(m.id);
    for(const [i,r] of m.routes.entries()) {
      if(!r.id||routes.has(r.id)||r.order!==i+1||!r.keyring||
        !Array.isArray(r.items)||r.items.length!==10||!Array.isArray(r.pieces)||r.pieces.length!==2)throw Error('VERSION');
      routes.add(r.id);
    }
  }
  return c;
}
function checkState(s) {
  if(!s||s.version!==catalog.version||!num(s.revision)||typeof s.started!=='boolean'||
      !Array.isArray(s.members)||s.members.length!==5||typeof s.storageEnabled!=='boolean')throw Error('VERSION');
  for(const m of catalog.members) {
    const x=s.members.find(v=>v.id===m.id);
    if(!x||!num(x.unlocked)||(s.started&&!x.unlocked)||!num(x.energy)||x.energy>100||
       !num(x.keys)||!num(x.boxes)||!Array.isArray(x.photos))throw Error('VERSION');
  }
  const b=s.board;
  if((s.active||null)!==(b?.id||null))throw Error('VERSION');
  if(b&&(!s.started||!member(b.member)?.routes.some(r=>r.id===b.id)||!num(b.revision)||
    !Array.isArray(b.cells)||b.cells.length!==48||b.cells.some(c=>!c||!num(c.level)||c.level>12||
      typeof c.locked!=='boolean'||typeof c.covered!=='boolean')||
    !Array.isArray(b.discovered)||b.discovered.some(n=>!num(n)||n<1||n>10)||
    !Array.isArray(b.rewards)||b.rewards.some(x=>!x.id||!Object.hasOwn(categories,x.kind)||x.kind==='all'||!num(x.qty))||
    !Array.isArray(b.storage)||(s.storageEnabled&&(!num(s.capacity)||b.storage.length!==s.capacity||
      b.storage.some(n=>!num(n)||n>11)))))throw Error('VERSION');
  return s;
}
function forget() {
  clearDraw();
  account=null;checked=-1;pending=null;state=null;catalog=null;memberId='';page='home';
  multiple=1;levelScroll=0;listY=0;category='all';cardId='';afterCard='';selected=-1;
  book=null;bookKeys=[];shelf=null;claimedInDocument.clear();resetPhotos();clearDeck();
}
// The pending byte string belongs to this document and account only. Never put it in storage.
async function request(url,body) {
  if(!local)throw Error('BLOCKED');
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
  const headers={};
  if(url.startsWith('/daily/')) {
    if(!account)throw Error('AUTH');
    headers['X-Daily-Account']=account;
  }
  if(body)headers['Content-Type']='application/json';
  try {
    const res=await fetch(url,{method:body?'POST':'GET',headers,body,mode:'same-origin',
      credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctl.signal});
    if([401,403].includes(res.status))throw Error('AUTH');
    const data=await res.json(), code=data?.error?.code;
    if(['UNAUTHENTICATED','AUTH'].includes(code))throw Error('AUTH');
    if(!res.ok) {
      const err=Error(code||'OFFLINE');err.status=res.status;
      err.rejected=!!code&&[400,404,409,422].includes(res.status);
      throw err;
    }
    return data;
  } finally {clearTimeout(timer);}
}
async function verify() {
  const at=generation, id=(await request('/user/me'))?.user?._id;
  if(typeof id!=='string'||!id.trim()||(account&&account!==id))throw Error('AUTH');
  if(at!==generation)throw Error('OFFLINE');
  account=id;checked=at;
}
async function sync(action='',args={}) {
  if(!local||busy)return;
  if(pending?.action==='sticker')return syncCollection();
  if(pending?.action==='photo')return syncPhotos();
  busy=true; app.setAttribute('aria-busy','true');app.inert=sheet.inert=true;document.body.setAttribute('aria-busy','true');
  delayed=setTimeout(()=>toast('여행 기록을 확인하고 있어요…'),800);
  const replay=!!pending, before=state, formerPage=page, previousMember=memberId;
  if(action==='inspect')inspectSlot=args.slot;
  let note='', event=null, result, actual='', failed=null;
  try {
    if(!action||checked!==generation||replay)await verify();
    if(!catalog||(!action&&!pending))catalog=checkCatalog(await request(api+'/catalog'));
    if(action&&!pending) {
      if(!state)throw Error('OFFLINE');
      pending=Object.freeze({action,body:JSON.stringify({revision:state.revision,requestId:crypto.randomUUID(),action,...args})});
    }
    const at=generation, start=performance.now();
    if(checked!==generation)await verify();
    if(pending) {
      actual=pending.action;
      try {
        result=checkState(await request(api,pending.body));
        event=result.event;
      } catch(e) {
        if(!e.rejected)throw e;
        pending=null;note=errors[e.message]||'명령을 적용하지 않았어요. 현재 여행을 확인해 주세요.';
        actual='';
      }
    }
    // A replay can be a cached success followed by newer changes in another window.
    if(!result||replay||result.revision<(before?.revision??0)) {
      const latest=checkState(await request(api));
      if(result&&(latest.revision!==result.revision||result.revision!==JSON.parse(pending.body).revision+1)){event=null;actual='';note='최신 여행 기록을 불러왔어요.';}
      result=latest;
    }
    if(at!==generation||replay||performance.now()-start>1200)await verify();
    if(result.revision<(before?.revision??0))throw Error('OFFLINE');
    state={...result,event};pending=null;
  } catch(e) {
    failed=e.message;
    if(failed==='AUTH')forget();
  } finally {
    clearTimeout(delayed);toast('');busy=false;app.inert=sheet.inert=false;document.body.removeAttribute('aria-busy');
  }
  app.setAttribute('aria-busy','false');closeModal();selected=-1;drag=null;
  if(failed) {
    page='blocked';delete app.dataset.revision;app.dataset.screen='blocked';
    const explanation=failed==='AUTH'?'로그인 상태가 바뀌었어요. 로컬 테스트 계정으로 로그인한 뒤 다시 연결해 주세요.':
      pending?'마지막 요청의 결과를 확인하지 못했어요. 이 화면에서 같은 요청으로 다시 확인할 수 있어요.':
      errors[failed]||'여행 기록이 도착하지 않았어요. 연결을 확인해 주세요.';
    scene.innerHTML=`<section class="pane stack">${title('여행을 잠시 멈췄어요')}${body(explanation)}${button('retry',pending?'같은 요청으로 다시 확인':'다시 연결','primary')}</section>`;
    return;
  }
  if(!member(memberId))memberId=catalog.members[0].id;
  const b=board();
  if(b)memberId=b.member;
  if(actual==='claimBox'&&formerPage==='list')memberId=previousMember;
  if(!b||b.id!==before?.board?.id||actual==='enter'){levelScroll=0;multiple=1;}
  if(actual==='claimBox'&&formerPage==='list')page='list';
  else if(actual==='begin'&&state.started){page='opening';shot=0;}
  else if(b)page=actual==='enter'?'arrival':'play';
  else page=state.started&&actual!=='leave'?'list':'home';
  render();
  if(note)toast(note);
  if(actual==='claimBox')toast('여행 상자를 열었어요. 행동력 '+progress(memberId).energy+'/100');
  if(page==='play') {
    afterCard=event?.goal?'goal':event?.photo?'photo':'';
    if(!celebrate()) {
      if(actual==='expand'||actual==='take')storage();
      if(actual==='inspect'&&movable(inspectSlot))select(inspectSlot);
    }
  }
}

function show(next) {
  closeModal(); page=next;selected=-1;render();
  window.scrollTo(0,next==='list'?listY:0);
  if(page==='play')celebrate();
}
function gate(r,caption,heading,foot='') {
  return `<section class="hero ${r?theme(r):'sky'}"><small>${caption}</small>
    <div class="gate"><svg viewBox="0 0 200 180" aria-hidden="true"><use href="#gate"/></svg>${icon('keyring')}</div>
    ${title(heading)}${foot}</section>`;
}
function keyName(m,r) {
  if(r.entryName)return esc(r.entryName+' 키링');
  const origin=m.routes.find(x=>x.nextKeyring===r.keyring);
  return esc(origin?origin.items[9]+' 키링':m.name+'의 첫 키링');
}
function home() {
  return gate(null,'거실 · 중앙 차원문','어디로 이어질까요?')+
    `<div class="pane stack center">${body(state.started?'키링을 골라 다시 여행을 떠나요.':'성주님이 다섯 친구를 위해 소중한 물건을 준비했어요.')}
    ${state.started?button('list','키링 보드 열기','primary'):button('begin',icon('keyring')+' 키링 받기','primary')}</div>`;
}
function opening() {
  const m=catalog.members[shot],r=m.routes[0];
  const ticks=`<div class="ticks">${catalog.members.map((_,i)=>`<i class="${i<=shot?'on':''}"></i>`).join('')}</div>`;
  return gate(r,`${esc(m.name)}의 첫 키링 · ${shot+1} / 5`,keyName(m,r),ticks)+
    `<div class="pane stack center">${body(`“${esc(m.name)}, 이 소중한 물건을 간직해 줘.<br>${esc(r.title)}에 갈 수 있을 거야.”`)}
    ${controls(button('skip','건너뛰기'),button('next',shot<4?'다음':'다섯 키링 확인','primary'))}</div>`;
}
function gifts() {
  return cap('첫 여행의 선물')+title('키링 5개를 받았어요')+
    catalog.members.map(m=>`<div class="row pane">${profile(m)}<span><b>${keyName(m,m.routes[0])}</b><small>${esc(m.routes[0].title)}</small></span>${medal('keyring')}</div>`).join('')+
    body('첫 키링은 여행 상자 누계에 들어가지 않아요.')+button('list','키링 보드로','primary');
}
function list() {
  const m=member(memberId), p=progress(memberId);
  const tabs=catalog.members.map(x=>button('member',profile(x)+esc(x.name),'',x.id,false,`aria-pressed="${x===m}"`)).join('');
  const rows=m.routes.map(r=>{
    const open=p.unlocked>=r.order, photo=p.photos.includes(r.id), current=state.active===r.id;
    return button('route',medal(open?'keyring':'lock')+
      `<span><b>${r.order}. ${esc(r.title)}</b><small>${open?keyName(m,r):'이전 장소 10단계에서 열려요'}${state.equipped===r.id?' · 장착':''}${current?' · 진행 중':''}</small></span>
        <em>${photo?'사진 완료':open?'사진 0/2':'잠김'}</em>`,'row'+(!open?' locked':current?' active':''),r.id);
  }).join('');
  return `<div class="line"><h1 class="grow">키링 보드</h1>${board()?button('back','진행 판으로'):button('home','거실로')}</div>
    <div class="tabs">${tabs}</div><div class="line"><strong class="grow">${esc(m.name)} · 사진 ${p.photos.length}/${m.routes.length}</strong>
    ${button('energy',icon('box')+`상자 ${p.boxes} · 행동력 ${p.energy}`)}</div><div class="routes">${rows}</div>`;
}
function destination(id) {
  const m=member(memberId),r=m.routes.find(x=>x.id===id);
  if(!r)return;
  const p=progress(m.id),open=p.unlocked>=r.order;
  listY=window.scrollY;
  popup('route',`${esc(m.name)} · ${r.order}번째 여행`,
    `<div class="hero ${theme(r)}">${icon(open?'keyring':'lock')}<h2>${esc(r.title)}</h2><small>${esc(r.era)} · ${keyName(m,r)}</small></div>`+
    (open?body(`${p.photos.includes(id)?'사진 완성 · ':''}${board()?'진행 중인 판은 그대로 저장돼요. ':''}키링은 계속 쓸 수 있어요. 텃밭을 돕고 있었다면 여행 중에는 자리를 비워요.`)+button('enter','문 열기','primary',id):
      body(`먼저 ‘${esc(m.routes[r.order-2]?.title)}’에서 10단계 키링을 얻어 주세요.`)+button('close','키링 보드로')));
}
function arrival() {
  const r=route(),count=state.event?.action==='enter'?state.event.refilled:0;
  return gate(r,`${esc(activeMember().name)} · ${r.order}번째 여행`,esc(r.title),body(esc(r.era)))+
    `<div class="pane stack center">${body(count?`빈칸에 물건 ${count}개가 놓였어요.`:'여행할 준비가 됐어요.')}${button('play','판 보기','primary')}</div>`;
}
function cellLabel(c,i) {
  const position=`${Math.floor(i/6)+1}행 ${i%6+1}열`;
  return position+' '+(c.covered?'가림막':!c.level?'빈칸':
    (i===0?'사진 예약 ':c.locked?'잠금 ':'')+c.level+'단계 '+levelName(route(),c.level));
}
function cells() {
  return board().cells.map((c,i)=>{
    const label=esc(cellLabel(c,i));
    const type=c.covered?'cover':!c.level?'empty':'l'+c.level+(i===0?' fixed':'');
    const mark=!c.covered&&c.level?icon(symbol(c.level))+`<span>${c.level}</span>`+(i&&c.locked?icon('lock','pin'):''):'';
    return `<button type="button" class="cell ${type}" data-cell="${i}" aria-label="${label}" title="${label}" aria-pressed="false">${mark}</button>`;
  }).join('');
}
function recent(kind) {
  const last=board().rewards.filter(x=>x.kind===kind).at(-1);
  return button('rewards',icon(last?kind:'box')+
    `<span><small>최근 ${categories[kind]}</small>${drawEnabled&&last&&kind==='card'?'직접 연결 카드':esc(last?.name||'획득 보상')}</span>`,'',kind);
}
function play() {
  const m=activeMember(), p=progress(m.id), b=board(), r=route();
  while(multiple>Math.max(1,p.energy))multiple/=2;
  const steps=Array.from({length:12},(_,i)=>{
    const n=i+1,known=b.discovered.includes(n)||(n===10&&b.goalReached)||(n===12&&b.complete),locked=n<=10&&!known;
    return button('step',icon(locked?'lock':symbol(n))+`<span>${n<11?n+'단계':n===11?'조각':'완성'}</span>`,
      known?'known':n===10?'target':'',n,false,`aria-label="${n}단계 ${locked?'미발견':esc(levelName(r,n))}"`);
  }).join('');
  const stock=b.storage.filter(Boolean).length;
  const store=state.storageEnabled?button('storage',icon('box')+stock,'','',false,'aria-label="보관함 열기"'):'';
  const action=p.energy===0?'충전 안내':`탐험 · ${Math.log2(multiple)+1}단계`;
  const goal=b.complete?'사진 완성':b.goalReached?'사진 조각 합치기':'10단계 '+esc(r.items[9]);
  return `<div class="profile">${iconButton('ask-leave','leave','귀환석 사용')}${profile(m)}<strong>${esc(m.name)}</strong>
    ${button('energy',`<span>${icon('energy')}${p.energy}/100 ＋</span><progress aria-label="행동력" value="${p.energy}" max="100"></progress>`,'batt')}
    ${iconButton('list','keyring','키링 보드로')}${iconButton('settings','settings','설정')}</div>
    <div class="line"><small class="grow">${r.order}. ${esc(r.title)}</small><strong class="tag">${goal}</strong></div>
    <div class="progress" aria-label="단계 정보">${steps}</div>
    <div class="field ${theme(r)}" aria-label="가로 6칸 세로 8칸">${cells()}</div>
    <div class="hint" aria-live="polite"></div>
    <div class="toolbar">${iconButton('help','star','합성 방법')}${store}
      ${b.complete?button('finish','사진과 다음 여행','secondary grow'):
        button('times','×'+multiple,'','',!p.energy,'aria-label="탐험 배수 변경"')+
        button('supply',icon('supply')+action,'primary')}</div>
    <div class="recent">${recent('stamp')}${recent('card')}</div>`;
}
function select(i) {
  selected=i;
  const b=board(),r=route(),c=b.cells[i],hint=scene.querySelector('.hint');
  for(const el of scene.querySelectorAll('[data-cell]')) {
    const j=Number(el.dataset.cell);
    el.classList.toggle('picked',i===j);el.setAttribute('aria-pressed',String(i===j));
    el.classList.toggle('aim',i>=0&&canDrop(i,j)&&b.cells[j].level>0);
  }
  const text=b.complete?'사진을 완성했어요. 다음 여행을 골라 보세요.':
    i===0?'예약 조각이에요. 다른 11단계와 합쳐 주세요.':
    c?`${c.level}단계 · ${esc(levelName(r,c.level))}`:
    !free()?'빈자리가 없습니다. 합치거나 정리해 주세요.':
    b.goalReached?'10단계 둘을 합쳐 예약 조각과 연결하세요.':'같은 숫자끼리 끌어 합치거나 차례로 눌러 보세요.';
  hint.innerHTML=`<span>${text}</span>`+(movable(i)?button('ask-discard','정리'):'');
}
function render() {
  app.dataset.screen={home:'E102',opening:'E102',gifts:'E102',list:'E080',arrival:'E081',play:'E082'}[page];
  app.dataset.revision=String(state.revision);
  const draw={home,opening,gifts,list,arrival,play}[page];
  scene.innerHTML=draw();
  if(drawEnabled&&['home','play','list'].includes(page))
    scene.insertAdjacentHTML(page==='list'?'afterbegin':'beforeend',drawLauncher());
  if(page==='play') {
    scene.querySelector('.progress').scrollLeft=levelScroll;select(-1);
  }
}
function step(n) {
  const r=route();
  if(n<=10&&!board().discovered.includes(n)&&!(n===10&&board().goalReached)) {
    popup('step',n+'단계 · 미발견',body('이 물건을 만들거나 판에서 직접 누르면 정보를 볼 수 있어요.')+button('close','판으로'));return;
  }
  const text=n===12?'사진 조각 두 개를 한 번에 등록해요.':n===11?'10단계 두 개를 합친 뒤 좌상단 조각과 합치세요.':
    n===10?'처음 만들면 키링을 얻고 같은 장소에서 계속 탐험할 수 있어요.':
    `같은 물건 두 개를 합치면 ${n+1}단계가 돼요.`;
  popup('step',n+'단계 안내',`<div class="hero ${theme(r)}">${icon(symbol(n))}<h2>${esc(levelName(r,n))}</h2></div>`+body(text)+button('close','판으로'));
}
function help() {
  popup('help','합성 방법',body('같은 숫자 두 개를 차례로 누르거나 끌어 합쳐요. 합친 칸의 상하좌우 가림막이 열려요. 잠금 물건에 같은 숫자를 옮겨 잠금을 풀어요.')+
    body('발자국을 누르면 빈칸에 물건 하나가 생겨요. ×1 · ×2 · ×4 · ×8은 행동력 1 · 2 · 4 · 8을 써서 1 · 2 · 3 · 4단계를 꺼내요.')+
    body('10단계에서 키링을 얻어요. 두 번째 10단계를 만들어 합치고, 좌상단 11과 연결하면 사진이 완성돼요.')+button('close','계속 탐험','primary'));
}

// F01 is a separate API. Both resources share the same account and revision.
// Only owned items can be claimed. Unowned slots come from published routes.
const collectionApi=api+'/collection', claimedInDocument=new Set();
let book=null,shelf=null,bookFilter='all',bookY=0,bookKeys=[];
const sourceKey=x=>x.type+':'+x.sourceId;
function published() {
  const entries=new Map();
  for(const m of catalog.members)for(const r of m.routes) {
    if(!Array.isArray(r.itemIds)||r.itemIds.length!==10||!r.nextKeyring)throw Error('VERSION');
    for(const [i,orig] of r.itemIds.entries()) {
      const entry={type:i===9?'keyring':'stamp',sourceId:i===9?r.nextKeyring:orig,icon:orig};
      const id=sourceKey(entry);
      if(!entries.has(id))entries.set(id,entry);
    }
  }
  return entries;
}
function checkCollection(result,command) {
  const bad=()=>{throw Error('VERSION');};
  if(!result||result.version!==catalog.version||![result.revision,result.diamonds,result.owned,result.pending,result.claimed].every(num)||
    !Array.isArray(result.items)||result.items.length!==result.owned||result.owned!==result.pending+result.claimed)bad();
  const items=new Map();
  for(const item of result.items) {
    const key=sourceKey(item);
    if(!shelf.has(key)||items.has(key)||typeof item.name!=='string'||!item.name||
        item.icon!==shelf.get(key).icon||item.amount!==1||
        (item.claimedAt!==null&&(!num(item.claimedAt)||item.claimedAt>8640000000000000)))bad();
    items.set(key,item);
  }
  if(result.items.filter(x=>x.claimedAt===null).length!==result.pending)bad();
  if(command) {
    const receipt=result.receipt;
    if(!receipt||!num(receipt.claimedAt)||receipt.amount!==1||typeof receipt.requestId!=='string'||
      sourceKey(receipt)!==sourceKey(command)||items.get(sourceKey(command))?.claimedAt!==receipt.claimedAt)bad();
  } else if(result.receipt!==null)bad();
  return {...result,items};
}
function showBook(message='') {
  const accepts=item=>bookFilter==='all'||bookFilter===item.type;
  const held=Array.from(book.items.values()).filter(accepts);
  const known=bookKeys.map(key=>shelf.get(key)).filter(accepts);
  const tabs=['all','stamp','keyring'].map(type=>
    button('sticker-tab',categories[type],'',type,false,`aria-pressed="${type===bookFilter}"`)).join('');
  const tiles=known.map(item=>{
    const key=sourceKey(item),owned=book.items.get(key);
    if(!owned)return '<span class="missing" role="img" aria-label="아직 모으지 않은 스티커">?</span>';
    const due=owned.claimedAt===null,kind=categories[owned.type];
    const hint=due?'무료 다이아 '+owned.amount+'개 받기':'수령 완료 · 상세';
    return button('sticker',`<span class="medal">${icon(due?'diamond':owned.type)}</span>
      <small>${kind} · ${due?'+'+owned.amount+'D':'수령 완료'}</small><b>${esc(owned.name)}</b>`,
      due?'peel':'peeled',key,false,`aria-label="${kind} ${esc(owned.name)} ${hint}"`);
  }).join('');
  popup('collection','스티커북',
    `<div class="line"><strong class="grow">보유 ${book.owned} · 미수령 ${book.pending}</strong>${icon('diamond')}<b>무료 ${book.diamonds}개</b></div>
     <div class="controls">${tabs}</div>
     ${controls(button('cards',icon('card')+' 카드북'),button('photos',icon('piece')+' 포토피스북'))}
     <div class="line"><b>${held.length}/${known.length}</b><small class="grow" role="status">${esc(message||'분홍 스티커를 한 장씩 눌러 보상을 받으세요.')}</small></div>
     <div class="sticker-grid">${tiles}</div>`);
  sheet.querySelector('.sticker-grid').scrollTop=bookY;
}
function tapSticker(key) {
  const item=book?.items.get(key);
  if(!item||modal!=='collection'||busy||pending)return;
  bookY=sheet.querySelector('.sticker-grid').scrollTop;
  if(item.claimedAt===null){syncCollection(item);return;}
  const date=new Date(item.claimedAt).toLocaleDateString('ko-KR');
  popup('sticker-detail',categories[item.type]+' 상세',
    `<div class="sky hero stamp-frame">${icon(item.type)}<h2>${esc(item.name)}</h2>
      <small>${esc(date)} · 무료 다이아 ${item.amount}개 수령</small></div>`+
    body(item.type==='stamp'?'여행에서 물건을 처음 발견한 기록이에요.':'10단계 물건을 처음 완성한 기록이에요.')+
    button('close','스티커북으로'));
}
const syncCollection=item=>syncBook('sticker',item);
const syncPhotos=item=>syncBook('photo',item);
async function syncBook(kind,item) {
  const photo=kind==='photo',endpoint=photo?api+'/photos':collectionApi;
  const validate=photo?checkPhotos:checkCollection;
  if(!local||busy||!board()||pending&&pending.action!==kind)return;
  const replay=!!pending, previous=state.active, started=performance.now(), at=generation;
  let status='',failure='',receipt,command,latest,refreshed;
  busy=true;app.inert=sheet.inert=true;app.setAttribute('aria-busy','true');document.body.setAttribute('aria-busy','true');
  try {
    if(!item||replay||checked!==generation)await verify();
    if(!photo)shelf=published();
    if(item&&!pending) {
      const body=photo?{revision:album.revision,requestId:crypto.randomUUID(),photoId:item.id}:
        {revision:book.revision,requestId:crypto.randomUUID(),type:item.type,sourceId:item.sourceId};
      pending=Object.freeze({action:kind,body:JSON.stringify(body)});
    }
    if(pending) {
      command=JSON.parse(pending.body);
      try {
        refreshed=validate(await request(endpoint,pending.body),command);
        receipt=refreshed.receipt;
      } catch(e) {
        if(!e.rejected)throw e;
        pending=null;
        status=errors[e.message]||'보상을 받을 수 없어요. 스티커를 다시 확인해 주세요.';
      }
    }
    // Always reread the board after a write, including a duplicate or a 409.
    if(!refreshed)refreshed=validate(await request(endpoint));
    latest=checkState(await request(api));
    if(refreshed.revision!==latest.revision||latest.diamonds!==refreshed.diamonds) {
      refreshed=validate(await request(endpoint));
      if(refreshed.revision!==latest.revision||latest.diamonds!==refreshed.diamonds)throw Error('OFFLINE');
    }
    if(replay||at!==generation||performance.now()-started>1200)await verify();
    if(latest.revision<state.revision)throw Error('OFFLINE');
    if(receipt) {
      const same=receipt.requestId===command.requestId&&!claimedInDocument.has(receipt.requestId);
      status=photo?(same?'검수용 무료 다이아 '+receipt.amount+'개를 받았어요.':'이미 받은 검수 보상이에요.'):
        same?'무료 다이아 '+receipt.amount+'개를 받았어요.':'이미 받은 스티커예요. 수령 기록을 확인했어요.';
      claimedInDocument.add(receipt.requestId);
    }
    pending=null;state=latest;
    if(photo)album=refreshed;else book=refreshed;
  } catch(e) {
    failure=e.message;
    if(failure==='AUTH')forget();
  } finally {
    busy=false;app.inert=sheet.inert=false;app.setAttribute('aria-busy','false');document.body.removeAttribute('aria-busy');
  }
  if(failure==='AUTH') {
    closeModal();page='blocked';delete app.dataset.revision;app.dataset.screen='blocked';
    scene.innerHTML=`<section class="pane stack">${title('로그인 상태가 바뀌었어요')}${body('현재 계정으로 여행 기록을 다시 확인해 주세요.')}${button('retry','다시 연결','primary')}</section>`;
    return;
  }
  if(failure) {
    const retry=photo?'photo-retry':'sticker-retry';
    popup(retry,'수령 기록 확인',
      body(pending?'응답을 확인하지 못했어요. 같은 요청으로 다시 확인해 주세요.':photo?'포토피스북을 불러오지 못했어요. 같은 사진을 다시 확인해 주세요.':'스티커북을 불러오지 못했어요. 판에는 영향을 주지 않아요.')+
      button(retry,pending?'같은 요청으로 다시 확인':'다시 읽기','primary'),!!pending);
    return;
  }
  if(previous!==state.active) {
    if(board())memberId=board().member;
    book=null;bookKeys=[];resetPhotos();show(board()?'play':'list');toast('다른 곳에서 변경한 여행 기록을 불러왔어요.');return;
  }
  render();
  if(photo){showPhotos(status);return;}
  if(!bookKeys.length) {
    const pendingIds=[],claimedIds=[],absentIds=[];
    for(const key of shelf.keys()) {
      const owned=book.items.get(key);
      (!owned?absentIds:owned.claimedAt===null?pendingIds:claimedIds).push(key);
    }
    // Keep positions fixed until close. A second tap must never claim a different item.
    bookKeys=[...pendingIds,...claimedIds,...absentIds];
  }
  showBook(status);
}

// F03. No image, preview address, download or sharing surface in this build.
// The public tally and the simulated placement records are deliberately distinct.
let album=null,photoFrom='rewards',photoMember='',photoOrder=1,photoBoard='';
function resetPhotos() {
  album=null;photoFrom='rewards';photoMember='';photoOrder=1;photoBoard='';
}
function checkPhotos(data,command) {
  const invalid=()=>{throw Error('VERSION');};
  if(!data||data.version!==catalog.version||!num(data.revision)||!num(data.diamonds)||
    !num(data.ownedPieces)||!num(data.totalPieces)||!Array.isArray(data.pieces)||
    !Array.isArray(data.photos)||!['pending','trial'].includes(data.mode)||
    data.published!==0||data.completed!==0)invalid();
  const known=new Map(),owned=new Set();
  for(const m of catalog.members)for(const r of m.routes)for(const id of r.pieces) {
    if(typeof id!=='string'||!id||known.has(id))invalid();
    known.set(id,{member:m.id,route:r.id});
  }
  if(data.totalPieces!==known.size)invalid();
  for(const pair of data.pieces) {
    if(!pair||!Array.isArray(pair.ids)||pair.ids.length!==2)invalid();
    for(const id of pair.ids) {
      const origin=known.get(id);
      if(!origin||origin.member!==pair.member||origin.route!==pair.route||owned.has(id))invalid();
      owned.add(id);
    }
  }
  if(data.ownedPieces!==owned.size)invalid();
  if(data.mode==='pending') {
    if(data.layout!==null||data.photos.length||command||data.receipt!==null)invalid();
    return data;
  }
  if(!['A','B'].includes(data.layout))invalid();
  const columns=data.layout==='A'?4:3,rows=data.layout==='A'?6:4,total=columns*rows;
  const seen=new Set(),ordinals=new Set(),ids=new Set();
  for(const photo of data.photos) {
    const m=member(photo.member),key=photo.member+'-'+photo.order;
    if(!m||typeof photo.id!=='string'||!photo.id||ids.has(photo.id)||ordinals.has(key)||
      !num(photo.order)||photo.order<1||photo.order>m.routes.length*2/total||
      photo.columns!==columns||photo.rows!==rows||photo.total!==total||
      !Array.isArray(photo.slots)||photo.slots.length!==total||
      photo.canView!==false||photo.canDownload!==false||photo.amount!==5||
      !num(photo.count)||photo.complete!==(photo.count===total)||
      photo.claimable!==(photo.complete&&photo.claimedAt===null)||
      (photo.claimedAt!==null&&(!photo.complete||!num(photo.claimedAt))))invalid();
    ids.add(photo.id);ordinals.add(key);
    let count=0;
    for(const id of photo.slots) {
      if(id===null)continue;
      if(!owned.has(id)||seen.has(id)||known.get(id)?.member!==m.id)invalid();
      count++;seen.add(id);
    }
    if(count!==photo.count)invalid();
  }
  if(seen.size!==owned.size||data.photos.length*total!==known.size)invalid();
  if(command) {
    const r=data.receipt;
    if(!r||r.amount!==5||r.photoId!==command.photoId||!num(r.claimedAt)||
       typeof r.requestId!=='string'||!r.requestId||
       data.photos.find(p=>p.id===r.photoId)?.claimedAt!==r.claimedAt)invalid();
  } else if(data.receipt!==null)invalid();
  return data;
}
function openPhotos() {
  if(!['collection','rewards'].includes(modal))return;
  if(photoBoard!==state.active) {
    resetPhotos();photoBoard=state.active;photoMember=board().member;
  }
  photoFrom=modal;
  if(photoFrom==='collection')bookY=sheet.querySelector('.sticker-grid').scrollTop;
  else scrollAt=sheet.querySelector('.scroll').scrollTop;
  syncPhotos();
}
function leavePhotos() {
  album=null;
  if(photoFrom==='collection') {
    if(book?.revision!==state.revision||book.diamonds!==state.diamonds)syncCollection();
    else showBook();
  } else rewards();
}
function waitingPieces(m) {
  const pairs=album.pieces.filter(x=>x.member===m.id);
  const badges=m.routes.filter(r=>pairs.some(pair=>pair.route===r.id)).map(r=>
    `<div class="row">${medal('piece')}<span><strong>${r.order}. ${esc(r.title)}</strong><small>조각 2개 보관 중</small></span></div>`).join('');
  return `<div class="photo-wait stack">${icon('piece')}<b>사진 승인 대기 중</b>
    <small>사진이 공개되기 전에도 모은 조각은 보관돼요.</small></div>
    <div class="line"><strong>${esc(m.name)} · 모은 조각 ${pairs.length*2}개</strong></div>
    <div class="pair-list">${badges||body('여행에서 11단계 조각과 좌상단 조각을 합쳐 보세요.')}</div>`;
}
function trialPieces(m,status) {
  const photos=album.photos.filter(p=>p.member===m.id).sort((a,b)=>a.order-b.order);
  const current=photos.find(p=>p.order===photoOrder)||photos[0];
  photoOrder=current.order;
  const tabs=photos.map(p=>button('photo-board',`${p.order}번 <small>${p.count}/${p.total}</small>`,'',p.order,false,
      `aria-pressed="${p===current}"`)).join('');
  const cells=current.slots.map((id,i)=>`<span role="img" data-photo-slot="${i+1}" class="${id===null?'blank':'held'}"
    aria-label="${i+1}번 ${id===null?'빈칸':'수집'}"><b>${i+1}</b>${id===null?'':icon('star')}</span>`).join('');
  const reward=current.claimable?button('photo-claim',icon('diamond')+' 검수 보상 '+current.amount+'개 받기','primary',current.id):
    current.complete?'<b class="tag center">검수 보상 수령 완료</b>':'';
  return `<div class="line"><span class="tag">${album.layout}안 · 배치 검수</span><small>사진 승인 대기 중</small></div>
    <div class="controls photo-tabs">${tabs}</div>
    <div class="line"><strong class="grow">${current.complete?'배치 완료':'조각'} ${current.count}/${current.total}</strong>
      <small>검수용 무료 다이아 ${album.diamonds}개</small></div>
    <div class="photo-grid cols-${current.columns}" aria-label="${current.columns}열 ${current.rows}행 배치">${cells}</div>
    ${reward}${status?`<small role="status">${esc(status)}</small>`:''}`;
}
function showPhotos(status='') {
  const m=member(photoMember)||activeMember();photoMember=m.id;
  const tabs=catalog.members.map(x=>button('photo-member',esc(x.name),'',x.id,false,`aria-pressed="${x===m}"`)).join('');
  popup('photos','포토피스북',`<div class="photo-stack">
    <div class="line"><strong class="grow">공개 사진 ${album.completed}/${album.published}</strong>
      <small>전체 조각 ${album.ownedPieces}/${album.totalPieces}</small>
      ${iconButton('photo-retry','refresh','선택한 사진 다시 읽기','plain')}</div>
    <div class="tabs">${tabs}</div>
    ${album.mode==='trial'?trialPieces(m,status):waitingPieces(m)}</div>`);
}

// F02 / T30. Only QA text and empty layout regions are supported in this review build.
// A publication, a viewing period and a permission to export are different records.
const cardTypes={fandom:'팬덤',idol:'아이돌',album:'앨범',character:'캐릭터'};
const cardFields={fandom:'usage',idol:'person',album:'song',character:'pose'};
// F04/T31 local QA. Only the garden issues serials. Match receipts against
// wallet entries and card ownership before requesting the next box.
const drawEnabled=local&&location.search==='?draw=1',drawApi=api+'/card-draw';
const drawCardId=id=>typeof id==='string'&&/^QA_FAN-0[12]$/.test(id);
const drawTxn=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const drawLauncher=()=>button('card-draw',icon('box')+' 콩방울 상자 · 기록','draw-launch');
let drawSession=null,drawTimer;
function clearDraw(){clearTimeout(drawTimer);drawSession=null;}
function leaveDraw(){
  const from=drawSession?.from;
  clearDraw();
  if(from==='rewards')rewards();else closeModal();
  (from==='rewards'?sheet:scene).querySelector('[data-action=card-draw]')?.focus({preventScroll:true});
}
function pauseDraw(){
  clearTimeout(drawTimer);
  if(!drawSession||busy)return;
  drawSession.data=null;
  popup('draw-check','기록을 다시 확인해요',body('카드 공개 기간과 계정 정보를 다시 읽어 주세요.')+
    button('draw-retry','현재 기록 확인','primary'));
}
function checkDraw(x){
  const bad=()=>{throw Error('DRAW_INVALID');};
  if(!x||x.version!=='QA_DRAW_V1'||!['trial','pending'].includes(x.mode)||
    ![x.serverTime,x.validUntil,x.revision,x.paid,x.free,x.total,x.portalRevision,x.gardenRevision,
      x.harvested,x.carried,x.earned,x.opened,x.remaining,x.available].every(num)||
    x.paid+x.free!==x.total||x.available>2||x.required!==50||x.carried!==x.harvested%x.required||
    x.earned!==Math.floor(x.harvested/x.required)||x.opened+x.remaining!==x.earned||
    ![x.receipts,x.direct,x.links].every(Array.isArray)||x.receipts.length!==x.opened||
    (x.mode==='trial'?(x.validUntil<=x.serverTime||x.links.length!==2):x.links.length||x.available))bad();
  const ids=new Set(),cards=new Set(),stamps=new Set();
  for(const [i,r] of x.receipts.entries()){
    if(!r||r.box!==i+1||!num(r.openedAt)||r.openedAt>x.serverTime||!/^QA_[\w-]{1,54}$/.test(r.version)||
      typeof r.exhausted!=='boolean'||!num(r.diamonds)||r.diamonds>2||
      (r.card!==null?(!/^QA_[\w-]{1,54}$/.test(r.card)||r.diamonds||r.exhausted||r.grantId!==null||cards.has(r.card)):
        (!r.diamonds||(r.exhausted&&r.diamonds!==1)))||
      (r.version===x.version&&(!r.requestId||(r.card?!drawCardId(r.card):!r.exhausted)))||
      (r.requestId&&r.diamonds&&!r.grantId))bad();
    for(const id of [r.requestId,r.grantId]){
      if(id===null)continue;
      if(!drawTxn(id)||ids.has(id))bad();
      ids.add(id);
    }
    if(r.card)cards.add(r.card);
  }
  const first=catalog.members[0].routes[0];
  for(const [i,l] of x.links.entries()){
    if(l?.route!==first.id||l.level!==i+1||l.stamp!==first.itemIds[i]||l.card!=='QA_FAN-01')bad();
  }
  for(const d of x.direct){
    if(!d||d.card!=='QA_FAN-01'||!first.itemIds.slice(0,2).includes(d.stamp)||stamps.has(d.stamp)||
      !catalog.members.some(m=>m.routes.some(r=>r.id===d.route&&r.itemIds.includes(d.stamp)))||
      !['new','duplicate'].includes(d.status)||!num(d.at)||d.at>x.serverTime)bad();
    stamps.add(d.stamp);
    if(d.status==='new'){if(cards.has(d.card))bad();cards.add(d.card);}
  }
  return x;
}
function drawWallet(x,w){
  if(!w||w.revision!==x.revision||w.paid!==x.paid||w.free!==x.free||w.total!==x.total||
    !Array.isArray(w.entries)||!w.period||!['from','to'].every(k=>/^\d{4}-\d\d-\d\d$/.test(w.period[k]))||
    !num(w.serverTime))throw Error('DRAW_WALLET');
  const today=new Date(w.serverTime).toISOString().slice(0,10);
  if(w.period.from>today||w.period.to<today)throw Error('DRAW_WALLET');
  const entries=new Map();
  for(const e of w.entries.filter(e=>e.source==='harvest')){
    if(entries.has(e.sourceId))throw Error('DRAW_WALLET');
    entries.set(e.sourceId,e);
  }
  for(const r of x.receipts){
    if(!r.grantId)continue;
    const day=new Date(r.openedAt).toISOString().slice(0,10);
    if(day<w.period.from||day>w.period.to)continue;
    const e=entries.get(String(r.box));
    if(!e||e.id!==r.grantId||e.at!==r.openedAt||e.free!==r.diamonds||e.paid!==0||
      e.kind!=='credit'||e.status!=='confirmed')throw Error('DRAW_WALLET');
  }
}
async function drawSnapshot(old){
  const start=performance.now(),x=checkDraw(await request(drawApi));
  if(x.portalRevision<state.revision||old&&(x.revision<old.revision||x.gardenRevision<old.gardenRevision||
    x.portalRevision<old.portalRevision||x.opened<old.opened||old.receipts.some((r,i)=>
      ['card','diamonds','exhausted','openedAt','grantId','requestId','version'].some(k=>x.receipts[i][k]!==r[k]))))
    throw Error('DRAW_CHANGED');
  const wallet=await request('/daily/wallet');
  drawWallet(x,wallet);
  x.fronts=new Map();
  if(x.mode==='trial'){
    const data=await request(cardApi),list=checkCards(data).filter(c=>drawCardId(c.id));
    if(data.mode!=='trial'||list.length!==2||list.filter(c=>!c.owned).length!==x.available)throw Error('DRAW_CHANGED');
    for(const c of list)if(c.owned){
      if(c.validUntil!==x.validUntil)throw Error('DRAW_CHANGED');
      x.fronts.set(c.id,c);
    }
    if(x.receipts.some(r=>r.version===x.version&&r.card&&!x.fronts.has(r.card))||
       x.direct.some(d=>!x.fronts.has(d.card)))throw Error('DRAW_CHANGED');
    x.deadline=start+x.validUntil-Math.max(data.serverTime,x.serverTime,wallet.serverTime);
    if(x.deadline<=performance.now())throw Error('DRAW_CHANGED');
  }
  return x;
}
function drawStatus(x){
  return '<div class="draw-balance" data-draw-total="'+x.total+'">'+icon('diamond')+
    '<strong>잔액 '+x.total+'D</strong><small>무료 '+x.free+' · 유료 '+x.paid+'</small></div>';
}
function drawDirect(x){
  const first=catalog.members[0].routes[0];
  const rows=x.direct.map(d=>{
    const r=catalog.members.flatMap(m=>m.routes).find(route=>route.id===d.route);
    const label=esc(r.title)+' · '+esc(r.items[r.itemIds.indexOf(d.stamp)]);
    return '<div data-direct="'+d.status+'"><small>'+label+'</small><b>'+
      (d.status==='new'?'카드 1장 획득':'이미 보유 · 추가 지급 없음')+'</b></div>';
  });
  if(!rows.length&&x.links.length)rows.push('<small>'+esc(first.title)+'에서 1·2단계 스탬프를 모아 보세요. 같은 카드에 연결돼 있어요.</small>');
  if(!rows.length)return '';
  const linked=x.direct[0]?.card;
  return '<section class="draw-direct"><h3>'+icon('stamp')+' 스탬프 연결</h3>'+rows.join('')+
    (x.fronts.has(linked)?button('draw-card','연결 카드 보기','',linked):'')+'</section>';
}
function drawBoxView(s,x){
  const active=x.mode==='trial',ok=active&&x.remaining>0;
  const status=active?(x.remaining?'열 수 있는 상자':'남은 상자'):'개봉 기간 밖';
  const note=!active?'보관된 기록만 볼 수 있어요.':(x.available?'미보유 카드 '+x.available+'종이 남았어요.':'미보유 카드 소진 · 일반 추첨 대신 1D씩 받아요.');
  popup('draw-box','콩방울 상자',
    '<div class="draw-silo">'+icon('box')+'<div><small>'+status+'</small><b data-remaining="'+x.remaining+'">'+x.remaining+'개</b></div>'+
    '<small>누적 '+x.earned+'개<br>개봉 '+x.opened+'개</small></div>'+
    '<div class="draw-meter">다음 상자까지 '+(x.required-x.carried)+'개<small>콩방울 '+x.carried+' / '+x.required+'</small>'+
    '<progress aria-label="콩방울" max="'+x.required+'" value="'+x.carried+'"></progress></div>'+
    '<p class="draw-note">'+note+'</p>'+
    controls(button('draw-open','1개 열기','primary','',!ok),
      button('draw-all','모두 열기 · '+x.remaining,'secondary','',!ok||x.remaining<2))+
    controls(button('draw-history','개봉 기록 · '+x.opened,'','',!x.opened),button('draw-retry','새로고침'))+
    drawStatus(x)+drawDirect(x)+'<small>로컬 검수용 가상 카드와 다이아예요.</small>');
}
function drawResults(s,x){
  const results=x.receipts.slice(s.first-1,s.last),cards=results.filter(r=>r.card);
  const sum=results.reduce((total,r)=>total+r.diamonds,0);
  const rows=results.filter(r=>s.filter==='all'||(s.filter==='card'?r.card:r.diamonds)).map(r=>{
    const card=r.version===x.version&&x.fronts.get(r.card);
    const label=card?'새 카드 · '+koTitle(card):r.card?'카드 1장':(r.exhausted?'소진 대체 · ':'')+'무료 '+r.diamonds+'D';
    return button('draw-receipt',medal(r.card?'card':'diamond')+'<span><small>'+r.box+'회차</small><b>'+label+
      '</b></span>'+'<b aria-hidden="true">›</b>','row draw-line',r.box,false,'data-box="'+r.box+'"');
  }).join('');
  const tabs=['all','card','diamond'].map(k=>button('draw-filter',categories[k],'',k,false,'aria-pressed="'+(k===s.filter)+'"')).join('');
  const fronts=s.filter==='diamond'?'':cards.filter(r=>r.version===x.version&&x.fronts.has(r.card))
    .map(r=>button('draw-card',icon('card')+'<b>'+koTitle(x.fronts.get(r.card))+'</b><span>'+esc(r.card)+'</span>','draw-front',r.card)).join('');
  popup('draw-result','개봉 결과',cap((s.first===s.last?s.first:s.first+'~'+s.last)+'회차 · '+results.length+'개 확인')+
    '<div class="draw-summary" data-count="'+results.length+'"><strong>'+icon('card')+' 카드 '+cards.length+'장</strong>'+
    '<strong>'+icon('diamond')+' 무료 +'+sum+'D</strong></div>'+
    (fronts?'<div class="draw-fronts">'+fronts+'</div>':'')+
    controls(tabs)+'<div class="scroll draw-lines">'+(rows||body('해당하는 결과가 없어요.'))+'</div>'+
    drawStatus(x)+controls(button('draw-history','전체 기록'),button('draw-back','상자로'),button('draw-confirm','확인','primary'))+
    '<small>검수 전용 · 상자 '+x.remaining+'개 남음</small>');
  sheet.querySelector('.draw-lines').scrollTop=s.scroll;
}
function showDraw(){
  const s=drawSession,x=s.data;
  clearTimeout(drawTimer);
  if(x.mode==='trial'){
    const left=x.deadline-performance.now();
    if(left<=0){pauseDraw();return;}
    drawTimer=setTimeout(pauseDraw,Math.min(2147483647,Math.ceil(left)));
  }
  if(s.first)drawResults(s,x);else drawBoxView(s,x);
  sheet.scrollTop=s.offset;
}
function drawSelect(first=0,last=0){
  Object.assign(drawSession,{first,last,filter:'all',scroll:0,offset:0});
}
function drawAction(action,v){
  if(pending||busy||!drawEnabled)return;
  if(action==='card-draw'&&(!modal||modal==='rewards')){
    if(modal==='rewards')scrollAt=sheet.querySelector('.scroll').scrollTop;
    clearDraw();drawSession={from:modal,data:null,lost:null};
    drawSelect();loadDraw();return;
  }
  if(!drawSession||!modal.startsWith('draw-'))return;
  if(action==='draw-confirm'||action==='close'){leaveDraw();return;}
  if(action==='draw-retry'){loadDraw();return;}
  const s=drawSession,x=s.data;
  if(!x)return;
  if(x.mode==='trial'&&performance.now()>=x.deadline){pauseDraw();return;}
  if(action==='draw-card'&&x.fronts.has(v)){
    clearTimeout(drawTimer);s.scroll=sheet.querySelector('.draw-lines')?.scrollTop||0;s.offset=sheet.scrollTop;
    openCards(v);return;
  }
  if(action==='draw-history'&&x.opened){drawSelect(1,x.opened);loadDraw();return;}
  if(action==='draw-back'){drawSelect();loadDraw();return;}
  if(modal==='draw-box'&&x.mode==='trial'&&x.remaining&&['draw-open','draw-all'].includes(action)){
    loadDraw(action==='draw-open'?1:x.remaining);return;
  }
  if(modal!=='draw-result')return;
  if(action==='draw-filter'&&['all','diamond','card'].includes(v)){
    s.filter=v;s.scroll=s.offset=0;showDraw();
    sheet.querySelector('[data-action=draw-filter][aria-pressed=true]')?.focus({preventScroll:true});
  }
  if(action==='draw-receipt'&&x.receipts[Number(v)-1]){drawSelect(Number(v),Number(v));showDraw();}
}
async function loadDraw(count=0){
  if(!drawEnabled||busy||pending||!drawSession)return;
  const s=drawSession,old=s.data,gen=generation;
  clearTimeout(drawTimer);
  busy=true;app.inert=sheet.inert=true;app.setAttribute('aria-busy','true');document.body.setAttribute('aria-busy','true');
  let failure='';
  const progress=(n=0)=>popup('draw-wait','콩방울 상자',
    '<p role="status" data-processing>'+(!n?'서버 기록을 확인하고 있어요.':n+' / '+count+'개 · 개봉 결과 확인 중')+'</p>',true);
  const stable=()=>{if(gen!==generation||document.hidden)throw Error('DRAW_CHANGED');};
  progress();
  try{
    await verify();
    let x=await drawSnapshot(old);
    stable();
    if(s.lost){
      // Read only. A different request winning the same serial is history, never our reward.
      const {first,box,id}=s.lost;
      const last=x.receipts[box-1]?.requestId===id?box:box-1;
      if(last>=first)drawSelect(first,last);else drawSelect();
      s.lost=null;
    }
    if(s.last>x.opened)throw Error('DRAW_CHANGED');
    if(count){
      if(!old||x.opened!==old.opened||x.remaining!==old.remaining||x.gardenRevision!==old.gardenRevision||
        x.portalRevision!==old.portalRevision||x.mode!=='trial'||x.available!==old.available||
        x.validUntil!==old.validUntil||count>x.remaining)throw Error('DRAW_CHANGED');
      const first=x.opened+1;
      for(let n=1;n<=count;n++){
        stable();
        if(x.mode!=='trial'||performance.now()>=x.deadline)throw Error('DRAW_CHANGED');
        const box=first+n-1,id=crypto.randomUUID();
        s.lost={first,box,id};
        progress(n);
        await request('/daily/garden',JSON.stringify({action:'openHarvestBox',box,revision:x.gardenRevision,requestId:id}));
        const next=await drawSnapshot(x),r=next.receipts[box-1];
        if(!r||r.requestId!==id||r.version!==x.version||next.opened!==box||
          next.gardenRevision!==x.gardenRevision+1||next.portalRevision!==x.portalRevision||
          next.revision!==x.revision+Number(!!r.diamonds)||next.paid!==x.paid||
          next.free!==x.free+r.diamonds||next.harvested!==x.harvested||
          (x.available===0?!r.exhausted:!r.card||x.fronts.has(r.card)))throw Error('DRAW_CHANGED');
        x=next;
        await verify();stable();
        s.lost=null;drawSelect(first,box);
      }
    }
    await verify();stable();
    s.data=x;
    if(state.revision===x.portalRevision)state.diamonds=x.free;
  }catch(e){
    failure=e.message||'DRAW_ERROR';
    if(failure==='AUTH')forget();
  }finally{
    busy=false;app.inert=sheet.inert=false;app.setAttribute('aria-busy','false');document.body.removeAttribute('aria-busy');
  }
  if(failure==='AUTH'){
    closeModal();page='blocked';delete app.dataset.revision;app.dataset.screen='blocked';
    scene.innerHTML='<section class="pane stack">'+title('로그인 상태가 바뀌었어요')+
      body('현재 계정의 기록을 다시 확인해 주세요.')+button('retry','다시 연결','primary')+'</section>';
    return;
  }
  if(count&&failure!=='AUTH'&&'BroadcastChannel' in window){
    // A lost response may have committed as well. Never relay balances, identities or commands.
    try{
      const channel=new BroadcastChannel('uniz-garden-review');
      channel.postMessage('boxes');channel.close();
    }catch{ /* A visibility change also refreshes the garden. */ }
  }
  if(s!==drawSession)return;
  if(failure){
    popup('draw-error','개봉 기록 확인',body(s.lost?'여기서 멈췄어요. 이미 열린 상자는 다시 열지 않고 결과를 확인할게요.':
      '계정과 상자 기록을 대조하지 못했어요. 최신 기록을 다시 확인해 주세요.')+
      button('draw-retry','기록만 다시 읽기','primary'));return;
  }
  showDraw();
}

const cardApi=api+'/cards';
let deck=null,expireTimer;
const trialId=id=>typeof id==='string'&&/^QA_[A-Z0-9_-]{1,64}$/.test(id);
const cleanText=s=>typeof s==='string'&&s.length>0&&s.length<=1200&&!/(?:https?:|data:|javascript:|file:|<[^>]*>)/i.test(s);
const koTitle=item=>esc(item.title.replace(/\\n/g,'\n'));
const deckTime=()=>deck.time+Math.max(0,performance.now()-deck.at);
function clearDeck() {clearTimeout(expireTimer);deck=null;}
function assertLayout(x) {
  if(!cleanText(x.title)||!num(x.faces)||!num(x.validUntil)||x.title.includes('/n')||x.title.replace(/\\n/g,'\n').split('\n').length>2)throw Error('VERSION');
  const ok=x.type==='idol'?
    ((x.visual==='none'&&x.faces===0)||(x.visual==='faces'&&[1,2].includes(x.faces))||(x.visual==='group'&&x.faces===0)):
    x.visual===({fandom:'none',album:'jacket',character:'pose'})[x.type]&&x.faces===0;
  if(!ok)throw Error('VERSION');
}
function checkCards(data) {
  if(!data||data.version!=='portal-cards-lab-1'||!num(data.serverTime)||!num(data.archived)||
     data.published!==0||data.owned!==0||!['pending','trial'].includes(data.mode)||
     !Array.isArray(data.cards)||(data.mode==='pending'&&data.cards.length))throw Error('VERSION');
  const seen=new Set();
  return data.cards.map(x=>{
    if(!x||!trialId(x.id)||seen.has(x.id)||!Object.hasOwn(cardTypes,x.type)||typeof x.owned!=='boolean')throw Error('VERSION');
    seen.add(x.id);
    const metadata={id:x.id,type:x.type,owned:x.owned};
    if(!x.owned)return metadata;
    assertLayout(x);
    if(x.validUntil<=data.serverTime)throw Error('EXPIRED');
    return {...metadata,title:x.title,visual:x.visual,faces:x.faces,validUntil:x.validUntil};
  });
}
function checkCardRights(data,id) {
  if(!data||data.id!==id||!num(data.serverTime)||!num(data.validUntil)||
    !['saveUntil','shareUntil'].every(k=>data[k]===null||num(data[k])))throw Error('VERSION');
  if(data.validUntil<=data.serverTime)throw Error('EXPIRED');
  const rights={validUntil:data.validUntil};
  // Never accept a URL, media blob, signature or source action from this endpoint.
  for(const [key,until] of [['canSave','saveUntil'],['canShare','shareUntil']]) {
    rights[until]=data[key]===true&&data[until]>data.serverTime?Math.min(data.validUntil,data[until]):0;
  }
  return rights;
}
function checkCard(data,meta) {
  if(data?.type!==meta.type||data.id!==meta.id||!meta.owned)throw Error('VERSION');
  const rights=checkCardRights(data,meta.id);
  assertLayout(data);
  const field=cardFields[data.type],fields=['reading','meaning','body','sourceLabel',field];
  if(!fields.every(key=>cleanText(data[key])))throw Error('VERSION');
  return {...meta,...rights,title:data.title,visual:data.visual,faces:data.faces,
    reading:data.reading.replace(/^\[|\]$/g,''),meaning:data.meaning,body:data.body,source:data.sourceLabel,extra:data[field]};
}
function openCards(id='') {
  if(!['rewards','collection','card','draw-box','draw-result'].includes(modal))return;
  if(modal==='collection')bookY=sheet.querySelector('.sticker-grid').scrollTop;
  if(modal==='rewards')scrollAt=sheet.querySelector('.scroll').scrollTop;
  clearDeck();
  deck={from:modal,type:'fandom',direct:!!id,offset:0,english:false,detail:null,list:[],
    mode:'pending',archived:0,time:0,at:performance.now(),selected:id};
  readCard('list',id);
}
function backCards() {
  if(!deck)return;
  if(modal==='deck-share'){drawItem('공유 시험을 취소했어요.');return;}
  if(!deck.direct&&['deck-detail','deck-error','deck-expired'].includes(modal)&&deck.list.length) {
    deck.detail=null;deck.selected='';drawCards();return;
  }
  const source=deck.from;clearDeck();
  if(drawEnabled&&source.startsWith('draw-')){loadDraw();return;}
  if(source==='collection')showBook();
  else if(source==='card'){closeModal();celebrate();}
  else rewards();
}
function cardTabs() {
  const tabs=Object.entries(cardTypes).map(([kind,label])=>button('card-type',label,'',kind,false,
    `aria-pressed="${kind===deck.type}"`)).join('');
  return `<div class="controls card-tabs">${tabs}</div>`;
}
function region(item) {
  // No linked artwork. These shapes indicate the space reserved for each treatment.
  if(item.visual==='none')return '';
  if(item.visual==='faces') {
    return `<div class="faces" aria-label="얼굴 ${item.faces}명 표시 영역">${Array.from({length:item.faces},(_,i)=>`<span>인물 ${i+1}</span>`).join('')}</div>`;
  }
  const label={group:'그룹 사진',jacket:'앨범 재킷',pose:'전신 포즈'}[item.visual];
  return `<div class="qa-art ${item.visual}">${label}<small>승인 대기</small></div>`;
}
function expireDeck(message='열람 기간이 끝났어요. 보유 기록은 유지돼요.') {
  clearTimeout(expireTimer);
  deck.detail=null;deck.list=[];deck.retry='list';deck.selected='';
  popup('deck-expired','카드 열람 종료',body(message)+button('card-refresh','공개 목록 확인'));
}
function armCardExpiry() {
  clearTimeout(expireTimer);
  if(!deck)return;
  const now=deckTime(),item=deck.detail,limits=[];
  for(const entry of deck.list)if(entry.owned)limits.push(entry.validUntil);
  if(item) {
    limits.push(item.validUntil);
    if(item.saveUntil>now)limits.push(item.saveUntil);
    if(item.shareUntil>now)limits.push(item.shareUntil);
  }
  if(!limits.length)return;
  expireTimer=setTimeout(()=>{
    if(!deck)return;
    const t=deckTime();
    if(deck.detail?.validUntil<=t||deck.list.some(x=>x.owned&&x.validUntil<=t)){expireDeck();return;}
    if(busy){expireTimer=setTimeout(armCardExpiry,100);return;}
    if(deck.detail) {
      if(modal==='deck-share'&&t<deck.detail.shareUntil)armCardExpiry();
      else drawItem('사용 기간이 지난 동작을 숨겼어요.');
    }else armCardExpiry();
  },Math.min(2147483647,Math.max(1,Math.ceil(Math.min(...limits)-now))));
}
function drawCards() {
  const list=deck.list.filter(x=>x.type===deck.type),held=list.filter(x=>x.owned).length;
  if(deck.list.some(x=>x.owned&&x.validUntil<=deckTime())){expireDeck();return;}
  const rows=list.map((item,i)=>item.owned?
    button('card-item',`<span class="card-thumb ${item.type}">${i+1}</span><span><small>${cardTypes[item.type]} · 검수 ${i+1}</small><b class="card-title">${koTitle(item)}</b></span>${icon('next')}`,'row',item.id):
    `<div class="row unavailable"><span class="card-thumb">?</span><span><b>미보유 카드</b><small>수집하면 내용을 볼 수 있어요.</small></span></div>`).join('');
  const hint=deck.mode==='trial'?'임시 문안 · 시험 보유 '+held+'/'+list.length:'정식 카드 승인 대기 중';
  const archive=deck.archived?body('공개가 끝난 보유 기록 '+deck.archived+'장'):'';
  popup('deck-list','카드북',cardTabs()+
    `<div class="line"><strong class="grow">공개 0/0</strong><small>${hint}</small></div>
    <div class="card-list">${rows||body('공개된 카드가 없어요.')}</div>`+archive+button('card-refresh','목록 다시 읽기'));
  sheet.querySelector('.card-list').scrollTop=deck.offset;armCardExpiry();
}
function drawItem(note='') {
  const item=deck.detail,now=deckTime();
  if(!item||now>=item.validUntil){expireDeck();return;}
  const tag=cardTypes[item.type],heading=`<div class="card-heading"><h2 class="card-title">${koTitle(item)}</h2>
    <small>[${esc(item.reading)}]</small></div>`;
  const art=region(item),front=item.type==='character'?art+heading:heading+art;
  const caption={fandom:'용례',idol:'인물',album:'곡',character:'포즈'}[item.type];
  const labels={fandom:'용어 해설',idol:'유래',album:'맥락',character:'멘트'};
  const actions=[];
  if(item.saveUntil>now)actions.push(button('card-save','시험 문안 저장'));
  if(item.shareUntil>now)actions.push(button('card-share','공유 시험'));
  const status=note?`<small role="status">${esc(note)}</small>`:'';
  popup('deck-detail','카드 정보',
    (deck.direct?'':cardTabs())+
    `<div class="qa-card ${item.type}">
      <div class="line"><small class="grow">검수용 · ${tag} · ${esc(item.id)}</small>${button('card-lang',deck.english?'한글':'EN')}</div>
      ${front}<div class="card-copy">
      ${deck.english?`<b lang="en">${esc(item.meaning)}</b>`:''}
      <p><strong>${caption}</strong> ${esc(item.extra)}</p>
      <p><strong>${labels[item.type]}</strong> ${esc(item.body)}</p>
      <small>출처 · ${esc(item.source)}</small>
      </div></div>${status}`+
      (actions.length?controls(...actions):'')+button('close',deck.direct?'이전 화면으로':'목록으로','primary'));
  armCardExpiry();
}
function sharePreview() {
  const x=deck.detail;
  if(deckTime()>=x.shareUntil){drawItem('공유 허용 기간이 끝났어요.');return;}
  popup('deck-share','공유 시험',`<div class="pane stack"><strong class="card-title">${koTitle(x)}</strong>
    ${body(esc(x.meaning))}</div>`+body('임시 문안 미리보기예요. 외부로 보내지 않아요.')+
    button('close','공유 취소','primary'));
  armCardExpiry();
}
function saveTrialText() {
  const x=deck.detail;
  if(deckTime()>=x.saveUntil){drawItem('저장 허용 기간이 끝났어요.');return;}
  // This is the only export. No image or web address is accepted or fetched.
  let url;
  try {
    const text=['UNIZ 검수 전용',x.title,x.meaning,x.extra,x.body,x.source].join('\n');
    url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.download=x.id+'.txt';link.href=url;link.click();
    drawItem('검수용 문안 저장을 요청했어요.');
  } catch {drawItem('브라우저에서 문안 저장을 허용하지 않았어요.');}
  finally {if(url)setTimeout(()=>URL.revokeObjectURL(url),5000);}
}
async function readCard(task,id='') {
  if(!deck||busy||pending||!local)return;
  const current=deck,at=generation;
  let failure='';
  busy=true;app.inert=sheet.inert=true;app.setAttribute('aria-busy','true');document.body.setAttribute('aria-busy','true');
  if(task==='list'||task==='item')popup('deck-loading','카드북',body('보유 기록을 확인하고 있어요.'),true);
  try {
    // Rare reads recheck identity before exposing protected copy or an action.
    await verify();
    if(task==='list') {
      const began=performance.now(),data=await request(cardApi);
      current.list=checkCards(data);current.time=data.serverTime;current.at=began;
      current.archived=data.archived;current.mode=data.mode;current.detail=null;
      if(id)task='item';
    }
    if(task==='item') {
      const meta=current.list.find(x=>x.id===id&&x.owned);
      if(!meta)throw Error('UNPUBLISHED');
      current.type=meta.type;current.selected=id;
      const began=performance.now(),data=await request(cardApi+'/'+encodeURIComponent(meta.id));
      current.detail=checkCard(data,meta);current.time=data.serverTime;current.at=began;
    }
    if(task==='share'||task==='save') {
      if(!current.detail||current.detail.id!==id||current.detail.validUntil<=deckTime())throw Error('EXPIRED');
      const began=performance.now(),rights=await request(cardApi+'/'+encodeURIComponent(id)+'/rights');
      const permission=checkCardRights(rights,id);
      current.detail={...current.detail,...permission};current.time=rights.serverTime;current.at=began;
    }
    if(at!==generation||task==='share'||task==='save'||performance.now()-current.at>1200)await verify();
  } catch(e) {
    failure=e.status===404?'UNPUBLISHED':e.message;
    if(failure==='AUTH')forget();
  } finally {
    busy=false;app.inert=sheet.inert=false;app.setAttribute('aria-busy','false');document.body.removeAttribute('aria-busy');
  }
  if(failure==='AUTH') {
    closeModal();page='blocked';delete app.dataset.revision;app.dataset.screen='blocked';
    scene.innerHTML=`<section class="pane stack">${title('로그인 상태가 바뀌었어요')}${body('현재 계정으로 여행 기록을 다시 확인해 주세요.')}${button('retry','다시 연결','primary')}</section>`;
    return;
  }
  if(deck!==current)return;
  if(failure==='EXPIRED'||failure==='UNPUBLISHED') {
    expireDeck('지금은 이 카드의 내용을 볼 수 없어요. 보유 기록은 유지돼요.');return;
  }
  if(failure) {
    if((task==='share'||task==='save')&&current.detail) {
      current.detail.saveUntil=current.detail.shareUntil=0;
      drawItem('권한을 확인하지 못해 저장과 공유를 숨겼어요. 카드를 다시 열어 주세요.');return;
    }
    current.retry=task;current.selected=id;current.detail=null;
    popup('deck-error','카드 정보',body('내용을 확인할 수 없어요. 같은 화면을 다시 읽어 주세요.')+
      button('card-refresh','다시 읽기','primary'));return;
  }
  current.retry='';
  if(task==='list'){drawCards();return;}
  if(task==='share'){sharePreview();return;}
  if(task==='save'){saveTrialText();return;}
  drawItem();
}

function energy() {
  const p=progress(memberId),m=member(memberId),gain=100-p.energy;
  popup('energy',esc(m.name)+'의 여행 상자',
    `<div class="hero sky">${icon('box')}<h2>상자 ${p.boxes}개</h2>
    <small>신규 키링 ${p.keys%7}/7 · 총 ${p.keys}개</small></div>`+
    body('첫 키링을 제외하고 새 키링 7개마다 상자가 하나 생겨요. 같은 친구라면 다른 장소에서도 열 수 있어요.')+
    body(!gain?'행동력이 가득 차서 상자를 보관해요.':!p.boxes?'상자를 얻으면 여기서 행동력을 채울 수 있어요.':
      `상자 1개로 행동력을 ${gain}만큼 채워요.`)+
    button('claimBox',`상자 열기 · ${p.energy} → 100`,'primary',m.id,!gain||!p.boxes));
}
function settings() {
  popup('settings','여행 설정',body(esc(activeMember().name)+' · '+esc(route().title))+
    button('help','합성 방법')+button('ask-reset','처음부터 다시')+button('ask-leave','귀환석 사용'));
}
function canQuoteExpansion() {
  return num(state.pDiamonds)&&num(state.diamonds)&&num(state.pDiamonds+state.diamonds)&&num(state.expandCost)&&state.expandCost>0;
}
function ask(action) {
  const b=board(),r=route();
  let heading,description,label;
  switch(action) {
    case 'reset': {
      const count=b.cells.filter((c,i)=>c.level&&(i>0||c.level!==11)).length;
      const held=b.storage.filter(Boolean).length;
      heading='처음부터 다시 시작할까요?';
      description=body(`${esc(activeMember().name)} · ${esc(r.title)}의 물건 ${count}개${state.storageEnabled?'와 보관품 '+held+'개':''}를 지우고 처음 배치로 돌아가요.`)+
        body(`행동력과 다이아는 돌려받지 못해요. 키링과 사진, 열린 장소, 발견 기록${state.storageEnabled?', 확장한 칸':''}은 유지되고 오늘은 더 보충되지 않아요.`);
      label='초기화';break;
    }
    case 'discard':
      if(!movable(selected))return;
      heading='이 물건을 정리할까요?';
      description=body(`${b.cells[selected].level}단계 · ${esc(levelName(r,b.cells[selected].level))} 1개가 사라져요. 취소하면 그대로 남아요.`);
      label='정리';break;
    case 'leave':
      heading='진행을 저장하고 돌아갈까요?';
      description=body('거실에서 차원문을 다시 열면 이 장소를 이어서 탐험할 수 있어요.');
      label='귀환석 사용';break;
    case 'expand':
      if(!state.storageEnabled||!canQuoteExpansion()||b.complete)return;
      heading='보관함을 한 칸 더 열까요?';
      description=body(`${state.capacity}칸 → ${state.capacity+1}칸 · 모든 멤버에게 적용돼요.`)+
        body(`잔액 ${state.diamonds+state.pDiamonds}D · 유료 ${state.pDiamonds}D · 무료 ${state.diamonds}D`)+
        body(`필요 ${state.expandCost}D · 유료부터 사용`)+
        (state.diamonds+state.pDiamonds<state.expandCost?
          body(`${state.expandCost-state.diamonds-state.pDiamonds}D가 부족해요. 검수판에서는 충전할 수 없어요.`):
          body(`유료 ${Math.min(state.expandCost,state.pDiamonds)}D와 무료 ${Math.max(0,state.expandCost-state.pDiamonds)}D를 써요.`));
      label='한 칸 열기';break;
    default:return;
  }
  popup('ask-'+action,heading,description+controls(button('close','취소'),
    button(action,label,['discard','reset'].includes(action)?'danger':'primary','',action==='expand'&&state.diamonds+state.pDiamonds<state.expandCost)));
}
function storage(message='') {
  if(!state.storageEnabled)return;
  const b=board(),r=route(),used=b.storage.filter(Boolean).length;
  const slots=b.storage.map((n,i)=>button('take',n?icon(symbol(n))+n+'단계':'빈칸','l'+n,i,!n||b.complete,
    `aria-label="${i+1}번 ${n?esc(levelName(r,n))+' 꺼내기':'빈칸'}"`)).join('');
  popup('storage',`보관함 · ${used}/${state.capacity}`,
    (message?body(message):'')+`<div class="slots">${slots}</div>`+
    (b.complete?body('완성한 판은 보관품을 확인할 수만 있어요.'):
      body('보관품을 누르면 이 판의 첫 빈칸으로 돌아가요. 물건을 보관함 버튼에 끌어 넣어도 돼요.')+
      (movable(selected)?button('store',esc(levelName(r,b.cells[selected].level))+' 보관','primary','',used>=state.capacity):'')+
      (canQuoteExpansion()?button('ask-expand',icon('diamond')+`${state.expandCost}개로 한 칸 더 열기`):'')));
}
function rewards() {
  const list=board().rewards.filter(x=>category==='all'||x.kind===category);
  const tabs=['all','stamp','card','diamond'].map(k=>button('filter',categories[k],'',k,false,`aria-pressed="${category===k}"`)).join('');
  const rows=list.map(x=>button('reward',medal(x.kind)+`<span><small>${categories[x.kind]}</small>
    <b>${drawEnabled&&x.kind==='card'?'직접 연결 카드':esc(x.name)}</b></span>×${x.qty}`,'row',x.id)).join('');
  popup('rewards','획득 보상',cap(esc(activeMember().name)+' · '+esc(route().title))+
    controls(button('collection','스티커북','secondary'),button('cards','카드북'),button('photos','포토피스북'))+
    (drawEnabled?drawLauncher():'')+
    `<div class="controls">${tabs}</div><div class="scroll">${rows||body('아직 획득한 보상이 없어요.')}</div>`);
  sheet.querySelector('.scroll').scrollTop=scrollAt;
}
function rewardDetail(id,fromCard=false) {
  const item=board().rewards.find(x=>x.id===id);
  if(!item)return;
  if(!fromCard)scrollAt=sheet.querySelector('.scroll').scrollTop;
  if(item.kind==='card'){openCards(id);return;}
  const cls='hero';
  const sticker=item.kind==='diamond'&&item.id.startsWith('STICKER-');
  popup(fromCard?'card-detail':'detail',categories[item.kind]+' 상세',
    `<div class="${cls} ${theme(route())}">${icon(item.kind)}<h2>${esc(item.name)}</h2><b>×${item.qty}</b></div>`+
    body(esc(activeMember().name)+' · '+esc(route().title))+(sticker?body('키링을 처음 얻으면 스티커가 생겨요. 스티커북에서 수령 상태를 확인하세요.'):'')+button('close',fromCard?'축하 화면으로':'목록으로'));
}
function celebrate() {
  const b=board(),r=route(),next=nextRoute();
  const card=b.rewards.find(x=>x.kind==='card'&&!x.seen);
  if(afterCard) {
    const photo=afterCard==='photo';
    afterCard='';
    const info=photo?r.pieces.map((piece,i)=>`<div class="line">${medal('piece')}<span class="grow">사진 조각 ${i+1}<br><small>${esc(piece)}</small></span></div>`).join(''):'';
    const ready=next&&progress(b.member).unlocked>=next.order;
    const where=ready?body('다음 여행 · '+esc(next.title)):
      body('여행은 계속돼요. 다음 차원문이 열리길 기다리고 있어요.');
    const actions=card?button('continue','다음 보상 보기','primary'):
      (photo?'':button('continue','계속 탐험','primary'))+
      controls(ready?button('enter','다음 장소로','secondary',next.id):button('list','이전 장소 보기'),button('ask-leave','귀환석'));
    popup('milestone',photo?'사진을 완성했어요!':'키링을 얻었어요!',
      `<div class="hero ${theme(r)}">${icon(photo?'piece':'keyring')}<h2>${esc(photo?r.title:r.items[9]+' 키링')}</h2></div>`+
      info+where+actions);return true;
  }
  if(!card)return false;
  cardId=card.id;
  popup('card','카드를 얻었어요!',
    `<div class="cardart ${theme(r)}">${icon('card')}<h2>${drawEnabled?'직접 연결 카드':esc(card.name)}</h2><b>×${card.qty}</b></div>`+
    controls(button('view-card','카드 보기'),button('seen','확인 · 계속 탐험','primary',card.id)),true);
  return true;
}
function dismiss() {
  if(busy||modal==='card'||pending?.action==='sticker'||pending?.action==='photo')return;
  if(drawEnabled&&modal.startsWith('draw-')){leaveDraw();return;}
  if(modal.startsWith('deck-')){backCards();return;}
  if(modal==='photos'||modal==='photo-retry'){leavePhotos();return;}
  if(modal==='sticker-detail'){showBook();return;}
  if(['collection','sticker-retry'].includes(modal)){book=null;bookKeys=[];rewards();return;}
  if(modal==='detail'){rewards();return;}
  if(modal==='card-detail'||modal==='milestone'){closeModal();celebrate();return;}
  if(modal==='ask-expand'){storage();return;}
  closeModal();
}
function boardCommand(action,args={}) {
  if(!board()||page!=='play')return;
  return sync(action,{route:board().id,...args});
}
function drop(i,j) {
  if(!canDrop(i,j)){toast('같은 숫자나 열린 빈칸으로 옮겨 주세요.');return;}
  boardCommand('move',{from:i,slot:j});
}
function tap(i) {
  const b=board(),c=b.cells[i];
  if(b.complete){step(12);return;}
  if(selected===i){select(-1);return;}
  if(selected>=0&&canDrop(selected,i)){drop(selected,i);return;}
  if(!canSelect(i)) {
    toast(c.covered?'옆 칸에서 물건을 합쳐 가림막을 열어 주세요.':c.locked?'같은 숫자를 여기로 옮겨 잠금을 풀어 주세요.':'먼저 옮길 물건을 선택해 주세요.');
    return;
  }
  select(i);
  if(i>0&&c.level<=9&&!b.discovered?.includes(c.level))boardCommand('inspect',{slot:i});
}
function storeItem(i) {
  if(!state.storageEnabled||!movable(i))return;
  if(!board().storage.includes(0)){select(i);storage('보관함이 가득 찼어요.');return;}
  boardCommand('store',{slot:i});
}
function act(action,v) {
  if(busy||!local)return;
  if(drawEnabled&&(action==='card-draw'||modal.startsWith('draw-'))){drawAction(action,v);return;}
  switch(action) {
    case 'retry':case 'reload':sync();break;
    case 'begin':sync('begin');break;
    case 'next':if(shot+1<5){shot++;render();}else show('gifts');break;
    case 'skip':show('gifts');break;
    case 'home':show('home');break;
    case 'list':listY=0;show('list');break;
    case 'back':case 'play':memberId=board().member;show('play');break;
    case 'member':memberId=v;listY=0;render();break;
    case 'route':destination(v);break;
    case 'enter':sync('enter',{route:v});break;
    case 'close':case 'continue':dismiss();break;
    case 'energy':energy();break;
    case 'claimBox':sync('claimBox',{member:v});break;
    case 'help':help();break;
    case 'step':step(Number(v));break;
    case 'settings':settings();break;
    case 'ask-reset':case 'ask-leave':case 'ask-discard':case 'ask-expand':ask(action.slice(4));break;
    case 'reset':case 'leave':boardCommand(action);break;
    case 'expand':if(canQuoteExpansion())boardCommand(action,{expectedCost:state.expandCost});break;
    case 'discard':if(movable(selected))boardCommand(action,{slot:selected});break;
    case 'storage':storage();break;
    case 'store':storeItem(selected);break;
    case 'take':if(!free())storage('빈자리가 없습니다.');else boardCommand(action,{slot:Number(v)});break;
    case 'times': {
      const energy=progress(memberId).energy;
      multiple=multiple===8||multiple*2>energy?1:multiple*2;
      const i=selected;render();select(i);break;
    }
    case 'supply':
      if(!progress(memberId).energy)energy();
      else if(!free())toast(errors.PORTAL_FULL);
      else boardCommand('supply',{multiplier:multiple});
      break;
    case 'cards':openCards();break;
    case 'card-type':
      if(deck&&Object.hasOwn(cardTypes,v)){deck.type=v;deck.offset=0;deck.direct=false;readCard('list');}
      break;
    case 'card-item':
      if(modal==='deck-list'&&deck.list.some(x=>x.id===v&&x.type===deck.type&&x.owned)){
        deck.offset=sheet.querySelector('.card-list').scrollTop;readCard('item',v);
      }break;
    case 'card-lang':
      if(deck?.detail){deck.english=!deck.english;drawItem();}break;
    case 'card-refresh':
      if(deck)readCard(deck.retry||'list',deck.selected);break;
    case 'card-share':case 'card-save':
      if(modal==='deck-detail'&&deck?.detail)readCard(action==='card-save'?'save':'share',deck.selected);
      break;
    case 'photos':openPhotos();break;
    case 'photo-retry':syncPhotos();break;
    case 'photo-member':
      if(member(v)){photoMember=v;photoOrder=1;showPhotos();}break;
    case 'photo-board':
      if(album.photos.some(x=>x.member===photoMember&&x.order===Number(v))) {
        photoOrder=Number(v);showPhotos();
      }break;
    case 'photo-claim': {
      const item=album?.photos.find(x=>x.id===v&&x.member===photoMember&&x.order===photoOrder);
      if(modal==='photos'&&album?.mode==='trial'&&item?.complete&&item.claimable&&item.claimedAt===null)syncPhotos(item);
      break;
    }
    case 'collection':
      scrollAt=sheet.querySelector('.scroll').scrollTop;
      bookFilter='all';bookY=0;bookKeys=[];book=null;syncCollection();break;
    case 'sticker-retry':syncCollection();break;
    case 'sticker-tab':bookFilter=v;bookY=0;showBook();break;
    case 'sticker':tapSticker(v);break;
    case 'rewards':category='all';scrollAt=0;rewards();break;
    case 'filter':category=v;scrollAt=0;rewards();break;
    case 'reward':rewardDetail(v);break;
    case 'view-card':rewardDetail(cardId,true);break;
    case 'seen':boardCommand(action,{reward:v});break;
    case 'finish':afterCard='photo';celebrate();break;
  }
}
sheet.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
document.addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn||busy||btn.disabled||!local||sheet.open&&!sheet.contains(btn))return;
  if(btn.hasAttribute('data-cell')) {
    // Pointer gestures are handled on release. Enter, Space and assistive clicks arrive here.
    if(e.detail===0&&page==='play')tap(Number(btn.dataset.cell));
  } else if(btn.dataset.action)act(btn.dataset.action,btn.dataset.value);
});
scene.addEventListener('scroll',e=>{if(e.target.matches?.('.progress'))levelScroll=e.target.scrollLeft;},true);
function cancelDrag() {
  if(!drag)return;
  const d=drag;drag=null;
  d.el.classList.remove('dragging');d.over?.classList.remove('drop');
  if(d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id);
}
function target(e) {
  return document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-cell],[data-action="storage"]');
}
scene.addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-cell]');
  if(!el||!e.isPrimary||e.button!==0||busy||drag||sheet.open||page!=='play')return;
  el.setPointerCapture(e.pointerId);
  drag={el,id:e.pointerId,i:Number(el.dataset.cell),x:e.clientX,y:e.clientY};
});
scene.addEventListener('pointermove',e=>{
  const d=drag;
  if(!d||d.id!==e.pointerId)return;
  if(!d.moving&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
  d.moving=true;
  if(!canSelect(d.i))return;
  d.el.classList.add('dragging');d.over?.classList.remove('drop');
  const hit=target(e);
  if(hit&&(hit.dataset.action==='storage'?movable(d.i):canDrop(d.i,Number(hit.dataset.cell)))) {
    d.over=hit;hit.classList.add('drop');
  }
});
scene.addEventListener('pointerup',e=>{
  const d=drag;
  if(!d||d.id!==e.pointerId)return;
  const hit=target(e);cancelDrag();
  if(!hit||busy||page!=='play')return;
  if(!d.moving&&hit===d.el)tap(d.i);
  else if(hit.dataset.action==='storage')storeItem(d.i);
  else if(hit!==d.el)drop(d.i,Number(hit.dataset.cell));
});
for(const event of ['pointercancel','lostpointercapture'])scene.addEventListener(event,e=>{
  if(drag?.id===e.pointerId)cancelDrag();
});
function changed(){generation++;cancelDrag();if(drawEnabled&&modal.startsWith('draw-'))pauseDraw();}
for(const event of ['blur','focus','pagehide'])window.addEventListener(event,changed);
window.addEventListener('pageshow',e=>{if(e.persisted)changed();});
document.addEventListener('visibilitychange',changed);
if(local)sync();
else {
  app.querySelector('header button').disabled=true;
  scene.textContent='이 검수판은 로컬 호스트의 로그인된 테스트 세션에서만 열 수 있어요.';
}
})();
