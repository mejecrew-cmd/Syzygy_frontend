'use strict';
(()=>{
const el=id=>document.getElementById(id);
const app=el('app'),workspace=el('workspace'),popup=el('confirm'),banner=el('error');
const token=document.querySelector('meta[name=qa-session]').content;
const api='/api/release',storage='uniz.release.pending.v1';
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=x=>structuredClone(x);
const korea=9*3600000;
const stamp=ms=>Number.isFinite(ms)?new Date(ms+korea).toISOString().slice(0,19):'';
const date=ms=>stamp(ms).replace('T',' ')||'미정';
const instant=value=>value?Date.parse(value+'Z')-korea:null;
const country=c=>({KR:'한국',US:'미국'})[c]||'공통';
const title={editor:'편집 담당',approver:'승인 담당',operator:'운영 담당',tester:'시험 담당',system:'검수 서버'};
const guides={
    editor:'후보를 편집하고 변경 미리보기를 확인한 뒤 검토를 요청하세요.',
    approver:'공개 수량, 권리와 지급표를 검토하고 사유를 남겨 승인하거나 보류하세요.',
    operator:'승인된 버전을 예약하세요. 적용 전에는 취소, 적용 후에는 복원을 사용합니다.',
    tester:'검수 시각을 옮겨도 진행 중인 회차와 확정 결과가 유지되는지 확인하세요.'
};
const statuses={pending:'검토 대기',held:'보류',approved:'승인 완료',scheduled:'공개 예약',cancelled:'예약 취소',active:'적용 중',expired:'기간 종료',restored:'복원 완료',started:'시작',resolved:'확정 · 미수령',claimed:'수령 완료'};
const names={preview:'변경 미리보기',submit:'검토 요청',hold:'검토 보류',approve:'승인',schedule:'배포 예약',cancel:'예약 취소',restore:'이전 버전 복원',advance:'시각 이동',startRound:'회차 시작',resolve:'결과 확정',claim:'검수 보상 수령',apply:'예약 적용',expire:'기간 종료'};
const owner={preview:'editor',submit:'editor',hold:'approver',approve:'approver',schedule:'operator',cancel:'operator',restore:'operator',advance:'tester',startRound:'tester',resolve:'tester',claim:'tester'};
const labels={version:'버전',country:'국가',startsAt:'공개 시작',endsAt:'공개 종료',quantity:'공개 수량',weights:'지급표',items:'공개 목록',reason:'변경 사유',id:'콘텐츠 ID',display:'표시',sale:'판매',use:'사용',save:'저장'};
const rights=['sale','display','use','save'];
const problems={VERSION:'이미 쓰인 버전이거나 형식이 맞지 않습니다.',COUNTRY:'지원하는 국가를 선택하세요.',PERIOD:'현재 검수 시각 이후의 유효한 기간을 선택하세요.',OVERLAP:'같은 국가의 다른 버전과 기간이 겹칩니다.',QUANTITY:'수량과 공개 목록의 행 수를 일치시키세요.',TOTAL:'세 확률을 0 이상의 정수로 입력하고 합계를 100으로 맞추세요.',REFERENCE:'연결할 ID와 카드 추첨 대상의 판매·표시 여부를 확인하세요.',DUPLICATE:'같은 콘텐츠가 두 번 포함됐습니다.',RIGHTS:'표시를 끈 항목은 판매·사용·저장을 함께 꺼야 합니다.',REASON:'사유를 1~80자로 입력하세요.'};
const errors={LOCAL_ONLY:'로컬 검수 주소로 열어 주세요.',SESSION:'검수 서버가 바뀌었습니다. 새 주소로 다시 여세요.',INVALID:'입력값이나 요청 형식을 확인하세요.',ROLE:'현재 역할에는 이 처리 권한이 없습니다.',STALE:'다른 곳에서 변경했습니다. 최신 내역에서 다시 확인하세요.',REUSED:'이미 다른 내용으로 사용한 요청 번호입니다.',PREVIEW:'미리보기가 만료됐습니다. 변경 사항을 다시 확인하세요.',STATE:'이미 처리했거나 현재 단계에서 허용되지 않습니다.',VALIDATION:'검증 오류를 먼저 해결하세요.',TIME:'검수 시각과 허용 기간을 확인하세요.',UNAVAILABLE:'해당 국가에서 사용할 수 없는 공개 항목입니다.',LIMIT:'검수 한도에 도달했습니다. 새 검수 서버로 시작하세요.',FAILED:'처리 결과를 확인할 수 없습니다.'};
const button=(action,text,value='',css='',enabled=true)=>'<button type="button" data-act="'+action+'" data-value="'+h(value)+'" class="'+css+'"'+(enabled?'':' disabled')+'>'+h(text)+'</button>';
const chip=(text,css='')=>'<span class="chip '+css+'">'+h(text)+'</span>';
const badge=k=>chip(statuses[k]||k,(['approved','active','claimed'].includes(k)?'mint':['held','resolved'].includes(k)?'warm':['expired','cancelled','restored'].includes(k)?'mute':''));
const options=(values,current)=>values.map(([v,t])=>'<option value="'+h(v)+'"'+(v===current?' selected':'')+'>'+h(t)+'</option>').join('');
const countries=()=>data.profiles.map(p=>[p.country,country(p.country)+' · '+p.country]);
const field=(k,label,type,value,extra='')=>'<label class="field" for="'+k+'">'+h(label)+'<input id="'+k+'" type="'+type+'" value="'+h(value)+'" '+extra+'></label>';
const hint=t=>'<div class="note">'+h(t)+'</div>';
const heading=(t,s)=>'<div><h2>'+h(t)+'</h2><p class="sub">'+h(s)+'</p></div>';
const period=d=>d?date(d.startsAt)+' ~ '+date(d.endsAt):'기준 없음';
const viewVersion=(v)=>data.versions.find(x=>x.draft.version===v);
const profile=c=>data.profiles.find(p=>p.country===c);
const round=id=>data.rounds.find(r=>r.id===id);
const published=p=>!!p.active&&p.active.startsAt<=data.now&&data.now<p.active.endsAt;
const profileName=p=>published(p)?p.active.version:'공개 종료';
let data=null,role='editor',page='versions',selected='',draft=null,preview=null,
    filter='',search='',locked=false,pending=null,proposal=null,clock=null,decision='';
function showError(message=''){
    banner.textContent=message;banner.hidden=!message;
    if(message)banner.scrollIntoView({block:'nearest'});
}
function notice(message){el('notice').textContent=message;}
function setLock(on){
    locked=on;
    app.setAttribute('aria-busy',String(on));
    app.inert=on||!data||!!pending;
    el('refresh').disabled=on;
    el('recovery').inert=on;
}
function header(){
    el('guide').textContent=guides[role];
    el('actor').textContent=title[role];
    for(const btn of document.querySelectorAll('[data-role]'))btn.setAttribute('aria-pressed',String(role===btn.dataset.role));
    for(const btn of document.querySelectorAll('[data-tab]'))btn.setAttribute('aria-pressed',String(page===btn.dataset.tab));
    el('summary').innerHTML='<div class="clock"><small>검수 시각 · 한국 표준시</small><strong>'+date(data.now)+'</strong><small>저장 번호 '+data.revision+' · UTC+9</small></div>'+
        data.profiles.map(p=>'<div><div class="meta"><b>'+country(p.country)+' · '+h(p.country)+'</b>'+chip(published(p)?'현재 적용':'공개 종료',published(p)?'mint':'mute')+'</div><strong>'+h(profileName(p))+'</strong><small>공개 '+(published(p)?p.active.quantity:0)+'종 · 검수 잔액 '+p.diamonds+'D · 보유 '+p.owned.reduce((n,t)=>n+t.qty,0)+'개</small></div>').join('');
}
function issueText(f){
    const [k,index,attr]=f.split('.');
    return (labels[k]||k)+(index!=null?' '+(Number(index)+1)+'행':'')+(attr?' · '+(labels[attr]||attr):'');
}
function issues(list){
    if(!list.length)return '<p class="ok">검증 통과 · 수량, 지급표, 참조, 권한과 기간을 확인했습니다.</p>';
    return '<div class="issues" role="alert"><b>확인할 항목 '+list.length+'건</b><ul>'+list.map(i=>'<li data-code="'+h(i.code)+'"><b>'+h(issueText(i.field))+'</b> · '+h(problems[i.code]||i.code)+'</li>').join('')+'</ul></div>';
}
const allows=item=>item?rights.filter(k=>item[k]).map(k=>labels[k]).join(' · ')||'모두 제한':'목록 제외';
function compare(old,d){
    const line=(label,a,b)=>'<div class="diff'+(a===b?'':' changed')+'"><dt>'+h(label)+'</dt><dd>'+h(a)+'</dd><dd>'+h(b)+'</dd></div>';
    const rate=(x,i)=>x?.weights?.[i]==null?'—':x.weights[i]+'%';
    return '<dl class="compare"><div class="diff headings"><dt>비교 항목</dt><dd>변경 전</dd><dd>변경 후</dd></div>'+
        line('적용 버전',old?.version||'—',d?.version||'—')+
        line('공개 수량',old?old.quantity+'종':'—',d?d.quantity+'종':'—')+
        ['1D 확률','2D 확률','카드 확률'].map((k,i)=>line(k,rate(old,i),rate(d,i))).join('')+
        data.catalog.map(id=>line(id,allows(old?.items?.find(t=>t.id===id)),allows(d?.items?.find(t=>t.id===id)))).join('')+'</dl>';
}
function rightsView(c,d){
    const p=profile(c);
    if(!p)return '';
    return '<section class="section"><h3>'+country(c)+' 보유 항목과 선택 버전의 권한</h3><small>공개 종료로 소유 수량이 줄지 않습니다. 판매와 사용 권한은 따로 확인하세요.</small>'+
        (p.owned.length?p.owned.map(x=>'<div class="block stack"><div class="line"><b>'+h(x.id)+'</b>'+chip('보유 '+x.qty+'개 → '+x.qty+'개 유지','mint')+'</div><div class="pairs"><div><small>현재</small>'+h(allows(x))+'</div><div><small>선택한 버전</small>'+h(allows(d?.items.find(t=>t.id===x.id)))+'</div></div></div>').join(''):'<small>보유 중인 검수 항목이 없습니다.</small>')+'</section>';
}
function context(d){
    return '<div class="block stack"><div class="line"><strong>'+h(d.version)+'</strong>'+chip(country(d.country)+' · '+d.quantity+'종')+'</div><div><small>공개 기간 · 한국 표준시</small><b>'+period(d)+'</b></div><div><small>변경 사유</small>'+h(d.reason)+'</div></div>';
}
function iconWeights(weights){
    let x=0;
    const colors=['#38539b','#248575','#c57b0c'];
    const marks=weights.map((w,i)=>{
        const width=Math.min(100-x,Math.max(0,Number(w)||0));
        const tag='<rect x="'+x+'" width="'+width+'" height="8" fill="'+colors[i]+'"/>';
        x+=width;return tag;
    });
    return '<svg class="weights" viewBox="0 0 100 8" preserveAspectRatio="none" width="100%" aria-hidden="true">'+marks.join('')+'</svg>';
}
function drawEditor(){
    const d=draft;
    const attrs='step="1" inputmode="numeric"';
    return '<div class="stack"><div class="line">'+heading('새 공개 버전','버전은 QA_ 뒤에 영문 대문자·숫자·밑줄·하이픈을 사용합니다.')+
        button('example','서버 예시 불러오기')+'</div>'+
        '<form id="edit" class="stack" novalidate autocomplete="off">'+
        '<div class="grid3">'+field('version','버전','text',d.version,'maxlength="35" spellcheck="false"')+
        '<label class="field" for="country">적용 국가<select id="country">'+options(countries(),d.country)+'</select></label>'+
        field('quantity','공개 수량','number',d.quantity,attrs)+'</div>'+
        '<div class="grid2">'+field('startsAt','공개 시작 · 한국 표준시','datetime-local',stamp(d.startsAt),'step="1"')+
        field('endsAt','공개 종료 · 한국 표준시','datetime-local',stamp(d.endsAt),'step="1"')+'</div>'+
        '<small id="boundaries"></small>'+
        '<section class="section"><div class="line"><h3>지급표 확률</h3><b id="total"></b></div>'+
        '<div class="grid3">'+['1D','2D','카드'].map((t,i)=>field('w'+i,t+' (%)','number',d.weights[i],attrs)).join('')+'</div><div id="weightChart"></div></section>'+
        '<section class="section"><div class="line"><h3>공개 목록 · '+d.items.length+'행</h3>'+button('add','행 추가','','',d.items.length<data.catalog.length)+'</div>'+
        d.items.map((item,i)=>'<div class="editor-item"><div class="line"><select id="item'+i+'" aria-label="'+(i+1)+'행 콘텐츠 ID">'+options(data.catalog.map(x=>[x,x]),item.id)+'</select>'+
            button('remove','제외',i,'',d.items.length>1)+'</div><div class="permissions barChecks">'+rights.map(k=>
            '<label class="check"><input type="checkbox" id="p'+i+k+'"'+(item[k]?' checked':'')+'>'+labels[k]+'</label>').join('')+'</div></div>').join('')+
        '<small>표시를 끄면 판매·사용·저장도 꺼야 합니다. 공개에서 빠져도 보유 기록은 남습니다.</small></section>'+
        field('reason','변경 사유','text',d.reason,'maxlength="80"')+
        '<div class="foot">'+button('preview','변경 미리보기','','primary')+'</div></form><div id="preview" class="stack" tabindex="-1"></div></div>';
}
const readNumber=k=>Number.isFinite(el(k).valueAsNumber)?el(k).valueAsNumber:null;
function readDraft(){
    return {version:el('version').value.trim(),country:el('country').value,
        startsAt:instant(el('startsAt').value),endsAt:instant(el('endsAt').value),quantity:readNumber('quantity'),
        weights:[0,1,2].map(i=>readNumber('w'+i)),items:draft.items.map((_,i)=>({
            id:el('item'+i).value,...Object.fromEntries(rights.map(k=>[k,el('p'+i+k).checked]))})),
        reason:el('reason').value.trim()};
}
function updateDraft(){
    draft=readDraft();
    const t=draft.weights.reduce((a,b)=>a+b,0);
    el('total').textContent='합계 '+t+'% / 100%';
    el('weightChart').innerHTML=iconWeights(draft.weights);
    const p=profile(draft.country);
    el('boundaries').textContent=country(p.country)+' 적용 기준 · '+period(p)+' · 종료 시각 제외';
    el('edit').querySelectorAll('[aria-invalid]').forEach(x=>x.removeAttribute('aria-invalid'));
    const target=el('preview');
    if(!preview){target.innerHTML='';return;}
    for(const item of preview.issues){
        const k=item.field.split('.');
        let id=k[0];
        if(k[0]==='items')id='item'+(k[1]||0);
        if(k[0]==='weights')id='w'+(k[1]||0);
        el(id)?.setAttribute('aria-invalid','true');
    }
    const d=preview.draft;
    target.innerHTML='<div class="section"><h2>공개 미리보기</h2>'+issues(preview.issues)+context(d)+
        (preview.before?compare(preview.before,d)+rightsView(d.country,d):'')+
        '<div class="foot">'+button('submit','검토 요청','','primary',!!preview.token&&!preview.issues.length)+'</div></div>';
}
function rulesFor(row){
    return row.actions.filter(a=>owner[a]===role);
}
function versionDetail(row){
    if(!row)return heading('아직 검토 요청이 없습니다.','편집 담당에서 공개 버전을 등록하면 이곳에서 검토할 수 있습니다.');
    const d=row.draft;
    const available=rulesFor(row);
    const why={pending:'승인 담당이 검토한 뒤 승인하거나 보류할 수 있습니다.',approved:'운영 담당이 공개 예약을 진행할 수 있습니다.',held:'승인 담당이 다시 검토하세요.',scheduled:'시험 담당에서 시작 시각으로 이동하면 적용됩니다. 시작 전까지 운영 담당이 취소할 수 있습니다.',active:'지금 적용 중입니다. 복원 시 새 회차부터 이전 버전으로 돌아갑니다.',restored:'복원 이력은 처리 이력에서 확인할 수 있습니다.',expired:'공개 기간이 끝났습니다.',cancelled:'적용 전에 취소한 예약입니다.'};
    return '<div class="stack"><div class="line"><h2>버전 상세</h2>'+badge(row.status)+'</div>'+
        context(d)+issues(row.issues)+hint(why[row.status]||'처리 이력을 확인하세요.')+
        (available.length?'<div class="bar">'+available.map(a=>button(a,names[a],d.version,['hold','cancel','restore'].includes(a)?'danger':'primary')).join('')+'</div>':'')+
        '<section class="section"><h3>지급표와 공개 권한</h3>'+compare(row.before,d)+'</section>'+
        rightsView(d.country,d)+'<div class="bar">'+button('timeline','이 버전의 처리 이력',d.version)+
        (role==='editor'?button('copy','새 버전으로 복사',d.version):'')+'</div></div>';
}
function showVersions(){
    if(selected&&!viewVersion(selected))selected='';
    if(!selected&&role!=='editor')selected=data.versions[0]?.draft.version||'';
    workspace.innerHTML='<div class="workspace"><aside class="card stack"><div class="line"><h2>공개 버전</h2>'+chip(data.versions.length+'건')+'</div>'+
        (role==='editor'?button('compose',selected?'작성 중인 버전':'새 버전 작성 중','','primary',!!selected):'')+
        '<label class="field" for="filter">국가 필터<select id="filter">'+options([['','모든 국가'],...countries()],filter)+'</select></label>'+
        '<input type="search" id="search" placeholder="버전 · 상태 검색" aria-label="버전 또는 상태 검색" maxlength="60" value="'+h(search)+'">'+
        '<div id="entries"></div></aside><section id="detail" tabindex="-1" class="card">'+
        (selected||role!=='editor'?versionDetail(viewVersion(selected)):drawEditor())+'</section></div>';
    versionList();
    if(el('edit'))updateDraft();
}
function versionList(){
    const term=search.trim().toLowerCase();
    const rows=data.versions.filter(({draft:d,status:s})=>(!filter||filter===d.country)&&[d.version,statuses[s],d.reason].join(' ').toLowerCase().includes(term));
    el('entries').innerHTML=rows.map(({draft:d,status:s})=>'<button type="button" class="entry" data-act="pick" data-value="'+h(d.version)+'" aria-current="'+(d.version===selected)+'">'+
        '<span class="line"><b>'+h(d.version)+'</b>'+badge(s)+'</span><small>'+country(d.country)+' · '+d.quantity+'종</small><small>'+date(d.startsAt)+' 시작</small></button>').join('')||
        '<p class="sub">'+(data.versions.length?'검색 결과가 없습니다.':'검토 요청 후 여기에 버전이 표시됩니다.')+'</p>';
}
function showHistory(){
    workspace.innerHTML='<section class="card stack"><div class="line">'+heading('처리 이력','공개·복원과 회차별 처리 내역을 최신순으로 확인합니다.')+button('clear','필터 초기화')+'</div>'+
        '<div class="grid2"><input type="search" id="search" aria-label="버전, 담당, 요청 번호, 사유 검색" maxlength="80" placeholder="버전, 담당, 요청 번호, 사유 검색" value="'+h(search)+'">'+
        '<select id="filter" aria-label="국가 필터">'+options([['','모든 국가'],...countries()],filter)+'</select></div><div id="timeline"></div></section>';
    historyList();
}
function historyList(){
    const rows=data.history.filter(r=>(!filter||r.country===filter)&&[r.version,r.before,r.after,r.requestId,r.reason,names[r.action],title[r.role]].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    el('timeline').innerHTML=rows.map(r=>'<article class="record" data-event="'+h(r.action)+'"><div class="line"><div class="bar">'+chip('#'+r.seq)+
        '<b>'+h(names[r.action]||r.action)+'</b><span>'+h(r.version||'')+'</span></div><small>'+date(r.at)+'</small></div>'+
        '<p>'+country(r.country)+' · '+h(title[r.role]||r.role)+'</p>'+
        (r.before||r.after?'<div class="flow"><b>'+h(r.before||'—')+'</b> → <b>'+h(r.after||'—')+'</b></div>':'')+
        (r.reason?'<p>'+h(r.reason)+'</p>':'')+
        '<div class="line"><code>'+h(r.requestId||'자동 처리')+'</code>'+(viewVersion(r.version)?button('pick','버전 보기',r.version):'')+'</div></article>').join('')||hint('이 조건에 맞는 처리 기록이 없습니다.');
}
function award(r){
    if(!r.result)return '아직 확정하지 않았습니다.';
    const outcome=[r.result.diamonds?r.result.diamonds+'D':'',r.result.card||''].filter(Boolean).join(' · ')||'추가 지급 없음';
    return outcome+(r.result.exhausted?' · 대체 항목 소진':'');
}
function showRounds(){
    const tester=role==='tester';
    const breaks=data.versions.flatMap(({draft:d,status:s})=>[['scheduled',d.startsAt,'시작'],['active',d.endsAt,'종료']].filter(([status,t])=>s===status&&t>data.now).map(([,t,name])=>[t,d.version+' '+name]));
    const next=[...new Set([...breaks.map(([v])=>v),...data.profiles.map(p=>p.endsAt),data.limit].filter(t=>t>data.now&&t<=data.limit))].sort((a,b)=>a-b);
    const target=clock>data.now?clock:next[0];
    workspace.innerHTML='<div class="stack"><section class="card stack">'+heading('검수 시각 이동','시각을 앞당기면 해당 시각까지의 예약과 만료가 처리됩니다. 뒤로 돌릴 수 없습니다.')+
        (tester?'<div class="grid2"><div class="stack">'+field('to','이동할 시각 · 한국 표준시','datetime-local',stamp(target),'step="1"')+
        button('advance','시각 이동','','primary',!!next.length)+'</div><div class="stack"><small>주요 시각 · 만료 한도 '+date(data.limit)+'</small><div class="chips">'+
        next.map(t=>button('clock',breaks.filter(([v])=>v===t).map(([,s])=>s).join(' · ')||date(t),t)).join('')+'</div></div></div>':hint('시각 이동과 가상 회차 처리는 시험 담당에서 할 수 있습니다.'))+
        '</section><section class="card stack">'+heading('회차별 지급표 검증','회차는 시작할 때의 버전을 따릅니다. 결과가 확정되면 지급표를 바꿔도 다시 추첨하지 않습니다.')+
        '<div class="grid2">'+data.profiles.map(p=>'<div class="block stack"><div class="line"><b>'+country(p.country)+' · '+h(profileName(p))+'</b>'+chip('잔액 '+p.diamonds+'D')+'</div>'+
            '<small>현재 지급표 · '+(published(p)?h(p.active.weights.join(' / '))+'% (1D / 2D / 카드)':'비공개')+'</small>'+
            p.owned.map(x=>'<div>'+h(x.id)+' × '+x.qty+'개<small>'+h(allows(x))+'</small></div>').join('')+
            (tester?button('startRound',country(p.country)+' 회차 시작',p.country,'',published(p)):'')+'</div>').join('')+'</div>'+
        '<div id="rounds">'+(data.rounds.map(r=>'<article class="record" data-round="'+h(r.id)+'"><div class="line"><b>'+h(r.id)+' · '+country(r.country)+'</b>'+badge(r.status)+'</div>'+
            '<div class="pairs"><div><small>시작 당시 버전</small><b>'+h(r.version)+'</b><small>'+date(r.startedAt)+'</small></div><div><small>확정 결과</small><b>'+h(award(r))+'</b>'+
            (r.claimedAt?'<small>수령 '+date(r.claimedAt)+'</small>':'')+'</div></div>'+
            (tester&&r.status!=='claimed'?'<div class="bar">'+(r.status==='started'?button('resolve','결과 확정',r.id,'primary'):button('claim','검수 보상 수령',r.id,'primary'))+'</div>':'')+'</article>').join('')||hint('새 회차를 시작하면 적용 버전과 결과가 기록됩니다.'))+'</div></section></div>';
}
function render(){
    if(!data)return;
    header();
    if(page==='versions')showVersions();
    if(page==='rounds')showRounds();
    if(page==='history')showHistory();
}
function switchPage(next){
    page=next;filter='';search='';
}
function offer(action,value){
    if(owner[action]!==role)return;
    const row=viewVersion(value),d=row?.draft;
    let info='',extra='',payload={};
    if(action==='submit'){
        if(!preview?.token||preview.issues.length)return;
        payload={draft:clone(draft),token:preview.token};
        info=context(draft)+compare(preview.before,draft);
        extra='검토 요청 후에 편집하려면 새 버전을 만들어야 합니다.';
    }else if(['hold','approve','schedule','cancel','restore'].includes(action)){
        if(!row||!rulesFor(row).includes(action))return;
        payload={version:value};
        info=context(d)+compare(action==='restore'?d:row.before,action==='restore'?row.before:d);
        if(action==='cancel')extra='아직 적용되지 않은 예약을 취소합니다. 현재 적용 중인 설정은 그대로 유지됩니다.';
        if(action==='restore')extra='이전 버전을 가리키는 이력을 새로 남깁니다. 이미 시작한 회차와 확정한 결과는 보존합니다.';
        if(action==='approve')extra='승인한 뒤 운영 담당이 별도로 예약해야 적용됩니다.';
        if(action==='schedule')extra=date(d.startsAt)+' 공개 예정 · 진행 중인 회차는 시작 당시 버전을 유지합니다.';
        info+=field('decision','처리 사유 · 필수','text',decision,'maxlength="80" autocomplete="off"');
    }else if(action==='advance'){
        const to=instant(el('to').value);
        if(!Number.isSafeInteger(to)||to<=data.now||to>data.limit){showError(errors.TIME);return;}
        payload={to};
        const changes=data.versions.filter(r=>
            (r.status==='scheduled'&&r.draft.startsAt<=to)||(r.status==='active'&&r.draft.endsAt<=to));
        info='<div class="block"><small>검수 시각 · 한국 표준시</small><strong>'+date(data.now)+' → '+date(to)+'</strong></div>'+
            changes.map(({draft:d})=>context(d)).join('');
        extra='예약 적용과 종료 경계를 모두 처리합니다. 검수 시계를 이전으로 돌릴 수 없습니다.';
    }else if(action==='startRound'){
        const p=profile(value);
        if(!p||!published(p))return;
        payload={country:value};info=context(p.active);
        extra='이 회차에는 시작한 버전의 지급표가 고정됩니다.';
    }else if(action==='resolve'||action==='claim'){
        const r=round(value);
        if(!r)return;
        payload={roundId:r.id};
        info='<div class="block"><small>'+h(r.id)+' · '+country(r.country)+'</small><strong>시작 버전 '+h(r.version)+'</strong><p>'+h(award(r))+'</p></div>';
        extra=action==='resolve'?'시작 당시 지급표로 결과를 한 번 확정합니다.':'확정한 결과만 가상 보유 기록에 반영합니다.';
    }else return;
    proposal={action,payload};
    popup.innerHTML='<div class="dialogHead"><h2 id="dialog-title">'+h(names[action])+' 확인</h2>'+button('close','닫기')+'</div>'+
        '<div class="stack dialogBody">'+info+(extra?hint(extra):'')+'</div><div class="foot">'+button('close','돌아가기')+
        button('confirm',names[action],'','primary',!info.includes('id="decision"')||!!decision.trim())+'</div>';
    popup.showModal();popup.scrollTop=0;
}
function close(){
    proposal=null;decision='';
    if(popup.open)popup.close();
}
function check(v){
    if(v?.qaOnly!==true||!Number.isSafeInteger(v.revision)||!Number.isSafeInteger(v.now)||!Number.isSafeInteger(v.limit)||
        !Array.isArray(v.versions)||!Array.isArray(v.history)||!Array.isArray(v.rounds)||!Array.isArray(v.catalog)||
        !Array.isArray(v.profiles)||v.profiles.length!==2||!v.example?.items||
        !v.versions.every(r=>r?.draft?.version&&Array.isArray(r.actions)&&Array.isArray(r.issues)))throw Error('MALFORMED');
    return v;
}
async function read(command){
    if(location.protocol!=='http:'||location.hostname!=='127.0.0.1'||!/^[0-9a-f-]{36}$/i.test(token))throw Error('LOCAL_ONLY');
    const headers={'X-QA-Session':token};
    const opts={headers,cache:'no-store',credentials:'omit',redirect:'error',mode:'same-origin',signal:AbortSignal.timeout(9000)};
    if(command){
        headers['Content-Type']='application/json';
        headers['Idempotency-Key']=command.requestId;
        opts.method='POST';opts.body=JSON.stringify(command);
    }
    const r=await fetch(api,opts);
    const v=await r.json();
    if(!r.ok){
        const ex=Error(v.code||'FAILED');ex.definite=r.status>=400&&r.status<500&&Object.hasOwn(errors,v.code);throw ex;
    }
    return check(v);
}
function remember(command){
    pending=command;
    try{
        if(command)sessionStorage.setItem(storage,JSON.stringify({token,command}));
        else sessionStorage.removeItem(storage);
    }catch{/* A denied session store still allows recovery within the current document. */}
    el('recovery').hidden=!command;
    if(!command)el('recovery').replaceChildren();
}
function accept(fresh,command=null){
    if(!data||data.revision!==fresh.revision)preview=null;
    data=fresh;
    if(!draft)draft=clone(data.example);
    if(command){
        role=command.role;preview=null;
        const a=command.action;
        if(a==='preview'){
            if(!fresh.preview?.draft||!Array.isArray(fresh.preview.issues))throw Error('MALFORMED');
            switchPage('versions');selected='';draft=clone(command.draft);preview=fresh.preview;
        }else if(a==='submit'){
            switchPage('versions');selected=command.draft.version;draft=clone(data.example);
        }else if(command.version){
            switchPage('versions');selected=command.version;
        }else {switchPage('rounds');clock=null;}
    }
    render();
}
function focusDetail(id){
    const node=el(id);if(!node)return;
    node.focus({preventScroll:true});node.scrollIntoView({block:'nearest'});
}
function unresolved(canRetry){
    el('recovery').hidden=false;
    el('recovery').innerHTML='<b>결과 확인 필요 · '+h(names[pending.action])+'</b><div>'+h(pending.requestId)+'</div>'+
        button('recover','처리 내역 재조회')+(canRetry?button('retry','같은 번호로 다시 전송'):'');
}
async function reconcile(){
    const latest=await read();
    if(pending){
        const found=latest.history.find(e=>e.requestId===pending.requestId&&e.action===pending.action);
        if(found){
            const done=pending;
            accept(latest,done);remember(null);
            notice(names[done.action]+' 처리 이력을 확인했습니다. 다시 처리하지 않았습니다.');
        }else{
            accept(latest);
            unresolved(true);
            notice('해당 요청이 이력에 없습니다. 같은 번호와 입력으로만 다시 보낼 수 있습니다.');
        }
    }else{
        const changed=data&&data.revision!==latest.revision;
        accept(latest);
        notice(changed?'새 변경 사항을 불러왔습니다. 작성 중인 버전은 다시 미리보기 하세요.':'');
    }
}
async function reload(){
    if(locked)return;
    setLock(true);showError();
    try{await reconcile();}
    catch(e){
        if(pending)unresolved(false);
        showError(errors[e.message]||'검수 상태를 읽지 못했습니다. 같은 서버인지 확인하고 다시 조회하세요.');
        if(!pending)data=null;
    }finally{setLock(false);}
}
async function mutate(command){
    if(locked)return;
    setLock(true);showError();
    remember(command);el('recovery').hidden=true;
    try{
        const fresh=await read(command);
        accept(fresh,command);remember(null);
        const a=command.action;
        notice(a==='preview'?fresh.preview.issues.length?'입력 항목을 수정한 뒤 다시 확인하세요.':'미리보기에서 적용 전후를 확인하고 검토를 요청하세요.':
            names[a]+(fresh.replayed?' · 기존 처리 결과를 확인했습니다.':' 처리가 끝났습니다.'));
        if(a==='preview')focusDetail('preview');
        else if(page==='versions')focusDetail('detail');
    }catch(e){
        if(e.definite){
            remember(null);preview=null;
            try{accept(await read());}catch{data=null;}
            showError(errors[e.message]||'요청을 다시 확인하세요.');
        }else{
            try{await reconcile();}catch{unresolved(false);showError('응답을 확인하지 못했습니다. 이력을 먼저 조회하세요.');}
        }
    }finally{setLock(false);}
}
function send(action,fields){
    if(locked||pending||owner[action]!==role)return;
    return mutate({action,role,requestId:crypto.randomUUID(),revision:data.revision,...fields});
}
function act(a,v){
    if(a==='recover')return reload();
    if(a==='retry'&&pending)return mutate(pending);
    if(!data||pending||locked)return;
    if(a==='close')return close();
    if(a==='confirm'&&proposal){
        const {action,payload}=proposal;
        if(el('decision')){
            if(!decision.trim())return;
            payload.reason=decision.trim();
        }
        close();return send(action,payload);
    }
    if(a==='preview'){
        updateDraft();
        return send('preview',{draft:clone(draft)});
    }
    if(owner[a])return offer(a,v);
    if(a==='clock'){clock=Number(v);el('to').value=stamp(clock);return;}
    if(a==='add'||a==='remove'){
        updateDraft();
        if(a==='add'&&draft.items.length<data.catalog.length){
            const id=data.catalog.find(key=>!draft.items.some(x=>x.id===key));
            if(id)draft.items.push({id,sale:false,display:true,use:false,save:false});
        }
        if(a==='remove'&&draft.items.length>1)draft.items.splice(Number(v),1);
        draft.quantity=draft.items.length;preview=null;
    }
    if(a==='copy'){
        const r=viewVersion(v);
        if(!r)return;
        draft={...clone(r.draft),version:data.example.version,startsAt:data.example.startsAt,endsAt:data.example.endsAt,reason:''};
        selected='';preview=null;
    }
    if(a==='example'){draft=clone(data.example);preview=null;}
    if(a==='compose')selected='';
    if(a==='pick'){page='versions';selected=v;filter='';search='';}
    if(a==='timeline'){switchPage('history');search=v;}
    if(a==='clear'){filter='';search='';}
    render();
    if(['copy','pick','compose'].includes(a))focusDetail('detail');
}
document.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b||b.disabled||locked)return;
    if(b.id==='refresh')return reload();
    if(b.dataset.act)return act(b.dataset.act,b.dataset.value);
    if(!data||pending)return;
    if(b.dataset.role){
        role=b.dataset.role;preview=null;
        switchPage(role==='tester'?'rounds':'versions');
        if(role==='editor')selected='';
        else if(!viewVersion(selected))selected=data.versions.find(row=>rulesFor(row).length)?.draft.version||'';
    }else if(b.dataset.tab)switchPage(b.dataset.tab);
    else return;
    showError();notice('');render();
});
document.addEventListener('input',event=>{
    const f=event.target;
    if(f.id==='decision'){
        decision=f.value;popup.querySelector('[data-act="confirm"]').disabled=!decision.trim();return;
    }
    if(f.closest('#edit')){
        preview=null;notice('');updateDraft();
    }else if(f.id==='to')clock=instant(f.value);
    else if(f.id==='search'||f.id==='filter'){
        search=el('search').value;filter=el('filter').value;
        if(page==='history')historyList();else versionList();
    }
});
document.addEventListener('submit',e=>e.preventDefault());
popup.addEventListener('cancel',()=>{proposal=null;decision='';});
try{
    const stored=JSON.parse(sessionStorage.getItem(storage));
    if(stored?.token===token&&stored.command&&owner[stored.command.action]===stored.command.role)pending=stored.command;
    else sessionStorage.removeItem(storage);
}catch{/* No pending command in this tab. */}
reload();
})();
