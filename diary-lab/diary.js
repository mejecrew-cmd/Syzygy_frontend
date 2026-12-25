(() => {
'use strict';
const $=selector=>document.querySelector(selector);
const app=$('#app'),dialog=$('dialog'),note=$('#note');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(a,t,v='',css='',extra='')=>'<button type="button" data-action="'+a+'" data-value="'+escape(v)+'" class="'+css+'" '+extra+'>'+t+'</button>';
const labels={common:'모두',DOLBO:'히티',SEYO:'세요',KONO:'쿠쿠',KIKY:'키키',AII:'아이'};
const moon='<svg aria-hidden="true" viewBox="0 0 100 88"><path fill="#ffdd92" d="M64 8a35 35 0 1 0 26 49A33 33 0 0 1 64 8"/><path fill="#fff1c6" d="m79 13 3 9 9 3-9 3-3 9-3-9-9-3 9-3zM20 31l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM77 66l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/></svg>';
const daily='/daily-lab/?diary=review',shop='/wallet-lab/?shop=1';
let owner='',data,money,night,reading,quote,day=2,busy=false,focusButton,timer,size=1;
function demand(ok,why='INVALID'){if(!ok)throw Error(why);}
const num=v=>Number.isSafeInteger(v)&&v>=0;
async function api(url,body){
    const headers=owner&&url!=='/user/me'?{'X-Daily-Account':owner}:{};
    if(body)headers['Content-Type']='application/json';
    const res=await fetch(url,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
        signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error',credentials:'same-origin'});
    if(res.status===401||res.status===403)throw Error('AUTH');
    const out=await res.json();
    if(!res.ok)throw Error(out?.error?.code||'OFFLINE');
    return out;
}
async function identify(){
    const id=(await api('/user/me'))?.user?._id;
    demand(typeof id==='string'&&id&&(!owner||id===owner),'AUTH');
    owner=id;
}
function check(d,w,s){
    demand(d?.season==='SqaDiary'&&d.day===day&&d.lastDay===2&&num(d.revision)&&d.sticker===5);
    demand(Array.isArray(d.books)&&d.books.length===6&&new Set(d.books.map(b=>b.id)).size===6&&
        new Set(d.books.map(b=>b.member)).size===6);
    for(const b of d.books){
        demand(Object.hasOwn(labels,b.member)&&new RegExp('^q'+day+'[0-5]$').test(b.id)&&typeof b.title==='string'&&
            typeof b.read==='boolean'&&typeof b.owned==='boolean'&&(!b.read||b.owned)&&num(b.paragraph));
        if(b.member==='common'||b.owned)demand(b.price===0&&Array.isArray(b.paragraphs)&&b.paragraphs.length>b.paragraph&&
            b.paragraphs.every(p=>typeof p==='string'&&p.trim()));
        else demand(b.price===3&&!Object.hasOwn(b,'paragraphs'));
    }
    demand(d.remaining===d.books.filter(b=>b.price).length&&d.total===d.remaining*3&&
        typeof d.stickerClaimed==='boolean'&&d.canClaim===(!d.stickerClaimed&&!d.remaining)&&(!d.stickerClaimed||!d.remaining));
    demand([w.paid,w.free,w.total].every(num)&&w.free+w.paid===w.total&&Array.isArray(w.entries));
    demand(typeof s.day==='string'&&Array.isArray(s.pending));
}
async function refresh(){
    await identify();
    const [d,w,s]=await Promise.all([api('/bedtime/'+day),api('/daily/wallet'),api('/daily/sleep')]);
    await identify();check(d,w,s);
    data=d;money=w;night=s;
}
function setBusy(next){
    busy=next;
    for(const node of [app,dialog])node.setAttribute('aria-busy',String(busy));
}
function msg(t){
    clearTimeout(timer);note.textContent=t;timer=setTimeout(()=>note.textContent='',4600);
}
function close(){
    if(dialog.open)dialog.close();
    dialog.innerHTML='';quote=null;
    if(focusButton?.isConnected)focusButton.focus({preventScroll:true});
}
function ask(screen,title,content){
    clearTimeout(timer);note.textContent='';
    if(!dialog.open)focusButton=document.activeElement;
    dialog.dataset.screen=screen;
    dialog.innerHTML='<h2 id="question">'+title+'</h2>'+content;
    if(!dialog.open)dialog.showModal();
    dialog.querySelector('button')?.focus();
}
function problem(auth){
    close();data=money=night=reading=null;note.textContent='';
    app.dataset.screen='recover';
    app.innerHTML='<h2>'+(auth?'계정을 다시 확인해 주세요':'저장 내역을 확인해 주세요')+'</h2><p>'+
        (auth?'이전 계정의 다이어리를 닫았어요.':'요청을 반복하지 않고 서버에 남은 내역을 불러옵니다.')+
        '</p>'+btn(auth?'reset':'reload',auth?'다시 열기':'내역 확인');
}
async function run(fn){
    if(busy)return;
    setBusy(true);
    try{await fn();}
    catch(e){problem(e.message==='AUTH');}
    finally{setBusy(false);}
}
const getBook=id=>data.books.find(b=>b.id===id);
function list(){
    close();reading=null;
    app.dataset.screen='C074';app.dataset.day=String(day);
    const items=data.books.map((b,i)=>{
        const state=b.price?'잠김':b.read?'완독':b.paragraph?'읽는 중':b.owned?'소장':'무료';
        const label=b.price?b.price+'D 열기':b.read?'다시 읽기':b.paragraph?'이어 읽기':'읽기';
        return '<div class="book" data-book="'+b.id+'"><span class="cover c'+i+'">'+(i||'☆')+'</span>'+
            '<div><small>'+labels[b.member]+' · '+state+'</small><b>'+escape(b.title)+'</b></div>'+
            btn(b.price?'offer':'read',label,b.id,b.price?'':'night')+'</div>';
    }).join('');
    const pending=night.pending.find(r=>r.day===night.day);
    const sleep=night.completed?'<b>오늘의 잠자리 완료</b>':pending?btn('finishNight','함께 잠들기',night.day,'night full'):
        night.canEnter?btn('startNight','잠자리 시작','','night full'):'<p>저녁에 잠자리를 시작할 수 있어요.</p>';
    app.innerHTML='<header><div><small>UNIZ · 검수용 이야기</small><h1>별빛 다이어리</h1></div>'+
        '<a href="'+shop+'" data-total="'+money.total+'" aria-label="지갑과 모의 상점 '+money.total+' 다이아">◇ '+money.total+'D</a></header>'+
        '<section class="banner">'+moon+'<small>별빛 우체국 · 시즌 01</small><h2>'+(day===2?'둘째 날, 달빛 우편':'첫날, 창가의 별')+'</h2>'+
        '<small>멤버편 '+(5-data.remaining)+' / 5 소장 · '+data.books.filter(b=>b.read).length+'편 완독</small>'+
        '<div class="line">'+btn('day','이전',day-1,'',day===1?'disabled':'')+
        '<b>'+day+' / '+data.lastDay+'일차</b>'+btn('day','다음',day+1,'',day===data.lastDay?'disabled':'')+'</div></section>'+
        '<section class="rows" aria-label="이야기">'+items+'</section>'+
        (data.remaining?btn('offer','남은 '+data.remaining+'편 열기 · '+data.total+'D','remaining','strong full'):'')+
        '<section class="line sticker"><div><b>별빛 스티커 · '+data.sticker+'D</b><small>멤버편 다섯 편을 모으면 받아요.</small></div>'+
        (data.canClaim?btn('claim','받기','','strong'):'<span class="tag">'+(data.stickerClaimed?'받았어요':(5-data.remaining)+' / 5')+'</span>')+'</section>'+
        '<section class="foot"><small>'+escape(night.day)+' · 독서와 잠자리는 따로 기록돼요.</small>'+sleep+
        '<div class="line foot"><a href="'+daily+'">일과로 돌아가기</a>'+btn('reload','다시 불러오기')+'</div></section>';
}
function offer(id,changed=false){
    const books=id==='remaining'?data.books.filter(b=>b.price):[getBook(id)].filter(b=>b?.price);
    if(!books.length){list();msg('이미 소장한 이야기예요.');return;}
    const total=books.reduce((n,b)=>n+b.price,0);
    quote={season:data.season,action:'buy',bookId:id,revision:data.revision,total};
    const shortage=total-money.total;
    ask('C075',changed?'구매 조건이 바뀌었어요':'이야기를 열까요?',
        '<p>'+(changed?'이미 소장한 이야기는 제외했어요. 새 금액을 확인하세요.':'선택한 이야기는 계속 무료로 다시 읽을 수 있어요.')+'</p>'+
        '<div class="cost"><small>'+books.map(b=>labels[b.member]).join(' · ')+'</small><b data-price="'+total+'">'+books.length+'편 · '+total+'D</b>'+
        '<small>보유 '+money.total+'D · 유료 '+money.paid+'D · 무료 '+money.free+'D</small></div>'+
        (shortage>0?'<p>'+shortage+'D가 부족해요.</p>':'')+
        '<div class="actions">'+btn('close','취소')+(shortage>0?'<a href="'+shop+'">모의 상점</a>':btn('buy',total+'D로 열기','','strong'))+'</div>');
}
function showReader(id){
    const book=getBook(id);
    demand(book&&book.paragraphs);
    close();reading=id;app.dataset.screen='C072';
    app.innerHTML='<div class="reader"><header>'+btn('back','목록')+'<div><small>'+labels[book.member]+
        ' · '+day+'일차</small><h2>'+escape(book.title)+'</h2></div>'+btn('settings','⚙ 글자')+'</header>'+
        '<article class="body'+size+'" tabindex="0" aria-label="이야기 본문">'+
        book.paragraphs.map((p,i)=>'<p data-index="'+i+'"><small>✦　'+(i+1)+' / '+book.paragraphs.length+'</small>'+escape(p)+'</p>').join('')+
        '</article><div class="actions">'+btn('back','책갈피 저장')+btn('end','끝까지 읽었어요','','strong')+'</div></div>';
    const article=$('article'),end=$('[data-action=end]');
    function update(){
        const index=current();
        article.dataset.paragraph=String(index);
        end.disabled=index!==book.paragraphs.length-1;
    }
    article.addEventListener('scroll',update,{passive:true});
    jump(book.read?0:book.paragraph);update();
}
function current(){
    const frame=$('article').getBoundingClientRect().top+32;
    return Math.max(0,[...document.querySelectorAll('article p')].findLastIndex(p=>p.getBoundingClientRect().top<=frame));
}
function jump(index){
    const box=$('article');
    box.scrollTop+=box.children[index].getBoundingClientRect().top-box.getBoundingClientRect().top-12;
}
function settings(){
    ask('C073','글자 크기','<p>읽던 문단에서 이어 볼 수 있어요.</p><div class="actions">'+
        ['보통','크게','더 크게'].map((text,i)=>btn('size',text,i,'','aria-pressed="'+(size===i)+'"')).join('')+
        '</div><p>'+btn('close','이야기로 돌아가기','','night full')+'</p>');
}
async function act(a,v){
    if(a==='reset')return location.reload();
    if(a==='close')return close();
    if(a==='offer')return offer(v);
    if(a==='read')return showReader(v);
    if(a==='settings')return settings();
    if(a==='size'){
        const i=current();size=Number(v);$('article').className='body'+size;jump(i);
        for(const b of dialog.querySelectorAll('[data-action=size]'))b.setAttribute('aria-pressed',String(b.dataset.value===v));
        return;
    }
    if(a==='day'||a==='reload'){
        if(a==='day')day=Number(v);
        await refresh();list();return;
    }
    const route='/bedtime/'+day;
    let cmd,path=route;
    if(a==='buy'&&quote)cmd=quote;
    else if(a==='claim'&&data.canClaim)cmd={season:data.season,action:'claim'};
    else if(a==='back'||a==='end'){
        const book=getBook(reading),index=current();
        if(a==='end'&&index!==book.paragraphs.length-1)return;
        if(book.read){list();return;}
        cmd={season:data.season,action:'read',revision:data.revision,bookId:book.id,paragraph:index,finished:a==='end'};
    }else if(a==='finishNight'||a==='startNight'){
        path='/daily/sleep';cmd=a==='startNight'?{action:'enter'}:{action:'close',day:v};
    }else return;
    await identify();
    let problem='';
    try{await api(path,cmd);}
    catch(e){if(e.message==='AUTH')throw e;problem=e.message;}
    // Every write is followed by independent reads. Never resend on an ambiguous response.
    await refresh();list();
    if(problem){
        if(a==='buy'&&['RECONFIRM_BOOK_PRICE','INSUFFICIENT_DIAMONDS','RELOAD_BOOK'].includes(problem))
            return offer(cmd.bookId,true);
        msg('서버 내역을 다시 읽었어요. 저장 상태를 확인하세요.');return;
    }
    if(a==='buy')msg('소장한 이야기를 확인했어요.');
    if(a==='claim'&&data.stickerClaimed)msg('스티커 수령을 확인했어요.');
    if(a==='finishNight'&&night.completed){location.assign(daily);return;}
    if(a==='back')msg('읽던 곳에 책갈피를 남겼어요.');
}
document.addEventListener('click',e=>{
    if(busy){e.preventDefault();return;}
    if(e.target===dialog){
        const r=dialog.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
        return;
    }
    const b=e.target.closest('button[data-action]');
    if(b&&!b.disabled&&(!dialog.open||dialog.contains(b)))run(()=>act(b.dataset.action,b.dataset.value));
});
dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
if(window.top===window&&location.origin==='http://127.0.0.1:47109'&&location.pathname==='/diary-lab/'&&!location.search)
    run(async()=>{await refresh();list();});
else app.textContent='이 화면은 로컬 다이어리 검수 실행기에서 열어 주세요.';
})();
