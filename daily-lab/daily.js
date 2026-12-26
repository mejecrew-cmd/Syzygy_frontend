(() => {
'use strict';
const $ = s => document.querySelector(s);
const app = $('#app'), sheet = $('#sheet'), catalog = new Map(), material = new Map(), steps = new Map();
const members = {DOLBO:'히티', SEYO:'세요', KONO:'쿠쿠', KIKY:'키키', AII:'아이'};
const times = {breakfast:'아침', lunch:'점심', dinner:'저녁'};
const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname) && /^https?:$/.test(location.protocol);
const opened = new Map(); // Current document only. Never restore an admission across page navigation.
const diaryMode=local&&location.origin==='http://127.0.0.1:47109'&&location.search==='?diary=review';
let state=null, page=diaryMode?'day':'garden', plot=1, current='', owner='', selected=null, draft='', preview='',
    busy=false, hidden=false, closing=null, pending=null, timer=0, lastFocus=null;
const esc = text => String(text ?? '').replace(/[&<>"']/g, s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const icon = key => `<svg aria-hidden="true" class="icon"><use href="#${key}"/></svg>`;
// Review assets live in a separate, opt-in localhost copy outside the repository.
const reviewMode=local && new URLSearchParams(location.search).get('art')==='review';
let pictures=null;
const unavailable=new Set();
// C04 · Recipe stages and first servings are separate authenticated facts.
// Never infer a discovery from a recipe title, a later level, local art or a board cell.
let book=null;
const bookArt=local && new URLSearchParams(location.search).get('art')==='book';
function readBook(meal){
    const value=meal?.book;
    if(!value||value.version!==1||catalog.size!==100||steps.size!==284||
       !Array.isArray(value.discovered)||!Array.isArray(value.cards)||
       value.discovered.length>steps.size||value.cards.length>catalog.size||
       !value.names||typeof value.names!=='object'||Array.isArray(value.names)||
       Object.keys(value.names).length!==value.discovered.length)return null;
    for(const r of catalog.values()){
        if(!/^R[0-9]{3}$/.test(r.id)||r.id==='R000'||!Object.hasOwn(members,r.member)||
            !Number.isInteger(r.level)||r.level<1||r.level>5||r.steps.some((key,i)=>key!==r.id+'_L'+i))return null;
    }
    const names=new Map(),cards=new Map();
    for(const id of value.discovered){
        if(!steps.has(id)||names.has(id)||!Object.hasOwn(value.names,id))return null;
        const name=value.names[id];
        if(typeof name!=='string'||!name.trim()||name.length>100)return null;
        names.set(id,name);
    }
    for(const card of value.cards){
        const r=catalog.get(card?.recipeId);
        if(!r||card.id!=='FOOD_'+r.id||cards.has(r.id)||!names.has(r.steps.at(-1))||
            typeof card.mealId!=='string'||!/^\d{4}-\d{2}-\d{2}:(breakfast|lunch|dinner)$/.test(card.mealId))return null;
        const date=card.mealId.split(':')[0],at=Date.parse(date+'T00:00:00Z');
        if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,10)!==date)return null;
        cards.set(r.id,card);
    }
    return {names,cards};
}
const discovered=id=>book?.names.get(id);
const discoveredCount=r=>r.steps.filter(id=>discovered(id)).length;
const stageName=id=>reviewMode?pictures?.get(id)?.name:discovered(id);
function tile(id,fallback){
    const entry=pictures?.get(id);
    if(!entry||unavailable.has(id)||(!reviewMode&&!discovered(id)))return fallback;
    return `<img class="foodTile" alt="${esc(discovered(id)??entry.name)}" src="./review-tiles/${entry.file}" draggable="false" data-stage="${id}">`;
}
document.addEventListener('error',e=>{
    const img=e.target;
    if(!img?.matches?.('img.foodTile'))return;
    unavailable.add(img.dataset.stage);
    const text=document.createElement('span');
    text.className='missingFood';
    text.textContent=img.alt;
    img.replaceWith(text);
    toast('그림을 불러오지 못해 재료명으로 표시했어요.');
},true);
async function loadPictures(){
    if((!reviewMode&&!bookArt)||pictures)return;
    try{
        const data=await request(null,bookArt?'./review-tiles/book.json':'./review-tiles/index.json');
        const valid=new Map();
        for(const [id,{r}] of steps){
            const x=data[id];
            if(!/^R\d{3}_L[0-5]$/.test(id)||!x||x.recipe!==r.id||x.material!==r.material||
                (bookArt?Object.hasOwn(x,'name'):typeof x.name!=='string'||!x.name.trim())||![id+'.png',id+'.jpg'].includes(x.file))throw new Error('ART');
            valid.set(id,x);
        }
        if(!valid.size||valid.size!==Object.keys(data).length)throw new Error('ART');
        pictures=valid;
    }catch(e){
        if(e.message==='AUTH')throw e;
        toast('원화 대조에 실패해 기본 도형으로 표시해요.');
    }
}
const who = m => members[m] || m;
// A067 / C095. Copy is unpublished and available only in the local speech review.
const speechMode=local && new URLSearchParams(location.search).get('speech')==='review';
const speechLang=['en','ja'].find(k=>k===new URLSearchParams(location.search).get('lang'))||'ko';
const speechTurns=new Map();
let speech=null,speechTimer=0,speechEpoch=0;
async function loadSpeech(){
    try{
        const r=await fetch('./speech.json',{signal:AbortSignal.timeout(4000),cache:'no-store',mode:'same-origin',redirect:'error'});
        const v=await r.json();
        if(!r.ok||v?.version!=='QA_SPEECH_V1')return;
        for(const key of Object.keys(members)){
            const lines=v.members[key][speechLang];
            if(!Array.isArray(lines)||lines.length!==3||lines.some(x=>typeof x!=='string'||!x.trim()))return;
        }
        if(typeof v.common[speechLang]==='string'&&v.common[speechLang].trim())speech=v;
    }catch{/* Optional trial copy must not block access to the board. */}
}
function dismissSpeech(){
    ++speechEpoch;
    clearTimeout(speechTimer);speechTimer=0;
    const node=$('#helper-speech');
    if(node){node.hidden=true;node.replaceChildren();delete node.dataset.speaker;}
}
function speak(){
    dismissSpeech();
    if(!speech||!garden()||!state||hidden||document.hidden||!document.hasFocus()||sheet.open||blocked||unconfirmed)return;
    const p=gardenPlot(),node=$('#helper-speech');
    if(!p?.helper||!Object.hasOwn(members,p.helper)||!node)return;
    const key=p.helper,source=app.querySelector('[data-action="plot"][aria-pressed="true"]');
    if(!source||Number(source.dataset.value)!==p.plot)return;
    const win=state.meal.windows.find(w=>w.closesAt>state.serverTime&&!w.completed);
    const targeted=win?.recipes?.includes(p.nextRecipe||p.recipe)&&catalog.get(p.nextRecipe||p.recipe)?.member===key;
    const turn=speechTurns.get(key)||0;
    const line=targeted?speech.members[key][speechLang][turn]:speech.common[speechLang];
    if(targeted)speechTurns.set(key,(turn+1)%3);
    const row=source.parentElement.getBoundingClientRect(),actor=source.getBoundingClientRect();
    node.style.setProperty('--tip',100*(actor.left+actor.width/2-row.left)/row.width+'%');
    node.dataset.speaker=key;
    const name=document.createElement('strong'),words=document.createElement('span');
    name.textContent=who(key);words.lang=speechLang;words.textContent=line;
    node.replaceChildren(name,words);node.hidden=false;
    const epoch=speechEpoch;
    speechTimer=setTimeout(()=>{if(epoch===speechEpoch)dismissSpeech();},3600);
}
for(const ev of ['pagehide','blur'])window.addEventListener(ev,dismissSpeech);
document.addEventListener('visibilitychange',dismissSpeech);

const total = store => Object.values(store ?? {}).reduce((n,v)=>n+v,0);
const food = id => catalog.get(id)?.name ?? id;
const mat = id => material.has(id) ? food(material.get(id).id)+' 재료' : id;
const pretty = (ms) => {
    const seconds=Math.max(1,Math.ceil(ms/1000));
    const h=Math.floor(seconds/3600), m=Math.floor(seconds%3600/60);
    return h ? `${h}시간 ${m}분` : m ? `${m}분` : `${seconds}초`;
};
const time = ms => new Date(ms).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false});
const gardenPlot = () => state.plots.find(p=>p.plot===plot);
const board = () => state.meal.boards.find(b=>b.mealId===current && opened.has(current));
const garden = () => page==='garden';
const cells = () => garden()?state.board:board()?.cells ?? [];
const member = key => `<span class="avatar ${esc(key)}" aria-hidden="true">${esc(who(key)[0])}</span>`;
function button(action,html,value='',style='',enabled=true,attrs='') {
    return `<button type="button" data-action="${action}" data-value="${esc(value)}" class="${style}"${enabled ? '' : ' disabled'} ${attrs}>${html}</button>`;
}
const message={
 GARDEN_ALREADY_PLACED:'다른 밭에서 도움을 마친 뒤 다시 맡겨 주세요.',GARDEN_NOT_PLACED:'이미 도움을 마친 멤버예요.',
 GARDEN_RECIPE_REQUIRED:'먼저 재료를 정하거나 멤버에게 맡겨 주세요.',GARDEN_ALREADY_OPEN:'이미 열린 밭이에요.',
 GARDEN_PRICE_CHANGED:'개방 가격이 바뀌었어요. 다시 확인해 주세요.',GARDEN_BALANCE_CHANGED:'잔액이 바뀌었어요. 다시 확인해 주세요.',
 GARDEN_ID_REUSED:'이전 요청과 달라요. 저장된 밭과 잔액을 확인해 주세요.',GARDEN_NO_FUNDS:'다이아가 부족해요.',
 GARDEN_EXPANSION_DISABLED:'지금은 추가 밭을 열 수 없어요. 기존 밭은 계속 사용할 수 있어요.',
 GARDEN_TRAVELLING:'여행 중이에요. 귀환석으로 돌아온 뒤 다시 맡겨 주세요.',
 GARDEN_RELOAD:'다른 창에서 변경한 내용을 다시 불러왔어요.', GARDEN_AWAITING_CLAIM:'먼저 수확한 재료를 받아 주세요.',
 GARDEN_DRAW_FIRST:'완성된 재료 조각부터 꺼내 주세요.',GARDEN_RECIPE:'이 멤버의 식재료로 골라 주세요.',
 GARDEN_EMPTY:'조각이 준비되면 꺼낼 수 있어요.',GARDEN_OCCUPIED:'빈칸을 골라 주세요.',GARDEN_ACTIVE:'이미 재배 중이에요.',
 GARDEN_NO_HARVEST:'다른 창에서 이미 받았는지 재료함을 확인해 주세요.',GARDEN_MISMATCH:'같은 재료, 같은 단계끼리 합쳐 주세요.',
 GARDEN_INCOMPLETE:'마지막 단계에 수확할 수 있어요.', GARDEN_LOCKED:'아직 열리지 않은 밭이에요.',
 MEAL_CLOSED:'이번 식사의 입장이 마감됐어요.', MEAL_ALREADY_FINISHED:'이번 식사는 이미 끝났어요.',
 MEAL_TOMORROW_UNAVAILABLE:'다음 끼니가 확정되어 교체할 수 없어요.',MEAL_PLATED:'이미 상차림을 마쳤어요.',
 MEAL_NO_CANDIDATE:'지금 재료로 교체할 수 있는 메뉴가 없어요.', MEAL_NO_SPACE:'같은 조각을 합쳐 빈자리를 만들어 주세요.',
 MEAL_NOT_OPEN:'이 창의 준비가 끝났어요. 입장 가능 시간을 확인해 주세요.', MEAL_STOCK:'재료가 부족해요.',
 MEAL_NOT_READY:'주문에 맞는 요리를 먼저 완성해 주세요.',MEAL_MISMATCH:'같은 요리, 같은 단계끼리 합쳐 주세요.',
 MEAL_TERMINAL:'다 만든 요리는 상차림에 올릴 수 있어요.',MEAL_RECHECK:'재고가 바뀌어 교체 메뉴를 다시 확인해야 해요.',
 MEAL_TAB_LIMIT:'열린 식사 창을 정리한 뒤 다시 시작해 주세요.', CATALOG:'로컬 레시피 목록을 읽지 못했어요.',
 AUTH:'로그인된 개인 테스트 세션에서만 사용할 수 있어요.', BLOCKED:'이 화면은 로컬 테스트 서버에서만 열 수 있어요.',
 OFFLINE:'서버 응답을 확인하지 못했어요. 다시 불러와 저장 상태를 확인해 주세요.'
};
function toast(text) {
    clearTimeout(timer);
    $('#toast').textContent=text;
    timer=setTimeout(()=>$('#toast').textContent='',4100);
}
function popup(title,html) {
    dismissSpeech();
    if(!sheet.open)lastFocus=document.activeElement;
    $('#sheet-body').innerHTML=`<div class="row"><h2 id="sheet-title">${esc(title)}</h2>${button('dismiss','닫기')}</div>${html}`;
    if(!sheet.open)sheet.showModal();
}
function lock(on) {
    if(on)dismissSpeech();
    busy=on;
    app.setAttribute('aria-busy',String(on));
    app.inert=on;
    document.querySelector('header').inert=on;
    sheet.inert=on;
}
// Everything below is document-local. A catalog, a meal id and an admission are distinct.
let account=null, generation=0, checked=-1, unconfirmed=null, blocked=false;
const gardenRoute='/daily/garden';
// Cross-client recovery on this origin. Only an entry UUID and its meal name
// survive a document. A live tab retains its exclusive Web Lock until it exits.
const visits=new Map();
async function visitPrefix(session){
    try{
        if(!local||!session||!navigator.locks?.request||!crypto.subtle)return null;
        const apiOrigin=new URL(gardenRoute,location.href).origin;
        const bytes=new TextEncoder().encode(apiOrigin+'\n'+session.id);
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        return 'uniz.meal.visit.v1.'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')+'.';
    }catch{return null;}
}
function visitLock(key){
    return new Promise(resolve=>{
        try{
            navigator.locks.request(key,{mode:'exclusive',ifAvailable:true},lock=>{
                if(!lock){resolve(null);return;}
                // The caller receives the release function, not a transferable token.
                return new Promise(release=>resolve(release));
            }).catch(()=>resolve(null));
        }catch{resolve(null);}
    });
}
function removeVisit(key,mealId){
    try{if(localStorage.getItem(key)===mealId)localStorage.removeItem(key);}catch{/* Storage unavailable. */}
}
function endVisit(mealId,confirmed=true){
    const visit=visits.get(mealId);
    if(!visit)return;
    if(confirmed)removeVisit(visit.key,mealId);
    visits.delete(mealId);
    visit.release();
}
async function holdVisit({session,mealId,cmd}){
    const prefix=await visitPrefix(session);
    if(!prefix)return;
    const key=prefix+cmd.requestId,release=await visitLock(key);
    if(!release)return;
    if(hidden||session!==account){release();return;}
    try{
        localStorage.setItem(key,mealId);
        visits.set(mealId,{key,release});
    }catch{release();}
}
async function recoverVisits(){
    const session=account,prefix=await visitPrefix(session);
    if(!prefix||hidden||session!==account)return;
    let keys;
    try{keys=Object.keys(localStorage).filter(k=>k.startsWith(prefix));}catch{return;}
    for(const key of keys){
        if(hidden||session!==account)return;
        const entryId=key.slice(prefix.length);
        if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(entryId))continue;
        const release=await visitLock(key);
        if(!release)continue;
        try{
            let mealId;
            try{mealId=localStorage.getItem(key);}catch{continue;}
            if(!/^\d{4}-\d{2}-\d{2}:(breakfast|lunch|dinner)$/.test(mealId)||hidden||session!==account)continue;
            // The first snapshot can predate the former lock owner's last write.
            await verifyAccount(session);
            const fresh=await request();
            checkView(fresh);
            if(hidden||session!==account)return;
            absorb(fresh);
            if(!fresh.meal.boards.some(b=>b.mealId===mealId&&b.openTabs>0)){
                // An enter may be in flight during a hard reload. Keep its key for
                // another refresh until the entry window has passed.
                if(!fresh.meal.windows.some(w=>w.mealId===mealId&&w.canEnter))removeVisit(key,mealId);
                continue;
            }
            const cmd={action:'mealRecover',entryId,mealId,revision:fresh.revision,requestId:crypto.randomUUID()};
            try{
                const next=await request(cmd,gardenRoute,true);
                if(next?.revision<=cmd.revision||next?.mealResult?.mealId!==mealId||next.mealResult.completed!==false)
                    throw new Error('OFFLINE');
                absorb(next);
                removeVisit(key,mealId);
            }catch(e){
                if(e.message==='AUTH')throw e;
                await verifyAccount(session);
                absorb(await request());
                if(e.rejected&&e.message==='MEAL_NOT_OPEN'){
                    // A peer can already be eating while this entry is still being saved.
                    // Keep this ID until cutoff, without blocking recovery of other visits.
                    if(!state.meal.windows.some(w=>w.mealId===mealId&&w.canEnter))removeVisit(key,mealId);
                    continue;
                }
                // A lost reply cannot justify closing another admission. Keep the
                // same entry ID until a later refresh can confirm its own outcome.
                if(!state.meal.boards.some(b=>b.mealId===mealId&&b.openTabs>0))removeVisit(key,mealId);
                return;
            }
        }finally{release();}
    }
}
function changed(){generation++;}
function forget(){
    dismissSpeech();speechTurns.clear();
    cancelAgendaTimer();
    changed();checked=-1;account=null;unconfirmed=null;state=null;agenda=null;
    for(const id of visits.keys())endVisit(id,false);
    opened.clear();current='';owner='';selected=null;draft='';preview='';plot=1;page='garden';
    chosenDay='';showDates=false;drag=null;lastFocus=null;makeupDialog=null;shopWaiting=false;
    pendingClaims=null;rewardDialog=null;changedRewards.clear();
    book=null;bookView=null;opening=null;
    sheet.querySelector('.diamond-help')?.remove();
    catalog.clear();material.clear();steps.clear();pictures=null;unavailable.clear();
    clearTimeout(timer);$('#toast').textContent='';$('#sheet-body').textContent='';
}
async function readJson(body,route){
    if(!local)throw new Error('BLOCKED');
    const opt={mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error'};
    if(body)Object.assign(opt,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    // A request belongs to the account that opened this document, even across cookie changes.
    if (account && route.startsWith('/daily/')) opt.headers={...opt.headers,'X-Daily-Account':account.id};
    if(hidden)opt.keepalive=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    opt.signal=controller.signal;
    try{
        const response=await fetch(route,opt);
        const quoteDenied=response.status===403&&route===gardenRoute&&body?.action==='unlockPlot';
        if(response.status===401||(response.status===403&&!quoteDenied))throw new Error('AUTH');
        let payload;
        try{payload=await response.json();}catch{throw new Error(quoteDenied?'AUTH':'OFFLINE');}
        if(!response.ok){
            const code=payload?.error?.code;
            if(code==='UNAUTHENTICATED'||code==='AUTH'||(quoteDenied&&code!=='GARDEN_NO_FUNDS'))throw new Error('AUTH');
            // Only a structured client rejection proves that this write failed.
            if(code&&(quoteDenied||[400,404,409,422].includes(response.status))){
                const error=new Error(code);error.rejected=true;throw error;
            }
            throw new Error('OFFLINE');
        }
        return payload;
    }finally{clearTimeout(timeout);}
}
async function verifyAccount(expected=account){
    if(expected!==account)throw new Error('AUTH');
    const at=generation;
    let me;
    try{me=await readJson(null,'/user/me');}
    catch(e){throw e.message==='AUTH'?e:new Error('OFFLINE');}
    const id=me?.user?._id;
    if(account!==expected||typeof id!=='string'||!id.trim()||(expected&&id!==expected.id))throw new Error('AUTH');
    if(at!==generation)throw new Error('OFFLINE');
    if(!expected)account=Object.freeze({id});
    checked=at;
}
// Ordinary commands use the current document generation. Recheck the server on a session
// boundary, on delayed responses, and on both sides of an ambiguous replay.
async function request(body=null,route=gardenRoute,replay=false){
    const purchase=body?.action==='unlockPlot';
    if(purchase||!account||checked!==generation)await verifyAccount();
    const expected=account, at=generation, started=performance.now();
    let payload, rejection;
    try{payload=await readJson(body,route);}
    catch(e){
        if(!e.rejected)throw e;
        rejection=e;
    }
    if(expected!==account)throw new Error('AUTH');
    if(purchase||replay||generation!==at||performance.now()-started>1500)await verifyAccount(expected);
    if(rejection)throw rejection;
    return payload;
}
const isOpen=p=>!!p&&(p.opened===undefined?!!p.member:p.opened===true);
const extension=n=>Number.isInteger(n)&&n>=6&&n<=12;
const amount=n=>Number.isSafeInteger(n)&&n>=0;
function checkExpansion(next){
    const e=next.expansion;
    if(e==null)return; // The legacy profile has no quotes or per-plot flags.
    if(e.accountId!==account?.id)throw new Error('AUTH');
    const bad=()=>{throw new Error('OFFLINE');};
    if(typeof e.version!=='string'||!e.version||!amount(e.paid)||!amount(e.free)||!amount(e.paid+e.free)||
       !Array.isArray(e.prices)||!Array.isArray(e.receipts)||next.plots.length!==12)bad();
    const plots=new Set(),prices=new Set(),receipts=new Set(),ids=new Set();
    for(const p of next.plots){
        if(!p||!Number.isInteger(p.plot)||p.plot<1||p.plot>12||plots.has(p.plot)||typeof p.opened!=='boolean'||
           (!extension(p.plot)&&!p.opened))bad();
        plots.add(p.plot);
    }
    for(const x of e.prices){
        if(!x||!extension(x.plot)||prices.has(x.plot)||!amount(x.price)||!x.price)bad();
        prices.add(x.plot);
    }
    for(const r of e.receipts){
        if(!r||!extension(r.plot)||receipts.has(r.plot)||typeof r.requestId!=='string'||!r.requestId||ids.has(r.requestId)||
           !amount(r.price)||!r.price||!amount(r.paid)||!amount(r.free)||r.paid+r.free!==r.price||
           !amount(r.openedAt)||typeof r.version!=='string'||!r.version||!isOpen(next.plots.find(p=>p.plot===r.plot)))bad();
        receipts.add(r.plot);ids.add(r.requestId);
    }
}
function openingRecorded(view,cmd){
    return view.revision>cmd.revision&&view.expansion?.accountId===cmd.accountId&&
        view.expansion.receipts.some(r=>r.requestId===cmd.requestId&&r.plot===cmd.plot&&r.version===cmd.version&&
            r.price===cmd.price&&r.paid===Math.min(cmd.paid,cmd.price)&&r.free===cmd.price-r.paid);
}
function checkView(next){
    if(!next||!Number.isSafeInteger(next.revision)||next.revision<0||next.revision<(state?.revision??0)||
       !Array.isArray(next.meal?.windows)||!next.meal.windows.length||!Array.isArray(next.meal.boards)||!Array.isArray(next.meal.results)||
       !Array.isArray(next.plots)||!Array.isArray(next.board))throw new Error('OFFLINE');
    checkExpansion(next);
}
function absorb(next,entry=null){
    checkView(next);
    const command=entry?.cmd,reply=next.mealResult;
    if(entry){
        if(entry.session!==account||entry!==unconfirmed)throw new Error('AUTH');
        if(next.revision<=command.revision)throw new Error('OFFLINE');
        if(command.action==='unlockPlot'){
            if(!openingRecorded(next,command))throw new Error('OFFLINE');
            plot=command.plot;
        }
        if(entry.mealId&&(reply?.mealId!==entry.mealId||reply.completed!==(command.action==='mealFinish')))throw new Error('OFFLINE');
    }
    if(command?.action==='mealEnter'){
        if(typeof reply?.tabId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reply.tabId)||
           !next.meal.boards.some(b=>b.mealId===entry.mealId&&b.openTabs>0))throw new Error('OFFLINE');
        current=reply.mealId;opened.set(current,reply.tabId);
        delete reply.tabId;
        page='meal';owner='';
    }
    if(reply?.tabId!==undefined)throw new Error('OFFLINE');
    state=next;receivedStateAt=performance.now();
    book=readBook(next.meal);
    if(['mealLeave','mealFinish'].includes(command?.action)){
        endVisit(command.mealId);
        opened.delete(command.mealId);
        current='';owner='';
    }
    for(const id of opened.keys()){
        if(!state.meal.boards.some(b=>b.mealId===id&&b.openTabs>0)){opened.delete(id);endVisit(id);}
    }
    if(!opened.has(current))current='';
    const b=board();
    if(b&&!b.orders.some(o=>o.member===owner))owner=(b.orders.find(o=>!o.plated)??b.orders[0]).member;
    if(command?.action==='mealPlate'&&b)owner=b.orders.find(o=>!o.plated)?.member??owner;
    if(command?.action==='harvest'){
        plot=state.plots.find(p=>p.pending&&p.plot===plot)?.plot??state.plots.find(p=>p.pending)?.plot??plot;
    }
    if(!isOpen(gardenPlot())){plot=1;draft='';}
    if(command&&['select','place','placeAt','unlockPlot','draw'].includes(command.action))draft='';
    if(command||!cells()[selected])selected=null;
}
async function sync(retryDay=true){
    if(unconfirmed)throw new Error('OFFLINE');
    await verifyAccount();
    const fresh=await request(), received=performance.now();
    if(!catalog.size){
        const rows=await request(null,'/daily/garden/catalog');
        if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r?.member||!r.id||!r.material||!r.name||!Array.isArray(r.steps)||r.steps.length!==r.level+1))throw new Error('CATALOG');
        for(const r of rows){
            catalog.set(r.id,r);material.set(r.material,r);
            r.steps.forEach((id,level)=>steps.set(id,{r,level}));
        }
    }
    await loadPictures();
    if(checked!==generation)await verifyAccount();
    absorb(fresh);
    if(page==='day'&&!await loadAgenda(received)){
        // Midnight can fall between the garden and sleep responses.
        if(hidden||!retryDay)throw new Error('OFFLINE');
        return sync(false);
    }
}
function fail(status){
    cancelAgendaTimer();
    blocked=true;checked=-1;drag=null;
    if(status==='AUTH'||status==='BLOCKED')forget();
    sheet.querySelector('.diamond-help')?.close();
    if(sheet.open)sheet.close();
    app.removeAttribute('data-revision');app.removeAttribute('data-screen');
    $('#count').textContent='';$('#revision').textContent='';
    $('[data-action=stock]').disabled=true;
    const detail=unconfirmed?'이전 요청을 먼저 확인할게요. 다른 동작은 잠시 기다려 주세요.':message[status]??message.OFFLINE;
    app.innerHTML='<section class="panel notice"><h2>연결을 확인해 주세요</h2><p>'+esc(detail)+'</p>'+
      (local?button('refresh','다시 불러오기','','primary'):'')+'</section>';
}
async function submit(entry,replay=false){
    if(!entry||entry!==unconfirmed||entry.session!==account)throw new Error('AUTH');
    let next;
    try{next=await request(entry.cmd,gardenRoute,replay);}
    catch(e){
        if(e.rejected&&entry===unconfirmed){
            if(entry.cmd.action==='mealEnter')endVisit(entry.mealId);
            unconfirmed=null;
        }
        throw e;
    }
    absorb(next,entry);
    unconfirmed=null;
    return true;
}
async function reconcile(onExit=false){
    const entry=unconfirmed;
    if(!entry||entry.session!==account)throw new Error('AUTH');
    await verifyAccount(entry.session);
    const fresh=await request();
    // This check also covers a replay issued synchronously below, without a duplicate probe.
    await verifyAccount(entry.session);
    checkView(fresh);
    const {cmd,mealId}=entry;
    if(cmd.action==='unlockPlot'){
        // A delayed debit may still be in flight. Never repeat a purchase on a timeout,
        // a page hide or a manual refresh. Only the account's matching receipt confirms it.
        const recorded=!!openingRecorded(fresh,cmd);
        absorb(fresh,recorded?entry:null);
        selected=null;
        unconfirmed=null;
        return recorded;
    }
    const changedRevision=fresh.revision>cmd.revision;
    const hasBoard=fresh.meal.boards.some(b=>b.mealId===mealId&&b.openTabs>0);
    const terminal=fresh.meal.results.some(r=>r.mealId===mealId);
    const entering=cmd.action==='mealEnter';
    const sameWindow=fresh.meal.windows.some(w=>w.mealId===mealId);
    // GET may show someone else's tab. Only the original enter reply contains our tab.
    // Do not start a different day's identically named slot or start a new meal on exit.
    if(entering&&!terminal&&((changedRevision&&hasBoard)||(!onExit&&sameWindow)))return submit(entry,true);
    if(!entering&&((cmd.action==='mealLeave'&&hasBoard)||(!onExit&&!changedRevision&&(!mealId||hasBoard))))
        return submit(entry,true);
    // Never rebase an uncertain supply/plate on another tab's newer account revision.
    absorb(fresh);
    if(entering)endVisit(mealId,terminal);
    selected=null;
    unconfirmed=null;
    return false;
}
async function run(action='',args={},automatic=false){
    if(busy||hidden||(action&&(!state||blocked||unconfirmed)))return;
    const previousBook=book;
    const requestGeneration=generation;
    const restore=automatic?keepAgendaPosition():null;
    const focus=document.activeElement?.dataset?.action,value=document.activeElement?.dataset?.value;
    lock(true);
    if(sheet.open)sheet.close();
    pending=(async()=>{
        try{
            const target=unconfirmed?.mealId??args.mealId;
            let committed=false;
            if(unconfirmed){
                action=unconfirmed.cmd.action;
                committed=await reconcile();
            }else if(!action){
                const session=account;
                await sync();
                if(!automatic&&!hidden&&page!=='day')await recoverVisits();
                if(automatic&&!hidden)await verifyAccount(session);
            }
            else{
                const cmd=Object.freeze({action,...args,requestId:crypto.randomUUID(),revision:state.revision});
                const mealId=action==='mealEnter'?state.meal.windows.find(w=>w.slot===cmd.slot)?.mealId:cmd.mealId;
                if(action==='mealEnter'&&(!mealId||opened.has(mealId)))throw new Error('MEAL_NOT_OPEN');
                const entry=Object.freeze({cmd,mealId,session:account});
                if(action==='mealEnter'){
                    await holdVisit(entry);
                    if(hidden||account!==entry.session){endVisit(mealId);return;}
                }
                unconfirmed=entry;
                try{committed=await submit(entry);}
                catch(e){
                    if(e.message==='AUTH'||e.rejected||!unconfirmed||hidden)throw e;
                    // One bounded retry. If its reply is lost too, keep the frozen command
                    // until a deliberate refresh in this document can reconcile it.
                    committed=await reconcile();
                }
            }
            if(hidden)return;
            blocked=false;render();
            if(!action)return;
            if(!committed){
                if(action==='unlockPlot')toast('개방 내역을 확인하지 못했어요. 다시 청구하지 않았어요. 새로고침으로 확인해 주세요.');
                else if(action==='mealFinish'&&state.meal.results.some(r=>r.mealId===target&&r.completed))completion(target);
                else toast('서버에 저장된 최신 상태를 확인했어요.');
                return;
            }
            const text={unlockPlot:'밭이 열렸어요. 재료를 고르거나 멤버에게 맡겨 보세요.',placeAt:'멤버가 밭을 돌보기 시작했어요.',
                activate:'재배를 시작했어요.',place:'멤버가 밭을 돌보고 있어요.',release:'멤버가 쉬러 갔어요.',
                select:gardenPlot().nextRecipe?'다음 생산 재료를 예약했어요.':'재배 재료를 정했어요.',
                harvest:'재료를 수확했어요. 수령하면 재료함에 담겨요.',claim:'재료함에 담았어요.',
                mealSwap:'교체한 주문과 재료함을 확인해 주세요.',mealLeave:'식탁에서 나왔어요.',mealPlate:'한 접시를 올렸어요.'}[action];
            const found=previousBook&&book&&['mealMerge','mealSupply'].includes(action)?
                [...book.names].filter(([id])=>!previousBook.names.has(id)):[];
            if(found.length===1)toast('새 단계 발견 · '+found[0][1]);
            else if(text)toast(text);
            if((action==='place'||action==='placeAt')&&requestGeneration===generation)speak();
            if(action==='mealFinish'&&state.mealResult?.completed)completion(state.mealResult.mealId);
        }catch(e){
            if(e.message==='AUTH'){fail('AUTH');return;}
            if(hidden)return;
            if(unconfirmed||!action){fail(e.message);return;}
            if(e.message==='MEAL_NOT_OPEN'&&action!=='mealEnter'){endVisit(current);opened.delete(current);current='';}
            try{
                await sync();blocked=false;
                if(!hidden){
                    render();
                    const reason=message[e.message]??message.OFFLINE;
                    if(action==='unlockPlot'&&['GARDEN_PRICE_CHANGED','GARDEN_BALANCE_CHANGED','GARDEN_RELOAD','GARDEN_NO_FUNDS'].includes(e.message)&&
                        !isOpen(state.plots.find(x=>x.plot===args.plot)))reviewOpening(args.plot,reason);
                    else toast(reason);
                }
            }
            catch(reload){fail(reload.message);}
        }finally{
            lock(false);
            if(!blocked&&pendingClaims)showClaimResult();
            if(restore)restore();
            else if(!hidden&&focus&&!sheet.open)[...document.querySelectorAll('button[data-action]')].find(el=>el.dataset.action===focus&&el.dataset.value===value&&!el.disabled)?.focus({preventScroll:true});
        }
    })();
    return pending;
}
// Release only this document's admissions. Resolve any delivered enter first.
// A definite revision conflict starts a new leave intent. Ambiguous writes keep identical bytes.
async function leaveOnHide(){
    cancelAgendaTimer();
    hidden=true;
    if(flight)flight();
    try{
        if(busy)await pending;
        if(!account||!state)return;
        if(unconfirmed){
            try{await reconcile(true);}
            catch(e){
                if(e.message==='AUTH'||unconfirmed)return;
                await verifyAccount();
                absorb(await request());
            }
        }
        let rev=state.revision;
        for(const [mealId,tabId] of opened){
            let cmd={action:'mealLeave',mealId,tabId,revision:rev,requestId:crypto.randomUUID()};
            for(let i=0;i<3;i++){
                try{
                    const result=await request(cmd,gardenRoute,i>0);
                    rev=result.revision;
                    if(result.mealResult?.mealId===mealId&&result.mealResult.completed===false)endVisit(mealId);
                    break;
                }catch(e){
                    if(e.message==='AUTH')return;
                    if(e.rejected&&e.message==='MEAL_NOT_OPEN')endVisit(mealId);
                    if(!e.rejected)checked=-1;
                    if(e.rejected){
                        if(e.message!=='GARDEN_RELOAD')break;
                        await verifyAccount();
                        rev=(await request()).revision;
                        cmd={...cmd,revision:rev,requestId:crypto.randomUUID()};
                    }
                }
            }
        }
    }catch{ /* Browser shutdown is best-effort. Never restore admission keys in a later document. */ }
    finally{
        forget();blocked=true;
        // A back/forward-cache restore must never expose this account's previous DOM.
        app.textContent='';app.removeAttribute('data-revision');app.removeAttribute('data-screen');
        $('#count').textContent='';$('#revision').textContent='';
        $('[data-action=stock]').disabled=true;
    }
}
window.addEventListener('pagehide',()=>{if(!hidden)closing=leaveOnHide();});
window.addEventListener('pageshow',async e=>{
    if(e.persisted){await closing;hidden=false;if(sheet.open)sheet.close();await run();}
});
for(const event of ['online','offline','blur','focus','storage'])window.addEventListener(event,changed);
document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){
        changed();
        if(shopWaiting)returnFromShop();
        else if(!hidden&&!sheet.open&&!busy&&state&&!blocked)run();
    }
});
// A visible second window does not always receive a visibility event. No
// account or reward data crosses tabs. The authenticated read remains authoritative.
if(local&&'BroadcastChannel' in window) {
    const channel=new BroadcastChannel('uniz-garden-review');
    channel.onmessage=e=>{
        if(e.data==='boxes'&&garden()&&state&&!hidden&&!document.hidden&&!busy&&!blocked&&
           !unconfirmed&&!drag&&!sheet.open)run();
    };
}
function order() {return board()?.orders.find(o=>o.member===owner);}
function mealAction(action,args={}){
    if(!board()||!opened.has(current))return toast(message.MEAL_NOT_OPEN);
    return run(action,{mealId:current,tabId:opened.get(current),...args});
}
function piece(v) {
    if(!v)return null;
    if(garden()){
        const r=material.get(v.material);
        return {m:r?.member,id:v.material,n:v.stage,end:state.terminalStage,name:mat(v.material),qty:Number.isSafeInteger(v.qty)?v.qty:null,mark:['seed','sprout','basket'][v.stage]??'basket'};
    }
    const item=steps.get(v);
    if(!item)return {m:'?',id:v,n:0,end:0,name:v,mark:'seed'};
    return {m:item.r.member,id:item.r.id,n:item.level,end:item.r.level,name:stageName(v)??item.r.name,mark:item.level===item.r.level?'dish':item.level?'sprout':'seed'};
}
function pair(from,to){
    const a=piece(cells()[from]),b=piece(cells()[to]);
    return from!==to && a && b && a.id===b.id && a.n===b.n && a.n<a.end;
}
function firstPair(){
    const slots=cells().map((x,i)=>i).filter(i=>cells()[i]);
    const prioritized=[selected,...slots.filter(i=>garden()?cells()[i].plot===plot:piece(cells()[i]).m===owner),...slots];
    for(const i of prioritized)if(i!==null){
        const j=slots.find(n=>pair(i,n));
        if(j!==undefined)return [i,j];
    }
    return null;
}
function mergeMove(from,to){
    if(from===null || !cells()[from] || to===from)return;
    const merge=Boolean(cells()[to]);
    if(merge&&!pair(from,to))return toast(message[garden()?'GARDEN_MISMATCH':'MEAL_MISMATCH']);
    if(garden())return run(merge?'merge':'move',{from,slot:to});
    return mealAction(merge?'mealMerge':'mealMove',{from,to});
}
function clickCell(i){
    if(selected===i){selected=null;return render();}
    if(selected!==null&&(!cells()[i]||pair(selected,i)))return mergeMove(selected,i);
    const data=cells()[i];
    if(!data)return toast('먼저 옮길 조각을 고르세요.');
    if(garden()){plot=data.plot; draft='';}
    else owner=piece(data).m;
    selected=i;render();
}
function ready() {
    if(garden()){
        const available=(v)=>v?.stage===state.terminalStage&&!state.plots.find(p=>p.plot===v.plot)?.pending;
        if(selected!==null&&available(cells()[selected]))return selected;
        const i=cells().findIndex(v=>available(v)&&v.plot===plot);
        return i>=0?i:cells().findIndex(available);
    }
    if(!order()||order().plated)return -1;
    const goal=catalog.get(order().recipeId)?.steps?.at(-1);
    if(!goal)return -1;
    if(selected!==null&&cells()[selected]===goal)return selected;
    return cells().indexOf(goal);
}
function field() {
    const data=cells(), count=data.filter(Boolean).length;
    const slots=data.map((v,i)=>{
        const part=piece(v);
        const chosen=selected===i, same=selected!==null&&pair(selected,i);
        const units=part?.qty!=null?` · 재료 ${part.qty}개`:'';
        const title=part?`${i+1}번 칸 ${who(part.m)} ${part.name} ${part.n}단계${units}${part.n===part.end?' 완성':''}`:`${i+1}번 빈칸`;
        const cls=['cell',part?'filled '+part.m:'',chosen?'chosen':'',same?'match':'',part&&part.n===part.end?'ready':''].join(' ');
        return button('cell',part?`${garden()?icon(part.mark):tile(v,icon(part.mark))}${part.qty!=null?`<span class="qty">×${part.qty}</span>`:''}<span>${esc(who(part.m))} ${part.n}</span>`:'<span class="empty">·</span>',i,cls,true,
            `aria-label="${esc(title)}" title="${esc(title)}" aria-pressed="${chosen}" data-filled="${!!part}" data-level="${part?.n??''}" data-qty="${part?.qty??''}"`);
    }).join('');
    const info=piece(data[selected]);
    const tip=info ? `${info.name}${info.qty!=null?` · 재료 ${info.qty}개`:''} · ${info.n}/${info.end}단계${info.n===info.end?' 완성':' · 같은 조각을 눌러 합성'}` :
        count===data.length?'칸이 가득 찼어요. 합성하거나 완성품을 꺼내세요.':'조각을 고른 뒤 같은 조각에 합치거나 빈칸으로 옮기세요.';
    return `<section class="panel play">
    <div class="row"><h2>${garden()?'수확 바구니':'요리 작업대'}</h2><span class="tag">${count} / ${data.length}칸</span></div>
    <p class="hint">${esc(tip)}</p>
    <div class="grid" aria-label="${garden()?'조각 합성':'식사 준비'}">${slots}</div>
    <div class="actions">
    ${button(garden()?'merge':'mealMerge','한 쌍 합성','','mint',!!firstPair())}
    ${button(garden()?'harvest':'mealPlate',garden()?'수확':'한 접시 올리기','','primary',ready()>=0)}
    </div></section>`;
}
const priceOf=n=>state.expansion?.prices.find(x=>x.plot===n)?.price;
let opening=null;
function reviewOpening(n,notice=''){
    const p=state.plots.find(x=>x.plot===n);
    if(!extension(n)||isOpen(p))return;
    opening=null;
    const price=priceOf(n),e=state.expansion;
    const note=notice?`<p class="plot-warning" role="alert">${esc(notice)}</p>`:'';
    if(!p||!e||!price)return popup(`${n}번 밭 · 잠김`,`${note}<p>아직 개방 가격이 정해지지 않았어요. 가격이 등록되면 이곳에서 확인할 수 있어요.</p>
        <div class="actions">${button('dismiss','닫기')}${button('quoteAgain','다시 확인',n,'mint')}</div>`);
    const {accountId,version,paid,free}=e;
    const paidPart=Math.min(paid,price),freePart=price-paidPart,short=freePart-free;
    if(short<=0)opening={view:state,args:Object.freeze({plot:n,accountId,version,price,paid,free})};
    popup(`${n}번 밭 열기`,`${note}
        <div class="feature plot-cost">${icon('sprout')}<div><small>검수용 임시 가격</small>
        <h3>${price}D</h3><p>빈 밭 한 곳이 계속 열려요.</p></div></div>
        <div class="plot-bill"><div class="row"><b>보유</b><span>유료 ${paid}D · 무료 ${free}D</span></div>
        ${short>0?`<p class="plot-warning">개방하려면 ${short}D가 더 필요해요.</p>`:
          `<div class="row"><b>차감</b><span>유료 ${paidPart}D · 무료 ${freePart}D</span></div>
           <div class="row line"><b>남는 금액</b><span>유료 ${paid-paidPart}D · 무료 ${free-freePart}D</span></div>`}</div>
        <small>유료 다이아부터 사용해요. 검수용 잔액에만 반영돼요.</small>
        <div class="actions">${button('dismiss','취소')}${short>0?button('quoteAgain','다시 확인',n,'mint'):button('unlockPlot',`${price}D로 열기`,n,'primary')}</div>`);
}
async function reloadOpening(n){
    await run();
    if(!hidden&&!blocked&&state&&!unconfirmed){
        if(isOpen(state.plots.find(x=>x.plot===n)))toast(message.GARDEN_ALREADY_OPEN);
        else reviewOpening(n);
    }
}
const assigned=key=>state.plots.find(x=>x.helper===key);
function chooseHelper(p){
    if(!extension(p.plot)||!isOpen(p)||p.helper||p.available||p.pending)return;
    const list=Object.keys(members).map(key=>{
        const other=assigned(key);
        return button('placeAt',`${member(key)}<b>${esc(who(key))}</b><small>${other?other.plot+'번 밭 돌보는 중':'맡기기'}</small>`,key,'plot-helper',!other);
    }).join('');
    popup(`${p.plot}번 밭 돌보기`,`
        <p>선택한 멤버의 식사 주문에 맞춰 재료를 정하고 재배를 시작해요.${p.charge?' 남은 조각을 모두 꺼낸 뒤 재료가 바뀌어요.':''}</p>
        <div class="plot-helpers">${list}</div>
        <small>여행 중에는 맡길 수 없어요. 다른 밭을 돌보는 멤버는 그 밭에서 도움을 먼저 마쳐 주세요.</small>
        ${button('dismiss','취소')}`);
}
function plotTile(x,p){
    const n=x.plot,locked=!isOpen(x),actor=x.helper||x.member,price=priceOf(n);
    const label=locked?'잠김':actor?who(actor):x.recipe?'자유 밭':'빈 밭';
    const info=locked?(price?price+'D':'가격 미정'):x.pending?'수령 대기':x.charge||x.available?'꺼내기':
        x.active?(x.helper?'돌보는 중':'재배 중'):x.recipe?'준비':'재료 선택';
    const badge=locked?icon('plot-lock'):actor?member(actor):icon(x.recipe?'sprout':'seed');
    return button('plot',`<span class="plot-no">${n}</span>${badge}<span><b>${esc(label)}</b><small>${info}</small></span>`,n,
        `choice${locked?' locked':''}`,true,`aria-label="${n}번 밭 · ${esc(label)} · ${info}" `+
        (locked?'aria-haspopup="dialog"':`aria-pressed="${p.plot===n}"`));
}
function currentMenu(p){
    const held=p.pending||p.charge&&p.helper;
    const win=state.meal.windows.find(w=>w.slot===preview)??state.meal.windows.find(w=>w.canEnter)??state.meal.windows.find(w=>w.opensAt>state.serverTime)??state.meal.windows[0];
    const goal=win?.recipes.map(k=>catalog.get(k)).find(r=>r?.member===p.member);
    const options=[...catalog.values()].filter(r=>!p.member||r.member===p.member);
    const target=options.find(r=>r.id===draft)?.id??p.nextRecipe??p.recipe;
    const option=r=>`<option value="${esc(r.id)}" ${r.id===target?'selected':''}>${esc(r.name)} 재료${win?.recipes.includes(r.id)?' · '+times[win.slot]+' 주문':''}</option>`;
    const menu=p.member?options.map(option).join(''):Object.keys(members).map(key=>
        `<optgroup label="${esc(who(key))}">${options.filter(r=>r.member===key).map(option).join('')}</optgroup>`).join('');
    return `<div class="recipe">
    <label for="recipe">재배할 재료${p.member?'':' · 전체 식단'}</label>
    <select id="recipe" ${held?'disabled':''}>${target?'':'<option value="" disabled selected>재료를 골라 주세요</option>'}${menu}</select>
    ${button('select',p.active||p.charge?'다음 재배 예약':'재료 선택','','',!held&&!!target)}
    </div>${goal?`<div class="row menu"><span>${times[win.slot]} 주문 · <strong>${esc(goal.name)}</strong></span>${button('target','주문에 맞추기',goal.id,'link',!held)}</div>`:''}`;
}
function harvestBoxPanel() {
    const b=state.harvestBoxes;
    if(!b||!Number.isSafeInteger(b.required)||b.required<=0||
        !Number.isSafeInteger(state.harvested)||state.harvested<0||
        b.earned!==Math.floor(state.harvested/b.required)||b.carried!==state.harvested%b.required)return '';
    const status=state.boxStatus;
    const valid=status&&Number.isSafeInteger(status.opened)&&Number.isSafeInteger(status.remaining)&&
        status.opened>=0&&status.remaining>=0&&status.opened+status.remaining===b.earned;
    const last=valid&&status.last;
    const result=last&&last.box===status.opened?
        `<span data-box-result>최근 ${last.box}번 · ${last.card?esc(last.card):esc(last.diamonds)+'D'}${last.exhausted?' · 지급 가능 카드 없음':''}</span>`:'';
    const controls=valid&&status.enabled===true?
        `<small>시험용 상자 · 남은 수량 ${status.remaining}개</small>
         ${status.remaining?button('openHarvestBox','상자 1개 열기',status.opened+1,'primary'):''}`:
        '<small>무료 수확물을 받을 때 적립돼요. 개봉은 준비 중이에요.</small>';
    return `<div class="lesson" data-harvest-boxes role="status"><b>누적 콩방울 상자 ${b.earned}개</b>
      <span>다음 상자까지 ${b.required-b.carried}개 · ${b.carried}/${b.required}</span>
      <progress value="${b.carried}" max="${b.required}" aria-label="다음 상자에 적립한 콩방울"></progress>
      ${result}${controls}</div>`;
}
function gardenPanel() {
    const p=gardenPlot(),unlocked=state.plots.filter(isOpen).length;
    const plots=Array.from({length:12},(_,i)=>plotTile(state.plots.find(x=>x.plot===i+1)??{plot:i+1},p)).join('');
    const pendingClaim=state.plots.filter(x=>x.pending).map(x=>`<div class="receipt row"><strong>${x.plot}번 · ${esc(mat(x.pending.material))} × ${x.pending.qty}</strong>
    ${button('claim','수령',x.plot,'primary')}</div>`).join('');
    const draw=p.charge>0||p.available>0,actor=p.helper||p.member;
    const r=catalog.get(p.recipe),first=r?.steps[0];
    const other=p.member&&!p.helper&&assigned(p.member);
    const text=p.pending?'수확한 재료를 먼저 받아 주세요.':p.charge?`남은 조각 ${p.charge}개`:p.available?`꺼내기 가능 · 재료 ${p.available}개`:
        p.active?`다음 생산까지 ${pretty(p.untilNextMs)}`:r?'재배를 시작해 조각을 모아 보세요.':'전체 식단에서 무작위로 시작하거나 직접 재료를 고르세요.';
    const receipt=state.expansion?.receipts.find(x=>x.plot===p.plot);
    return `<div class="layout">
    <section class="panel work">
    <div class="row"><h2>멤버의 밭</h2><small>${unlocked}곳 열림 · ${12-unlocked}곳 잠김</small></div>
    <div class="choices plot-map" role="group" aria-label="밭 선택">${plots}</div>
    ${speechMode?'<div class="speech-well" role="status" aria-atomic="true"><div id="helper-speech" hidden></div><small>대사 시안 · 미승인</small></div>':''}
    <div class="feature ${esc(actor)}" id="plot-detail" aria-live="polite">
      ${r?tile(first,icon('sprout')):icon('seed')}<div><small>${p.plot}번 밭 · ${actor?esc(who(actor)):'자유 재배'}${p.helper?'와 함께':''}</small>
      <h3>${r?esc(stageName(first)??r.name+' 재료'):'빈 밭'}</h3><p>${esc(text)}</p></div>
    </div>
    ${pendingClaim}
    <div class="actions">
    ${p.active?button('draw','조각 꺼내기','','primary',draw&&!p.pending&&state.board.includes(null)):
              button('activate',r?'재배 시작':'무작위 재배','','primary',!p.pending&&(!!r||extension(p.plot)&&isOpen(p)))}
    ${p.helper?button('release','도움 마치기','','',!p.pending):
        button(p.member?'place':'chooseHelper','돌보기 맡기기','','',!p.pending&&!p.available&&!other)}
    </div>
    ${!p.helper?`<small>${other?`${esc(who(p.member))}는 ${other.plot}번 밭을 돌보고 있어요. 그곳에서 도움을 먼저 마쳐 주세요.`:
        p.available?'조각을 먼저 꺼낸 뒤 멤버에게 맡길 수 있어요.':'돌보기를 맡기면 식사 일정에 맞춰 주문 재료가 자동으로 선택돼요.'}</small>`:''}
    ${currentMenu(p)}
    ${p.nextRecipe?`<p class="note">지금 조각을 다 꺼낸 뒤 ${esc(food(p.nextRecipe))} 재료로 바뀌어요.</p>`:''}
    ${receipt?`<small class="plot-record">개방 완료 · 검수용 ${receipt.price}D 사용 (유료 ${receipt.paid}D · 무료 ${receipt.free}D)</small>`:''}
    ${harvestBoxPanel()}
    <div class="lesson"><b>수확하는 법</b><span>같은 재료의 같은 단계끼리 합쳐 ${state.terminalStage}단계가 되면 수확하세요. 수령한 재료는 식사 준비에 쓸 수 있어요.</span></div>
    </section>${field()}</div>`;
}
// Stable ordering preserves DailyPhaseTable priority within each group.
const ongoing=w=>!w.completed&&(opened.has(w.mealId)||(w.open&&w.started));
function mealList(){
    const wins=[...state.meal.windows].sort((a,b)=>Number(ongoing(b))-Number(ongoing(a))).map(w=>{
        const own=opened.has(w.mealId);
        const status=w.completed?'함께 먹었어요':own?'열린 식탁':w.canEnter?(w.started?'재입장 가능':'입장 가능'):w.open?'입장 불가':w.opensAt>state.serverTime?'예정':'마감';
        const items=w.recipes.map(id=>{
            const r=catalog.get(id);
            return `<li>${tile(r.steps.at(-1),member(r.member))}<span>${esc(who(r.member))}</span><strong>${esc(r.name)}</strong></li>`;
        }).join('');
        return `<section class="panel window${w.canEnter||own?' open':''}">
        <div class="row"><h2>${times[w.slot]}</h2><span class="tag">${status}</span></div>
        <p>${localTime(w.opensAt,state.offsetMinutes)} – ${localTime(w.closesAt,state.offsetMinutes)} <small>${fixedOffset(state.offsetMinutes)?'계정 '+zoneLabel(state.offsetMinutes):'기기 시간'}</small></p><ul class="plates">${items}</ul>
        ${own?button('resume','계속 준비하기',w.mealId,'primary'):
          w.canEnter?button('mealEnter',times[w.slot]+(w.started?' 이어 하기':' 입장'),w.slot,'primary'):
          w.completed?button('completion','완료 내역',w.mealId):button('preview','텃밭에서 준비',w.slot,'',w.opensAt>state.serverTime)}
        </section>`;
    }).join('');
    const older=state.meal.boards.filter(b=>opened.has(b.mealId)&&!state.meal.windows.some(w=>w.mealId===b.mealId));
    const past=state.meal.results;
    return `<div class="row intro book-intro"><h2>무엇을 준비할까요?</h2>${button('openBook','레시피북','','mint')}</div><p class="book-tips">입장 후 주문을 바꿀 수 있어요.</p>
    ${older.map(b=>button('resume',`${b.day} ${times[b.slot]} 계속 준비하기`,b.mealId,'mint')).join('')}
    <div class="windows">${wins}</div>${past.length?`<section class="panel history"><h2>식사 기록</h2>${past.slice().reverse().map(r=>`<div class="row"><span>${r.day} · ${times[r.slot]}</span>${button('completion',r.completed?'함께 먹기 완료':'마감 정리',r.mealId,'link')}</div>`).join('')}</section>`:''}`;
}
function orderButtons(b) {
    return b.orders.map(o=>{
        const r=catalog.get(o.recipeId),qty=state.stock[r.material]??0;
        return `<div class="order${owner===o.member?' active':''}">
        ${button('order',tile(r.steps.at(-1),member(o.member))+`<span><b>${esc(who(o.member))} · ${esc(r.name)}</b><small>${o.plated?'상차림 완료':`목표 ${r.level}단계 · 재고 ${qty}`}</small></span>`,o.member,'pick',true,`aria-pressed="${owner===o.member}" data-member="${esc(o.member)}" data-level="${r.level}" data-plated="${o.plated}" data-recipe="${esc(r.id)}"`)}
        ${button('mealSupply',o.plated?'완료':'공급',o.member,'supply',!o.plated&&qty>0&&b.cells.includes(null),`aria-label="${esc(who(o.member))} 재료 공급"`)}
        </div>`;
    }).join('');
}
function mealPanel(){
    const b=board(),o=order(),r=catalog.get(o.recipeId);
    const served=b.orders.filter(o=>o.plated).length;
    const held=r.steps.map((id,level)=>level&&state.meal.carry[id]?button('mealTake',`${level}단계 꺼내기 · ${state.meal.carry[id]}`,level,'',!o.plated&&b.cells.includes(null)):'').join('');
    const wait=!o.plated&&!state.stock[r.material] && ready()<0;
    return `<div class="row mealTop"><span>${button('list','끼니 선택','','link')} ${times[b.slot]} · ${b.afterCutoff?'계속 준비 중':localTime(b.closesAt,state.offsetMinutes)+' 입장 마감'+(fixedOffset(state.offsetMinutes)?' · '+zoneLabel(state.offsetMinutes):'')}</span>${button('mealLeave','나가기')}</div>
    ${b.afterCutoff?'<p class="note">입장이 마감됐어요. 이 창에서 계속 준비할 수 있어요. 창을 닫거나 새로고침하면 다시 들어올 수 없어요.</p>':''}
    <div class="layout"><section class="panel work">
    <div class="row"><h2>오늘의 주문</h2><span class="tag">${served} / ${b.orders.length}접시</span></div>
    ${total(b.reservedDishes)?`<small class="note">조리 공간을 위해 남은 완성품 ${total(b.reservedDishes)}개를 이 식사판에 따로 두었어요. 식사가 끝나면 재료함으로 돌아가요.</small>`:''}
    <div class="orders">${orderButtons(b)}</div>
    <div class="row"><h3>${esc(r.name)}</h3>${button('recipeInfo',bookProgress(r.id),'','link')}</div>
    <div class="steps">${r.steps.map((s,i)=>`<span class="${b.cells.includes(s)?'on':''}">${i}단계 <b>${b.cells.filter(id=>id===s).length}</b></span>`).join('')}</div>
    ${held?`<div class="tools">${held}</div>`:''}
    ${wait?`<div class="row"><small>첫 재료가 떨어졌어요.</small>${button('source','텃밭 보기',r.id,'link')}</div>`:''}
    ${!o.plated?`<div class="row menu"><small>${o.swap.recipeId?'교체 후보 · '+esc(food(o.swap.recipeId)):esc(message[o.swap.reason]??'교체 가능한 메뉴가 없어요.')}</small>${button('swapInfo','메뉴 교체','','',!!o.swap.recipeId)}</div>`:''}
    ${button('mealFinish','함께 먹기','','primary full',served===b.orders.length)}
    </section>${field()}</div>`;
}
// The schedule is read from the authenticated server. Displaying the page never creates a stamp.
const dayLabels={wake:'깨우기',...times,bedtime:'재우기'};
const minuteMs=60000,dayMs=1440*minuteMs;
const fixedOffset=n=>Number.isInteger(n)&&n>=-720&&n<=840;
const digits=n=>String(n).padStart(2,'0');
const minutesLabel=n=>digits(Math.floor(n/60))+':'+digits(n%60);
const zoneLabel=n=>'GMT'+(n<0?'−':'+')+minutesLabel(Math.abs(n));
const localTime=(ms,offset)=>fixedOffset(offset)?
    new Date(ms+offset*minuteMs).toISOString().slice(11,16):time(ms);
function activityClock(wake,sleep,day){
    const midnight=sleep.closesAt-dayMs;
    // Servers before B009 had a single 05–09 wake window. Never substitute it
    // for an inconsistent or missing clock in a personal schedule response.
    const legacy=wake.clock===undefined&&state.offsetMinutes===undefined;
    const clock=legacy?{opensAt:midnight+300*minuteMs,closesAt:midnight+540*minuteMs,
        offsetMinutes:(Date.parse(day+'T00:00:00Z')-midnight)/minuteMs}:wake.clock;
    if(!clock||!fixedOffset(clock.offsetMinutes)||!validDay(wake.day)||!validDay(day))return null;
    if(!legacy&&(!Number.isInteger(clock.wakeMinutes)||clock.wakeMinutes<300||clock.wakeMinutes>=540||
        !Number.isInteger(clock.bedMinutes)||clock.bedMinutes<1260||clock.bedMinutes>=1440||
        !Number.isSafeInteger(clock.opensAt)||!Number.isSafeInteger(clock.closesAt)||
        clock.closesAt<=clock.opensAt||clock.opensAt<midnight||clock.closesAt>=sleep.opensAt||
        (clock.fixedOffset!==false&&(clock.opensAt!==midnight+clock.wakeMinutes*minuteMs||
            clock.closesAt!==midnight+540*minuteMs))||
        sleep.opensAt!==midnight+clock.bedMinutes*minuteMs||
        (state.offsetMinutes!==undefined&&clock.offsetMinutes!==state.offsetMinutes)))return null;
    if(!Number.isSafeInteger(midnight)||midnight+clock.offsetMinutes*minuteMs!==Date.parse(day+'T00:00:00Z'))return null;
    // On a daylight-saving transition a legacy server's future wake edge
    // may have a different UTC offset. Use wall minutes only for its label.
    const wakeMinute=legacy?300:clock.wakeMinutes;
    const windows={wake:{opensAt:midnight+wakeMinute*minuteMs,closesAt:midnight+540*minuteMs},bedtime:sleep};
    for(const w of state.meal.windows)if(Object.hasOwn(times,w.slot))windows[w.slot]=w;
    const labels={};
    for(const slot of Object.keys(dayLabels)){
        const window=windows[slot];
        if(!window)return null;
        const from=(window.opensAt-midnight)/minuteMs,to=(window.closesAt-midnight)/minuteMs;
        if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to>1440||from>=to)return null;
        labels[slot]=from%60===0&&to%60===0?digits(from/60)+'–'+digits(to/60)+'시':
            minutesLabel(from)+'–'+minutesLabel(to);
    }
    return {labels,wakeLabel:minutesLabel(wakeMinute),opensAt:clock.opensAt,closesAt:clock.closesAt,offset:clock.offsetMinutes};
}
let agenda=null, flight=null, agendaTimer=0, receivedStateAt=0;
function cancelAgendaTimer(){
    clearTimeout(agendaTimer);agendaTimer=0;
}
// Refresh the visible schedule at the next server edge. Never open an activity
// with a client timer, or disturb a meal board that was admitted before cutoff.
function scheduleAgenda(received){
    cancelAgendaTimer();
    const screen=page, snapshot=agenda, session=account, gardenView=state;
    const edges=state.meal.windows.flatMap(w=>[w.opensAt,w.closesAt]);
    if(screen==='day'){
        const {clock,sleep}=snapshot;
        edges.push(clock.opensAt,clock.closesAt,sleep.opensAt,sleep.closesAt,...sleep.pending.map(r=>r.expiresAt));
    }else if(screen==='meal'&&!board()){
        // At the wake boundary a legacy account may also change its UTC offset.
        if(Number.isSafeInteger(state.wakeOpensAt))edges.push(state.wakeOpensAt);
        if(fixedOffset(state.offsetMinutes)){
            const day=state.meal.windows[0].day;
            edges.push(Date.parse(day+'T00:00:00Z')+dayMs-state.offsetMinutes*minuteMs);
        }
    }else return;
    const next=Math.min(...edges.filter(ms=>Number.isFinite(ms)&&ms>state.serverTime));
    if(!Number.isFinite(next)||hidden)return;
    function refresh(){
        if(hidden||blocked||page!==screen||session!==account||snapshot!==agenda||gardenView!==state||unconfirmed)return;
        if(document.hidden){
            document.addEventListener('visibilitychange',refresh,{once:true});
            return;
        }
        if(busy||flight||drag||sheet.open){
            agendaTimer=setTimeout(refresh,500);
            return;
        }
        run('',{},true);
    }
    agendaTimer=setTimeout(refresh,Math.max(250,next-state.serverTime-(performance.now()-received)+30));
}
// Match each entry and its section even when another device has claimed a reward.
function keepAgendaPosition(){
    const active=document.activeElement, {action,value}=active.dataset;
    const inGrid=!!active.closest('.dates-grid'), session=account;
    const details=[...app.querySelectorAll('details')].map(d=>({
        group:d.dataset.rewards,open:d.open,scroll:d.scrollTop,focused:d.querySelector('summary')===active
    }));
    const left=window.scrollX,top=window.scrollY;
    return ()=>{
        if(hidden||blocked||sheet.open||!['day','meal'].includes(page)||session!==account)return;
        for(const d of app.querySelectorAll('details')){
            const old=details.find(x=>x.group===d.dataset.rewards);
            if(old){d.open=old.open;d.scrollTop=old.scroll;}
            if(old?.focused)d.querySelector('summary')?.focus({preventScroll:true});
        }
        if(action){
            [...document.querySelectorAll('button[data-action]')].find(el=>!el.disabled&&
                el.dataset.action===action&&el.dataset.value===value&&!!el.closest('.dates-grid')===inGrid)?.focus({preventScroll:true});
        }
        window.scrollTo({left,top,behavior:'instant'});
    };
}
async function loadAgenda(received){
    // Wake and sleep reads can settle an elapsed round. Read rewards after both.
    const [wake,sleep]=await Promise.all([request(null,'/daily/wake'),request(null,'/daily/sleep')]);
    const rewards=await request(null,'/daily/rewards');
    const day=state.meal.windows[0].day;
    if(sleep.day!==day)return false;
    if(!Array.isArray(wake.results)||!Array.isArray(sleep.pending)||
        !Array.isArray(rewards.stamps)||!Array.isArray(rewards.boxes)||!Array.isArray(rewards.fullDays))throw new Error('OFFLINE');
    checkAttendance(rewards);
    const clock=activityClock(wake,sleep,day);
    if(!clock||(rewards.makeupOffer&&rewards.makeupOffer.today!==wake.day))return false;
    const records=rewardRecords(rewards);
    for(const key of changedRewards)if(!records.get(key)?.ready)changedRewards.delete(key);
    for(const old of pendingClaims?.entries??[]){
        const key=rewardKey(old.cmd), current=records.get(key);
        if(current?.ready&&current.row.amount!==old.row.amount)changedRewards.add(key);
    }
    if(agenda&&chosenDay===agenda.wake.day&&wake.day!==agenda.wake.day)chosenDay=wake.day;
    agenda={wake,sleep,rewards,day,records,clock};
    scheduleAgenda(received);
    return true;
}
// A receipt identifies a server entitlement. Never reuse a list index after
// a refresh or round rollover, or use the wallet delta as proof of a grant.
let rewardDialog=null, pendingClaims=null;
const changedRewards=new Set();
const rewardKey=cmd=>JSON.stringify(cmd);
function rewardRecords(r){
    const entries=new Map();
    function add(cmd,row,label,ready=true){
        if(!Number.isSafeInteger(row.amount)||row.amount<=0)throw new Error('OFFLINE');
        entries.set(rewardKey(cmd),{cmd,row,label,ready:row.claimedAt==null&&ready});
    }
    for(const x of r.stamps)add({action:'stamp',day:x.day,slot:x.slot},x,x.day+' · '+dayLabels[x.slot]);
    for(const x of r.fullDays)add({action:'five',day:x.day},x,x.day+' · 다섯 칸');
    for(const x of r.periods??[])add({action:'period',periodDays:x.periodDays,round:x.round},x,
        x.periodDays+'일 · '+x.round+'회차',x.ready===true);
    for(const x of r.boxes)add({action:'sun',cycle:x.cycle,threshold:x.threshold},x,
        '아침해 '+x.cycle+'회차 · 태양 '+x.threshold+'개',x.ready===true);
    return entries;
}
function claimList(){
    return [...agenda.records.values()].filter(x=>x.ready).map(x=>x.cmd);
}
function batchClaims(){
    return claimList().filter(cmd=>!changedRewards.has(rewardKey(cmd)));
}
function claimButton(label,cmd,active){
    const key=rewardKey(cmd), item=agenda.records.get(key);
    if(!item)return button('pay',label,'','',false);
    const ready=active&&item.ready;
    return button(ready?'pay':'rewardInfo',label,key,ready?'primary':'reward-info',true,
        'aria-label="'+esc(item.label+' · '+label+' · 보상 상세')+'"');
}
function sunPanel(r){
    const current=r.boxes.filter(x=>x.cycle===r.cycle).sort((a,b)=>a.threshold-b.threshold);
    const earlier=r.boxes.filter(x=>x.cycle<r.cycle&&x.ready&&x.claimedAt==null);
    const next=current.find(x=>x.threshold>r.gauge);
    const hint=next?'다음 상자까지 태양 '+(next.threshold-r.gauge)+'개':'20개 상자를 받으면 남은 태양이 다음 회차로 넘어가요.';
    const boxes=current.map(x=>{
        const item=agenda.records.get(rewardKey({action:'sun',cycle:x.cycle,threshold:x.threshold}));
        const state=item.ready?'ready':x.claimedAt!=null?'claimed':'locked';
        const label={ready:'수령 가능',claimed:'수령 완료',locked:'잠김'}[state];
        return button(item.ready?'pay':'rewardInfo','<strong>'+x.threshold+'개</strong><span>'+x.amount+'D</span><small>'+label+'</small>',
            rewardKey(item.cmd),'sun-box '+state,true,'aria-label="'+esc(item.label+' · '+x.amount+'D · '+label+' · 보상 상세')+'"');
    }).join('');
    const old=earlier.map(x=>'<div class="row line"><span>'+x.cycle+'회차 · 태양 '+x.threshold+'개</span>'+
        claimButton(x.amount+'D 받기',{action:'sun',cycle:x.cycle,threshold:x.threshold},true)+'</div>').join('');
    return '<div class="feature">'+icon('sun')+'<div><small>아침해 · '+r.cycle+'회차 · 누적 '+r.suns+'개</small>'+
        '<h3>태양 '+r.gauge+' / 20</h3><p>'+hint+'</p></div></div>'+
        '<progress aria-label="아침해" max="20" value="'+r.gauge+'"></progress>'+
        '<div role="group" aria-label="이번 회차 상자" class="sun-grid">'+boxes+'</div>'+
        (old?'<details data-rewards="sun"><summary>지난 회차 미수령 상자 '+earlier.length+'개</summary>'+old+'</details>':'');
}
function rewardHistory(){
    const claimed=[...agenda.records.values()].filter(x=>x.row.claimedAt!=null).sort((a,b)=>b.row.claimedAt-a.row.claimedAt);
    if(!claimed.length)return '';
    return '<details data-rewards="received"><summary>수령 내역 '+claimed.length+'건</summary>'+
        '<small>일과와 기간 보상, 이번 회차 아침해 상자를 보여 드려요.</small>'+
        claimed.map(x=>'<div class="row line"><span>'+esc(x.label)+'</span>'+
            button('rewardInfo',x.row.amount+'D',rewardKey(x.cmd),'reward-info',true,
                'aria-label="'+esc(x.label+' · '+x.row.amount+'D 수령 내역')+'"')+'</div>').join('')+'</details>';
}
function diamond(amount){
    return button('diamond','<span aria-hidden="true">◆</span> 다이아 '+esc(amount)+'개',amount,'diamond',true,'aria-haspopup="dialog"');
}
function diamondInfo(amount){
    if(!sheet.open||!rewardDialog||sheet.querySelector('.diamond-help'))return;
    const help=document.createElement('dialog');
    help.className='diamond-help';
    help.setAttribute('aria-labelledby','diamond-title');
    help.innerHTML='<h2 id="diamond-title">다이아 '+esc(amount)+'개</h2>'+
        '<p>게임에서 사용하는 재화예요. 받은 수량은 지갑 내역에서 확인할 수 있어요.</p>'+
        button('dismissDiamond','닫기','','primary full');
    sheet.append(help);
    help.addEventListener('close',()=>help.remove(),{once:true});
    help.showModal();
}
function showReward(item){
    if(!item||!agenda)return;
    const {row:x,cmd}=item, claimed=x.claimedAt!=null;
    const info=cmd.action==='period'?'누적 '+Math.min(agenda.rewards.fullDayCount,x.threshold)+' / '+x.threshold+'일':
        cmd.action==='sun'?'태양 '+(x.cycle===agenda.rewards.cycle?agenda.rewards.gauge:20)+' / 20개':
        cmd.action==='five'?'하루 출석 5 / 5칸':'활동 시작 도장';
    const status=claimed?'수령 완료':item.ready?'수령 가능':'미달성';
    const date=claimed?'<small>수령 시각 · '+esc(new Date(x.claimedAt).toLocaleString('ko-KR'))+' (기기 시간)</small>':'';
    rewardDialog={commands:item.ready?[cmd]:[]};
    popup('보상 상세','<div class="reward-detail"><strong>'+esc(item.label)+'</strong><p>'+esc(info)+' · '+status+'</p>'+
        (changedRewards.has(rewardKey(cmd))?'<small>보상 변경 · 새 수량을 확인해 주세요.</small>':'')+
        date+diamond(x.amount)+button('collect','보상 받기','','primary',item.ready)+'</div>');
}
function beginClaims(commands){
    const entries=commands.map(cmd=>agenda.records.get(rewardKey(cmd)));
    if(!entries.length||entries.some(x=>!x?.ready))return false;
    if(sheet.open)sheet.close();
    pendingClaims={entries,attempted:0,restore:keepAgendaPosition(),session:account};
    return true;
}
function showClaimResult(){
    if(!pendingClaims||hidden||blocked||page!=='day'||pendingClaims.session!==account)return;
    const {entries,attempted,restore}=pendingClaims;
    pendingClaims=null;
    restore();
    const taken=[],left=[],retry=[],revised=[];
    let confirmedAmount=0;
    const r=agenda.rewards;
    const completeCycle=[5,10,15,20].every(t=>r.boxes.some(x=>x.cycle===r.cycle&&x.threshold===t));
    entries.forEach((prior,i)=>{
        const {cmd,label}=prior, item=agenda.records.get(rewardKey(cmd));
        // The server retains *all* unclaimed previous boxes but drops claimed
        // boxes from previous cycles, including the 20 that moved the gauge.
        const rolled=!item&&cmd.action==='sun'&&cmd.cycle<r.cycle&&completeCycle;
        if(item&&item.row.amount!==prior.row.amount){
            const action=item.row.claimedAt!=null?'서버 수령 확인':item.ready?'새 수량을 확인하고 직접 선택해 주세요.':'현재 받을 수 없어요.';
            revised.push('<li><b>'+esc(label)+'</b><small>'+prior.row.amount+'D → '+item.row.amount+'D · '+action+'</small></li>');
        }else if(rolled||item?.row.claimedAt!=null){
            const amount=(item??prior).row.amount;
            confirmedAmount+=amount;
            taken.push('<li><b>'+esc(label)+'</b>'+diamond(amount)+'</li>');
        }else{
            if(item?.ready)retry.push(cmd);
            const reason=!item?.ready?'상태 확인 필요':i<attempted?'미수령':'요청 전';
            left.push('<li><b>'+esc(label)+'</b><small>'+reason+'</small></li>');
        }
    });
    const title=revised.length?'보상 변경 확인':left.length?(taken.length?'일부만 받았어요':'수령 결과 확인'):'수령을 확인했어요';
    const group=(id,label,rows)=>rows.length?'<section data-result="'+id+'"><h3>'+label+' '+rows.length+'건'+(id==='taken'?' · '+confirmedAmount+'D':'')+'</h3><ul>'+rows.join('')+'</ul></section>':'';
    rewardDialog={commands:retry};
    popup(title,'<div class="reward-detail"><small>서버에서 확인한 결과예요. 같은 보상은 한 번만 지급돼요.</small>'+
        '<div class="reward-results" tabindex="0" role="region" aria-label="항목별 수령 결과">'+
        group('revised','보상 변경',revised)+group('taken','수령 확인',taken)+group('left','남은 항목',left)+'</div><div class="actions">'+
        button('dismiss','확인')+(retry.length?button('collect','다시 받기 · '+retry.length,'','primary'):'')+'</div></div>');
    const first=rewardKey(entries[0].cmd);
    lastFocus=[...app.querySelectorAll('[data-action=rewardInfo],[data-action=pay]')]
        .find(el=>el.dataset.value===first&&el.getClientRects().length)||
        app.querySelector('[data-action=payAll]:enabled')||app.querySelector('[data-action=dates]');
    sheet.scrollTop=0;
}
// Calendar navigation never changes the activity day supplied by the account.
let chosenDay='', showDates=false;
// A makeup is an attendance mark, never a claimable activity. Only the server
// determines eligibility, wallet movement and newly unlocked rewards.
let makeupDialog=null, shopWaiting=false;
function validDay(value){
    return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
        Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
function checkAttendance(r){
    if(r.makeupOffer!=null){
        const o=r.makeupOffer;
        if(o.account!==account.id)throw new Error('AUTH');
        if(!validDay(o.today)||!validDay(o.firstDay)||o.firstDay>o.today||o.cost!==3||
            ![o.revision,o.free,o.paid,o.free+o.paid].every(n=>Number.isSafeInteger(n)&&n>=0)||
            !Array.isArray(r.makeups))throw new Error('OFFLINE');
    }
    if(r.makeups!=null&&(!Array.isArray(r.makeups)||r.makeups.some(m=>
        !validDay(m?.day)||!Object.hasOwn(dayLabels,m.slot)||m.cost!==3||
        ![m.paid,m.free,m.unlocked].every(n=>Number.isSafeInteger(n)&&n>=0)||m.free+m.paid!==m.cost)))throw new Error('OFFLINE');
}
function canFill(r,day,slot){
    const o=r.makeupOffer;
    const matches=x=>x.day===day&&x.slot===slot;
    return o&&day>=o.firstDay&&day<o.today&&Object.hasOwn(dayLabels,slot)&&
        !r.stamps.some(matches)&&!r.makeups.some(matches);
}
function attendanceFocus(slot){
    return app.querySelector('.badges [data-action=makeup][data-value="'+slot+'"]')||
        app.querySelector('.dates-grid [aria-pressed=true]');
}
function makeupSheet(slot,title,body,dialog={}){
    makeupDialog=dialog;
    popup(title,'<div class="makeup-note"><b>'+chosenDay+' · '+dayLabels[slot]+'</b>'+body+'</div>');
    lastFocus=attendanceFocus(slot);
}
function makeupQuote(slot,notice=''){
    const r=agenda.rewards, offer=r.makeupOffer;
    if(!canFill(r,chosenDay,slot)||notice==='DAILY_OCCUPIED'||notice==='DAILY_INELIGIBLE'){
        return makeupSheet(slot,'달력을 확인해 주세요',notice==='DAILY_OCCUPIED'?
            '<p>이미 채워진 칸이에요. 추가로 차감하지 않았어요.</p>':'<p>지금은 이 칸을 채울 수 없어요.</p>');
    }
    const total=offer.paid+offer.free, enough=total>=offer.cost;
    const info=(notice?'<p role="status">잔액이나 출석 정보가 바뀌었어요. 다시 확인해 주세요.</p>':'')+
        '<div class="makeup-cost"><span>필요 '+offer.cost+'D</span><span>보유 '+total+'D</span></div>'+
        '<small>유료 '+offer.paid+'D · 무료 '+offer.free+'D · 유료부터 사용해요.</small>'+
        '<p>다섯 칸 완성과 누적 7·10·30일 보상에만 반영돼요.</p>'+
        '<small>활동 보상 5D, 태양, 체력, 애정도, 카드와 음성은 지급되지 않아요.</small>';
    const action=enough?button('fill',offer.cost+'D로 채우기','','primary'):
        '<a id="makeup-shop" href="/wallet-lab/?shop=1#attendance" target="_blank" rel="noopener noreferrer">상점으로</a>';
    const hint=enough?'채우면 '+(total-offer.cost)+'D가 남아요.':
        '모의 상점이 새 탭에서 열려요. 돌아오면 잔액을 다시 확인해요. 자동으로 결제되지 않아요.';
    makeupSheet(slot,enough?'빈칸을 채울까요?':(offer.cost-total)+'D가 부족해요',
        info+'<small>'+hint+'</small><div class="actions">'+button('dismiss','취소')+action+'</div>',
        {slot,offer,day:chosenDay,session:account,enough});
}
function makeupResult(cmd,receipt,prior){
    const r=agenda.rewards;
    const fresh=claimList().filter(c=>(c.action==='five'&&c.day===cmd.day||c.action==='period')&&
        !prior.has(JSON.stringify(c)));
    // Simultaneous claims on another device can change the ready list. Do not
    // silently substitute an unrelated item for one from this transaction.
    const claims=fresh.length===receipt.unlocked&&fresh.some(c=>c.action==='five')?fresh:[];
    const label=c=>c.action==='five'?'다섯 칸':c.periodDays+'일 '+c.round+'회차';
    const balance=r.makeupOffer;
    const summary=claims.length?claims.map(label).join(' · ')+' 보상을 받을 수 있어요.':
        receipt.unlocked?'현재 수령 가능한 보상을 일과에서 확인해 주세요.':'새로 열린 보상은 없어요.';
    makeupSheet(cmd.slot,'빈칸을 채웠어요',
        '<p>'+receipt.cost+'D 사용 · 유료 '+receipt.paid+'D / 무료 '+receipt.free+'D</p>'+
        (balance?'<small>현재 잔액 '+(balance.paid+balance.free)+'D</small>':'')+
        '<strong>새로 열린 보상 '+receipt.unlocked+'개</strong><p>'+summary+'</p>'+
        (claims.length?button('fillClaim','보상 받기','','primary full'):button('dismiss','확인','','primary full')),{claims});
}
// A failed write can still have committed. Re-read the receipt ledger; never
// automatically submit another debit, even after a session or date change.
function reviewMakeup(slot,quote=null){
    if(!showDates||page!=='day'||!agenda||!Object.hasOwn(dayLabels,slot))return;
    if(quote&&(!sheet.open||!quote.enough||quote.session!==account||quote.day!==chosenDay))return;
    const prior=new Set(claimList().map(c=>JSON.stringify(c)));
    lock(true);
    pending=(async()=>{
        try{
            let command,error;
            if(quote){
                await verifyAccount(quote.session);
                if(hidden||!sheet.open||quote!==makeupDialog)return;
                command={action:'makeup',day:chosenDay,slot,requestId:crypto.randomUUID(),offer:quote.offer};
                try{await request(command,'/daily/rewards',true);}
                catch(e){if(e.message==='AUTH')throw e;error=e.message;}
            }
            await sync();
            if(hidden)return;
            render();
            if(!command)return makeupQuote(slot);
            const r=agenda.rewards;
            const receipt=r.makeups?.find(m=>m.requestId===command.requestId&&m.day===command.day&&m.slot===slot);
            if(receipt)return makeupResult(command,receipt,prior);
            if(['DAILY_OCCUPIED','DAILY_INELIGIBLE','DAILY_RECONFIRM','WALLET_NO_FUNDS'].includes(error))
                return makeupQuote(slot,error);
            const occupied=!canFill(r,chosenDay,slot);
            makeupSheet(slot,'출석 기록을 확인했어요',occupied?'<p>더 이상 채울 수 없는 칸이에요. 달력과 잔액을 확인해 주세요.</p>':
                '<p>아직 채우기 기록이 없어요. 다음에 다시 확인해 주세요.</p>');
        }catch(e){fail(e.message);}
        finally{
            lock(false);
            if(sheet.open&&makeupDialog){
                sheet.scrollTop=0;
                const title=$('#sheet-title');
                title.tabIndex=-1;
                title.focus({preventScroll:true});
            }
        }
    })();
    return pending;
}
function returnFromShop(){
    if(!shopWaiting||document.hidden||hidden||busy||blocked||sheet.open||!state)return;
    shopWaiting=false;
    run('',{},true);
}
window.addEventListener('focus',returnFromShop);

function calendarPanel(){
    const {wake:{day},rewards:r}=agenda;
    if(!chosenDay||chosenDay>day)chosenDay=day;
    const [year,month]=chosenDay.split('-').map(Number);
    const first=new Date(Date.UTC(year,month-1,1)), end=new Date(Date.UTC(year,month,0));
    const key=dt=>dt.toISOString().slice(0,10);
    const prev=key(new Date(Date.UTC(year,month-2,1))),next=key(new Date(Date.UTC(year,month,1)));
    const present=new Map();
    for(const stamp of [...r.stamps,...(r.makeups??[])]){
        if(!present.has(stamp.day))present.set(stamp.day,new Map());
        present.get(stamp.day).set(stamp.slot,stamp);
    }
    const cells=Array.from({length:end.getUTCDate()},(_,i)=>{
        const id=key(new Date(Date.UTC(year,month-1,i+1)));
        const n=present.get(id)?.size??0;
        return button('chooseDay',`<strong>${i+1}</strong><small>${n===5?'완성':n?n+'/5':'·'}</small>`,id,n===5?'filled':'',id<=day,
          `aria-label="${id} 도장 ${n}개" aria-pressed="${id===chosenDay}"`);
    }).join('');
    const slots=present.get(chosenDay)??new Map();
    const badges=Object.entries(dayLabels).map(([k,name])=>{
        const entry=slots.get(k);
        if(entry&&entry.cost!=null)return '<span class="filled-mark">'+name+'<small>채움</small></span>';
        if(!entry&&canFill(r,chosenDay,k))return button('makeup',name+'<small>채우기</small>',k,'makeup',true,
            'aria-label="'+chosenDay+' '+name+' 빈칸 채우기 · '+r.makeupOffer.cost+'D"');
        return `<span class="${entry?'marked':''}">${name}<small>${entry?(entry.claimedAt==null?'미수령':'수령'):'빈칸'}</small></span>`;
    }).join('');
    const offer=r.makeupOffer, five=r.fullDays.find(x=>x.day===chosenDay);
    const hint=offer?
        '<small>보유 '+(offer.paid+offer.free)+'D · 지난 빈칸은 한 칸에 '+offer.cost+'D로 채워요.</small>':
        '<small>지난 빈칸을 채울 수 있는지 확인되지 않았어요.</small>';
    const bonus=chosenDay!==agenda.day&&five?'<div class="row line"><strong>다섯 칸 보너스</strong>'+
        claimButton(five.claimedAt==null?five.amount+'D 받기':'받음',{action:'five',day:chosenDay},five.claimedAt==null)+'</div>':'';
    return `<section class="panel work dates">
        <div class="row"><h3>출석 달력</h3>${button('chooseDay','오늘',day,'link')}</div>
        <div class="row">${button('chooseDay','이전 달',prev,'',year>1970||month>1)}
        <strong>${year}년 ${month}월</strong>${button('chooseDay','다음 달',next,'',next<=day)}</div>
        <div class="dates-grid">${[...'일월화수목금토'].map(v=>'<b>'+v+'</b>').join('')}${'<span></span>'.repeat(first.getUTCDay())}${cells}</div>
        <h3>${Number(chosenDay.slice(-2))}일 · 도장 ${slots.size} / 5</h3><div class="badges">${badges}</div>
        ${hint}${bonus}<small>다섯 칸을 채운 날을 한 번씩 누적해요. ‘채움’은 활동 보상이 없는 칸이에요.</small>
    </section>`;
}
function periodsPanel(r){
    if(!r.periods?.length)return '';
    const past=r.periods.filter(x=>x.claimedAt!=null);
    const entries=r.periods.filter(x=>x.claimedAt==null);
    const rows=entries.map(x=>`<div class="row line"><div><strong>${x.periodDays}일 · ${x.round}회차</strong>
        <small>${x.ready?'누적 '+x.threshold+'일 달성':(x.threshold-r.fullDayCount)+'일 더 필요해요'}</small></div>
        ${claimButton(x.amount+(x.ready?'D 받기':'D 잠김'),{action:'period',periodDays:x.periodDays,round:x.round},x.ready)}</div>`).join('');
    return `<section class="panel work periods"><div class="row"><h3>기간 보상</h3><span class="tag">누적 ${r.fullDayCount}일</span></div>
      <div>${rows}</div>${past.length?`<details data-rewards="periods"><summary>받은 기간 보상 ${past.length}건</summary>${past.map(x=>`<p>${x.periodDays}일 · ${x.round}회차　${x.amount}D 수령</p>`).join('')}</details>`:''}</section>`;
}
function dayPanel(){
    if(!agenda)return '<section class="panel">일과를 다시 확인해 주세요.</section>';
    const {day,wake,sleep,rewards:r,clock}=agenda;
    const stamps=r.stamps.filter(x=>x.day===day), five=r.fullDays.find(x=>x.day===day);
    const rows=Object.keys(dayLabels).map(k=>{
        const stamp=stamps.find(x=>x.slot===k), w=state.meal.windows.find(x=>x.slot===k);
        let status,action='';
        if(k==='wake'){
            const today=wake.day===day;
            status=!today?'예정':wake.complete?'완료':wake.pending?'진행':!wake.open?'마감':wake.entered?'진행':'시작 가능';
            if(wake.open&&today&&!wake.entered)action=button('wakeEnter','시작','','primary');
        }else if(w){
            const live=opened.has(w.mealId);
            status=w.completed?'완료':live?'진행':w.canEnter?(w.started?'진행':'시작 가능'):state.serverTime<w.opensAt?'예정':w.open?'진행':'마감';
            if(live)action=button('resume','계속',w.mealId,'primary');
            else if(w.canEnter)action=button('mealEnter',w.started?'계속':'입장',k,'primary');
        }else{
            status=sleep.completed?'완료':sleep.started?'진행':sleep.open?'시작 가능':'예정';
            if(sleep.canEnter&&!sleep.started)action=button('sleepEnter','시작','','primary');
        }
        const pay=stamp?claimButton(stamp.claimedAt==null?stamp.amount+'D 받기':'받음',{action:'stamp',day,slot:k},stamp.claimedAt==null):'';
        const active=w?ongoing(w):k==='wake'?wake.day===day&&!wake.complete&&(!!wake.pending||wake.open&&wake.entered):
            sleep.started&&!sleep.completed;
        return {active,html:`<div class="phase" data-slot="${k}"><div><strong>${dayLabels[k]}</strong><small>${clock.labels[k]} · ${status}</small></div>${action}${pay}</div>`};
    }).sort((a,b)=>Number(b.active)-Number(a.active)).map(row=>row.html).join('');
    const others=r.stamps.filter(x=>x.day!==day&&x.claimedAt==null).map(x=>
        `<div class="row line"><span>${esc(x.day)} · ${esc(dayLabels[x.slot])}</span>${claimButton(x.amount+'D 받기',{action:'stamp',day:x.day,slot:x.slot},true)}</div>`).join('')+
        r.fullDays.filter(x=>x.day!==day&&x.claimedAt==null).map(x=>
        `<div class="row line"><span>${esc(x.day)} · 다섯 칸</span>${claimButton(x.amount+'D 받기',{action:'five',day:x.day},true)}</div>`).join('');
    const nights=sleep.pending.map(x=>`<div class="row line"><div><strong>잠자리 준비</strong><small>${esc(x.day)} · 읽기와 별개예요.</small></div>${button('sleepClose','함께 잠들기',x.day,'primary')}</div>`).join('');
    const doors=wake.day===day&&wake.entered?`<section class="panel work"><h3>기상 · ${wake.results.length}/5명</h3>
        <p>5초 동안 토닥여서 마지막 순간에 하트를 초록 구간에 맞춰 주세요.</p>
        <div class="doors">${Object.keys(members).map(m=>{
            const result=wake.results.find(v=>v.ae===m);
            const caption=result?'+'+result.affection:wake.pending?.ae===m?'판정 중':wake.open?'깨우기':'마감';
            return button('wakeStart',member(m)+esc(who(m))+'<small>'+esc(caption)+'</small>',m,'',wake.open&&!wake.pending&&!result);
        }).join('')}</div>${wake.pending?'<small>진행 중인 판정은 종료 후 다시 불러오세요.</small>':''}</section>`:'';
    return `<div class="layout day"><div class="stack"><section class="panel work">
       <div class="row"><div><small>${esc(day)} · 계정 ${zoneLabel(clock.offset)}</small><h2>오늘의 일과</h2></div><span class="tag">도장 ${stamps.length} / 5</span></div>
       ${wake.day===day?'':'<p class="lesson">출석은 '+esc(wake.day)+' 기준이에요. '+clock.wakeLabel+'부터 오늘 일과가 시작돼요.</p>'}
       <div>${rows}</div>${nights}
       <div class="row line"><strong>다섯 칸 보너스</strong>${claimButton(!five?'잠김':five.claimedAt!=null?'받음':five.amount+'D 받기',{action:'five',day},!!five&&five.claimedAt==null)}</div>
       <small>활동을 시작하면 도장을 찍고, 완료하면 태양을 모아요.</small>
       ${button('dates',showDates?'달력 접기':'출석 달력 보기','','full')}
       </section>${showDates?calendarPanel():''}${doors}</div>
       <div class="stack"><section class="panel work sunshine">${sunPanel(r)}
       ${others?'<details data-rewards="day"><summary>지난 미수령 보상</summary>'+others+'</details>':''}${rewardHistory()}
       ${changedRewards.size?'<small>보상 수량이 바뀐 '+changedRewards.size+'건은 상세에서 직접 선택해 주세요.</small>':''}
       ${button('payAll','보상 모두 받기 · '+batchClaims().length+'건','','primary full',batchClaims().length>0)}
       <small>수령 요청 후 서버 기록을 다시 확인해요. 새로 열린 상자는 다음에 받을 수 있어요.</small></section>${periodsPanel(r)}</div></div>`;
}
// Only this tab keeps taps. Send elapsed milliseconds, never a locally awarded score.
function wakeGame(view,id){
    const a=view?.pending;
    if(!a||a.requestId!==id||a.left)return;
    const start=performance.now()-Math.max(0,view.serverTime-a.startedAt);
    const duration=a.deadline-a.startedAt;
    const {min,max,step,fall,start:initial}=a.profile;
    const taps=[];
    let pos=initial,last=0,animation,done=false;
    const clock=()=>Math.max(0,Math.floor(performance.now()-start));
    const at=ms=>Math.max(0,pos-(ms-last)*fall/1000);
    popup(who(a.ae)+' 깨우기',`<p>마지막 순간에 하트를 초록 구간에 맞춰 주세요.</p>
      <div class="wave"><div id="good"></div><span id="heart">♥</span></div>
      <button type="button" id="pat" class="primary full">토닥이기 · <span id="seconds"></span></button>
      <p>도중에 닫거나 다른 앱으로 이동하면 이번 도전은 실패로 기록돼요.</p>`);
    const heart=$('#heart'),pat=$('#pat'),seconds=$('#seconds'),good=$('#good');
    good.style.left=min*100+'%';good.style.width=(max-min)*100+'%';
    function stop(left){
        if(done)return;
        done=true;cancelAnimationFrame(animation);
        sheet.removeEventListener('close',exit);
        document.removeEventListener('visibilitychange',visibility);
        window.removeEventListener('pagehide',exit);
        flight=null;
        if(sheet.open)sheet.close();
        const body={action:left?'leave':'finish',day:view.day,attemptId:a.attemptId,...(left?{}:{taps})};
        if(hidden)return request(body,'/daily/wake').catch(()=>{});
        return doDay('wake',[body]);
    }
    function exit(){stop(clock()<duration);}
    function visibility(){if(document.hidden)exit();}
    function tick(){
        const ms=clock();
        if(ms>=duration){stop(false);return;}
        seconds.textContent=((duration-ms)/1000).toFixed(1)+'초';
        heart.style.left=at(ms)*100+'%';
        animation=requestAnimationFrame(tick);
    }
    pat.addEventListener('click',()=>{
        const ms=clock();
        if(ms>=duration||done||taps.length>=500)return;
        taps.push(ms);
        pos=Math.min(1,at(ms)+step);last=ms;
    });
    sheet.addEventListener('close',exit);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',exit);
    flight=exit;
    tick();
    if(document.hidden||hidden)exit();
}
async function doDay(route,commands){
    if(busy||hidden||blocked||unconfirmed||!agenda||!commands.length||commands.includes(undefined))return;
    if(route==='rewards'&&!beginClaims(commands))return;
    lock(true);
    const cmd=commands[0];
    pending=(async()=>{
        let err='';
        try{
            // The server returns the complete updated view on each claim. Recheck
            // the first quote, then compare each successive offer before posting.
            let latest=route==='rewards'?rewardRecords(await request(null,'/daily/rewards',true)):null;
            for(const body of commands){
                if(latest){
                    const current=latest.get(rewardKey(body)), previous=pendingClaims.entries[pendingClaims.attempted];
                    if(!current?.ready||current.row.amount!==previous.row.amount)break;
                    pendingClaims.attempted++;
                }
                const updated=await request(body,'/daily/'+route);
                if(latest)latest=rewardRecords(updated);
            }
        }catch(e){err=e.message;}
        try{
            if(err==='AUTH')return fail(err);
            // Re-read on loss or partial batch. Do not replay an ambiguous new entry across a day change.
            await sync();
            if(hidden)return;
            render();
            if(route==='rewards')return; // Show the reconciled ledger once controls are active.
            if(err)toast(message[err]??'서버 기록을 다시 불러왔어요. 남은 항목을 확인해 주세요.');
            else if(cmd.action==='finish'){
                const r=agenda.wake.results.find(v=>v.attemptId===cmd.attemptId);
                if(r)popup(who(r.ae)+' 기상',`<div class="feature">${member(r.ae)}<div><h3>${r.success?'성공!':'잠에서 깼어요.'}</h3>
                  <p>애정도 +${r.affection} · ${agenda.wake.results.length}/5명 기상</p></div></div>${button('dismiss','확인','','primary full')}`);
            }else if(cmd.action==='close')toast('함께 잠들었어요. 시작한 날의 완료 기록을 확인하세요.');
        }catch(e){fail(e.message);}
        finally{
            lock(false);
            if(route==='rewards')showClaimResult();
            if(!blocked&&state&&cmd.action==='start'&&hidden&&agenda?.wake?.pending?.requestId===cmd.requestId)request({action:'leave',day:cmd.day,attemptId:agenda.wake.pending.attemptId},'/daily/wake').catch(()=>{});
            if(!blocked&&state&&!hidden&&cmd.action==='start'&&agenda?.wake?.pending?.requestId===cmd.requestId)wakeGame(agenda.wake,cmd.requestId);
        }
    })();
    return pending;
}
function render(){
    dismissSpeech();
    if(!state)return;
    if(page!=='day')scheduleAgenda(receivedStateAt);
    $('#count').textContent=total(state.stock)+total(state.meal.carry);
    $('[data-action=stock]').disabled=false;
    $('#revision').textContent=`서버 응답 ${localTime(state.serverTime,state.offsetMinutes)} ${fixedOffset(state.offsetMinutes)?zoneLabel(state.offsetMinutes):'기기 시간'} · 저장 번호 ${state.revision}`;
    const nav=button('tab',icon('sprout')+'텃밭','garden','',true,`aria-pressed="${garden()}"`)+button('tab',icon('dish')+'식사 준비','meal','',true,`aria-pressed="${page==='meal'}"`)+
        button('tab',icon('sun')+'일과','day','',true,`aria-pressed="${page==='day'}"`);
    app.innerHTML=`<div class="bar"><nav aria-label="플레이 모드">${nav}</nav><small>누적 수령 ${state.harvested}개</small></div>`+
      (reviewMode||bookArt?`<p class="review">${pictures?'원장 그림 검수 중 · 출시 미승인':'원장 그림 연결 실패 · 기본 도형 표시'}</p>`:'')+
      (diaryMode&&page==='day'?'<section class="panel"><a href="/diary-lab/">별빛 다이어리 · 잠자리 이야기 읽기</a></section>':'')+
      (page==='day'?dayPanel():garden()?gardenPanel():board()?mealPanel():mealList());
    app.dataset.revision=state.revision;app.dataset.screen=page==='day'?'day':garden()?'C095':board()?'C021':'C025';
}
function stock(){
    const basic=Object.entries(state.stock).filter(([,n])=>n>0).map(([k,n])=>[mat(k),n]);
    const carry=Object.entries(state.meal.carry).filter(([,n])=>n>0).map(([k,n])=>[steps.has(k)?`${steps.get(k).r.name} ${steps.get(k).level}단계`:k,n]);
    function group(name,rows){
        return `<h3>${name}</h3>${rows.length?rows.map(([id,n])=>`<div class="row line">${esc(id)}<b>× ${n}</b></div>`).join(''):'<p>아직 담긴 재료가 없어요.</p>'}`;
    }
    popup('재료함',group('첫 재료',basic)+group('보관한 요리 조각',carry));
}
function completion(id){
    const r=state.meal.results.find(r=>r.mealId===id);
    if(!r)return;
    const cards=firstServings(r);
    const meals=cards?r.recipes.filter(id=>!r.grantedCardIds.includes(book.cards.get(id)?.id)):r.recipes;
    popup(r.completed?'함께 잘 먹었어요!':'이번 준비를 마쳤어요',`<div class="feature">${icon(r.completed?'dish':'basket')}<div><strong>${r.day} ${times[r.slot]}</strong>
    <p>${r.completed?'함께 먹기 완료':'상차림 미완료'}</p></div></div>
    ${meals.map(k=>`<div class="row line"><span>${esc(who(catalog.get(k)?.member))}</span><strong>${esc(food(k))}</strong></div>`).join('')}
    ${cards}
    <p>남은 재료와 요리 조각은 재료함에서 확인할 수 있어요.</p>${button('stock','재료함 보기','','primary full')}`);
}
const bookLimit=5;
let bookView=null;
function openBook(id='',filter='all'){
    if(!book)return popup('레시피북','<p>발견 기록을 확인하지 못했어요. 창을 닫고 새로고침해 주세요.</p>');
    const index=id?[...catalog.keys()].indexOf(id):-1;
    bookView={index:Math.max(0,Math.floor(index/bookLimit)),member:'',filter};
    if(index>=0)recipeInfo(id);
    else bookList();
}
function bookDialog(title,body){
    popup(title,'<div class="cookbook">'+body+'</div>');
    sheet.scrollTop=0;
    $('#sheet-title').tabIndex=-1;
    $('#sheet-title').focus({preventScroll:true});
}
function recipeTitle(r){
    return discovered(r.steps.at(-1))||who(r.member)+'의 요리 '+r.id.slice(1);
}
function bookArtTile(r){
    const id=r.steps.at(-1);
    return discovered(id)?tile(id,icon('dish')):'<span class="unknown" aria-label="미발견">?</span>';
}
function bookList(focus=''){
    if(!book||!bookView)return;
    const {member:memberId,filter}=bookView;
    const recipes=[...catalog.values()].filter(r=>{
        if(memberId&&r.member!==memberId)return false;
        if(filter==='cards')return book.cards.has(r.id);
        if(filter==='missing')return discoveredCount(r)<r.steps.length;
        if(filter==='discovered')return discoveredCount(r)>0;
        return true;
    });
    const last=Math.max(0,Math.ceil(recipes.length/bookLimit)-1);
    const index=bookView.index=Math.max(0,Math.min(last,bookView.index));
    function segment(action,title,items,chosen){
        return '<div class="book-segment" role="group" aria-label="'+title+'">'+
            items.map(([id,text])=>button(action,esc(text),id,'',true,'aria-pressed="'+(chosen===id)+'"')).join('')+'</div>';
    }
    const status=[['all','전체'],['discovered','발견'],['missing','미완성'],['cards','카드']];
    const limits=[['','모두'],...Object.keys(members).map(k=>[k,who(k)])];
    const list=recipes.slice(index*bookLimit,(index+1)*bookLimit).map(r=>{
        const count=discoveredCount(r),owned=book.cards.has(r.id);
        const points=r.steps.map(key=>'<i class="'+(discovered(key)?'known':'')+'"></i>').join('');
        return button('bookDetail',bookArtTile(r)+'<span><b>'+esc(recipeTitle(r))+'</b><small>'+
            esc(who(r.member))+' · '+count+'/'+r.steps.length+'단계 발견</small><span class="book-track" aria-hidden="true">'+points+'</span></span>'+
            '<span class="book-chip">'+(owned?'첫 대접':count===r.steps.length?'완성':'보기')+'</span>',r.id,'book-entry'+(owned?' owned':''));
    }).join('');
    bookDialog('레시피북','<div class="book-metrics"><span>발견 단계 <b>'+book.names.size+' / '+steps.size+
        '</b></span><span>요리 카드 <b>'+book.cards.size+' / '+catalog.size+'</b></span></div>'+
        segment('bookFilter','발견 상태',status,filter)+segment('bookMember','멤버',limits,memberId)+
        '<div class="book-nav">'+button('bookPage','이전',index-1,'',index>0)+
        '<small role="status">'+recipes.length+'종 · '+(index+1)+' / '+(last+1)+'</small>'+
        button('bookPage','다음',index+1,'',index<last)+'</div>'+
        (list||'<p class="lesson">'+(filter==='cards'?'처음 대접한 요리가 카드로 남아요.':'이 조건에 맞는 요리가 없어요.')+'</p>'));
    if(focus)sheet.querySelector('[data-action="'+focus+'"][aria-pressed=true]')?.focus({preventScroll:true});
}
function recipeInfo(id){
    const r=catalog.get(id);
    if(!book||!bookView||!r)return;
    const card=book.cards.get(id),showCells=page==='meal'&&!!board();
    const [date,slot]=card?card.mealId.split(':'):[];
    const detail=r.steps.map((key,i)=>{
        const label=discovered(key),count=showCells?cells().filter(x=>x===key).length:0;
        const symbol=label?tile(key,icon(i===r.level?'dish':i?'sprout':'seed')):'<span class="unknown" aria-label="미발견">?</span>';
        return '<li class="'+(label?'found':'locked')+'">'+symbol+'<span><small>'+i+'단계'+(i===r.level?' · 완성':'')+
            '</small><b>'+esc(label||'미발견')+'</b></span>'+(label&&showCells?'<small>작업대 '+count+'개</small>':'')+'</li>';
    }).join('');
    bookDialog('레시피북','<div class="book-heading">'+button('bookBack','목록')+'<small>'+esc(who(r.member))+' · '+
        discoveredCount(r)+' / '+r.steps.length+'단계 발견</small></div>'+
        '<section class="book-cover'+(card?' owned':'')+'">'+bookArtTile(r)+'<div><h3>'+esc(recipeTitle(r))+'</h3>'+
        (card?'<b>첫 대접 카드</b><small>'+esc(date)+' '+times[slot]+'</small>':'<small>처음 대접하면 요리 카드가 열려요.</small>')+
        '</div></section><ol class="book-path">'+detail+'</ol>'+
        '<p class="book-rule">같은 단계의 같은 조각 두 개를 합쳐요. 처음 얻은 단계를 여기서 다시 볼 수 있어요.</p>');
}
function bookProgress(id){
    const r=catalog.get(id);
    return book&&r?'레시피북 · '+discoveredCount(r)+'/'+r.steps.length:'레시피북';
}
function firstServings(result){
    const ids=result.grantedCardIds;
    if(!book||!result.completed||!Array.isArray(ids)||ids.length===0||new Set(ids).size!==ids.length)return '';
    const first=result.recipes.map(id=>book.cards.get(id)).filter(c=>c&&c.mealId===result.mealId&&ids.includes(c.id));
    if(first.length!==ids.length)return '';
    return '<section class="first-servings"><h3>첫 대접 카드 '+first.length+'장</h3><div>'+
        first.map(c=>button('firstCard',bookArtTile(catalog.get(c.recipeId))+'<small>'+esc(who(catalog.get(c.recipeId).member))+'</small><span>'+esc(recipeTitle(catalog.get(c.recipeId)))+'</span>',c.recipeId)).join('')+
        '</div><small>카드를 누르면 발견한 단계를 볼 수 있어요.</small></section>';
}
function concealBook(){
    if(!sheet.querySelector('.cookbook,.first-servings'))return;
    bookView=null;
    if(sheet.open)sheet.close();
    $('#sheet-body').replaceChildren();
}
window.addEventListener('storage',concealBook);
window.addEventListener('blur',concealBook);
document.addEventListener('visibilitychange',()=>{if(document.hidden)concealBook();});
window.addEventListener('pagehide',concealBook);
function switchMeal(id){
    if(!opened.has(id))return;
    current=id;page='meal';owner=board().orders.find(o=>!o.plated)?.member??board().orders[0].member;
    selected=null;render();
}
function plotAt(id){
    plot=Number(id);draft='';selected=null;page='garden';render();
}
async function checkLeave(){
    // A tab can stay open without input across cutoff. Confirm against the server before closing it.
    const id=current;
    await run();
    if(hidden||blocked||unconfirmed||!state||!id||id!==current||!board())return;
    if(board().afterCutoff)return popup('식탁에서 나갈까요?',`<p>지금 나가면 이번 식사 준비에 다시 들어올 수 없어요.</p><div class="actions">${button('dismiss','계속 준비하기','','primary')}${button('leaveYes','나가기')}</div>`);
    return mealAction('mealLeave');
}
function act(el) {
    if(busy||hidden||el.disabled)return;
    const {action:a,value:v}=el.dataset;
    if(flight&&a!=='dismiss')return;
    if(a==='refresh')return run();
    if(a==='dismiss')return sheet.close();
    if(!state||blocked||unconfirmed)return;
    const p=gardenPlot();
    switch(a) {
    case 'tab':
        page=v;selected=null;
        if(v==='day')return run();
        render();break;
    case 'wakeEnter':return doDay('wake',[{action:'enter'}]);
    case 'wakeStart':return doDay('wake',[{action:'start',ae:v,day:agenda.day,requestId:crypto.randomUUID()}]);
    case 'sleepEnter':return doDay('sleep',[{action:'enter'}]);
    case 'sleepClose':return doDay('sleep',[{action:'close',day:v}]);
    case 'dates':
        showDates=!showDates;render();
        if(showDates)app.querySelector('.dates').scrollIntoView({block:'nearest'});
        break;
    case 'chooseDay':
        chosenDay=v;render();app.querySelector('.dates button[aria-pressed=true]')?.focus({preventScroll:true});break;
    case 'diamond':return diamondInfo(v);
    case 'dismissDiamond':return sheet.querySelector('.diamond-help')?.close();
    case 'pay':case 'rewardInfo':return showReward(agenda?.records.get(v));
    case 'collect':
        if(sheet.open&&rewardDialog?.commands.length)return doDay('rewards',rewardDialog.commands);
        break;
    case 'makeup':return reviewMakeup(v);
    case 'fill':if(makeupDialog?.enough)return reviewMakeup(makeupDialog.slot,makeupDialog);
        break;
    case 'fillClaim':
        if(makeupDialog?.claims?.length&&sheet.open){
            const claims=makeupDialog.claims;
            sheet.close();
            return doDay('rewards',claims);
        }
        break;
    case 'payAll':return doDay('rewards',batchClaims());
    case 'plot':{
        const n=Number(v);
        if(!isOpen(state.plots.find(x=>x.plot===n)))return reviewOpening(n);
        plotAt(n);speak();break;}
    case 'quoteAgain':if(sheet.open)return reloadOpening(Number(v));break;
    case 'unlockPlot':
        if(sheet.open&&opening?.view===state&&opening.args.plot===Number(v)&&opening.args.accountId===account.id)
            return run(a,opening.args);
        break;
    case 'chooseHelper':return chooseHelper(p);
    case 'placeAt':
        if(sheet.open&&extension(plot)&&Object.hasOwn(members,v)&&!assigned(v))return run(a,{plot,member:v});
        break;
    case 'preview':preview=v;plotAt(plot);break;
    case 'target':draft=v;render();$('#recipe').focus();break;
    case 'source':
        preview=board().slot;plotAt(state.plots.find(p=>p.member===catalog.get(v).member).plot);
        draft=v;render();break;
    case 'select':return run('select',{plot,recipe:$('#recipe').value});
    case 'activate':return run(a,{plot});
    case 'place':return run(a,{member:p.member});
    case 'release':return run(a,{member:p.helper});
    case 'draw':return run(a,{plot,slot:state.board.indexOf(null)});
    case 'cell':clickCell(Number(v));break;
    case 'merge':case 'mealMerge':{
        const pair=firstPair();
        if(pair)return mergeMove(...pair);
        break;}
    case 'harvest':{
        const slot=ready();
        if(slot>=0){plot=state.board[slot].plot;draft='';return run(a,{slot});}
        break;}
    case 'openHarvestBox':
        if(state.boxStatus?.enabled===true&&state.boxStatus.remaining>0&&Number(v)===state.boxStatus.opened+1)
            return run(a,{box:Number(v)});
        break;
    case 'claim':return run(a,{harvestId:state.plots.find(x=>x.plot===Number(v)).pending.harvestId});
    case 'stock':return stock();
    case 'list':current='';owner='';selected=null;render();break;
    case 'resume':switchMeal(v);break;
    case 'mealEnter':return run(a,{slot:v});
    case 'mealLeave':return checkLeave();
    case 'leaveYes':return mealAction('mealLeave');
    case 'order':owner=v;selected=null;render();break;
    case 'mealSupply':owner=v;return mealAction(a,{member:owner});
    case 'mealTake':return mealAction(a,{member:owner,level:Number(v)});
    case 'mealPlate':if(ready()>=0)return mealAction(a,{member:owner,cell:ready()});break;
    case 'mealFinish':return mealAction(a);
    case 'swapInfo':{
        const o=order(),s=o.swap;
        if(!s.recipeId)return;
        return popup('메뉴를 교체할까요?',`<p>${esc(who(o.member))}의 주문</p><h3>${esc(food(o.recipeId))} → ${esc(food(s.recipeId))}</h3>
        <p>남은 합성 ${s.remainingMerges}회 · 필요한 자리 ${s.requiredCells}칸</p><p>기존 주문의 조각은 재료함으로 돌아가고, 원래 주문은 내일 같은 끼니에 나와요.</p>
        ${button('mealSwap','이 메뉴로 교체',s.recipeId,'primary full')}`);}
    case 'mealSwap':return mealAction(a,{member:owner,recipeId:v});
    case 'recipeInfo': case 'openBook': case 'firstCard':
        if(checked!==generation){
            if(sheet.open)sheet.close();
            toast('현재 계정을 다시 확인할게요. 확인 후 레시피북을 열어 주세요.');
            return run();
        }
        return openBook(a==='recipeInfo'?order()?.recipeId:a==='firstCard'?v:'');
    case 'bookDetail':if(bookView&&catalog.has(v))recipeInfo(v);break;
    case 'bookBack':if(bookView)bookList();break;
    case 'bookFilter': case 'bookMember': case 'bookPage':
        if(!bookView)return;
        if(a==='bookPage')bookView.index=Number(v);
        else{
            bookView[a==='bookFilter'?'filter':'member']=v;
            bookView.index=0;
        }
        return bookList(a);
    case 'completion':return completion(v);
    }
}
document.addEventListener('change',e=>{
    if(e.target.id!=='recipe'||e.target.disabled)return;
    draft=e.target.value;
    $('[data-action=select]').disabled=!catalog.has(draft);
});
document.addEventListener('click',e=>{
    if(e.target.closest('#makeup-shop')){
        if(!sheet.open||busy||!makeupDialog||makeupDialog.enough!==false){e.preventDefault();return;}
        shopWaiting=true;
        sheet.close();
        return;
    }
    const el=e.target.closest('button[data-action]');
    if(el)act(el);
});
let drag=null, clickedAfterDrag=false;
app.addEventListener('pointerdown',e=>{
    const el=e.target.closest('.cell.filled');
    if(!el || busy || blocked || unconfirmed || hidden || e.button!==0 || !e.isPrimary)return;
    drag={el,id:e.pointerId,i:Number(el.dataset.value),x:e.clientX,y:e.clientY,moved:false};
    el.setPointerCapture(e.pointerId);
});
app.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<9)return;
    drag.moved=true;drag.el.classList.add('dragging');
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.cell');
    app.querySelectorAll('.drop').forEach(el=>el.classList.remove('drop'));
    if(target&&target!==drag.el)target.classList.add('drop');
});
function endPointer(e){
    if(!drag||drag.id!==e.pointerId)return;
    const src=drag;drag=null;
    src.el.classList.remove('dragging');
    app.querySelectorAll('.drop').forEach(el=>el.classList.remove('drop'));
    if(!src.moved||e.type!=='pointerup')return;
    clickedAfterDrag=true;
    setTimeout(()=>{clickedAfterDrag=false;},300);
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.cell');
    if(target&&!busy&&!blocked&&!hidden&&!unconfirmed)mergeMove(src.i,Number(target.dataset.value));
}
app.addEventListener('pointerup',endPointer);
app.addEventListener('pointercancel',endPointer);
app.addEventListener('click',e=>{if(clickedAfterDrag){clickedAfterDrag=false;e.preventDefault();e.stopPropagation();}},true);
sheet.addEventListener('cancel',e=>{if(busy&&makeupDialog)e.preventDefault();});
sheet.addEventListener('close',()=>{
    if(sheet.open)return;
    makeupDialog=null;rewardDialog=null;opening=null;
    concealBook();
    bookView=null;
    lastFocus?.focus?.({preventScroll:true});
});
if(speechMode)loadSpeech().then(()=>run());
else if(local)run();else{fail('BLOCKED');lock(false);}
})();
