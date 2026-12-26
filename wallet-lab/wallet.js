(() => {
'use strict';
const $=selector=>document.querySelector(selector);
const app=$('#app'),main=$('main'),sheet=$('dialog'),message=$('#message');
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&
  ['http:','https:'].includes(location.protocol)&&window.top===window;
const path='/daily/wallet',DAY=86400000;
const labels={credit:'지급',spend:'사용',refund:'환불',adjustment:'잔액 조정'};
const measures={opening:'기초',credited:'지급',spent:'사용',refunded:'환불',adjusted:'조정',closing:'기말'};
const cols=['paid','free','total'],flows=['credited','spent','refunded','adjusted'];
const format=new Intl.NumberFormat('ko-KR');
const esc=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const icon=id=>`<svg aria-hidden="true" class="${id}"><use href="#${id}"/></svg>`;
const button=(a,label,c='',v='',other='')=>`<button type="button" data-action="${a}" class="${c}" data-value="${esc(v)}" ${other}>${label}</button>`;
const controls=(...els)=>`<div class="controls">${els.join('')}</div>`;
const num=x=>Number.isSafeInteger(x)&&x>=0;
const amount=(n,signed=false)=>(signed&&n>0?'+':'')+format.format(n)+'개';
const gem=(n,signed=false)=>`<span class="amount">${icon('gem')}${amount(n,signed)}</span>`;
const utc=n=>new Date(n).toISOString().slice(0,10);
const stamp=n=>new Date(n).toISOString().replace('T',' ').slice(0,19)+' UTC';
const dateValid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&utc(Date.parse(v))===v;
const validRange=r=>r&&dateValid(r.from)&&dateValid(r.to)&&r.from<=r.to&&(Date.parse(r.to)-Date.parse(r.from))<31*DAY;
const rangeOf=p=>({from:p.from,to:p.to});
const endpoint=r=>path+(r?'?from='+r.from+'&to='+r.to:'');
const text=v=>typeof v==='string'&&v.trim().length>0;
const time=v=>num(v)&&v<=8640000000000000;
const pressed=on=>'aria-pressed="'+on+'"';
const meta=rows=>`<dl class="meta">${rows.map(([title,value])=>`<div><dt>${title}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
let tab='entries',source='',kind='',mode='',data=null,account=null,generation=0,busy=false,pending=null;
let selected=null,returnFocus=null,timer=0,warning='',lastNote='';
function announce(s,quiet=false) {
  message.classList.toggle('visually-hidden',quiet);
  clearTimeout(timer);message.textContent=s;
  if(s)timer=setTimeout(()=>{message.textContent='';},4200);
}
function checkPayload(d,r) {
  const invalid=()=>{throw Error('INVALID');};
  const metric=(x,signed=false)=>x&&cols.every(k=>signed?Number.isSafeInteger(x[k]):num(x[k]))&&x.paid+x.free===x.total;
  if(!d||!num(d.revision)||!time(d.serverTime)||!metric(d)||!Array.isArray(d.entries)||!Array.isArray(d.offers))invalid();
  const p=d.period;
  if(!validRange(p)||r&&(r.from!==p.from||r.to!==p.to)||!Array.isArray(p.bySource)||
    !Object.keys(measures).every(key=>metric(p[key],key==='adjusted')))invalid();
  const ids=new Set();
  for(const row of d.entries) {
    if(!row||!text(row.id)||ids.has(row.id)||!text(row.source)||!text(row.label)||
      !Object.hasOwn(labels,row.kind)||!Number.isSafeInteger(row.paid)||!Number.isSafeInteger(row.free)||
      !Number.isSafeInteger(row.paid+row.free)||row.status!=='confirmed'||!time(row.at)||
      utc(row.at)<p.from||utc(row.at)>p.to)invalid();
    ids.add(row.id);
  }
  const offers=new Set();
  for(const o of d.offers) {
    if(!o||!text(o.id)||!text(o.version)||!text(o.name)||!num(o.cost)||!o.cost||offers.has(o.id))invalid();
    offers.add(o.id);
  }
  for(const x of p.bySource)if(!x||!text(x.source)||!text(x.label)||
      !flows.every(key=>metric(x[key],key==='adjusted')))invalid();
  return d;
}
function reconcile(p) {
  const mismatch=cols.some(k=>p.opening[k]+p.credited[k]-p.spent[k]-p.refunded[k]+p.adjusted[k]!==p.closing[k]);
  const sources=flows.some(f=>cols.some(k=>p.bySource.reduce((sum,x)=>sum+x[f][k],0)!==p[f][k]));
  return mismatch?'기초 잔액과 거래를 합산한 값이 기말과 달라요.':sources?'지급처별 합계가 기간 합계와 달라요.':'';
}
async function getJSON(url,body) {
  if(!local)throw Error('BLOCKED');
  const headers={};
  if(url.startsWith(path)||url.startsWith(shopApi)||url===couponApi||url===linkApi||url===wheelApi||url===deliveryApi) {
    if(!account)throw Error('AUTH');
    headers['X-Daily-Account']=account;
  }
  if(body)headers['Content-Type']='application/json';
  const controller=new AbortController(),limit=setTimeout(()=>controller.abort(),12000);
  try {
    const res=await fetch(url,{headers,body,method:body?'POST':'GET',credentials:'same-origin',mode:'same-origin',
      cache:'no-store',redirect:'error',signal:controller.signal});
    if(res.status===401||res.status===403)throw Error('AUTH');
    const payload=await res.json();
    if(!res.ok) {
      const code=payload?.error?.code;
      if(['AUTH','UNAUTHENTICATED'].includes(code))throw Error('AUTH');
      const error=Error('REJECTED');
      if(url===couponApi&&Object.hasOwn(couponErrors,code)&&[400,409,422,429].includes(res.status))error.couponError=code;
      if(code&&[400,404,409,422].includes(res.status))error.status=res.status;
      throw error;
    }
    return payload;
  } finally {clearTimeout(limit);}
}
async function identify() {
  const start=generation;
  const id=(await getJSON('/user/me'))?.user?._id;
  if(typeof id!=='string'||!id.trim()||(account&&account!==id))throw Error('AUTH');
  if(start!==generation)throw Error('OFFLINE');
  account=id;
}
function close() {
  mode='';if(sheet.open)sheet.close();sheet.replaceChildren();
  if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  returnFocus=null;
}
function popup(name,heading,body) {
  if(!sheet.open)returnFocus=document.activeElement;
  if(deliveryEnabled)sheet.dataset.delivery=String(name.startsWith('delivery-'));
  mode=name;sheet.dataset.screen=name==='entry'?'G01-01':name==='shop'?'G059':name;
  sheet.innerHTML=`<div class="stack"><div class="line"><h2 id="dialog-title" class="grow" tabindex="-1">${heading}</h2>
    ${button('close',icon('close'),'plain','', 'aria-label="닫기"')}</div>${body}</div>`;
  if(!sheet.open)sheet.showModal();
  $('#dialog-title').focus({preventScroll:true});sheet.scrollTop=0;
}
function lock(on) {
  busy=on;app.inert=sheet.inert=on;app.setAttribute('aria-busy',String(on));sheet.setAttribute('aria-busy',String(on));
}
function fail(reason) {
  close();data=null;selected=null;lastNote='';warning='';
  if(reason==='AUTH'){resetDelivery();resetWheel();resetLinks();resetShop();awaitingCoupon=null;account=null;pending=null;source='';kind='';tab='entries';}
  const msg=reason==='AUTH'?'로그인 상태가 바뀌었어요. 로컬 검수 계정으로 다시 연결해 주세요.':
    pending?'요청이 처리됐는지 아직 알 수 없어요. 이 탭에서 같은 요청으로 확인하세요.':
    reason==='INVALID'?'지갑 수량이나 기간을 확인할 수 없어요. 서버 기록을 다시 확인해 주세요.':
    '서버에서 지갑을 읽지 못했어요. 연결을 확인해 주세요.';
  app.dataset.screen='unavailable';delete app.dataset.revision;
  main.innerHTML=`<section class="stack pane"><h2>잔액 확인 대기</h2><p role="alert">${msg}</p>
    ${button('retry',pending?'같은 요청으로 다시 확인':'다시 연결','primary')}</section>`;
  main.focus();
}
// No credential or command is persisted. Refresh cannot displace an uncertain write.
async function load(range=null,offerId='',submit=false) {
  if(busy||!local||range&&!validRange(range))return;
  const replay=!!pending,previous=data,quote=selected;
  const anchor=document.activeElement?.dataset?.action||'';
  let result,reason='',reasonStatus=0,confirmed=false;
  announce('');lock(true);
  try {
    await identify();
    if(submit&&!pending) {
      if(!quote||mode!=='confirm'||previous.total<quote.cost||warning)throw Error('INVALID');
      const command={action:'spend',revision:previous.revision,requestId:crypto.randomUUID(),offerId:quote.id,version:quote.version};
      pending=Object.freeze({body:JSON.stringify(command),range:rangeOf(previous.period),offerId:quote.id});
    }
    if(pending) {
      range=pending.range;offerId=pending.offerId;
      try {
        result=checkPayload(await getJSON(endpoint(range),pending.body),range);
        confirmed=true;
      } catch(e) {
        if(!e.status)throw e;
        pending=null;reasonStatus=e.status;
      }
    }
    if(!result||replay) {
      const current=checkPayload(await getJSON(endpoint(range)),range);
      if(result&&current.revision<result.revision)throw Error('OFFLINE');
      result=current;
    }
    await identify();
    if(previous&&result.revision<previous.revision)throw Error('OFFLINE');
    pending=null;
  } catch(e){reason=e.message;}
  finally{lock(false);}
  if(reason){fail(reason);return;}
  close();selected=null;data=result;warning=reconcile(data.period);
  lastNote=confirmed?'사용이 확정됐어요. 최신 잔액을 반영했어요.':'';
  if(confirmed)tab='spend';
  render();
  if(confirmed){focusAction('offer',offerId);return;}
  if(offerId) {
    const item=data.offers.find(o=>o.id===offerId);
    focusAction('offer',offerId);
    if(warning){announce(warning);return;}
    if(!item){announce('이 상품은 더 이상 사용할 수 없어요.');return;}
    if(reasonStatus===400||reasonStatus===404){announce('요청이 거절됐어요. 최신 상품 정보를 확인하세요.');return;}
    const changed=quote&&(quote.cost!==item.cost||quote.version!==item.version||quote.name!==item.name);
    askSpend(item,changed?'가격이나 조건이 바뀌었어요. 다시 확인하세요.':
      reasonStatus===409?'다른 곳에서 잔액이나 조건이 바뀌었어요. 다시 확인하세요.':
      reasonStatus===422?'잔액이 부족해 요청이 처리되지 않았어요.':'');return;
  }
  if(['preset','apply-period'].includes(anchor)) {
    $('#period-head')?.focus();announce('선택 기간의 기록을 불러왔어요.',true);
  } else if(anchor==='refresh')announce('지갑을 다시 읽었어요.',true);
}
function focusAction(action,value) {
  const target=Array.from(document.querySelectorAll('main [data-action]')).find(x=>
    x.dataset.action===action&&(value===undefined||x.dataset.value===String(value)));
  (target||main).focus({preventScroll:true});
}
function carousel() {
  const tabs={entries:'이용 내역',spend:'사용 확인',report:'기간 대조'};
  return `<nav aria-label="지갑 메뉴">${Object.entries(tabs).map(([id,label])=>button('tab',label,'',id,pressed(id===tab))).join('')}</nav>`;
}
function balance() {
  return `<section aria-labelledby="current" class="balance"><div class="line"><strong class="grow" id="current">현재 보유량</strong>
   <small>${stamp(data.serverTime).slice(0,16)} UTC</small></div>
   <strong class="amount" data-balance="total">${icon('gem')}${amount(data.total)}</strong>
   <dl><div><dt>유료 다이아</dt><dd data-balance="paid">${amount(data.paid)}</dd></div>
   <div><dt>무료 다이아</dt><dd data-balance="free">${amount(data.free)}</dd></div></dl></section>`;
}
function period() {
  const p=data.period,days=1+(Date.parse(p.to)-Date.parse(p.from))/DAY;
  const active=p.to===utc(data.serverTime)?days:0;
  return `<section class="stack" aria-labelledby="period-head"><div class="line">
    <h2 class="grow" id="period-head" tabindex="-1">조회 기간</h2><small>${p.from} ~ ${p.to} · UTC</small></div>
    <div class="controls preset">${[[1,'오늘'],[7,'최근 7일'],[31,'최근 31일']].map(([n,l])=>button('preset',l,'',n,pressed(active===n))).join('')}
    ${button('custom','직접 선택','','','aria-expanded="false" aria-controls="dates"')}</div>
    <div id="dates" class="stack pane" hidden><p>시작일과 종료일을 포함해 31일까지 조회할 수 있어요.</p>
    <div class="controls"><label>시작일<input type="date" id="from" value="${p.from}"></label>
    <label>종료일<input type="date" id="to" value="${p.to}"></label></div>
    <p role="alert" id="date-error"></p>${button('apply-period','기간 적용','primary')}</div></section>`;
}
function filtered() {
  return data.entries.map((entry,i)=>({entry,i})).filter(({entry})=>
    (!source||entry.source===source)&&(!kind||entry.kind===kind)).sort((a,b)=>b.entry.at-a.entry.at);
}
function entries() {
  const list=filtered();
  const rows=list.map(({entry:item,i})=>{
    const sum=item.paid+item.free,delta=sum>0?'positive':sum<0?'negative':'';
    return `<li>${button('entry',`<span class="mark ${item.kind}">${icon(item.kind)}</span>
       <span class="grow"><b class="label">${esc(item.label)}</b><small>${stamp(item.at).slice(5,16)} UTC</small></span>
       <span class="entry-side"><b class="delta ${delta}">${amount(sum,true)}</b><small>${labels[item.kind]} · 확정</small></span>${icon('next')}`,'row',i)}</li>`;
  }).join('');
  return `<div class="line"><h2 class="grow">확정 거래</h2><small aria-live="polite">${format.format(list.length)}건</small></div>
    ${rows?`<ul class="history">${rows}</ul>`:'<p class="empty pane">조건에 맞는 확정 거래가 없어요.</p>'}`;
}
function filters() {
  const sources=new Map(data.period.bySource.map(x=>[x.source,x.label]));
  for(const row of data.entries)if(!sources.has(row.source))sources.set(row.source,row.label);
  if(!sources.has(source))source='';
  const option=(k,v,sel)=>`<option value="${esc(k)}" ${k===sel?'selected':''}>${esc(v)}</option>`;
  return `<div class="controls filters"><label>지급처와 사용처<select id="source"><option value="">모든 원천</option>
    ${Array.from(sources,([k,v])=>option(k,v,source)).join('')}</select></label>
    <label>거래 구분<select id="kind"><option value="">전체</option>
    ${Object.entries(labels).map(([k,v])=>option(k,v,kind)).join('')}</select></label></div>`;
}
function entryDetail(i) {
  const x=data.entries[i];
  if(!x)return;
  const adjustment=x.kind==='adjustment'?'<p>기존 잔액과 원장의 차이를 기록한 조정분이에요. 무료 보상과 구분해요.</p>':'';
  popup('entry',labels[x.kind]+' 상세',`<h3>${esc(x.label)}</h3>`+
    meta([['합계',gem(x.paid+x.free,true)],['유료',gem(x.paid,true)],['무료',gem(x.free,true)],
      ['거래 시각',stamp(x.at)],['상태','확정'],['지급처·사용처',esc(x.label)],['원천 코드',`<code>${esc(x.source)}</code>`],
      ['주문·보상 번호',x.sourceId?`<code>${esc(x.sourceId)}</code>`:'기록 없음'],['거래 번호',`<code>${esc(x.id)}</code>`]])+
      adjustment+button('same-source','같은 원천의 내역만 보기','secondary',x.source));
}

function spending() {
  const offers=data.offers.map(o=>button('offer',`<span class="mark">${icon('ticket')}</span>
    <span class="grow"><b class="label">${esc(o.name)}</b><small>${esc(o.version)} · 사용 전 확인</small></span>
    <b>${gem(o.cost)}</b>${icon('next')}`,'row',o.id,warning?'disabled':'')).join('');
  return `<div class="line"><h2 class="grow">사용할 항목</h2><small>유료 다이아 우선</small></div>
    ${offers||'<p class="empty pane">현재 사용할 수 있는 검수 항목이 없어요.</p>'}
    <p>서버에서 최신 가격과 잔액을 확인한 뒤 사용 여부를 정해요. 이 화면에서는 실제 결제나 환불을 신청할 수 없어요.</p>
    ${shopEnabled?button('shop','모의 상점 보기','secondary'):''}`;
}
function askSpend(o,note) {
  selected={...o};
  const lack=Math.max(0,o.cost-data.total),paid=Math.min(data.paid,o.cost),free=o.cost-paid;
  const rows=[['필요 다이아',gem(o.cost)],['보유 다이아',gem(data.total)]];
  if(lack)rows.push(['부족한 수량',gem(lack)]);
  else {
    rows.push(['유료 사용',gem(paid)],['무료 사용',gem(free)],['사용 후 합계',gem(data.total-o.cost)],
      ['사용 후 잔액','유료 '+amount(data.paid-paid)+' · 무료 '+amount(data.free-free)]);
  }
  popup(lack?'shortage':'confirm',lack?'다이아가 '+amount(lack)+' 부족해요':'다이아를 사용할까요?',
    `<h3>${esc(o.name)}</h3><small>검수 항목 · ${esc(o.version)}</small>`+
    (note?`<p class="warning" role="alert">${esc(note)}</p>`:'')+meta(rows)+
    (lack?'<p>취소하면 잔액은 그대로예요.</p>':'<p>유료분을 먼저 쓰고 나머지를 무료분에서 사용해요.</p>')+
    controls(button('close','취소'),lack?button('shop','상점으로','primary'):button('confirm',amount(o.cost)+' 사용','primary')));
  sheet.dataset.screen=lack?'G059':'G01-02';
}
// G03-02. The coupon is entered once. Only the pending request ID survives
// a network failure. Never put the code in URLs, persistent storage or markup.
const couponApi='/daily/coupons';
// G03-01 · local, static QA content only. No media URLs, trackers or player.
// G03-03 / T36. This review client never chooses a prize or updates a balance.
// G02-03 / T33. Only two synthetic destinations. No customer fields,
// payment, shipping, support, or wallet writes are available on these screens.
const deliveryEnabled=local&&location.search==='?shop=1&sponsor=1&links=1&wheel=1&delivery=1';
const deliveryApi='/daily/delivery';
const deliveryTitles={
  WAITING:'재고 예약 중',EXPIRED:'예약 만료 · 승인 확인 중',BUYER_APPROVED:'구매자 승인 · 서버 확인 중',
  SOLD_OUT_CANCEL_PENDING:'품절 · 결제 취소 접수',CANCEL_PENDING:'취소 접수',CANCELED:'모의 취소 완료',
  GRANT_PENDING:'서버 확인 · 모의 지급 대기',GRANTED:'모의 지급 기록 완료',SHIP_REQUESTED:'모의 출고 요청 완료'
};
const deliveryNotes={
  WAITING:'시험 재고를 잡아 뒀어요. 창을 닫아도 예약은 남아요.',
  EXPIRED:'늦게 승인이 오면 재고를 다시 확인해요. 새 주문을 만들지 마세요.',
  BUYER_APPROVED:'구매자 확인만 끝났어요. 서버가 재고와 주문 조건을 확인하고 있어요.',
  SOLD_OUT_CANCEL_PENDING:'재고를 다시 확인했지만 사은품이 품절됐어요. 취소 결과를 기다리고 있어요.',
  CANCEL_PENDING:'취소 요청을 접수했어요. 최종 결과를 기다리고 있어요.',
  CANCELED:'모의 주문이 취소됐어요. 실제 결제나 환불은 없어요.',
  GRANT_PENDING:'재고를 다시 확보했어요. 모의 지급 기록을 기다리고 있어요.',
  GRANTED:'예시 지급 기록만 남겼어요. 실제 지갑은 그대로예요.',
  SHIP_REQUESTED:'출고 요청 기록만 남겼어요. 실물 발송은 없어요.'
};
const deliveryService={cancel:'취소',exchange:'교환',return:'반품'};
const deliveryArea={QA_A:'시험 배송지 A',QA_B:'시험 배송지 B'};
const deliveryBtn=(name,label,cls='',val='',enabled=true)=>button('delivery-'+name,label,cls,val,enabled?'':'disabled');
const deliveryGroup=(...items)=>'<div class="delivery-controls">'+items.join('')+'</div>';
const viewingDelivery=()=>mode.startsWith('delivery-');
const deliveryUUID=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
let deliveryState=null,deliveryDraft=null,deliveryQuote=null,deliveryId='',deliveryLost=null;
let deliveryEpoch=0,deliveryTimer=0,deliveryServiceChoice='',deliveryClock=0;
function stopDelivery(){clearTimeout(deliveryTimer);deliveryTimer=0;}
function resetDelivery(){
  stopDelivery();deliveryEpoch++;
  deliveryState=deliveryDraft=deliveryQuote=deliveryLost=null;
  deliveryId=deliveryServiceChoice='';
}
function deliveryCheck(ok){if(!ok)throw Error('INVALID');}
function deliveryPayload(s,cmd){
  deliveryCheck(s?.mode==='trial'&&s.noticeVersion==='qa-notice-v1'&&time(s.serverTime)&&num(s.revision)&&
    Array.isArray(s.products)&&s.products.length===2&&Array.isArray(s.addresses)&&s.addresses.length===2&&
    Array.isArray(s.orders));
  const products=new Map(),areas=new Map(),orders=new Map();
  for(const a of s.addresses){
    deliveryCheck(a&&Object.hasOwn(deliveryArea,a.id)&&!areas.has(a.id)&&num(a.feeMinor));
    areas.set(a.id,a);
  }
  for(const p of s.products){
    deliveryCheck(p&&['QA_PACK_A','QA_PACK_B'].includes(p.id)&&!products.has(p.id)&&text(p.name)&&text(p.giftName)&&
      p.name.length<=90&&p.giftName.length<=90&&p.quantity===1&&num(p.paid)&&num(p.bonus)&&
      p.currency==='KRW'&&num(p.unitMinor)&&p.unitMinor>0&&[0,1].includes(p.stock)&&Array.isArray(p.addressIds)&&
      p.addressIds.length>0&&p.addressIds.every(id=>areas.has(id))&&new Set(p.addressIds).size===p.addressIds.length);
    products.set(p.id,p);
  }
  function terms(r){
    deliveryCheck(r&&deliveryUUID(r.id)&&products.get(r.productId)?.addressIds.includes(r.addressId)&&
      r.quantity===1&&r.currency==='KRW'&&num(r.unitMinor)&&r.unitMinor>0&&num(r.feeMinor)&&num(r.totalMinor)&&
      r.totalMinor===r.unitMinor+r.feeMinor&&time(r.expiresAt)&&r.noticeVersion===s.noticeVersion);
  }
  for(const o of s.orders){
    terms(o);
    deliveryCheck(!orders.has(o.id)&&deliveryUUID(o.requestId)&&time(o.reservedAt)&&o.reservedAt<o.expiresAt&&
      Object.hasOwn(deliveryTitles,o.status)&&[null,'exchange','return'].includes(o.service)&&
      ['canChange','canCancel','canReturn','canExchange'].every(k=>typeof o[k]==='boolean')&&
      ['buyerApprovedAt','confirmedAt','consumedAt','cancelRequestedAt','canceledAt','grantedAt','shipmentRequestedAt',
        'serviceRequestedAt','changeRequestedAt','changeConfirmedAt'].every(k=>o[k]===null||
          time(o[k])&&o[k]>=o.reservedAt&&o[k]<=s.serverTime)&&
      (o.nextAt===null||time(o.nextAt))&&num(o.originalTotalMinor)&&
      [o.approvedTotalMinor,o.confirmedTotalMinor].every(n=>n===null||num(n)));
    deliveryCheck((o.status==='SHIP_REQUESTED')===(o.shipmentRequestedAt!==null)&&
      (o.status==='GRANTED'||o.status==='SHIP_REQUESTED')===(o.grantedAt!==null)&&
      (o.status==='CANCELED')===(o.canceledAt!==null)&&
      (o.service===null)===(o.serviceRequestedAt===null)&&(!o.service||o.shipmentRequestedAt!==null));
    if(o.grantedAt!==null)deliveryCheck(o.confirmedAt!==null&&o.consumedAt!==null&&o.confirmedAt<=o.grantedAt);
    if(o.shipmentRequestedAt!==null)deliveryCheck(o.shipmentRequestedAt>=o.grantedAt&&!o.canChange);
    if(o.status.endsWith('CANCEL_PENDING'))deliveryCheck(o.cancelRequestedAt!==null&&o.canceledAt===null);
    orders.set(o.id,o);
  }
  if(cmd?.action==='quote'){
    const q=s.quote;
    terms(q);
    deliveryCheck(q.version==='qa-delivery-v1'&&q.productId===cmd.productId&&q.addressId===cmd.addressId&&
      q.orderId===(cmd.orderId??null)&&q.feeMinor===areas.get(q.addressId).feeMinor&&q.expiresAt>s.serverTime);
  }else deliveryCheck(s.quote===null);
  if(!cmd||(cmd.action==='quote'&&!cmd.orderId))deliveryCheck(s.selected===null);
  else{
    const o=orders.get(s.selected?.id);
    deliveryCheck(o&&Object.keys(o).every(k=>s.selected[k]===o[k])&&
      (cmd.action==='reserve'?o.requestId===cmd.requestId:o.id===cmd.orderId));
  }
  return s;
}
const deliveryProduct=id=>deliveryState.products.find(p=>p.id===id);
const deliveryOrder=()=>deliveryState.orders.find(o=>o.id===deliveryId);
const deliveryTime=n=>new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',
  second:'2-digit',hourCycle:'h23'}).format(n);
function deliveryArt(){
  return '<svg class="delivery-icon" viewBox="0 0 56 56" aria-hidden="true">'+
    '<path d="M7 20l21-9 21 9v23L28 52 7 43z" fill="#efac68"/>'+
    '<path d="M7 20l21 9v23L7 43z" fill="#ffda91"/><path d="M5 16l23-9 23 9-23 10z" fill="#ffefd1"/>'+
    '<path d="M5 16v7l23 10 23-10v-7L28 26z" fill="#ffcd83"/><path d="M28 26v7"/>'+
    '<path d="M17 47V21l21-9 6 2-21 10v26zM39 47V21l-21-9-6 2 21 10v26z" fill="#f68ca0"/>'+
    '<path d="M28 15C10 13 15 1 21 4c4 2 5 6 7 11 2-5 3-9 7-11 6-3 11 9-7 11z" fill="#ffacb9"/></svg>';
}
function deliveryPanel(view,screen,title,body){
  stopDelivery();
  popup('delivery-'+view,title,disclaimer+body);
  sheet.dataset.screen=screen;
}
function deliveryList(orders=false,note=''){
  const s=deliveryState;
  const rows=orders?s.orders.map(o=>deliveryBtn('order','<span>'+icon('ticket')+'</span><span><b>'+
    esc(deliveryProduct(o.productId).name)+'</b><small>'+esc(deliveryTime(o.reservedAt))+' · '+deliveryTitles[o.status]+
    '</small><small>'+esc(o.id.slice(-8))+'</small></span>','delivery-tile',o.id)):
    s.products.map(p=>deliveryBtn('product',deliveryArt()+'<span><b>'+esc(p.name)+'</b><small>'+esc(p.giftName)+
      ' ×1 · '+(p.stock?'잔여 1개':'품절')+'</small><small>상품 예시가 '+krw(p.unitMinor)+'</small></span>','delivery-tile',p.id));
  deliveryPanel(orders?'orders':'catalog',orders?'G051':'G045',orders?'시험 주문 내역':'사은품 포함 팩',
    '<nav aria-label="모의 배송 메뉴">'+button('delivery-catalog','상품','','',pressed(!orders))+
    button('delivery-orders','주문 내역','','',pressed(orders))+'</nav>'+
    (note?'<p class="warning" role="alert">'+esc(note)+'</p>':'')+
    (rows.join('')||'<p class="empty">아직 시험 주문이 없어요.</p>')+deliveryBtn('exit','지갑으로'));
}
function deliveryDetails(){
  const p=deliveryProduct(deliveryDraft.productId);
  const areas=deliveryState.addresses.filter(a=>p.addressIds.includes(a.id));
  const open=deliveryState.orders.find(o=>o.productId===p.id&&o.status!=='CANCELED');
  deliveryPanel('product','G048','사은품 포함 팩',
    '<div class="delivery-hero">'+deliveryArt()+'<div><b>'+esc(p.name)+'</b><p>'+esc(p.giftName)+' ×1</p></div></div>'+
    meta([['예시 다이아',pack(p)],['재고',p.stock?'1개':'품절'],['상품 예시가',krw(p.unitMinor)+' · KRW'],
      ...areas.map(a=>[deliveryArea[a.id],'배송비 '+krw(a.feeMinor)+' · 합계 '+krw(p.unitMinor+a.feeMinor)])])+
    '<p>표시된 시험 지역만 선택할 수 있어요. 실물 발송 일정은 없어요. 예약이 끝나기 전까지만 취소를 요청할 수 있어요.</p>'+
    (open?deliveryBtn('order','기존 주문 확인','secondary',open.id):deliveryBtn('next',p.stock?'시험 배송지 선택':'품절','primary','',!!p.stock))+
    deliveryBtn('catalog','상품 목록'));
}
function deliveryAddress(){
  const d=deliveryDraft,p=deliveryProduct(d.productId);
  const old=d.orderId?deliveryOrder():null;
  deliveryPanel('address','G049',old?'시험 배송지 변경':'시험 배송지 선택',
    '<p>미리 정한 시험 배송지만 사용해요. 개인 정보는 입력할 수 없어요.</p>'+
    '<div class="delivery-addresses">'+deliveryState.addresses.map(a=>{
      const allowed=p.addressIds.includes(a.id),same=old?.addressId===a.id;
      return button('delivery-address',deliveryArea[a.id]+'<span>'+(!allowed?'배송 불가':same?'현재 선택':'배송비 '+krw(a.feeMinor))+
        '</span>','',a.id,pressed(d.addressId===a.id)+(!allowed||same?' disabled':''));
    }).join('')+'</div>'+
    '<p class="delivery-note">배송지를 바꾸면 배송비와 합계를 다시 확인해요.</p>'+
    deliveryBtn('notice',d.agreed?'안내 확인 완료 · 다시 보기':'시험 배송 안내 확인',d.agreed?'':'secondary')+
    controls(deliveryBtn('back','뒤로'),deliveryBtn('quote','주문 확인','primary','',!!d.addressId&&d.agreed)));
}
function deliveryNotice(){
  deliveryPanel('notice','G060','시험 배송 안내',
    '<h3>가상 배송지로만 시험해요.</h3>'+
    '<p>선택한 시험 배송지 번호를 모의 주문에만 연결해요. 회원 정보에는 복사하지 않아요.</p>'+
    '<p>이름이나 연락처, 실제 주소는 받지 않아요. 외부 배송 위탁과 제3자 전달도 없어요.</p>'+
    '<small>로컬 검수 세션에서만 사용 · '+esc(deliveryState.noticeVersion)+'</small>'+
    '<p>표시 내용을 확인해도 실제 결제나 발송이 진행되지 않아요.</p>'+
    controls(deliveryBtn('back','뒤로'),deliveryBtn('agree','내용 확인','primary')));
}
function deliveryConfirm(){
  const q=deliveryQuote,p=deliveryProduct(q.productId),old=q.orderId?deliveryOrder():null;
  const diff=old?q.totalMinor-old.totalMinor:0;
  deliveryPanel('confirm','G050',old?'변경 조건 확인':'모의 주문 확인',
    '<h3>'+esc(p.name)+' ×1</h3>'+
    meta([['모의 구성',pack(p)],['사은품',esc(p.giftName)+' ×1'],['방식','모의 예약 · KRW'],
      ['상품 금액',krw(q.unitMinor)],['시험 배송지',deliveryArea[q.addressId]],['배송비',krw(q.feeMinor)],
      ...(old?[['이전 합계',krw(old.totalMinor)],['차이',(diff>0?'+':'')+krw(diff)]]:[]),
      ['확인할 합계','<strong class="shop-total">'+krw(q.totalMinor)+'</strong>']])+
    '<p>표시된 시험 조건에 동의하면 '+(old?'변경을 요청해요.':'재고를 예약해요.')+' 실제 비용은 없어요.</p>'+
    '<small>견적 만료 · '+esc(deliveryTime(q.expiresAt))+' (기기 시각)</small>'+
    deliveryBtn(old?'change':'reserve',old?'변경 금액 확인 및 요청':'조건 동의 및 모의 예약','primary')+
    controls(deliveryBtn('edit','수정'),deliveryBtn('discard',old?'변경 취소':'예약하지 않기')));
}
function deliverySummary(o){
  const service=o.service?deliveryService[o.service]+' 접수 · ':'';
  const pending=o.changeRequestedAt!==null&&o.changeConfirmedAt===null&&!o.status.includes('CANCEL');
  const changed=o.changeConfirmedAt!==null&&!pending&&o.confirmedTotalMinor!==null&&o.approvedTotalMinor!==o.confirmedTotalMinor;
  return '<section class="delivery-summary stack" data-status="'+o.status+'" aria-live="polite">'+
    '<h3>'+service+deliveryTitles[o.status]+'</h3><p>'+deliveryNotes[o.status]+'</p>'+
    (pending?'<p>변경 금액을 확인하고 있어요.</p>':changed?'<p>배송지 변경 후 서버가 새 합계를 확인했어요.</p>':'')+
    (o.nextAt===null?'':'<small class="delivery-time">다음 조회 · '+esc(deliveryTime(o.nextAt))+' (기기 시각)</small>')+'</section>';
}
function deliveryStatusRows(o){
  return meta([['구매자 승인',o.buyerApprovedAt===null?'미확인':'확인 · '+krw(o.approvedTotalMinor)],
    ['서버 확인',o.confirmedAt===null?'미확인':'확인 · '+krw(o.confirmedTotalMinor)],
    ['취소',o.canceledAt!==null?'모의 취소 완료':o.cancelRequestedAt!==null?'접수 · 결과 대기':'접수 없음'],
    ['모의 지급',o.grantedAt===null?'기록 없음':'원주문 1건'],['출고 요청',o.shipmentRequestedAt===null?'기록 없음':'시험 기록 1건']]);
}
function deliveryRecord(result=false,note=''){
  const o=deliveryOrder(),p=deliveryProduct(o.productId),status=deliverySummary(o);
  const heading='<h3>'+esc(p.name)+'</h3><code class="delivery-ref">'+esc(o.id)+'</code>';
  const actions=deliveryGroup(deliveryBtn('check',result?'주문 상세':'다시 확인','secondary'),deliveryBtn('orders','주문 내역'));
  const service=o.canCancel||o.canReturn||o.canExchange;
  const detail=meta([['주문 시각',esc(deliveryTime(o.reservedAt))],['사은품',esc(p.giftName)+' ×1'],['시험 배송지',deliveryArea[o.addressId]],
    ['최초 견적',krw(o.originalTotalMinor)],['배송비',krw(o.feeMinor)],['현재 합계',krw(o.totalMinor)+' · KRW']]);
  deliveryPanel(result?'result':'order',result?'G047':'G051',result?'모의 처리 결과':'주문 · 배송 조회',
    (note?'<p class="warning" role="alert">'+esc(note)+'</p>':'')+status+heading+actions+
    (result?'':deliveryGroup(o.canChange&&p.addressIds.length>1?deliveryBtn('modify','배송지 변경'):'',
      deliveryBtn('service',o.canCancel?'예약 취소 · 문의':service?'반품 · 교환 문의':'주문 문의')))+
    deliveryStatusRows(o)+(result?'<p>실제 지갑 변동과 발송은 없어요.</p>':detail)+deliveryBtn('exit','지갑으로'));
  if(o.nextAt!==null&&!document.hidden){
    deliveryTimer=setTimeout(()=>{if(!busy&&['delivery-result','delivery-order'].includes(mode)&&!document.hidden)
      deliveryRead('poll');},Math.max(1300,o.nextAt-deliveryState.serverTime-(performance.now()-deliveryClock)+100));
  }
}
function deliverySupport(){
  const o=deliveryOrder();
  const choices=[o.canCancel?'cancel':'',o.canReturn?'return':'',o.canExchange?'exchange':''].filter(Boolean);
  const ch=deliveryServiceChoice;
  deliveryPanel('service','G061','주문 취소 · 문의',deliverySummary(o)+
    '<code class="delivery-ref">'+esc(o.id)+'</code>'+
    '<p>문의에는 위 시험 주문 번호만 사용해요. 실제 상담이나 환불로 연결되지 않아요.</p>'+
    (o.shipmentRequestedAt!==null?'<p>출고 요청 뒤에는 배송지를 직접 바꿀 수 없어요. 반품이나 교환은 한 종류만 접수돼요.</p>':'')+
    (ch?'<p>'+deliveryService[ch]+' 요청을 시험할까요? 요청만으로 실제 지갑은 바뀌지 않아요.</p>'+
      deliveryBtn(ch,deliveryService[ch]+' 접수 확인','primary'):
      deliveryGroup(...choices.map(k=>deliveryBtn('ask',deliveryService[k]+' 요청','',k))))+
    deliveryBtn('back',ch?'이전':'주문 상세'));
}

function deliveryRecovery(note){
  deliveryPanel('recovery','G051','서버 기록 확인',
    '<p class="warning" role="alert">'+esc(note)+'</p>'+
    '<p>요청을 반복하지 않고 시험 주문 기록부터 확인해요.</p>'+
    deliveryBtn('recover','기존 주문 확인','primary')+deliveryBtn('exit','지갑으로'));
}
function deliveryBack(){
  if(mode==='delivery-notice')return deliveryAddress();
  if(mode==='delivery-confirm'){deliveryQuote=null;return deliveryAddress();}
  if(mode==='delivery-address')return deliveryDraft.orderId?deliveryRecord():deliveryDetails();
  if(mode==='delivery-product')return deliveryList();
  if(mode==='delivery-service'){
    if(deliveryServiceChoice){deliveryServiceChoice='';deliverySupport();return;}
    return deliveryRead('check');
  }
  if(['delivery-result','delivery-order'].includes(mode))return deliveryRead('orders');
  stopDelivery();close();
}
function deliveryAction(action,value){
  if(!deliveryEnabled||!data||busy||pending)return;
  if(action==='delivery'){deliveryRead(deliveryLost?'recover':'catalog');return;}
  if(!viewingDelivery())return;
  const name=action.replace(/^delivery-/,'');
  if(['back','close','edit'].includes(name)){deliveryBack();return;}
  if(name==='exit'){stopDelivery();close();return;}
  if(['catalog','orders','recover'].includes(name)){deliveryRead(name);return;}
  if(name==='product'&&mode==='delivery-catalog'&&deliveryProduct(value)){
    if(deliveryDraft?.productId!==value||deliveryDraft.orderId)
      deliveryDraft={productId:value,addressId:'',orderId:null,agreed:false};
    deliveryDetails();return;
  }
  if(name==='order'&&deliveryState.orders.some(o=>o.id===value)){
    deliveryId=value;deliveryRead('check');return;
  }
  if(name==='next'&&mode==='delivery-product'){deliveryAddress();return;}
  if(name==='address'&&mode==='delivery-address'&&deliveryProduct(deliveryDraft.productId).addressIds.includes(value)){
    if(deliveryDraft.addressId!==value)Object.assign(deliveryDraft,{addressId:value,agreed:false});
    deliveryAddress();return;
  }
  if(name==='notice'&&mode==='delivery-address'){deliveryNotice();return;}
  if(name==='agree'&&mode==='delivery-notice'){deliveryDraft.agreed=true;deliveryAddress();return;}
  if(name==='quote'&&mode==='delivery-address'&&deliveryDraft.agreed&&deliveryDraft.addressId){
    deliveryRead('quote');return;
  }
  if(name==='discard'&&mode==='delivery-confirm'){
    deliveryQuote=null;
    if(deliveryDraft.orderId)deliveryRead('check');else deliveryDetails();
    return;
  }
  if(['reserve','change'].includes(name)&&mode==='delivery-confirm'&&deliveryQuote&&deliveryDraft.agreed&&
    (!!deliveryQuote.orderId===(name==='change'))){deliveryRead(name);return;}
  const o=deliveryOrder();
  if(!o)return;
  if(name==='check'){deliveryRead('check');return;}
  if(name==='modify'&&o.canChange&&mode==='delivery-order'){
    deliveryDraft={productId:o.productId,addressId:'',orderId:o.id,agreed:false};
    deliveryAddress();return;
  }
  if(name==='service'&&mode==='delivery-order'){deliveryServiceChoice='';deliverySupport();return;}
  if(mode!=='delivery-service')return;
  const allowed=k=>(k==='cancel'&&o.canCancel)||(k==='return'&&o.canReturn)||(k==='exchange'&&o.canExchange);
  if(name==='ask'&&allowed(value)){deliveryServiceChoice=value;deliverySupport();return;}
  if(name===deliveryServiceChoice&&allowed(name))deliveryRead(name);
}
async function deliveryRead(name){
  if(!deliveryEnabled||!data||busy||pending)return;
  const epoch=deliveryEpoch,previous=deliveryState,view=mode;
  const oldFocus=document.activeElement?.dataset?.action,oldTop=sheet.scrollTop;
  let cmd,x,problem,conflict=false;
  if(name==='quote'){
    const d=deliveryDraft;
    cmd={action:name,productId:d.productId,addressId:d.addressId,quantity:1,
      noticeVersion:previous.noticeVersion,...(d.orderId?{orderId:d.orderId}:{})};
  }else if(['reserve','change'].includes(name)){
    cmd={action:name,quoteId:deliveryQuote.id,requestId:crypto.randomUUID(),
      ...(name==='change'?{orderId:deliveryId}:{})};
  }else if(name==='check')cmd={action:name,orderId:deliveryId};
  else if(Object.hasOwn(deliveryService,name))cmd={action:name,orderId:deliveryId,requestId:crypto.randomUUID()};
  stopDelivery();stopLinks();lock(true);
  try{
    await identify();
    if(epoch!==deliveryEpoch)return;
    if(cmd?.requestId)deliveryLost={requestId:cmd.requestId,orderId:cmd.orderId??null};
    try{
      x=deliveryPayload(await getJSON(deliveryApi,cmd?JSON.stringify(cmd):undefined),cmd);
    }catch(e){
      if(e.status!==409)throw e;
      conflict=true;
      x=deliveryPayload(await getJSON(deliveryApi));
    }
    await identify();
    if(previous)deliveryCheck(x.revision>=previous.revision&&x.serverTime>=previous.serverTime);
    if(!conflict&&['reserve','change'].includes(name)){
      deliveryCheck(['addressId','productId','quantity','unitMinor','feeMinor','totalMinor','currency','noticeVersion']
        .every(k=>x.selected[k]===deliveryQuote[k]));
    }
  }catch(e){problem=e.message||'OFFLINE';}
  finally{lock(false);}
  if(epoch!==deliveryEpoch)return;
  if(problem==='AUTH'){fail('AUTH');return;}
  if(problem){
    deliveryRecovery(problem==='INVALID'?'서버의 주문 정보가 일치하지 않아요.':'서버에서 상태를 확인하지 못했어요.');
    return;
  }
  const lost=deliveryLost;deliveryLost=null;
  deliveryState=x;deliveryClock=performance.now();
  if(conflict){
    deliveryQuote=null;
    if(cmd?.orderId&&deliveryOrder())deliveryRecord(false,'주문 조건이 바뀌었어요. 최신 상태를 확인하세요.');
    else deliveryList(false,'재고나 견적이 바뀌었어요. 최신 조건을 다시 확인하세요.');
    return;
  }
  if(name==='recover'){
    const found=lost?x.orders.find(o=>lost.orderId?o.id===lost.orderId:o.requestId===lost.requestId):null;
    deliveryQuote=null;
    if(found){deliveryId=found.id;deliveryRecord(false,'서버에 저장된 주문을 다시 확인했어요.');}
    else deliveryList(true,'현재 저장된 시험 주문을 확인하세요.');
    return;
  }
  if(name==='quote'){deliveryQuote=x.quote;deliveryConfirm();return;}
  if(name==='orders'||name==='catalog'){deliveryList(name==='orders');return;}
  if(x.selected)deliveryId=x.selected.id;
  if(!deliveryOrder()){deliveryList(true);return;}
  if(cmd?.requestId){deliveryDraft=deliveryQuote=null;deliveryServiceChoice='';}
  deliveryRecord(name==='reserve'||(name==='poll'&&view==='delivery-result'));
  if(name==='poll'){
    sheet.scrollTop=oldTop;
    if(oldFocus)Array.from(sheet.querySelectorAll('[data-action]')).find(b=>b.dataset.action===oldFocus)
      ?.focus({preventScroll:true});
  }
}
function resumeDelivery(){
  if(!deliveryEnabled||!viewingDelivery()||document.hidden||busy)return;
  if(['delivery-result','delivery-order'].includes(mode))deliveryRead('poll');
  else if(['delivery-catalog','delivery-orders'].includes(mode))deliveryRead(mode.slice(9));
}
window.addEventListener('focus',resumeDelivery);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopDelivery();else resumeDelivery();});

const wheelEnabled=deliveryEnabled||local&&location.search==='?shop=1&sponsor=1&links=1&wheel=1';
const wheelApi='/daily/wheel';
const wheelTrial='<p class="wheel-note">무상 시험표 · 실제 당첨 및 출시 확률과 무관해요.</p>';
const wheelKinds={diamond:'무료 다이아',card:'시험 카드',stamp:'시험 스탬프'};
const wheelTypes={QA_DIA_A:'diamond',QA_DIA_B:'diamond',QA_CARD:'card',QA_STAMP:'stamp'};
const wheelScreens=['G056','G057','G064','wheel-info','wheel-recovery'];
let wheelState=null,wheelEpoch=0,wheelMotion=null;
const viewingWheel=()=>wheelScreens.includes(mode);
function stopWheel(){
  const anim=wheelMotion;wheelMotion=null;anim?.cancel();
}
function resetWheel(){
  stopWheel();wheelEpoch++;wheelState=null;
}
function wheelCheck(ok){if(!ok)throw Error('INVALID');}
function wheelPayload(s,cmd){
  const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  const version=v=>['qa-wheel-v1','qa-wheel-v2'].includes(v);
  const positive=n=>num(n)&&n>0;
  wheelCheck(s?.mode==='trial'&&dateValid(s.day)&&time(s.serverTime)&&time(s.nextAt)&&s.nextAt>s.serverTime&&
    [0,1].includes(s.remaining)&&[null,'legacy','pending'].includes(s.blocked)&&
    cols.every(k=>num(s[k]))&&s.paid+s.free===s.total&&num(s.revision)&&version(s.version)&&
    Array.isArray(s.table)&&s.table.length===4&&Array.isArray(s.history));
  const ids=new Set(),days=new Set(),grants=new Set();
  let sum=0;
  for(const p of s.table){
    wheelCheck(p&&Object.hasOwn(wheelTypes,p.id)&&wheelTypes[p.id]===p.kind&&!ids.has(p.id)&&
      text(p.name)&&p.name.length<=80&&positive(p.amount)&&positive(p.weight)&&
      p.alternative?.kind==='diamond'&&positive(p.alternative.amount));
    ids.add(p.id);sum+=p.weight;
  }
  wheelCheck(positive(sum));
  const result=r=>{
    wheelCheck(r&&dateValid(r.day)&&r.day<=s.day&&r.round===1&&version(r.version)&&
      Object.hasOwn(wheelTypes,r.prizeId)&&typeof r.alternative==='boolean'&&
      r.kind===(r.alternative?'diamond':wheelTypes[r.prizeId])&&text(r.name)&&r.name.length<=80&&positive(r.amount)&&
      time(r.spunAt)&&r.spunAt<=s.serverTime&&uuid(r.spinRequestId));
    if(r.kind==='diamond')wheelCheck(r.itemId===null);
    else wheelCheck(r.amount===1&&[r.prizeId+'_01',r.prizeId+'_02'].includes(r.itemId));
    if(r.claimedAt===null)wheelCheck(r.grantId===null&&r.claimRequestId===null);
    else wheelCheck(time(r.claimedAt)&&r.claimedAt>=r.spunAt&&r.claimedAt<=s.serverTime&&uuid(r.grantId)&&
      uuid(r.claimRequestId)&&r.spinRequestId!==r.claimRequestId);
  };
  for(const r of s.history){
    result(r);wheelCheck(!days.has(r.day));days.add(r.day);
    if(r.grantId){wheelCheck(!grants.has(r.grantId));grants.add(r.grantId);}
  }
  const r=s.selected;
  if(r!==null){
    result(r);
    const same=s.history.find(h=>h.day===r.day);
    const prize=s.table.find(p=>p.id===r.prizeId);
    wheelCheck(same&&['day','round','version','prizeId','kind','name','itemId','amount','alternative','spunAt',
      'claimedAt','grantId','spinRequestId','claimRequestId'].every(k=>same[k]===r[k]));
    wheelCheck(r.version===s.version&&r.amount===(r.alternative?prize.alternative.amount:prize.amount));
    if(!cmd)wheelCheck(r.day===s.day||r.claimedAt===null);
  }
  if(cmd)wheelCheck(r&&r.day===cmd.day&&r.version===cmd.version&&r.round===cmd.round&&
    (cmd.action!=='claim'||r.claimedAt!==null));
  if(!cmd){
    const due=s.history.filter(h=>h.claimedAt===null);
    wheelCheck(due.length<=1&&(!due.length||r?.day===due[0].day));
    wheelCheck(s.remaining===(r||s.blocked?0:1)&&(!days.has(s.day)||r?.day===s.day));
  }
  return s;
}
function verifyWheel(s,wallet,range){
  wheelCheck(wallet.revision>=Math.max(data.revision,s.revision)&&!reconcile(wallet.period));
  if(wallet.revision===s.revision)wheelCheck(cols.every(k=>wallet[k]===s[k]));
  const entries=new Map(wallet.entries.map(e=>[e.id,e]));
  for(const r of s.history){
    if(r.claimedAt===null||utc(r.claimedAt)<range.from||utc(r.claimedAt)>range.to)continue;
    const e=entries.get(r.grantId);
    if(r.kind!=='diamond'){wheelCheck(!e);continue;}
    wheelCheck(e&&e.source==='wheel'&&e.sourceId===r.day+':1'&&e.kind==='credit'&&e.at===r.claimedAt&&
      e.free===r.amount&&e.paid===0);
  }
}
function wheelGlyph(kind){
  if(kind==='diamond')return '<use href="#gem" width="32" height="30"/>';
  if(kind==='card')return '<g stroke="#394674" stroke-width="1.7"><rect x="3" y="6" width="18" height="22" rx="3" fill="#b998f6"/>'+
    '<rect x="9" y="2" width="19" height="23" rx="3" fill="#fff9ef"/><path d="M18.5 6l2.2 4.6 5 .7-3.6 3.5.8 5-4.4-2.3-4.6 2.3.9-5-3.6-3.5 5-.7Z" fill="#f9c64b"/></g>';
  return '<g stroke="#245669" stroke-width="1.7"><path d="M6 18h20l3 8H3z" fill="#71caba"/>'+
    '<path d="M12 19c4-8-4-6-2-13 2-6 10-6 12 0 2 7-6 5-2 13z" fill="#ff9974"/>'+
    '<rect x="2" y="24" width="28" height="4" rx="2" fill="#fffae4"/></g>';
}
const wheelIcon=kind=>'<svg class="wheel-icon" aria-hidden="true" viewBox="0 0 32 30">'+wheelGlyph(kind)+'</svg>';
function wheelDisc(){
  const rows=wheelState.table,total=rows.reduce((n,p)=>n+p.weight,0);
  const colors=['#ffdb84','#b7e8f3','#cebaf9','#95ecd1'];
  const point=(a,r)=>[120+r*Math.sin(a*Math.PI/180),120-r*Math.cos(a*Math.PI/180)];
  let from=0;
  const sectors=rows.map((p,i)=>{
    const angle=360*p.weight/total,mid=from+angle/2;
    const a=point(from,102),b=point(from+angle,102),[x,y]=point(mid,64);from+=angle;
    return '<path fill="'+colors[i]+'" stroke="#fff" stroke-width="2" d="M120 120L'+a+'A102 102 0 '+
      (angle>180?1:0)+' 1 '+b+'Z"/><g transform="translate('+x+' '+y+')"><g transform="translate(-16 -23)">'+wheelGlyph(p.kind)+
      '</g><text x="0" y="24" text-anchor="middle" fill="#23334b">×'+p.amount+'</text></g>';
  }).join('');
  const dots=Array.from({length:24},(_,i)=>'<circle cx="120" cy="11" r="2.4" fill="#fff4cc" transform="rotate('+(i*15)+' 120 120)"/>').join('');
  return '<div class="wheel-art" aria-hidden="true"><svg class="wheel-disc" viewBox="0 0 240 240">'+
    '<circle cx="120" cy="120" r="116" fill="#46568f"/>'+dots+sectors+
    '<circle r="24" cx="120" cy="120" stroke="#fff" stroke-width="4" fill="#48558b"/>'+
    '<path d="M120 105l4.6 9.5 10.4 1.5-7.5 7.3 1.8 10.4-9.3-4.9-9.3 4.9 1.8-10.4-7.5-7.3 10.4-1.5z" fill="#fff1b5"/></svg>'+
    '<svg class="wheel-pointer" viewBox="0 0 40 44"><path d="M5 17a15 15 0 1 1 30 0L20 41Z" fill="#f47c65" stroke="#743842" stroke-width="2"/>'+
    '<circle cx="20" cy="15" r="6" fill="#fff7e2"/></svg></div>';
}
function wheelTable(){
  const rows=wheelState.table;
  const total=rows.reduce((n,p)=>n+p.weight,0);
  return '<details class="wheel-table"><summary>시험표와 대체 보상</summary><ul>'+
    rows.map(p=>'<li><span>'+wheelIcon(p.kind)+'<b>'+esc(p.name)+' ×'+p.amount+'</b></span>'+
      '<small>시험 비중 '+p.weight+'/'+total+' · 대체 시 무료 다이아 '+amount(p.alternative.amount)+'</small></li>').join('')+
    '</ul><p>같은 종류에서 보유하지 않은 항목을 먼저 찾아요. 모두 보유했다면 표시된 대체 보상을 받아요.</p></details>';
}
function wheelHome(spinning=false,note=''){
  const s=wheelState;
  const legacy=s.blocked==='legacy';
  const action=spinning?button('wheel-skip','연출 건너뛰기','primary'):s.remaining?
    button('wheel-spin','무료로 돌리기','primary'):s.selected?
    button('wheel-result',s.selected.claimedAt===null?'미수령 보상 확인':'받은 결과 보기','secondary'):'';
  const next=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(s.nextAt);
  popup('G056','오늘의 룰렛',wheelTrial+
    '<div class="line"><b class="grow">하루 한 번 무료</b><b data-wheel-remaining>남은 횟수 '+s.remaining+'회</b></div>'+
    wheelDisc()+(spinning?'<p role="status">결과가 정해졌어요. 지금 확인해도 같은 결과예요.</p>':
    '<small>다음 무료 이용 · '+esc(next)+' (기기 시각)</small>')+
    (legacy?'<p class="warning">이전 이용 기록이 있어요. 같은 날 다시 돌릴 수 없어요.</p>':'')+
    (note?'<p role="status">'+esc(note)+'</p>':'')+action+
    (spinning?'':wheelTable()+button('wheel-refresh',icon('refresh')+' 상태 다시 확인')));
}
function wheelResult(){
  stopWheel();
  const r=wheelState.selected,done=r.claimedAt!==null,collectible=r.kind!=='diamond';
  const description=r.alternative?'같은 종류를 모두 보유해 시험표에 표시한 대체 보상으로 바뀌었어요.':
    collectible?(done?'검수용 보유 목록에 추가됐어요.':'받기를 누르면 검수용 보유로 기록돼요.'):'무료 다이아로만 지급해요.';
  popup(done&&collectible?'G064':'G057',done?'수령 완료':'룰렛 결과',wheelTrial+
    '<div class="wheel-reward stack" data-wheel-kind="'+r.kind+'" data-wheel-day="'+r.day+'">'+
    button('wheel-detail',wheelIcon(r.kind),'wheel-prize','','aria-label="보상 정보"')+
    '<h3>'+esc(r.name)+' ×'+r.amount+'</h3>'+
    '<b data-wheel-state>'+(done?'수령 완료':'미수령')+(r.alternative?' · 대체 보상':'')+'</b><p>'+description+'</p></div>'+
    '<div class="link-line">현재 다이아 <b data-wheel-total>'+amount(data.total)+'</b></div>'+
    '<small>유료 '+amount(data.paid)+' · 무료 '+amount(data.free)+'<br>'+r.day+' · 1회차</small>'+
    (!done?'<p>지금 닫아도 다음에 같은 결과를 받을 수 있어요.</p>':'')+
    controls(button('wheel-detail','자세히 보기'),done?button('wheel-done','확인','primary'):
      button('wheel-claim','보상 받기','primary')));
}
function wheelDetail(){
  const r=wheelState.selected;
  const info=r.kind==='diamond'?'수령 후 검수 지갑의 무료 잔액에 반영돼요.':
    '검수 회차의 가상 소유 기록이에요. 정식 수집품이나 원본 이미지는 제공되지 않아요.';
  popup('wheel-info','보상 정보',wheelTrial+meta([['종류',wheelKinds[r.kind]],['보상',esc(r.name)+' ×'+r.amount],
    ['상태',r.claimedAt===null?'미수령':'수령 완료'],['시험표',esc(r.version)],['추첨',stamp(r.spunAt)]])+
    '<p>'+info+'</p>'+wheelTable()+button('wheel-return','결과로 돌아가기','primary'));
}
function wheelAnimate(){
  const s=wheelState;
  if(s.selected.claimedAt!==null||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||
     typeof Element.prototype.animate!=='function'){wheelResult();return;}
  wheelHome(true);
  const rows=s.table,i=rows.findIndex(p=>p.id===s.selected.prizeId);
  const weight=arr=>arr.reduce((n,p)=>n+p.weight,0);
  const angle=1080-360*(weight(rows.slice(0,i))+rows[i].weight/2)/weight(rows);
  const spin=sheet.querySelector('.wheel-disc').animate(
    [{transform:'rotate(0deg)'},{transform:'rotate('+angle+'deg)'}],
    {duration:1650,easing:'cubic-bezier(.18,.7,.2,1)',fill:'forwards'});
  wheelMotion=spin;
  spin.onfinish=()=>{if(wheelMotion===spin&&mode==='G056')wheelResult();};
}
function leaveWheel(){
  stopWheel();
  if(mode==='wheel-info'){wheelResult();return;}
  if(mode==='G057'&&wheelState?.selected?.claimedAt!=null){readWheel('refresh');return;}
  sponsorHome();
}
function wheelAction(action){
  if(!wheelEnabled||busy||pending||!data)return;
  if(action==='wheel'&&mode==='G062'){readWheel('open');return;}
  if(!viewingWheel())return;
  if(action==='close'){leaveWheel();return;}
  if(action==='wheel-refresh'){readWheel('refresh');return;}
  if(!wheelState)return;
  const r=wheelState.selected;
  if(action==='wheel-skip'&&wheelMotion){wheelResult();return;}
  if(action==='wheel-result'&&r){wheelResult();return;}
  if(action==='wheel-detail'&&r){wheelDetail();return;}
  if(action==='wheel-return'&&r){wheelResult();return;}
  if(action==='wheel-done'){leaveWheel();return;}
  if(action==='wheel-spin'&&mode==='G056'&&!wheelMotion&&wheelState.remaining===1)readWheel('spin');
  if(action==='wheel-claim'&&mode==='G057'&&r?.claimedAt===null)readWheel('claim');
}
async function readWheel(action){
  if(!wheelEnabled||busy||pending||!data)return;
  const range=rangeOf(data.period),epoch=wheelEpoch;
  const old=wheelState,write=action==='spin'||action==='claim';
  let s,latest,problem,cmd,note='';
  stopWheel();stopLinks();lock(true);
  try{
    await identify();
    if(epoch!==wheelEpoch)return;
    if(write){
      const src=action==='claim'?old.selected:old;
      cmd={action,day:src.day,round:1,version:src.version,requestId:crypto.randomUUID()};
      try{
        s=wheelPayload(await getJSON(wheelApi,JSON.stringify(cmd)),cmd);
        if(action==='claim')wheelCheck(['spinRequestId','prizeId','kind','itemId','amount','spunAt','alternative'].every(k=>
          s.selected[k]===old.selected[k]));
      }catch(e){
        if(e.status!==409)throw e;
        note='서버에서 이용 기록을 다시 확인했어요. 변경된 조건을 확인하세요.';
      }
    }
    if(!s)s=wheelPayload(await getJSON(wheelApi));
    latest=checkPayload(await getJSON(endpoint(range)),range);
    verifyWheel(s,latest,range);
    await identify();
  }catch(e){problem=e.message||'OFFLINE';}
  finally{lock(false);}
  if(epoch!==wheelEpoch)return;
  if(problem==='AUTH'){fail('AUTH');return;}
  if(problem){
    popup('wheel-recovery','결과 확인 대기','<p class="warning" role="alert">추첨이나 지급을 다시 요청하지 않고 서버 기록을 확인할게요.</p>'+
      button('wheel-refresh','내역 다시 확인','primary'));return;
  }
  data=latest;warning='';lastNote='';wheelState=s;render();
  returnFocus=$('main [data-action="sponsor"]');
  if(action==='spin'&&!note&&s.selected?.spinRequestId===cmd.requestId)wheelAnimate();
  else if(s.selected&&(s.selected.claimedAt===null||action==='claim'))wheelResult();
  else wheelHome(false,note);
}
window.addEventListener('focus',()=>{
  if(wheelEnabled&&viewingWheel()&&!busy)readWheel('refresh');
});

const linksEnabled=wheelEnabled||local&&location.search==='?shop=1&sponsor=1&links=1';
const linkApi='/daily/links';
const linkTabs={all:'전체',short:'숏폼',video:'영상'};
const linkKey=r=>r.day+':'+r.slotId;
const linked=()=>['G052','G053','G054','links-offline'].includes(mode);
let linkState=null,linkClock=0,linkTimer=0,linkFilter='all',linkTop=0,linkFocus='',linkDetail=null;
let linkFromMenu=false,linkNotice=null,linkEpoch=0;
function stopLinks(){
  clearTimeout(linkTimer);linkTimer=0;
}
function resetLinks(){
  stopLinks();linkEpoch++;
  linkState=linkDetail=linkNotice=null;linkTop=0;linkFocus='';linkFilter='all';linkFromMenu=false;
}
function linkCheck(ok){if(!ok)throw Error('INVALID');}
function linkPayload(x,cmd){
  linkCheck(x&&time(x.serverTime)&&dateValid(x.day)&&num(x.revision)&&cols.every(k=>num(x[k]))&&
    x.paid+x.free===x.total&&Array.isArray(x.slots)&&x.slots.length<=10&&Array.isArray(x.history));
  const keys=new Set(),videos=new Set(),grants=new Set(),history=new Map();
  const valid=r=>{
    linkCheck(r&&dateValid(r.day)&&r.day<=x.day&&/^L(0[1-9]|10)$/.test(r.slotId)&&
      /^QA_LINK_(0[1-9]|1[0-2])$/.test(r.videoId)&&['short','video'].includes(r.category)&&
      text(r.title)&&r.title.length<=120&&r.channel==='로컬 검수실'&&r.amount===1);
    if(r.status==='available'){
      linkCheck([r.acceptedAt,r.grantDueAt,r.grantedAt,r.grantId].every(v=>v===null));return;
    }
    linkCheck(time(r.acceptedAt)&&r.acceptedAt<=x.serverTime&&time(r.grantDueAt)&&r.grantDueAt===r.acceptedAt+10000);
    if(r.status==='waiting')linkCheck(r.grantedAt===null&&r.grantId===null);
    else linkCheck(r.status==='granted'&&time(r.grantedAt)&&r.grantedAt>=r.grantDueAt&&r.grantedAt<=x.serverTime&&
      /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(r.grantId));
  };
  const same=(a,b)=>a&&b&&['day','slotId','videoId','category','channel','title','amount','status',
    'acceptedAt','grantDueAt','grantedAt','grantId'].every(k=>a[k]===b[k]);
  for(const r of x.history){
    valid(r);
    linkCheck(r.status!=='available'&&!history.has(linkKey(r)));
    history.set(linkKey(r),r);
    if(r.grantId){linkCheck(!grants.has(r.grantId));grants.add(r.grantId);}
  }
  for(const r of x.slots){
    valid(r);
    linkCheck(r.day===x.day&&!keys.has(r.slotId)&&!videos.has(r.videoId));
    keys.add(r.slotId);videos.add(r.videoId);
    const match=history.get(linkKey(r));
    linkCheck(r.status==='available'?!match:same(r,match));
  }
  linkCheck(x.received===x.slots.filter(r=>r.status==='granted').length&&
    x.pending===x.slots.filter(r=>r.status==='waiting').length&&
    x.received+x.pending===x.history.filter(r=>r.day===x.day).length);
  if(cmd){
    const r=x.selected;
    linkCheck(r&&same(r,history.get(linkKey(cmd)))&&r.videoId===cmd.videoId);
  }else linkCheck(x.selected===null);
  return x;
}
function verifyLinks(x,latest,range){
  linkCheck(latest.revision>=Math.max(x.revision,data.revision)&&!reconcile(latest.period));
  if(latest.revision===x.revision)linkCheck(cols.every(k=>x[k]===latest[k]));
  const entries=new Map(latest.entries.map(r=>[r.id,r]));
  for(const r of x.history){
    if(!r.grantId||utc(r.grantedAt)<range.from||utc(r.grantedAt)>range.to)continue;
    const e=entries.get(r.grantId);
    linkCheck(e&&e.source==='link'&&e.kind==='credit'&&e.free===r.amount&&e.paid===0&&
      e.at===r.grantedAt&&e.sourceId===linkKey(r));
  }
}
function linkCount(){
  const s=linkState;
  return '<div class="link-line" data-link-count>오늘 받은 '+s.received+'/'+s.slots.length+' · 대기 '+s.pending+
    '<small>'+s.day+'</small></div>';
}
function linkWait(ms){
  const n=Math.ceil((ms-linkState.serverTime-Math.max(0,performance.now()-linkClock))/1000);
  return n>0?n+'초 남음':'처리 중';
}
function linkBadge(r){
  if(r.status==='waiting')return '<span data-due="'+r.grantDueAt+'">'+linkWait(r.grantDueAt)+'</span>';
  return r.status==='granted'?'지급 완료':'상세 보기';
}
function linkThumb(r){
  return '<span class="link-thumb" aria-hidden="true"><svg viewBox="0 0 64 48"><rect x="8" y="6" width="48" height="36" rx="10"/>'+
    '<path d="M27 16v16l14-8z" fill="currentColor"/></svg><span>'+linkTabs[r.category]+'</span></span>';
}
function linkList(restore=true,note=''){
  const rows=linkState.slots.filter(r=>linkFilter==='all'||linkFilter===r.category);
  const cards=rows.map(r=>button('link-open',
    linkThumb(r)+'<b>'+esc(r.title)+'</b><small>'+esc(r.channel)+'</small>'+
    '<span class="link-line">'+linkBadge(r)+gem(1,true)+'</span>','link-card',r.slotId,
    'data-status="'+r.status+'" data-category="'+r.category+'"')).join('');
  popup('G052','오늘의 1VERSE',linkCount()+
    '<p class="link-hint">로컬 안내를 열면 10초 뒤 무료 다이아 1개가 지급돼요. 외부 영상은 연결되지 않아요.</p>'+
    (note?'<p class="warning" role="alert">'+esc(note)+'</p>':'')+
    '<nav aria-label="오늘의 안내 분류">'+Object.entries(linkTabs).map(([k,v])=>button('link-filter',v,'',k,pressed(linkFilter===k))).join('')+'</nav>'+
    controls(button('link-history','지급 내역'),button('link-refresh',icon('refresh')+' 다시 확인'))+
    (cards?'<div class="link-grid">'+cards+'</div>':'<p class="empty">이 분류에 준비된 안내가 없어요.</p>'));
  if(restore){
    sheet.scrollTop=linkTop;
    if(linkFocus)sheet.querySelector('[data-action="link-open"][data-value="'+linkFocus+'"]')?.focus({preventScroll:true});
  }
}
function linkInfo(r){
  popup('G053','보상 상태','<div class="link-detail stack" data-status="'+r.status+'">'+linkThumb(r)+
    '<h3>'+esc(r.title)+'</h3><small>'+esc(r.channel)+' · '+r.day+'</small>'+
    '<p>시험용 정적 안내예요. 창을 닫아도 접수한 건은 그대로 처리돼요.</p>'+
    '<div class="link-line link-meter">'+linkBadge(r)+gem(1,true)+'</div></div>'+
    controls(button('link-refresh','다시 확인'),button('link-back','확인','primary')));
}
function linkResult(grants){
  const today=linkState.history.filter(r=>r.day===linkState.day&&r.status==='granted');
  const rows=grants??today;
  const ledger=linkState.history.map(r=>'<li class="link-record"><span><b>'+esc(r.title)+'</b><small>'+
    r.day+' · '+r.slotId+'</small></span><span>'+(r.grantId?gem(r.amount,true):linkBadge(r))+'</span></li>').join('');
  popup('G054',grants?'자동 지급 결과':'지급 내역',
    '<section class="link-award stack"><b>'+(grants?'새로 받은 무료 다이아':'오늘 받은 무료 다이아')+'</b>'+
    '<strong data-link-award>'+gem(rows.reduce((n,r)=>n+r.amount,0),true)+'</strong>'+
    '<div class="link-line">현재 다이아 <b data-link-total>'+amount(data.total)+'</b></div>'+
    '<small>유료 '+amount(data.paid)+' · 무료 '+amount(data.free)+'</small></section>'+linkCount()+
    controls(button('link-back','계속 보기','primary'),button('close','닫기'))+
    (ledger?'<ul class="link-ledger">'+ledger+'</ul>':'<p class="empty">아직 접수한 안내가 없어요.</p>'));
}
function scheduleLinks(){
  stopLinks();
  if(!linkState||document.hidden||!linked()||mode==='links-offline')return;
  const due=linkState.history.filter(r=>r.status==='waiting').map(r=>r.grantDueAt);
  if(!due.length)return;
  function tick(){
    if(document.hidden||!linked()||!linkState)return;
    sheet.querySelectorAll('[data-due]').forEach(el=>{
      const s=linkWait(Number(el.dataset.due));if(s!==el.textContent)el.textContent=s;
    });
    if(due.some(ms=>linkWait(ms)==='처리 중')){
      linkTimer=setTimeout(()=>{if(!busy&&linked()&&!document.hidden)readLinks('poll');},1100);
    }else linkTimer=setTimeout(tick,250);
  }
  tick();
}
function rememberLinks(){
  if(mode==='G052'){
    linkTop=sheet.scrollTop;
    const v=document.activeElement?.dataset;
    if(v?.action==='link-open')linkFocus=v.value;
  }
}
function leaveLinks(){
  if(mode==='G053'){linkAction('link-back');return;}
  rememberLinks();stopLinks();
  if(linkFromMenu)sponsorHome();else close();
}
function linkAction(action,value){
  if(!linksEnabled||busy||pending||!data)return;
  if(action==='links'){
    linkFromMenu=mode==='G062';linkNotice=null;
    readLinks('list');return;
  }
  if(!linked())return;
  rememberLinks();
  if(action==='link-filter'&&mode==='G052'&&Object.hasOwn(linkTabs,value)){
    linkFilter=value;linkTop=0;linkFocus='';linkList(false);
    sheet.querySelector('[data-action="link-filter"][aria-pressed=true]').focus({preventScroll:true});return;
  }
  if(action==='link-open'&&mode==='G052'){
    const row=linkState.slots.find(r=>r.slotId===value);
    if(!row)return;
    linkFocus=value;linkDetail=row;readLinks('open');return;
  }
  if(action==='link-back'){linkNotice=null;readLinks('list');return;}
  if(action==='link-history'){linkNotice=null;readLinks('history');return;}
  if(action==='link-refresh')readLinks('refresh');
}
async function readLinks(intent){
  if(!linksEnabled||!data||busy||pending)return;
  rememberLinks();stopLinks();
  const epoch=linkEpoch,previous=linkState,oldMode=mode,oldTop=sheet.scrollTop;
  const oldFocus=document.activeElement?.dataset;
  const range=rangeOf(data.period);
  let latest,x,problem,when,note='';
  lock(true);
  try{
    await identify();
    if(epoch!==linkEpoch)return;
    if(intent==='open'&&linkDetail.status==='available'){
      const {day,slotId,videoId}=linkDetail;
      const cmd={action:'open',requestId:crypto.randomUUID(),day,slotId,videoId};
      try{
        x=linkPayload(await getJSON(linkApi,JSON.stringify(cmd)),cmd);
      }catch(e){
        if(e.status!==409)throw e;
        note='오늘의 목록이 바뀌었어요. 새 목록에서 다시 선택하세요.';
      }
    }
    if(!x)x=linkPayload(await getJSON(linkApi));
    when=performance.now();
    latest=checkPayload(await getJSON(endpoint(range)),range);
    verifyLinks(x,latest,range);
    await identify();
  }catch(e){problem=e.message||'OFFLINE';}
  finally{lock(false);}
  if(epoch!==linkEpoch)return;
  if(problem==='AUTH'){fail('AUTH');return;}
  if(problem){
    popup('links-offline','접수 내역 확인',
      '<p role="alert" class="warning">지급 상태를 확인하지 못했어요. 다시 등록하지 않고 서버 내역을 확인할게요.</p>'+
      button('link-refresh','내역 다시 확인','primary'));return;
  }
  if(previous&&previous.day!==x.day){linkTop=0;linkFocus='';linkFilter='all';}
  const known=new Set(previous?.history.map(r=>r.grantId).filter(Boolean));
  const fresh=previous?x.history.filter(r=>r.grantId&&!known.has(r.grantId)):[];
  linkState=x;linkClock=when;
  data=latest;lastNote='';warning='';render();
  returnFocus=$(linkFromMenu?'main [data-action=sponsor]':'main [data-action=links]');
  if(fresh.length){
    linkNotice=fresh;
    linkResult(fresh);
  }else if(intent==='history'||(['poll','refresh'].includes(intent)&&oldMode==='G054')){
    linkResult(linkNotice);
  }else if(!note&&(intent==='open'||(['poll','refresh'].includes(intent)&&oldMode==='G053'))){
    const r=x.history.find(r=>linkKey(r)===linkKey(linkDetail)&&r.videoId===linkDetail.videoId);
    if(r){linkDetail=r;linkInfo(r);}else linkList(true,'접수 상태를 다시 확인해 주세요.');
  }else linkList(true,note);
  if(['poll','refresh'].includes(intent)&&mode===oldMode){
    sheet.scrollTop=oldTop;
    if(oldFocus?.action)Array.from(sheet.querySelectorAll('[data-action]')).find(b=>
      b.dataset.action===oldFocus.action&&b.dataset.value===oldFocus.value)?.focus({preventScroll:true});
  }
  scheduleLinks();
}
// The user may leave the guide and wait in the wallet. Read only when idle,
// never replacing a checkout, filter, or a draft input. Keep the previous
// snapshot for the next visit so several new receipts can be grouped.
function planWalletCheck(force=false){
  if(!linksEnabled||!linkState||document.hidden||sheet.open||!account||!data)return;
  const due=linkState.history.filter(r=>r.status==='waiting').map(r=>r.grantDueAt);
  if(due.length===0)return;
  stopLinks();
  const delay=force?50:Math.max(1400,Math.min(...due)-linkState.serverTime-(performance.now()-linkClock)+250);
  linkTimer=setTimeout(checkIdleWallet,delay);
}
function idleWallet(){
  return !busy&&!pending&&!sheet.open&&!document.hidden&&data&&account&&linkState&&
    !document.activeElement?.matches('input,select,textarea')&&!$('#dates:not([hidden])')&&!$('#estimate')?.value;
}
async function checkIdleWallet(){
  if(!idleWallet()){planWalletCheck();return;}
  const seen=linkState,prior=data,id=account,epoch=linkEpoch,range=rangeOf(data.period);
  const same=()=>idleWallet()&&seen===linkState&&prior===data&&id===account&&linkEpoch===epoch;
  try{
    await identify();
    if(!same())return;
    const x=linkPayload(await getJSON(linkApi));
    const latest=checkPayload(await getJSON(endpoint(range)),range);
    await identify();
    if(!same())return;
    verifyLinks(x,latest,range);
    if(latest.revision>prior.revision){
      const a=document.activeElement?.dataset;
      data=latest;warning='';lastNote='';render();
      if(a?.action)focusAction(a.action,a.value);
      if(x.history.some(r=>r.grantId&&!seen.history.some(s=>s.grantId===r.grantId)))
        announce('오늘의 안내 지급 내역과 잔액을 반영했어요.');
    }
    if(x.history.some(r=>r.status==='waiting'))planWalletCheck();
  }catch(e){if(e.message==='AUTH'&&same())fail('AUTH');}
}
sheet.addEventListener('close',()=>planWalletCheck());
function resumeLinks(){
  if(linksEnabled&&linked()&&!document.hidden&&!busy)readLinks('refresh');
  else if(!sheet.open)planWalletCheck(true);
}
window.addEventListener('focus',resumeLinks);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)stopLinks();else resumeLinks();
});

const sponsorEnabled=linksEnabled||local&&location.search==='?shop=1&sponsor=1';
let awaitingCoupon=null;
const couponErrors={
  COUPON_INVALID:'코드 형식을 확인해 주세요.',
  COUPON_UNAVAILABLE:'사용할 수 없는 쿠폰이에요. 입력한 코드를 확인해 주세요.',
  COUPON_INELIGIBLE:'이 계정은 지급 대상이 아니에요.',
  COUPON_EXPIRED:'기간이 끝난 쿠폰이에요.',
  COUPON_NOT_STARTED:'아직 사용할 수 없는 쿠폰이에요.',
  COUPON_RATE_LIMITED:'입력 횟수를 초과했어요. 잠시 후 다시 확인해 주세요.',
  COUPON_ID_REUSED:'요청 번호가 달라요. 지급 내역을 먼저 확인해 주세요.',
  COUPON_RELOAD:'진행 상태가 달라졌어요. 지급 내역을 확인해 주세요.'
};
function couponState(x,submitted=false) {
  const requireValid=ok=>{if(!ok)throw Error('INVALID');};
  const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
  const validAt=v=>time(v)&&v<=8640000000000000;
  requireValid(x&&validAt(x.serverTime)&&num(x.revision)&&cols.every(k=>num(x[k]))&&
    x.total===x.paid+x.free&&Array.isArray(x.receipts)&&num(x.remainingAttempts)&&x.remainingAttempts<=5&&
    (x.remainingAttempts?x.retryAt===null:validAt(x.retryAt)&&x.retryAt>x.serverTime));
  const ids=new Set(),requests=new Set(),sources=new Set();
  for(const r of x.receipts){
    requireValid(r&&r.source==='sponsor'&&['shared','individual'].includes(r.kind)&&
      /^QA_[A-Z0-9_]{1,50}$/.test(r.sourceId)&&uuid(r.requestId)&&uuid(r.grantId)&&
      r.requestId!==r.grantId&&num(r.amount)&&r.amount>0&&r.paid===0&&r.free===r.amount&&validAt(r.at)&&
      !ids.has(r.grantId)&&!requests.has(r.requestId)&&!sources.has(r.sourceId));
    ids.add(r.grantId);requests.add(r.requestId);sources.add(r.sourceId);
  }
  if(submitted) requireValid(x.receipt&&x.receipts.some(r=>sameCoupon(r,x.receipt)));
  else requireValid(x.receipt===null);
  return x;
}
function sameCoupon(a,b){
  return ['grantId','requestId','source','sourceId','kind','at','free','paid','amount'].every(k=>a[k]===b[k]);
}
function sponsorHome(){
  popup('G062','무료 충전',`<p>후원 쿠폰이 있다면 이 계정에 무료 다이아를 받을 수 있어요.</p>
    ${wheelEnabled?button('wheel','오늘의 룰렛 · '+(wheelState?.selected?.claimedAt===null?'미수령 결과':wheelState?.remaining===0?'참여 내역':'무료 1회 확인'),'wheel-launch'):''}
    ${linksEnabled?button('links','오늘의 1VERSE 안내','secondary'):''}
    ${button('coupon',icon('ticket')+' 후원 쿠폰 등록','primary')}
    ${button('coupon-history','내 지급 내역','secondary')}
    <small>검수 전용 · 실제 판매나 결제는 없어요.</small>`);
}
function couponForm(state,note=''){
  const limited=state.remainingAttempts===0;
  if(limited)note=couponErrors.COUPON_RATE_LIMITED;
  const info=limited?'입력 대기 중 · 약 '+Math.ceil((state.retryAt-state.serverTime)/1000)+'초 뒤 다시 확인하세요.':
    '최근 1분간 남은 시도 '+state.remainingAttempts+'회';
  popup('G055','후원 쿠폰 등록',`
    ${note?`<p class="warning" role="alert">${esc(note)}</p>`:''}
    <label for="coupon-code">쿠폰 코드</label>
    <input id="coupon-code" type="password" maxlength="128" autocomplete="off" autocapitalize="characters"
      spellcheck="false" aria-describedby="coupon-help" placeholder="코드를 입력하세요" ${limited?'disabled':''}>
    <small id="coupon-help">영문·숫자·하이픈 4~64자 · 대소문자 무관</small>
    <p class="pane">${info}</p>
    ${limited?button('coupon','다시 확인','primary'):button('redeem','이 계정에 등록','primary')}
    ${button('coupon-history','내 지급 내역','secondary')}`);
  if(!limited)$('#coupon-code').focus();
}
function couponReceipts(state,one,old=false,note=''){
  const entries=one?[one]:state.receipts;
  const rows=entries.map(r=>`<article class="pane coupon-receipt" data-grant="${esc(r.grantId)}">
    <div class="line"><b class="grow">${r.kind==='individual'?'개별 쿠폰':'공용 쿠폰'}</b><b>무료 ${gem(r.free,true)}</b></div>
    ${meta([['받은 시각',stamp(r.at)],['지급 번호',esc(r.grantId)]])}</article>`).join('');
  popup('G063',one?(old?'이미 받은 쿠폰이에요':'지급을 확인했어요'):'내 지급 내역',`
    ${note?`<p class="warning" role="alert">${esc(note)}</p>`:''}
    ${old?'<p>이전 지급 내역이에요. 중복 지급되지 않아요.</p>':''}
    ${rows||'<p class="pane">이 계정의 후원 쿠폰 지급 내역이 없어요.</p>'}
    <small>현재 지갑 · 유료 ${amount(data.paid)} · 무료 ${amount(data.free)}</small>
    ${one?button('coupon-history','내 지급 내역','secondary'):button('coupon','다른 쿠폰 등록','secondary')}
    ${button('close','지갑으로','primary')}`);
}
async function coupons(action){
  if(!sponsorEnabled||pending||busy||!data)return;
  if(action==='sponsor'&&!awaitingCoupon){sponsorHome();return;}
  const input=$('#coupon-code');
  let code='',attempt,confirmed=null,note='',history,latest,problem;
  if(action==='redeem'){
    if(!input||input.disabled||mode!=='G055'||awaitingCoupon)return;
    code=input.value.trim();
    input.value='';
    if(!/^[a-zA-Z0-9-]{4,64}$/.test(code)){
      let warning=sheet.querySelector('[role=alert]');
      if(!warning){warning=document.createElement('p');warning.setAttribute('role','alert');
        warning.className='warning';input.before(warning);}
      warning.textContent='영문, 숫자, 하이픈으로 4~64자를 입력하세요.';
      input.focus();return;
    }
    code=code.toUpperCase();
  }
  if(input)input.value='';
  lock(true);
  try {
    await identify();
    if(code){
      attempt=crypto.randomUUID();
      awaitingCoupon={requestId:attempt};
      try{
        const response=couponState(await getJSON(couponApi,JSON.stringify({action:'redeem',code,requestId:attempt})),true);
        awaitingCoupon.receipt=response.receipt;
      } catch(e){
        if(e.message==='AUTH')throw e;
        if(e.couponError){
          note=couponErrors[e.couponError];awaitingCoupon=null;
        }
      } finally {code='';}
    }
    // Read the account first on recovery. Never re-submit a code after a lost reply.
    history=couponState(await getJSON(couponApi));
    const range=rangeOf(data.period);
    latest=checkPayload(await getJSON(endpoint(range)),range);
    await identify();
    if(latest.revision<Math.max(data.revision,history.revision)||reconcile(latest.period)||
      (latest.revision===history.revision&&cols.some(k=>history[k]!==latest[k])))throw Error('INVALID');
    if(awaitingCoupon){
      const expected=awaitingCoupon.receipt;
      confirmed=history.receipts.find(r=>expected?sameCoupon(r,expected):r.requestId===awaitingCoupon.requestId);
      if(expected&&!confirmed)throw Error('INVALID');
      if(confirmed&&utc(confirmed.at)>=range.from&&utc(confirmed.at)<=range.to&&
        !latest.entries.some(r=>r.id===confirmed.grantId&&r.kind==='credit'&&r.source==='sponsor'&&
          r.free===confirmed.free&&r.paid===0&&r.at===confirmed.at))throw Error('INVALID');
    }
  } catch(e){problem=e.message||'OFFLINE';}
  finally {code='';lock(false);}
  if(problem==='AUTH'){fail('AUTH');return;}
  if(problem){
    popup('G063','내역 확인 대기',`<p class="warning" role="alert">지급 여부를 확인하지 못했어요. 다시 입력하기 전에 같은 계정의 내역을 확인하세요.</p>
      ${button('coupon-recover','내역 다시 확인','primary')}`);
    return;
  }
  const previous=awaitingCoupon;awaitingCoupon=null;
  data=latest;lastNote='';warning='';render();returnFocus=$('[data-action=sponsor]');
  if(confirmed)couponReceipts(history,confirmed,confirmed.requestId!==previous.requestId);
  else if(previous)couponReceipts(history,null,false,'이 요청과 일치하는 지급을 찾지 못했어요. 이전 내역을 확인한 후 다시 입력하세요.');
  else if(action==='coupon'||action==='redeem')couponForm(history,note);
  else couponReceipts(history);
}

const shopEnabled=sponsorEnabled||local&&location.search==='?shop=1';
const shopApi='/daily/shop';
const attendanceEntry=shopEnabled&&location.search==='?shop=1'&&location.hash==='#attendance';
let shopPending=null,shopItem=null,shopRecord=null,shopOrigin='catalog';
function resetShop(){shopPending=shopItem=shopRecord=null;shopOrigin='catalog';}
function expectShop(ok){if(!ok)throw Error('SHOP_INVALID');}
function validateQuote(q){
  expectShop(q&&q.accountId===account&&q.currency==='KRW'&&q.market==='KR'&&text(q.productId)&&
    num(q.quantity)&&q.quantity>0&&num(q.unitMinor)&&q.unitMinor>0&&num(q.totalMinor)&&num(q.paid)&&q.paid>0&&num(q.bonus)&&
    (q.stock===null||num(q.stock)&&num(q.stockNeeded)&&q.stock>=q.stockNeeded)&&
    q.totalMinor===q.unitMinor*q.quantity+(q.gift?.feeMinor??0)&&
    (!q.gift||q.gift.regionAllowed===true&&num(q.stock)&&num(q.gift.feeMinor)&&num(q.gift.quantity)&&q.gift.quantity>0&&num(q.stockNeeded)&&q.stockNeeded===q.gift.quantity*q.quantity));
}
function validateShopProduct(x){
  const p=x?.product;
  expectShop(p&&text(p.id)&&text(x.title)&&p.currency==='KRW'&&p.market==='KR'&&num(p.paid)&&num(p.bonus)&&num(p.amountMinor));
  if(x.status==='READY'){
    validateQuote(x.quote);expectShop(x.quote.productId===p.id);
  } else expectShop(['SOLD_OUT','REGION_BLOCKED','UNAVAILABLE'].includes(x.status)&&!x.quote);
}
function validateShopOrder(x,id){
  const {order:o,evidence:e}=x;
  expectShop(o&&text(o.id)&&(!id||o.id===id)&&text(x.title)&&x.sample===false&&time(o.expiresAt)&&
    o.status.toUpperCase()===x.status&&(x.shipment==='NONE'||x.shipment==='UNCONFIRMED')&&
    ['EXPIRED','CANCELED','WAITING'].includes(x.status)&&e?.accountId===account&&
    e.approval===null&&e.shipmentRequested===false&&Array.isArray(e.grants)&&e.grants.length===0);
  validateQuote(o.quote);
}
async function shopRequest(query,body) {
  if(!shopEnabled||!account)throw Error('AUTH');
  await identify();
  const epoch=generation;
  const result=await getJSON(shopApi+query,body);
  await identify();
  if(epoch!==generation)throw Error('OFFLINE');
  return result;
}
const store={
  async read({view,id,quantity}){
    const list=view==='catalog'||view==='orders';
    const cmd=view==='product'?{action:'quote',id,quantity}:{action:'check',orderId:id};
    const x=await shopRequest(list?'?view='+view:'',list?undefined:JSON.stringify(cmd));
    if(list){
      expectShop(Array.isArray(x));
      for(const row of x)view==='catalog'?validateShopProduct(row):validateShopOrder(row);
    } else if(view==='product'){
      validateShopProduct(x);
      expectShop(x.product.id===id&&(!x.quote||x.quote.quantity===quantity));
    } else validateShopOrder(x,id);
    return x;
  },
  async command(cmd) {
    if(!shopPending)shopPending=Object.freeze({action:cmd.action,body:JSON.stringify(cmd)});
    const prior=shopPending;
    let result;
    try{
      result=await shopRequest('',prior.body);
      const request=JSON.parse(prior.body);
      if(prior.action==='cancel'){
        expectShop(['CANCELED','EXPIRED'].includes(result.status)&&request.orderId===result.id);
      } else if(['RECONFIRM','STOCK_CHANGED'].includes(result.status)){
        validateQuote(result.quote);
        expectShop(result.quote.productId===request.quote.productId&&result.quote.quantity===request.quote.quantity);
      } else if(['WAITING','EXISTING'].includes(result.status))expectShop(text(result.id));
      else expectShop(['SOLD_OUT','REGION_BLOCKED','UNAVAILABLE'].includes(result.status)&&!result.quote&&!result.id);
    }catch(e){
      if(e.status)shopPending=null;
      throw e;
    }
    shopPending=null;
    return result;
  }
};
const shopStatus={
  EXPIRED:['기한 만료','대기 시간이 끝났어요. 새 요청 전 최신 조건과 재고를 확인하세요.'],
  WAITING:['모의 대기','대기 중인 검수 건이에요. 같은 건 재조회로 최신 상태를 확인하세요.'],
  CANCELED:['모의 취소','대기 요청을 취소했어요. 지갑 잔액은 그대로예요.'],
};
const krw=n=>format.format(n)+'원';
const pack=(p)=>'유료 '+amount(p.paid)+' · 보너스 '+amount(p.bonus);
const disclaimer='<p class="shop-notice">모의 검수 전용 · 실제 결제·지급·배송 없음</p>';
function shopPanel(view,screen,heading,body) {
  popup('shop-'+view,'모의 '+heading,disclaimer+body);
  sheet.dataset.screen=screen;
}
function shopList(tab,rows) {
  const catalog=tab==='catalog';
  const nav=`<nav aria-label="모의 상점 메뉴">${button('catalog','상품 예시','','',pressed(catalog))}
    ${button('orders','구매 내역','','',pressed(!catalog))}</nav>`;
  const items=rows.map(x=>{
    if(!catalog) {
      const status=shopStatus[x.status][0];
      return button('order',`<span class="grow"><b class="label">${esc(x.title)}</b>
        <small>검수 세션 · ${esc(x.order.id)}</small></span>
        <b class="shop-status">${status}</b>${icon('next')}`,'row',x.order.id);
    }
    const {product:p,status,openId}=x,live=status==='READY';
    const badge=openId?'대기 건 보기':status==='SOLD_OUT'?'품절':live?krw(p.amountMinor):'검수 불가';
    return button('product',`<span class="mark ${p.gift?'adjustment':'credit'}">${icon(p.gift?'ticket':'gem')}</span>
      <span class="grow"><b class="label">${esc(x.title)}</b><small>${pack(p)}</small>
      <small>${esc(p.priceVersion)} · ${p.gift?'사은품 재고 '+amount(p.stock):'일반 팩'}</small></span>
      <b class="shop-status">${badge}</b>${icon('next')}`,'row',p.id,!live&&!openId?'disabled':'');
  }).join('');
  const back=attendanceEntry&&!selected;
  shopPanel(tab,'G045','상점',(back?button('attendance-return','출석부로 돌아가기','secondary'):'')+
    nav+'<div class="stack shop-rows">'+(items||'<p class="empty">아직 검수 내역이 없어요.</p>')+'</div>'+
    '<small>예시 금액은 KRW 기준이에요. 임시 서버를 닫으면 이번 검수 내역이 사라져요.</small>'+
    (back?'':button('return',selected?'가격 다시 확인':'지갑으로 돌아가기','secondary')));
}
function shopTerms(q) {
  const rows=[['단가 × 수량',krw(q.unitMinor)+' × '+q.quantity],['구성',pack(q)]];
  if(q.gift)rows.push(['사은품 예시',amount(q.stockNeeded)+' / 견적 당시 '+amount(q.stock)],
    ['조건','KR 한정 · '+esc(q.gift.conditionsVersion)+' · 배송비 예시 '+krw(q.gift.feeMinor)]);
  rows.push(['예시 합계','<strong class="shop-total">'+krw(q.totalMinor)+'</strong>'],
    ['적용 조건','KRW · '+esc(q.priceVersion)+' · '+esc(q.policyVersion)]);
  return meta(rows);
}
function shopDetail(x,confirming=false,note='') {
  shopItem=x;
  const q=x.quote;
  if(!q) {
    const msg=x.status==='SOLD_OUT'?'재확인 중 품절됐어요. 모의 대기는 생성되지 않았어요.':'현재 이 상품의 조건을 확인할 수 없어요.';
    shopPanel('unavailable','G050', '상품 확인','<p class="warning" role="alert">'+msg+'</p>'+button('catalog','목록으로'));
    return;
  }
  const quantity=`<div class="shop-qty">
    ${button('less','−','','','aria-label="수량 줄이기" '+(q.quantity===1?'disabled':''))}
    <output aria-live="polite">수량 ${q.quantity}</output>
    ${button('more','+','','','aria-label="수량 늘리기" '+(q.stock!==null&&q.stockNeeded+(q.gift?.quantity??1)>q.stock?'disabled':''))}
    </div>`;
  const terms='<h3>'+esc(x.title)+'</h3>'+shopTerms(q);
  shopPanel(confirming?'confirm':'product',confirming?'G047':'G046',confirming?'조건 확인':'상품 상세',
    (note?'<p class="warning" role="alert">'+esc(note)+'</p>':'')+terms+
    (confirming?'<p>임시 서버에 대기 예시 한 건을 만들어요. 승인이나 지급은 진행하지 않아요.</p>':quantity)+
    controls(button('close',confirming?'돌아가기':'목록으로'),confirming?
      button('reserve','모의 대기 요청','primary'):button('review','조건 확인','primary')));
}
function shopOrder(record,canceling=false) {
  shopRecord=record;
  const {order,status,shipment,evidence}=record;
  const [heading,note]=shopStatus[status];
  const cancelable=status==='WAITING'&&order.status==='Waiting';
  if(canceling&&cancelable){
    shopPanel('cancel','G051','대기 취소',`<h3>${esc(record.title)}</h3><code>${esc(order.id)}</code>
      <p>검수 세션의 대기 기록을 취소할까요?${order.quote.gift?' 예시 재고도 돌려놓아요.':''}</p>`+
      controls(button('close','대기 유지'),button('cancel-wait','모의 취소 확인','primary')));
    return;
  }
  const statusRows=[['대조 번호',esc(order.id)],['승인 기록','없음'],
    ['지급 기록',evidence.grants.length+'건']];
  if(cancelable)statusRows.push(['대기 종료',stamp(order.expiresAt)]);
  if(shipment!=='NONE')statusRows.push(['배송 요청 기록','없음']);
  const view=`<div class="stack shop-summary" data-status="${esc(status)}">
      <small>검수 세션 · ${esc(record.title)}</small>
      <h3>${heading}</h3><p>${note}</p></div>`;
  const info='<details><summary>모의 조건 보기</summary>'+shopTerms(order.quote)+'</details>';
  shopPanel('order','G051','내역 상세',view+meta(statusRows)+info+
    controls(button('orders','구매 내역'),button('check-order','같은 건 재조회','secondary'))+
    (cancelable?button('ask-cancel','모의 대기 취소'):''));
}
function showUncertain(){
  shopPanel('pending','G058','확인 대기',
    '<p class="warning" role="alert">응답이 끊겨 처리 상태를 알 수 없어요. 같은 요청으로만 확인할 수 있어요.</p>'+
    '<p>닫아도 이 탭에서 다시 확인할 수 있어요. 페이지를 새로 열면 먼저 구매 내역을 확인하세요.</p>'+
    button('retry-shop','같은 요청으로 확인','secondary'));
}
async function shop(action='catalog',value='') {
  if(busy||!data||!shopEnabled||pending)return;
  if(shopPending&&action!=='retry-shop'){
    if(action==='close'){
      const id=selected?.id;
      await load(rangeOf(data.period),id);
      if(data&&!id)focusAction('shop');
      return;
    }
    showUncertain();
    return;
  }
  if(shopPending)action=shopPending.action==='reserve'?'reserve':'cancel-wait';
  const state=mode.slice(5);
  if(action==='attendance-return'&&attendanceEntry&&['catalog','orders'].includes(state)){
    // Opened in a separate tab; the attendance page refreshes on focus.
    window.close();
    announce('열려 있던 출석부 탭으로 돌아가 주세요.');
    return;
  }
  if(action==='close') {
    if(state==='confirm'){shopDetail(shopItem);return;}
    if(state==='cancel'){shopOrder(shopRecord);return;}
    action=['catalog','orders'].includes(state)?'return':state==='order'?shopOrigin:'catalog';
  }
  if(action==='return'){
    const id=selected?.id;
    shopItem=shopRecord=null;
    await load(rangeOf(data.period),id);
    if(data&&!id)focusAction('shop');
    return;
  }
  if(action==='review'&&state==='product'){shopDetail(shopItem,true);return;}
  if(action==='ask-cancel'&&state==='order'){shopOrder(shopRecord,true);return;}
  let paint;
  const open=async id=>{
    const record=await store.read({view:'order',id});
    return ()=>shopOrder(record);
  };
  lock(true);
  try {
    if(action==='catalog'||action==='orders'){
      const rows=await store.read({view:action});
      shopOrigin=action;
      paint=()=>shopList(action,rows);
    } else if(['product','less','more'].includes(action)){
      const id=action==='product'?value:shopItem.product.id;
      const quantity=action==='product'?1:shopItem.quote.quantity+(action==='more'?1:-1);
      const item=await store.read({view:'product',id,quantity});
      paint=item.openId?await open(item.openId):()=>shopDetail(item);
    } else if(action==='order'||action==='check-order'){
      paint=await open(action==='order'?value:shopRecord.order.id);
    } else if(action==='reserve'&&(state==='confirm'||shopPending)) {
      const previous=shopItem.quote;
      const result=await store.command(shopPending?null:{action,requestId:crypto.randomUUID(),quote:previous});
      if(result.id)paint=await open(result.id);
      else {
        const note=result.status==='RECONFIRM'?'조건이 바뀌었어요. '+krw(previous.totalMinor)+' → '+krw(result.quote.totalMinor)+'을 다시 확인하세요.':
          result.status==='STOCK_CHANGED'?'재고가 달라졌어요. 조건을 다시 확인하세요.':'';
        paint=()=>shopDetail({...shopItem,...result},false,note);
      }
    } else if(action==='cancel-wait'&&(state==='cancel'||shopPending)) {
      const result=await store.command(shopPending?null:{action:'cancel',orderId:shopRecord.order.id,requestId:crypto.randomUUID()});
      paint=await open(result.id);
    }
  } catch(e) {
    if(e.message==='AUTH')paint=()=>fail('AUTH');
    else if(shopPending)paint=showUncertain;
    else paint=()=>shopPanel('unavailable','G058','조회 대기',
      '<p class="warning" role="alert">최신 조건과 모의 기록을 다시 확인해 주세요.</p>'+controls(button('return','지갑으로'),button('orders','구매 내역')));
  } finally {lock(false);}
  paint?.();
}
sheet.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!mode.startsWith('shop-'))return;
  e.preventDefault();
  if(!busy&&!e.repeat)shop('close');
});
function walletGuide() {
  popup('shop','다이아 상점 · 검수용',
    '<p class="warning">실제 상품과 결제는 연결하지 않았어요.</p>'+
    '<p>돌아갈 때 사용 대상의 가격과 잔액을 새로 확인해요. 사용하려면 다시 동의해야 해요.</p>'+
    controls(button('close','취소'),button('return','가격 다시 확인','primary')));
}
function amountsTable(x,title,keys) {
  return `<table><caption>${esc(title)}</caption><thead><tr><th scope="col">구분</th><th scope="col">유료</th>
    <th scope="col">무료</th><th scope="col">합계</th></tr></thead><tbody>
    ${keys.map(k=>`<tr data-measure="${k}" class="${k==='closing'?'total':''}"><th scope="row">${measures[k]}</th>
      ${cols.map(y=>`<td>${amount(x[k][y],k==='adjusted')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function report() {
  const p=data.period;
  const groups=p.bySource.map(x=>`<details><summary>${esc(x.label)}</summary><div class="stack">
     ${amountsTable(x,'원천별 확정 수량',flows)}
     ${button('same-source','거래 내역 보기','secondary',x.source)}</div></details>`).join('');
  return `<section class="pane stack">${amountsTable(p,'기간 대조 · 다이아',Object.keys(measures))}
    <p>기초 + 지급 − 사용 − 환불 + 조정 = 기말</p>
    ${warning?'':'<p class="ok" data-balanced="true">유료·무료 잔액과 원천별 합계가 맞아요.</p>'}
    <p>사용과 환불은 차감량이에요. 조정분은 부호대로 반영해요. 기간 마지막 잔액과 현재 보유량은 다를 수 있어요.</p></section>
    <section class="stack"><h2>지급처·사용처별 대조</h2><div>${groups||'<p>기간 내 확정 거래가 없어요.</p>'}</div></section>
    <section class="pane stack"><h2>무료 공급 가정 비교</h2>
    <p>이 기간에 확정된 무료 지급은 <strong>${amount(p.credited.free)}</strong>, 실제 무료 사용은 <strong>${amount(p.spent.free)}</strong>예요.</p>
    <label>같은 기간 예상 무료 지급량<input type="number" inputmode="numeric" min="0" step="1" id="estimate" aria-describedby="example" placeholder="수량 입력"></label>
    <output for="estimate" id="comparison" aria-live="polite">가정을 입력하면 실제 지급량과 비교해요.</output>
    <p id="example">검수 예시로 일과 시작 다섯 번은 25개, 하루 완성은 별도 5개예요. 룰렛 기대값과 아직 받지 않은 스티커는 실제 지급에 더하지 않아요.</p>
    </section>`;
}
function render() {
  app.dataset.screen=tab==='report'?'G01-03':tab==='spend'?'G01-02':'G01-01';
  app.dataset.revision=String(data.revision);
  main.innerHTML=balance()+
    (linksEnabled?'<div class="link-menu">'+button('sponsor',icon('ticket')+' 무료 충전','secondary sponsor-link')+
      button('links',icon('gem')+' 오늘의 안내','link-launch')+'</div>':
      sponsorEnabled?button('sponsor',icon('ticket')+' 무료 충전 · 후원 쿠폰','secondary sponsor-link'):'')+
    (deliveryEnabled?button('delivery',deliveryArt()+' 사은품 주문 · 배송 검수','delivery-launch'):'')+
    carousel()+
    (warning?`<p role="alert" class="warning" data-balanced="false">${warning} 다시 읽은 뒤 사용하세요.</p>`:'')+
    (lastNote?`<p role="status" class="ok">${lastNote}</p>`:'')+
    (tab==='spend'?spending():period()+(tab==='entries'?filters()+`<section id="ledger" class="stack">${entries()}</section>`:report()));
}
function applyDates() {
  const r={from:$('#from').value,to:$('#to').value};
  if(!validRange(r)) {
    $('#date-error').textContent='시작일과 종료일을 확인하세요. 하루부터 31일까지 선택할 수 있어요.';
    $('#from').focus();return;
  }
  load(r);
}
function onAction(el) {
  if(busy||!local||el.disabled||sheet.open&&!sheet.contains(el))return;
  announce('');
  const {action,value}=el.dataset;
  if(action==='retry'||action==='refresh'){load(data?rangeOf(data.period):null);return;}
  if(!data)return;
  if(deliveryEnabled&&(action==='delivery'||viewingDelivery())){deliveryAction(action,value);return;}
  if(wheelEnabled&&(action==='wheel'||viewingWheel())){wheelAction(action);return;}
  if(linksEnabled&&action==='close'&&linked()){leaveLinks();return;}
  if(linksEnabled&&(action==='links'||action.startsWith('link-'))){linkAction(action,value);return;}
  if(mode.startsWith('shop-')){shop(action,value);return;}
  if(['sponsor','coupon','coupon-history','coupon-recover','redeem'].includes(action)){coupons(action);return;}
  switch(action) {
    case 'tab':tab=value;lastNote='';render();focusAction('tab',tab);break;
    case 'custom': {
      const box=$('#dates');box.hidden=!box.hidden;el.setAttribute('aria-expanded',String(!box.hidden));
      if(!box.hidden)$('#from').focus();
      break;
    }
    case 'preset':load({from:utc(data.serverTime-(Number(value)-1)*DAY),to:utc(data.serverTime)});break;
    case 'apply-period':applyDates();break;
    case 'entry':entryDetail(Number(value));break;
    case 'same-source':
      close();source=value;kind='';tab='entries';lastNote='';render();$('#source').focus();break;
    case 'offer':
      selected=data.offers.find(o=>o.id===value);load(rangeOf(data.period),value);break;
    case 'close':close();selected=null;break;
    case 'shop':if(shopEnabled)shop();else walletGuide();break;
    case 'return':if(selected)load(rangeOf(data.period),selected.id);break;
    case 'confirm':if(mode==='confirm'&&selected&&!pending)load(rangeOf(data.period),selected.id,true);break;
  }
}
document.addEventListener('click',e=>{const button=e.target.closest('[data-action]');if(button)onAction(button);});
sheet.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.isComposing&&event.target.id==='coupon-code'){
    event.preventDefault();coupons('redeem');
  }
});
window.addEventListener('pagehide',()=>{
  if(deliveryEnabled){resetDelivery();if(viewingDelivery())close();}
  if(wheelEnabled){resetWheel();if(viewingWheel())close();}
  if(linksEnabled){linkEpoch++;stopLinks();if(linked())close();}
  if(['G055','G062','G063'].includes(mode))close();
});
sheet.addEventListener('cancel',e=>{e.preventDefault();if(busy)return;if(deliveryEnabled&&viewingDelivery())deliveryAction('close');else if(wheelEnabled&&viewingWheel())leaveWheel();else if(linksEnabled&&linked())leaveLinks();else if(mode.startsWith('shop-'))shop('close');else{close();selected=null;}});
main.addEventListener('change',e=>{
  if(!data||busy||!['source','kind'].includes(e.target.id))return;
  source=$('#source').value;kind=$('#kind').value;$('#ledger').innerHTML=entries();
});
main.addEventListener('input',e=>{
  if(!data||e.target.id!=='estimate')return;
  const v=e.target.valueAsNumber;
  const diff=data.period.credited.free-v;
  $('#comparison').textContent=!num(v)?'0 이상의 정수로 입력하세요.':diff===0?'가정과 실제 지급량이 같아요.':
    '실제 지급량이 가정보다 '+amount(Math.abs(diff))+(diff>0?' 많아요.':' 적어요.');
});
function changed(){generation++;}
for(const event of ['blur','pagehide'])window.addEventListener(event,changed);
document.addEventListener('visibilitychange',changed);
window.addEventListener('pageshow',e=>{if(e.persisted)changed();});
if(local)load().then(()=>{
  // Attendance opens only the catalog, without a selected product or pending payment.
  if(attendanceEntry&&data)return shop();
});
else {
  app.setAttribute('aria-busy','false');$('header button').disabled=true;
  main.textContent='이 지갑은 로컬 호스트의 검수 계정에서만 열 수 있어요.';
}
})();
