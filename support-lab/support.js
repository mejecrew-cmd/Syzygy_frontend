(() => {
'use strict';
const app=document.querySelector('#app'),nav=document.querySelector('#nav'),panel=document.querySelector('#panel');
const confirm=document.querySelector('#confirm'),status=document.querySelector('#status');
const enabled=['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&
  ['http:','https:'].includes(location.protocol)&&window.top===window&&
  location.pathname==='/support-lab/'&&!location.search&&!location.hash;
const api='/daily/support',version='qa-support-v1';
const topics=['account','payment','delivery','game','complaint','privacy'];
const labels={received:'접수',reviewing:'확인 중',answered:'답변 완료'};
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<8640000000000000;
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const id=(s,prefix)=>typeof s==='string'&&s.startsWith(prefix)&&uuid(s.slice(prefix.length));
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,68}$/.test(s);
const safe=s=>typeof s==='string'&&s.trim()&&s.length<=2000&&
  !/[<>\u0000-\u0009\u000b-\u001f@]|(?:https?|javascript|mailto|file|data):|(?:\d[ \-()]*){9,}/i.test(s);
const assert=ok=>{if(!ok)throw Error('CONTRACT');};
function unique(rows,field='id'){
  return Array.isArray(rows)&&rows.every(x=>x&&key(x[field]))&&new Set(rows.map(x=>x[field])).size===rows.length;
}
function checkPayload(d,expected=null,previous=null){
  assert(d&&d.mode==='trial'&&d.version===version&&time(d.serverTime)&&time(d.revision));
  assert(unique(d.notices)&&unique(d.faq)&&unique(d.documents)&&unique(d.topics));
  for(const n of d.notices)assert([n.category,n.title,n.body].every(safe)&&typeof n.pinned==='boolean'&&
    time(n.publishedAt)&&time(n.updatedAt)&&n.publishedAt<=n.updatedAt&&n.updatedAt<=d.serverTime);
  for(const f of d.faq)assert(topics.includes(f.topicId)&&safe(f.question)&&safe(f.answer));
  assert(d.documents.length===2&&d.documents.every(x=>['terms','privacy'].includes(x.id)&&x.approved===false&&safe(x.title)));
  assert(d.topics.length===topics.length&&d.topics.every(x=>topics.includes(x.id)&&[x.label,x.title,x.body].every(safe)));
  assert(id(d.order?.id,'QA-ORDER-')&&d.order.status==='sample'&&time(d.order.at)&&d.order.at<=d.serverTime);
  assert(unique(d.tickets,'ticket')&&unique(d.tickets,'requestId')&&d.tickets.length===d.revision&&d.tickets.length<=50);
  const byId=new Map(d.tickets.map(t=>[t.ticket,t]));
  const rank=new Map(d.tickets.map((t,i)=>[t.ticket,i]));
  for(const t of d.tickets){
    const topic=d.topics.find(x=>x.id===t.topicId);
    assert(id(t.ticket,'QA-')&&uuid(t.requestId)&&topic&&t.title===topic.title&&t.body===topic.body&&
      time(t.createdAt)&&t.createdAt<=d.serverTime&&Object.hasOwn(labels,t.status)&&
      t.orderId===(t.topicId==='payment'?d.order.id:null));
    if(t.parentTicket!==null){
      const chain=new Set([t.ticket]);
      let item=t;
      while(item.parentTicket!==null){
        const p=byId.get(item.parentTicket);
        assert(p&&!chain.has(p.ticket)&&rank.get(p.ticket)>rank.get(item.ticket)&&p.topicId===item.topicId&&p.createdAt<=item.createdAt);
        chain.add(p.ticket);item=p;
      }
    }
    if(t.status==='answered')assert(t.reply?.body==='검수용 답변입니다. 내 문의에서 접수 결과를 확인했습니다.'&&time(t.reply.at)&&t.reply.at>=t.createdAt&&t.reply.at<=d.serverTime);
    else assert(t.reply===null);
  }
  if(expected){
    const t=byId.get(d.receipt);
    assert(t&&['requestId','topicId','orderId','parentTicket'].every(k=>t[k]===expected[k]));
  }else assert(d.receipt===null);
  if(previous){
    assert(previous.order.id===d.order.id&&previous.revision<=d.revision);
    for(const old of previous.tickets){
      const t=byId.get(old.ticket);
      assert(t&&['topicId','orderId','requestId','parentTicket','title','body','createdAt'].every(k=>t[k]===old[k])&&
        Object.keys(labels).indexOf(t.status)>=Object.keys(labels).indexOf(old.status)&&
        (!old.reply||t.reply?.at===old.reply.at&&t.reply?.body===old.reply.body));
    }
  }
  return d;
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=n=>new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'medium'}).format(n);
const icon=n=>'<svg aria-hidden="true"><use href="#'+n+'"/></svg>';
const button=(act,label,value='',cls='',attr='')=>'<button type="button" data-action="'+act+'" data-value="'+esc(value)+
  '" class="'+cls+'" '+attr+'>'+label+'</button>';
const pressed=on=>'aria-pressed="'+!!on+'"';
const actions=(...buttons)=>'<div class="actions">'+buttons.join('')+'</div>';
const prev=(act,heading,extra='')=>'<div class="heading">'+button(act,icon('prev'),'','','aria-label="뒤로"')+
  '<h1>'+heading+'</h1>'+extra+'</div>';
const hint=(message,css='')=>'<section class="callout '+css+'"><p>'+esc(message)+'</p></section>';
const row=(act,value,title,caption,extra='',cls='')=>button(act,'<span><small>'+esc(caption)+'</small><b>'+esc(title)+
  '</b></span>'+extra+icon('next'),value,'row '+cls);
const tag=t=>'<span data-status="'+t.status+'" class="chip '+(t.reply?'done':t.status==='received'?'wait':'')+'">'+labels[t.status]+'</span>';
const select=(filter,title,entries,current)=>'<label>'+title+'<select data-filter="'+filter+'">'+
  [['','전체'],...entries].map(([id,label])=>'<option value="'+esc(id)+'" '+(id===current?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
let data=null,owner=null,expected=null,busy=false,epoch=0,view='',focusId='',draft=null;
let back=null,scrollY=0,homeY=0,composeFrom='home',news={cat:'',term:'',page:0},help={cat:'',term:'',open:''};
const topicById=tid=>data.topics.find(item=>item.id===tid);
const byTicket=tid=>data.tickets.find(item=>item.ticket===tid);
function clearAccount(){
  data=null;owner=null;expected=null;back=null;scrollY=homeY=0;composeFrom='home';draft=null;focusId='';
  news={cat:'',term:'',page:0};help={cat:'',term:'',open:''};
}
function closePrompt(){if(confirm.open)confirm.close();confirm.replaceChildren();}
function replace(code,content,position=0){
  closePrompt();view=code;app.dataset.screen=code;
  nav.innerHTML=code.startsWith('B')?[['home','help','도움말',['B013']],['news','bell','공지',['B011','B012']],
    ['compose','mail','문의하기',['B014']],['history','ticket','내 문의',['B015']]].map(([act,symbol,label,codes])=>
      button(act,icon(symbol)+label,'','',codes.includes(code)?'aria-current="page"':'')).join(''):'';
  nav.hidden=!nav.innerHTML;panel.innerHTML=content;
  panel.focus({preventScroll:true});window.scrollTo(0,position);
}
function blocked(text){
  replace('locked','<div class="card"><h1>검수 계정 확인</h1><p>'+esc(text)+'</p>'+
    button('reconnect','현재 계정 다시 확인','','primary')+'</div>');
}
function conceal(){
  if(!enabled)return;
  epoch++;
  // Do not keep private pages or drafts painted in the back/forward cache.
  status.textContent='';back=null;
  blocked('보호를 위해 내용을 숨겼어요. 다시 연결하면 내 문의에서 접수 결과를 확인할 수 있어요.');
}
async function request(path,account,body){
  if(!enabled||!(path==='/user/me'&&!account&&!body||path===api&&account))throw Error('AUTH');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  const headers=account?{'X-Daily-Account':account}:{};
  if(body)headers['Content-Type']='application/json';
  try{
    const response=await fetch(path,{method:body?'POST':'GET',mode:'same-origin',credentials:'same-origin',
      headers,body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error',signal:controller.signal});
    if([401,403].includes(response.status))throw Error('AUTH');
    const result=await response.json();
    if(!response.ok){
      const err=Error(result?.error?.code||'OFFLINE');
      err.rejected=[400,404,409].includes(response.status);throw err;
    }
    return result;
  }finally{clearTimeout(timer);}
}
async function verify(){
  const id=(await request('/user/me'))?.user?._id;
  if(typeof id!=='string'||!/^[a-f0-9]{24}$/i.test(id))throw Error('AUTH');
  return id;
}

function home(position=0){
  const result=data.faq.filter(f=>(!help.cat||f.topicId===help.cat)&&(!help.term||(f.question+f.answer).includes(help.term)));
  const pending=data.tickets.filter(t=>!t.reply).length;
  replace('B013','<section class="hero">'+icon('spark')+'<h1>무엇이 궁금한가요?</h1>'+
    '<p>자주 묻는 질문에서 먼저 찾아보세요.</p></section>'+
    actions(button('compose',icon('mail')+' 문의하기','','primary'),button('history',icon('ticket')+' 내 문의 '+data.tickets.length+'건'))+
    (pending?'<small>답변을 기다리는 문의 '+pending+'건</small>':'')+
    '<h2>자주 묻는 질문</h2><div class="filters">'+
    select('help-cat','문의 분야',data.topics.map(t=>[t.id,t.label]),help.cat)+
    select('help-term','검색어 선택',['계정','주문','배송','답변','접수'].map(t=>[t,t]),help.term)+'</div>'+
    '<small>검색 결과 '+result.length+'건</small><div class="rows">'+result.map(f=>
      button('faq','<span><small>'+esc(topicById(f.topicId).label)+'</small><b>'+esc(f.question)+'</b></span>'+icon('next'),
        f.id,'row','aria-expanded="'+(f.id===help.open)+'"')+
      (f.id===help.open?'<div class="callout"><p>'+esc(f.answer)+'</p></div>':'')).join('')+'</div>'+
    (!result.length?hint('검색 결과가 없어요. 다른 분야나 검색어를 고르세요.'):'')+
    button('docs','약관·개인정보 안내','terms','link'),position);
}
function noticeList(restore=false){
  const rows=data.notices.filter(n=>(!news.cat||news.cat===n.category)&&(!news.term||(n.title+n.body).includes(news.term)));
  const pages=Math.max(1,Math.ceil(rows.length/3));
  news.page=Math.min(news.page,pages-1);
  const page=rows.slice(news.page*3,news.page*3+3);
  const categories=[...new Set(data.notices.map(n=>n.category))];
  replace('B011',prev('home','공지사항',button('home','닫기','','link'))+
    '<div class="filters">'+select('news-cat','분류',categories.map(c=>[c,c]),news.cat)+
    select('news-term','검색어 선택',['주문','문의','답변','연결','목록'].map(t=>[t,t]),news.term)+'</div>'+
    '<small>검색 결과 '+rows.length+'건</small><div class="rows">'+page.map(n=>
      row('notice',n.id,n.title,n.category+' · '+date(n.publishedAt),n.pinned?'<span class="chip wait">고정</span>':'',n.pinned?'pinned':'')).join('')+'</div>'+
    (rows.length?'<div class="pager">'+button('page','이전','prev','',news.page?'':'disabled')+
      '<span>'+(news.page+1)+' / '+pages+'</span>'+button('page','다음','next','',news.page+1<pages?'':'disabled')+'</div>':
      hint('해당하는 공지가 없어요. 검색 조건을 바꿔 보세요.')),restore?scrollY:0);
}
function noticeDetail(){
  const item=data.notices.find(n=>n.id===focusId);
  replace('B012',prev('news-back','공지 상세')+(item?'<article><div><span class="chip">'+esc(item.category)+'</span></div>'+
    '<h2>'+esc(item.title)+'</h2><small>게시 '+date(item.publishedAt)+'<br>수정 '+date(item.updatedAt)+'</small>'+
    '<p class="letter" tabindex="0">'+esc(item.body)+'</p></article>':hint('이 공지는 더 이상 표시되지 않아요.'))+
    actions(button('news-back','목록으로','','primary'),button('home','고객센터')));
}
function documents(id){
  const current=data.documents.find(x=>x.id===id);
  if(!current)return;
  replace('B018',prev('docs-back','약관·개인정보 안내')+actions(...data.documents.map(x=>button('docs',esc(x.title),x.id,'',pressed(x.id===id))))+
    '<article><div><span class="chip wait">원문 승인 대기</span></div><h2>'+esc(current.title)+'</h2>'+
    '<p>시행일과 문서 버전은 미확정입니다. 검수 화면에서는 본문과 이전 버전을 열 수 없습니다.</p></article>'+
    button('docs-back',draft?'선택한 내용으로 돌아가기':'돌아가기','','primary'));
}
const check=(field,label)=>button(field,icon('ok')+esc(label),'','check',pressed(draft[field]));
const canSubmit=()=>draft&&topicById(draft.topic)&&draft.contact&&draft.template&&draft.acknowledge&&
  (draft.topic!=='payment'||draft.order)&&data.tickets.length<50&&!expected;
function orderSummary(){
  return '<div class="sample"><strong>가상 주문 · 시험용</strong><span class="id">'+esc(data.order.id)+
    '</span><small>주문 시각 '+date(data.order.at)+' · 실제 결제 없음</small></div>';
}
function compose(position=0){
  const t=topicById(draft.topic),payment=t?.id==='payment';
  const tasks=['contact','template','acknowledge',...(payment?['order']:[])];
  const needed=tasks.filter(k=>!draft[k]).length;
  replace('B014',prev('cancel',draft.parent?'추가 문의':'문의·불만 접수','<small>예시 선택</small>')+
    (draft.parent?hint('이전 접수번호\n'+draft.parent):'')+
    '<fieldset><legend>1. 문의 유형</legend><div class="choices">'+data.topics.map(x=>button('topic',esc(x.label),x.id,'',
      pressed(x.id===draft.topic)+(draft.parent?' disabled':''))).join('')+'</div></fieldset>'+
    (t?'<fieldset><legend>2. 답변 확인 방법</legend>'+check('contact','내 문의에서 답변 받기')+
      '<small>시험용 회신함만 사용해요. 이메일은 수집하지 않아요.</small></fieldset>'+
      '<fieldset><legend>3. 제목과 내용</legend><div class="sample"><strong>'+esc(t.title)+'</strong><p>'+esc(t.body)+'</p></div>'+
        check('template','위 예시 문안 선택')+(payment?orderSummary()+check('order','내 가상 주문과 연결'):'')+'</fieldset>'+
      '<fieldset><legend>4. 개인정보 안내</legend><small>수집 목적·항목·보유 기간 안내는 승인 전이에요. 이 화면에서는 개인정보를 받지 않아요.</small>'+
        button('docs','안내 문서 상태 보기','privacy','link')+check('acknowledge','모의 접수 안내 확인')+'</fieldset>':
        hint('문의 유형을 선택하면 준비된 예시 문안이 표시돼요.'))+
    (data.tickets.length>=50?hint('검수 내역이 50건에 도달해 추가 접수를 보류했어요.','warn'):'')+
    button('submit',!t?'유형을 선택하세요':needed?'확인이 '+needed+'개 남았어요':'검수용 문의 접수','','primary',canSubmit()?'':'disabled'),position);
}
function history(restore=false){
  const pending=data.tickets.filter(t=>!t.reply).length;
  replace('B015',prev('home','내 문의',button('history','새로고침','','link'))+
    '<section class="hero">'+icon('ticket')+'<h2>답변 대기 '+pending+'건</h2><p>모두 '+data.tickets.length+'건 · 현재 계정</p></section>'+
    '<div class="rows">'+data.tickets.map(t=>row('ticket',t.ticket,(t.parentTicket?'추가 · ':'')+t.title,
      date(t.createdAt)+' · '+t.ticket.slice(0,11)+'…',tag(t))).join('')+'</div>'+
    (data.tickets.length?'':hint('아직 접수한 문의가 없어요.'))+button('compose','새 문의','','primary'),restore?scrollY:0);
}
function detail(message=''){
  const t=byTicket(focusId);
  if(!t)throw Error('CONTRACT');
  replace('B015',prev('history-back','문의 상세',button('refresh','새로고침','','link'))+
    (message?hint(message,'done'):'')+'<article data-ticket="'+t.ticket+'"><div class="line"><strong>'+esc(topicById(t.topicId).label)+
    '</strong>'+tag(t)+'</div><div><small>접수번호 · '+date(t.createdAt)+'</small><div class="id">'+t.ticket+'</div></div>'+
    (t.parentTicket?button('ticket','이전 접수 보기 · '+t.parentTicket.slice(0,11)+'…',t.parentTicket):'')+
    '<h2>'+esc(t.title)+'</h2><p>'+esc(t.body)+'</p>'+(t.orderId?orderSummary():'')+'</article>'+
    (t.reply?'<section class="callout done"><h3>검수용 답변</h3><p>'+esc(t.reply.body)+'</p><small>'+date(t.reply.at)+'</small></section>':
      hint('새로고침으로 모의 답변 도착 여부를 확인해 주세요.'))+
    actions(button('follow','추가 문의',t.ticket,'secondary'),button('compose','새 문의'))+button('history-back','목록으로','','primary'));
}
function promptExit(action){
  confirm.innerHTML='<div class="stack"><h2 id="prompt">선택한 내용을 지울까요?</h2><p>나가면 작성 중인 예시가 사라져요.</p>'+
    actions(button('stay','계속 작성','','primary'),button('discard','나가기',action))+'</div>';
  confirm.showModal();
}

function fresh(topic='',parent=null){
  return {topic,parent,template:false,order:false,contact:false,acknowledge:false};
}
function route(action,value){
  switch(action){
    case 'notice':focusId=value;noticeDetail();return;
    case 'news':noticeList();return;
    case 'compose':draft=fresh();compose();return;
    case 'follow':draft=fresh(byTicket(value).topicId,value);compose();return;
    case 'ticket':focusId=value;detail();return;
    case 'history':history();return;
    case 'history-back':history(true);return;
    case 'refresh':detail();return;
    default:home(homeY);
  }
}
async function sync(action='home',value=''){
  if(busy||!enabled||document.hidden)return;
  const write=action==='submit'||action==='resend',started=epoch;
  if(write&&!expected)return;
  const stable=()=>{if(epoch!==started||document.hidden)throw Error('HIDDEN');};
  busy=true;app.inert=true;app.setAttribute('aria-busy','true');
  status.textContent=write?'접수 결과를 확인하고 있어요.':'현재 계정을 확인하고 있어요.';
  replace('loading','<div class="card"><h1>고객센터</h1><p>검수 기록을 읽고 있어요.</p></div>');
  try{
    const account=await verify();
    stable();
    if(owner&&account!==owner){
      clearAccount();
      if(action!=='reconnect')throw Error('SWITCHED');
    }
    owner=account;
    const command=write?expected:null;
    const result=checkPayload(await request(api,account,command),command,data);
    stable();
    if(account!==await verify()){clearAccount();throw Error('SWITCHED');}
    stable();
    data=result;
    if(expected){
      const match=data.tickets.find(t=>t.requestId===expected.requestId);
      if(!match){
        replace('unconfirmed','<h1>아직 접수를 확인할 수 없어요</h1>'+
          hint('먼저 기록을 다시 읽어 보세요. 같은 요청으로 재시도해도 접수번호는 한 개만 남아요.')+
          button('reconnect','내 접수 다시 조회','','primary')+button('resend','같은 요청으로 다시 접수'));return;
      }
      assert(['topicId','parentTicket','orderId'].every(k=>match[k]===expected[k]));
      focusId=match.ticket;expected=null;draft=null;scrollY=0;
      detail(write?'검수용 문의가 접수됐어요.':'기존 접수번호를 확인했어요.');return;
    }
    if(action==='reconnect'&&draft){compose();return;}
    route(action==='reconnect'?'history':action,value);
  }catch(err){
    if(started!==epoch)return;
    if(err.rejected)expected=null;
    const message={
      AUTH:'인증이 만료됐어요. 다시 로그인한 뒤 현재 계정의 접수 기록을 확인해 주세요.',
      SWITCHED:'계정이 바뀌었어요. 새 계정의 내역을 다시 불러오세요.',
      CONTRACT:'접수 이력이 이전과 다르거나 확인되지 않았어요. 기록을 다시 읽어 주세요.',
      SUPPORT_LIMIT:'검수 접수 한도에 도달했어요. 내역에서 기존 문의를 확인해 주세요.',
      SUPPORT_UNAVAILABLE:'현재 검수용 고객센터 또는 원래 접수 건을 확인할 수 없어요.',
      SUPPORT_ID_REUSED:'다른 접수와 요청 번호가 겹쳐 중단했어요. 내역을 확인해 주세요.'
    };
    blocked(message[err.message]||(expected?'접수 결과가 도착하지 않았어요. 내 기록을 먼저 조회해 주세요.':'연결되지 않았어요. 내 기록을 다시 읽어 주세요.'));
  }finally{
    status.textContent='';busy=false;app.inert=false;app.setAttribute('aria-busy','false');
    panel.focus({preventScroll:true});
  }
}
function restoreFocus(action,value){
  const el=Array.from(app.querySelectorAll('[data-action]')).find(x=>x.dataset.action===action&&x.dataset.value===value);
  el?.focus({preventScroll:true});
}
function act(action,value){
  if(busy||!enabled)return;
  if(action==='reconnect'||action==='resend'){sync(action);return;}
  if(!data||expected||!view.startsWith('B'))return;
  if(action==='stay'){closePrompt();return;}
  if(action==='docs'){
    if(view!=='B018')back={view,y:window.scrollY};
    documents(value);return;
  }
  if(action==='docs-back'){
    const old=back;back=null;
    if(old?.view==='B014'&&draft)compose(old.y);else home(old?.y);
    return;
  }
  if(action==='discard'){
    if(!confirm.open)return;
    closePrompt();draft=null;action=value;
  }
  if(['home','news','history','compose','cancel'].includes(action)){
    if(action==='compose'&&draft&&view==='B014')return;
    if(draft?.topic){promptExit(action);return;}
    if(action==='compose')composeFrom=view==='B015'?(panel.querySelector('[data-ticket]')?'refresh':'history'):'home';
    if(view==='B013')homeY=window.scrollY;
    draft=null;back=null;
    if(action==='cancel')action=composeFrom;
    sync(action);return;
  }
  if(action==='faq'){
    const y=window.scrollY;
    help.open=help.open===value?'':value;home(y);restoreFocus(action,value);return;
  }
  if(action==='page'){
    news.page=Math.max(0,news.page+(value==='next'?1:-1));noticeList();return;
  }
  if(action==='news-back'){noticeList(true);restoreFocus('notice',focusId);return;}
  if(action==='history-back'){sync(action);return;}
  if(action==='refresh'){sync(action);return;}
  if(['notice','ticket','follow'].includes(action)){
    if(action==='follow')composeFrom='refresh';
    if(view!=='B015'||!panel.querySelector('[data-ticket]'))scrollY=window.scrollY;
    sync(action,value);return;
  }
  if(!draft||view!=='B014')return;
  if(action==='submit'&&canSubmit()){
    // No user-provided text, contact address, files or order entry.
    expected=Object.freeze({action:'submit',requestId:crypto.randomUUID(),version,topicId:draft.topic,
      parentTicket:draft.parent,acknowledged:true,orderId:draft.topic==='payment'?data.order.id:null});
    draft=null;sync(action);return;
  }
  const y=window.scrollY;
  if(action==='topic'&&!draft.parent&&topicById(value)){
    if(draft.topic!==value)draft=fresh(value);
  }else if(['template','contact','acknowledge','order'].includes(action)){
    draft[action]=!draft[action];
  }else return;
  compose(y);restoreFocus(action,value);
}
document.addEventListener('click',event=>{
  const target=event.target.closest('button[data-action]');
  if(!target||target.disabled||busy||confirm.open&&!confirm.contains(target))return;
  act(target.dataset.action,target.dataset.value);
});
panel.addEventListener('change',event=>{
  const el=event.target;
  if(busy||!data||!el.matches('select[data-filter]')||el.selectedIndex<0)return;
  const [target,field]=el.dataset.filter.split('-');
  if(!['cat','term'].includes(field))return;
  if(target==='news'){news[field]=el.value;news.page=0;noticeList();}
  else if(target==='help'){help[field]=el.value;help.open='';home();}
  panel.querySelector('[data-filter="'+el.dataset.filter+'"]')?.focus({preventScroll:true});
});
window.addEventListener('beforeunload',event=>{
  if(draft?.topic){event.preventDefault();event.returnValue=true;}
});
window.addEventListener('pagehide',conceal);
window.addEventListener('pageshow',event=>{if(event.persisted)conceal();});
window.addEventListener('blur',conceal);
document.addEventListener('visibilitychange',()=>{if(document.hidden)conceal();});
if(enabled)sync();
else {
  app.setAttribute('aria-busy','false');
  panel.textContent='이 화면은 지정한 로컬 검수 환경에서만 열 수 있어요.';
}
})();
