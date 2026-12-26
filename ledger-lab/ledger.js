'use strict';
(()=>{
const el=id=>document.getElementById(id);
const section=el('detail'),dialog=el('confirm'),search=el('search'),select=el('account');
const token=document.querySelector('meta[name=qa-session]').content;
const labels={pending:'검토 대기',reviewed:'승인 대기',done:'처리 완료',hold:'보류',rejected:'반려'};
const statusName=row=>row.solo&&row.status==='pending'?'회수 승인 대기':labels[row.status];
const activity={submit:'신청',review:'검토 완료',approve:'승인 · 반영',reject:'반려',stale:'잔액 변경 보류',hold:'잔액 부족 보류'};
const kindLabel=k=>k==='grant'?'지급':'회수';
const currency=b=>b==='paid'?'유료':'무료';
const format=n=>Number(n).toLocaleString('ko-KR')+' D';
const signed=n=>(n>0?'+':'')+format(n);
const time=ms=>new Date(ms).toLocaleString('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const listLabel={transactions:'거래',cases:'신청',audit:'감사'};
const actor={submit:'신청자 · QA-01',review:'검토자 · QA-02',approve:'승인자 · QA-03',solo:'회수 담당 · QA-04'};
const guide={solo:'회수 담당자가 원거래를 선택하고 신청한 뒤, 대상과 수량을 다시 확인해 직접 승인합니다.',submit:'조정할 원거래를 고르고 수량과 근거를 확인하세요.',review:'검토 대기 건의 대상과 수량을 확인하세요. 보류 건은 반려할 수 있습니다.',approve:'검토를 마친 건만 승인할 수 있습니다. 승인 즉시 가상 잔액이 바뀝니다.'};
const errors={ROLE:'현재 역할에서 허용되지 않는 작업입니다.',TARGET:'대상 계정 또는 신청이 다릅니다.',SOURCE:'원거래 근거가 일치하지 않습니다.',
    AMOUNT:'조정 수량을 다시 확인하세요.',STALE:'원장 상태가 변경됐습니다. 최신 내역을 확인해 주세요.',
    EXPIRED:'미리보기 시간이 지났습니다. 다시 확인해 주세요.',CHANGED:'미리보기 이후 입력이 변경됐습니다.',
    SOURCE_LOCKED:'이 원거래에는 이미 신청 또는 승인 내역이 있습니다.',STEP:'이 단계에서는 처리할 수 없습니다.',
    CLOSED:'이미 처리된 신청입니다. 결과를 조회해 주세요.',ID_REUSED:'이미 다른 내용으로 처리한 요청입니다.',
    LIMIT:'검수 한도에 도달했습니다. 새 검수를 시작하려면 서버를 다시 여세요.',
    INVALID:'지정된 항목과 수량만 사용할 수 있습니다.',SESSION:'검수 서버가 바뀌었습니다. 새 실행 주소를 열어 주세요.'};
let data=null,role='submit',account='A',tab='transactions',selected='',quantity=0,busy=false,pending=null,prompt=null;
const current=()=>data.accounts.find(a=>a.id===account);
const idOf=(row)=>tab==='audit'?row.requestId+'-'+row.caseId:row.id;
const rows=()=>current()[tab].filter(row=>{
    const q=search.value.trim().toLowerCase();
    if(!q)return true;
    const text=[row.id,row.caseId,row.sourceId,row.name,row.reason,row.actor,row.requestId,row.approvalId,
        row.reviewId,row.reviewedBy,row.submittedBy,row.approvedBy,row.rejectedBy,row.rule?.evidence,row.evidence,row.rule?.reason,activity[row.event],statusName(row),currency(row.bucket)];
    return text.filter(Boolean).join(' ').toLowerCase().includes(q);
});
function message(s){el('notice').textContent=s;el('error').hidden=true;}
function alertText(s){el('error').textContent=s;el('error').hidden=false;}
function setBusy(on){
    busy=on;
    el('app').setAttribute('aria-busy',String(on));
    for(const b of document.querySelectorAll('.roles button,.tabs button,#account,#search,#amount,#list button,#detail button,#refresh,#error button')){
        b.disabled=on||!!pending||(!data&&b.id!=='refresh');
    }
}
async function api(command){
    const options={method:command?'POST':'GET',cache:'no-store',credentials:'omit',redirect:'error',
        signal:AbortSignal.timeout(5000),headers:{'X-QA-Ledger':token,'X-QA-Role':role}};
    if(command){
        options.headers['Content-Type']='application/json';
        options.body=JSON.stringify(command);
    }
    const response=await fetch('./session',options);
    const body=await response.json();
    if(!response.ok){
        const err=new Error(errors[body.code]||'원장 결과를 확인하지 못했습니다.');
        if(response.status<500)err.confirmed=true;
        throw err;
    }
    if(body.mode!=='local-qa'||body.accounts?.length!==2||body.accounts[0].id!=='A'||body.accounts[1].id!=='B'||
       !Number.isSafeInteger(body.revision)||body.revision<(data?.revision??0))throw Error('새 원장 상태를 확인해야 합니다.');
    return body;
}
function drawer(k,v,long=false){return `<div class="${long?'long':''}"><dt>${k}</dt><dd>${escape(v)}</dd></div>`;}
function heading(id,title,status=''){
    return `<div class="sectionTitle"><div><span class="eyebrow">${escape(id)}</span><h2>${escape(title)}</h2></div>${status?`<span class="chip ${status==='보류'?'warn':''}">${escape(status)}</span>`:''}</div>`;
}
function balance(m){return `유료 ${m.paid} · 무료 ${m.free} · 합계 ${m.total} D`;}
function preview(p){
    if(!p.after)return `<div class="preview warn"><b>${currency(p.bucket)} ${format(p.shortage)} 부족</b><small>다른 종류의 다이아에서 차감하지 않습니다. 잔액을 유지하고 보류로 기록합니다.</small></div>`;
    return `<div class="preview"><small>${currency(p.bucket)} 다이아 조정 전 → 조정 후</small><b>${p.before[p.bucket]} → ${format(p.after[p.bucket])}</b><small>합계 ${p.before.total} → ${format(p.after.total)}</small></div>`;
}
function moveToDetail(){
    if(matchMedia('(max-width:735px)').matches){section.focus({preventScroll:true});section.scrollIntoView({block:'start'});}
}
function button(action,label,cls='primary'){
    return `<button class="${cls}" data-do="${action}">${label}</button>`;
}
function listRow(row){
    let title,sub,badge,cls='';
    if(tab==='transactions'){
        const linked=current().cases.find(c=>c.sourceId===row.id&&c.status!=='rejected');
        title=row.name;sub=`${row.id} · ${currency(row.bucket)} · ${linked?statusName(linked):row.rule?kindLabel(row.rule.kind)+' 검토':row.caseId?'조정 내역':'기록'}`;
        badge=signed(row.delta);if(row.delta<0)cls='neg';
    }else if(tab==='cases'){
        title=`${currency(row.bucket)} ${format(row.amount)} ${kindLabel(row.kind)}`;
        sub=`${row.id} · ${row.sourceId} · ${row.reason}`;badge=statusName(row);if(row.status==='hold')cls='neg';
    }else{
        title=`${row.caseId} · ${activity[row.event]}`;sub=`${row.actor} · ${time(row.at)}`;badge=row.sourceId;
    }
    return `<button class="item" data-row="${escape(idOf(row))}" aria-pressed="${selected===idOf(row)}"><span><strong>${escape(title)}</strong><small>${escape(sub)}</small></span><em class="${cls}">${escape(badge)}</em></button>`;
}
function choose(t,id=''){
    tab=t;selected=id;quantity=0;search.value='';el('list').scrollTop=0;
    draw();
}
function draw(){
    if(!data)return;
    select.value=account;el('role-id').textContent=actor[role];
    const a=current();
    el('balance').innerHTML=`<dl>${[['유료','paid'],['무료','free'],['합계','total']].map(([k,v])=>`<div><dt>${k}</dt><dd>${a.balance[v]} <span>D</span></dd></div>`).join('')}</dl>`;
    for(const button of document.querySelectorAll('[data-role]'))button.setAttribute('aria-pressed',String(button.dataset.role===role));
    for(const button of document.querySelectorAll('[data-tab]')){
        const k=button.dataset.tab;
        button.innerHTML=`${listLabel[k]} <span>${a[k].length}</span>`;
        button.setAttribute('aria-pressed',String(k===tab));
    }
    const available=rows();
    if(!available.some(row=>idOf(row)===selected)){
        const preferred=tab==='transactions'?available.find(r=>r.rule&&(role!=='solo'||r.rule.kind==='recover')):
            tab==='cases'?available.find(r=>r.solo===(role==='solo')&&r.status===(role==='approve'?'reviewed':'pending')):null;
        selected=idOfSafe(preferred||available[0]);
        quantity=0;
    }
    const row=available.find(r=>idOf(r)===selected);
    const empty=search.value?'검색 결과가 없습니다.':'아직 기록된 내역이 없습니다.';
    el('list').innerHTML=available.length?available.map(listRow).join(''):`<p class="tip">${empty}</p>`;
    if(!row){section.innerHTML=heading('QA-'+account,'내역을 선택하세요')+'<p class="desc">신청 역할에서 원거래를 선택해 조정을 시작할 수 있습니다.</p>';return;}
    if(tab==='transactions')drawTransaction(row);
    else if(tab==='cases')drawCase(row);
    else section.innerHTML=heading(row.caseId,activity[row.event])+
        `<dl class="pairs">${drawer('대상','QA-'+account)}${drawer('원거래',row.sourceId)}${drawer('처리자',row.actor)}
        ${drawer('처리 시각',time(row.at))}${drawer('사유',row.reason)}${drawer('요청',currency(row.bucket)+' '+format(row.amount)+' '+kindLabel(row.kind))}
        ${drawer('처리 전',balance(row.before))}${drawer('처리 후',balance(row.after))}${drawer('작업 요청 ID',row.requestId,true)}</dl>
        <div class="btnrow">${button('case','신청 이력 열기','quiet')}</div>`;
}
const idOfSafe=row=>row?idOf(row):'';
function drawTransaction(row){
    const a=current(),rule=row.rule;
    const linked=a.cases.find(c=>c.sourceId===row.id&&c.status!=='rejected')||a.cases.find(c=>c.id===row.caseId);
    let html=heading(row.id,row.name,linked?statusName(linked):rule?kindLabel(rule.kind)+' 검토':'조회 전용')+
        `<dl class="pairs">${drawer('원거래',row.id+' · '+currency(row.bucket)+' '+signed(row.delta))}
        ${drawer('거래 직후',balance(row.after))}${rule?drawer('조정 사유',rule.reason)+drawer('검수 근거',rule.evidence):''}</dl>`;
    if(linked)html+=`<p class="tip">${linked.id}에서 이 거래를 확인할 수 있습니다.</p><div class="btnrow">${button('case','신청 이력 열기','quiet')}</div>`;
    else if(role==='solo'&&rule?.kind!=='recover')html+='<p class="tip">1인 회수에서는 회수 근거가 있는 원거래만 선택할 수 있습니다.</p>';
    else if(!rule||!['submit','solo'].includes(role))html+=`<p class="tip">${rule?'신청자만 조정을 시작할 수 있습니다.':'조정 근거가 없는 거래는 내역만 볼 수 있습니다.'}</p>`;
    else{
        if(!quantity||quantity>rule.cap)quantity=rule.cap;
        html+=`<div class="amount"><div><label for="amount">${currency(row.bucket)} ${kindLabel(rule.kind)} 수량</label><small>1 ~ ${rule.cap} D</small></div>
            <div class="step"><button data-do="minus" aria-label="한 개 줄이기">−</button><input type="number" id="amount" required min="1" step="1" max="${rule.cap}" value="${quantity}" inputmode="numeric"><button data-do="plus" aria-label="한 개 늘리기">+</button></div></div>
            <div id="estimate" aria-live="polite"></div><button class="primary full" data-do="preview">${kindLabel(rule.kind)} 미리보기</button>
            <p class="tip">한 원거래는 한 번만 승인할 수 있습니다. 수량과 근거를 함께 확인하세요.</p>`;
    }
    section.innerHTML=html;
    if(el('amount'))updateEstimate();
}
function updateEstimate(){
    const row=current().transactions.find(t=>t.id===selected);
    if(!row?.rule||!el('amount'))return;
    quantity=el('amount').valueAsNumber;
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>row.rule.cap){
        el('estimate').innerHTML='<p class="tip warn">범위 안의 정수를 입력하세요.</p>';return;
    }
    const before=current().balance,after={...before},delta=(row.rule.kind==='grant'?1:-1)*quantity;
    after[row.bucket]+=delta;after.total+=delta;
    el('estimate').innerHTML=preview({before,after:after[row.bucket]<0?null:after,shortage:-after[row.bucket],bucket:row.bucket});
}
function caseInfo(c){
    return `<dl class="pairs">${drawer('대상','QA-'+c.accountId)}${drawer('원거래',c.sourceId)}${drawer('사유',c.reason)}
        ${drawer('근거',c.evidence)}${drawer('조정',currency(c.bucket)+' '+format(c.amount)+' '+kindLabel(c.kind))}</dl>`;
}
function drawCase(c){
    let actions='';
    if(c.solo&&role==='solo'&&['pending','hold'].includes(c.status))actions+=button('reject','반려','quiet')+(c.status==='pending'?button('approve','회수 승인'):'');
    if(!c.solo&&role==='review'&&['pending','hold'].includes(c.status))actions+=button('reject','반려','quiet')+(c.status==='pending'?button('review','검토 확인'):'');
    if(!c.solo&&role==='approve'&&c.status==='reviewed')actions+=button('reject','반려','quiet')+button('approve','최종 승인');
    const label={pending:c.solo?'1인 회수 담당자가 수량과 원거래를 다시 확인한 뒤 승인합니다.':'검토자가 수량과 근거를 확인할 차례입니다.',reviewed:'승인자가 최종 잔액을 확인할 차례입니다.',
        done:'승인된 거래입니다. 내역만 확인할 수 있습니다.',rejected:'반려된 신청입니다. 잔액은 바뀌지 않았습니다.',
        hold:(c.hold==='FUNDS'?'잔액이 부족합니다. ':'다른 거래로 잔액이 바뀌었습니다. ')+(c.solo?'1인 회수 담당자가':'검토자가')+' 반려한 뒤 최신 잔액에서 다시 신청하세요.'};
    section.innerHTML=heading(c.id,c.reason,statusName(c))+caseInfo(c)+
        (c.status==='rejected'||c.hold==='STALE'?'':preview(c))+
        `<p class="tip ${c.status==='hold'?'warn':''}">${label[c.status]}</p>
        ${actions?`<div class="btnrow">${actions}</div>`:''}
        <dl class="pairs">${drawer('신청',c.submittedBy+' · '+time(c.submittedAt))}
        ${c.reviewedBy?drawer('검토',c.reviewedBy+' · '+time(c.reviewedAt)):''}
        ${c.approvedBy?drawer('승인',c.approvedBy+' · '+time(c.approvedAt)):''}
        ${c.rejectedBy?drawer('반려',c.rejectedBy+' · '+time(c.rejectedAt)):''}
        ${drawer('신청 ID',c.requestId,true)}${c.reviewId?drawer('검토 ID',c.reviewId,true):''}${c.approvalId?drawer('승인 ID',c.approvalId,true):''}</dl>
        <div class="btnrow">${button('source','원거래 보기','quiet')}${button('audit','감사 이력','quiet')}</div>`;
}
function showDialog(action,row,draft){
    const text={submit:row.shortage?'보류로 제출':'조정 신청',review:'검토 완료',reject:'신청 반려',approve:row.solo?'회수 승인 및 반영':'승인 및 반영'}[action];
    const command={action,requestId:crypto.randomUUID(),acknowledged:true};
    if(action==='submit')Object.assign(command,{previewId:row.previewId,draft});
    else Object.assign(command,{caseId:row.id,caseVersion:row.caseVersion,sourceId:row.sourceId,accountId:account});
    prompt=command;
    el('content').innerHTML=`<h2 id="dialog-title">${text}</h2>${caseInfo(row)}
        ${action==='reject'?'<p class="tip">잔액을 변경하지 않고 신청을 닫습니다.</p>':preview(row)}
        <label class="check"><input id="ack" type="checkbox">대상 계정과 원거래, 사유, 수량을 확인했습니다.</label>
        <div class="btnrow"><button id="cancel">취소</button><button id="ok" class="primary" disabled>${text}</button></div>`;
    el('ack').onchange=()=>{el('ok').disabled=!el('ack').checked;};
    el('cancel').onclick=()=>{prompt=null;dialog.close();};
    el('ok').onclick=()=>{
        if(!prompt||!el('ack').checked||busy||pending)return;
        if((prompt.draft?.accountId||prompt.accountId)!==account||select.value!==account){
            prompt=null;dialog.close();select.value=account;alertText(errors.TARGET);return;
        }
        pending=prompt;prompt=null;dialog.close();send();
    };
    dialog.showModal();
}
function finish(caseId,recovered){
    pending=null;choose('cases',caseId);
    const c=current().cases.find(c=>c.id===caseId);
    message(`${recovered?'처리 내역을 다시 확인했습니다. ':''}${caseId} · ${statusName(c)} · QA-${account} ${format(current().balance.total)}`);
    moveToDetail();
}
function uncertain(){
    setBusy(false);
    el('error').hidden=false;
    el('error').innerHTML='결과가 확인되지 않았습니다. 먼저 이력을 조회하세요. <button id="recover">처리 내역 재조회</button>';
    el('recover').onclick=restore;
}
async function restore(){
    if(!pending||busy)return;
    setBusy(true);
    try{
        data=await api();
        const row=current().audit.find(r=>r.requestId===pending.requestId&&r.event!=='stale');
        if(row){finish(row.caseId,true);setBusy(false);return;}
        uncertain();
        el('error').insertAdjacentHTML('beforeend',' <button id="retry">같은 요청 다시 보내기</button>');
        el('retry').onclick=send;
    }catch{uncertain();}
}
async function send(){
    if(busy||!pending)return;
    setBusy(true);message('처리 결과를 확인하고 있습니다.');
    try{
        data=await api(pending);
        if(data.receipt?.requestId!==pending.requestId||data.receipt?.accountId!==account||data.receipt?.action!==pending.action||
            (pending.caseId&&data.receipt.caseId!==pending.caseId))throw Error();
        finish(data.receipt.caseId,false);setBusy(false);
    }catch(e){
        if(!e.confirmed){busy=false;await restore();return;}
        pending=null;setBusy(false);
        await refresh(e.message);
    }
}
async function refresh(error){
    if(busy||pending)return;
    setBusy(true);message('최신 원장을 조회하고 있습니다.');
    try{
        data=await api();quantity=0;draw();message(guide[role]);if(error)alertText(error);
    }catch(e){
        alertText(e.confirmed?e.message:'서버 연결을 확인하고 다시 조회하세요.');
        el('notice').textContent='마지막 조회 결과입니다. 연결을 확인하세요.';
    }finally{setBusy(false);}
}
async function previewSelection(row){
    if(!el('amount')?.reportValidity()||!Number.isSafeInteger(quantity)||quantity<1)return;
    const draft={accountId:account,revision:current().revision,sourceId:row.id,bucket:row.bucket,kind:row.rule.kind,
        amount:quantity,reason:row.rule.reason,evidence:row.rule.evidence};
    setBusy(true);
    try{
        data=await api({action:'preview',draft});
        const p=data.preview;
        if(!p||p.accountId!==account||p.sourceId!==row.id||p.amount!==draft.amount)throw Error();
        showDialog('submit',p,draft);
    }catch(e){
        setBusy(false);await refresh(e.confirmed?e.message:'미리보기를 다시 확인하세요.');
    }finally{setBusy(false);}
}
dialog.addEventListener('cancel',()=>{prompt=null;});
el('refresh').onclick=()=>refresh();
select.onchange=()=>{
    if(busy||pending||!data){select.value=account;return;}
    if(dialog.open){prompt=null;dialog.close();}
    account=select.value;choose('transactions');message(guide[role]);
};
search.oninput=()=>{selected='';quantity=0;draw();};
section.addEventListener('input',e=>{if(e.target.id==='amount')updateEstimate();});
el('app').addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target||busy||pending||!data||dialog.open||target.id==='refresh')return;
    const d=target.dataset;
    if(d.role){
        role=d.role;message(guide[role]);
        const openCases=role!=='submit'&&(role!=='solo'||(tab==='cases'&&current().cases.some(c=>c.solo&&c.id===selected)));
        choose(openCases?'cases':'transactions',tab==='cases'&&openCases?selected:'');
        return;
    }
    if(d.tab){choose(d.tab);message(guide[role]);return;}
    if(d.row){selected=d.row;quantity=0;draw();moveToDetail();return;}
    const row=rows().find(r=>idOf(r)===selected);
    if(!row)return;
    if(['minus','plus'].includes(d.do)){
        el('amount').value=Math.max(1,Math.min(row.rule.cap,(quantity||0)+(d.do==='plus'?1:-1)));updateEstimate();
    }else if(d.do==='preview')previewSelection(row);
    else if(d.do==='case'){
        choose('cases',row.caseId||current().cases.find(c=>c.sourceId===row.id&&c.status!=='rejected')?.id);
    }else if(d.do==='source')choose('transactions',row.sourceId);
    else if(d.do==='audit'){choose('audit');search.value=row.id;draw();}
    else if(['reject','review','approve'].includes(d.do))showDialog(d.do,row);
});
if(location.protocol!=='http:'||location.hostname!=='127.0.0.1'||location.pathname!=='/ledger-lab/'||
    location.search||location.hash||!/^[a-f0-9-]{36}$/.test(token)){
    el('notice').textContent='전용 검수 서버에서만 열 수 있습니다.';setBusy(true);
}else refresh();
})();
