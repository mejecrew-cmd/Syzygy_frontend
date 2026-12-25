(() => {
'use strict';
// Local UI rehearsal only. The selected provider is a scenario label.
// A QA profile check never authorizes a real OAuth operation or deletion.
const enabled=['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&
  ['http:','https:'].includes(location.protocol)&&window.top===window&&
  location.pathname==='/entry-lab/'&&!location.search&&!location.hash;
const app=document.getElementById('app'),view=document.getElementById('view');
const providers={google:'Google',apple:'Apple',twitter:'X',tiktok:'TikTok'};
const reasons={
  cancel:['로그인을 취소했어요','원하는 방법을 다시 선택해 주세요.'],
  popup:['팝업이 차단됐어요','다시 시도하거나 다른 로그인 방법을 선택하세요.'],
  denied:['승인을 거절했어요','접속을 진행하지 않았어요. 다른 방법을 선택할 수 있어요.'],
  expired:['로그인 시간이 만료됐어요','현재 검수 계정으로 다시 인증해 주세요.'],
  offline:['연결을 확인해 주세요','계정 확인에 실패했어요. 잠시 후 다시 시도하세요.'],
  mismatch:['다른 계정으로 돌아왔어요','진행하던 확인을 중단했어요. 처음부터 다시 로그인해 주세요.'],
  invalid:['검수 계정을 확인할 수 없어요','계정 정보가 없는 경우 새 계정을 만들지 않아요.'],
  paused:['계정 확인이 필요해요','창을 벗어나 진행을 중단했어요. 다시 인증해 주세요.'],
  switched:['계정 전환 준비 완료','이 화면의 이전 기록을 비웠어요. 검수 환경에서 원하는 계정을 선택한 뒤 진행하세요.'],
  logout:['로그아웃 연습 완료','이 화면의 계정 표시만 닫았어요. 실제 세션은 유지돼요.'],
  stopped:['탈퇴 확인을 취소했어요','어떤 계정도 변경하지 않았어요.']
};
let context=null,operation=null,serial=0;
const btn=(action,label,value='',style='',attrs='')=>'<button type="button" data-action="'+action+'" data-value="'+value+
  '" class="'+style+'" '+attrs+'>'+label+'</button>';
const group=(...buttons)=>'<div class="actions">'+buttons.join('')+'</div>';
const heading=(title,close='cancel')=>'<div class="line"><h1>'+title+'</h1>'+
  (close?btn(close,'×','','close','aria-label="닫기"'):'')+'</div>';
const badge=text=>'<span class="badge">'+text+'</span>';
const notice=(title,copy,style='')=>'<section role="status" class="notice '+style+'"><h2>'+title+'</h2><p>'+copy+'</p></section>';
const warning=reason=>notice(reasons[reason][0],reasons[reason][1],'alert');
const method=()=>providers[context.provider];
const sensitive=()=>context?.purpose==='withdraw';
const nextAction=()=>sensitive()?'탈퇴 확인 연습':context.purpose==='relogin'?'재로그인 연습':'로그인 연습';
function screen(code,step,html){
  app.dataset.screen=code;app.dataset.status=step;app.setAttribute('aria-busy',String(!!operation));
  view.innerHTML=html;view.focus({preventScroll:true});window.scrollTo(0,0);
}
function interrupt(){
  const previous=operation;operation=null;serial++;
  previous?.controller.abort();
}
function selectProvider(note=''){
  interrupt();context=null;
  const actions=Object.entries(providers).map(([id,label],i)=>btn('provider',
    '<b aria-hidden="true">0'+(i+1)+'</b>'+label+'로 계속<span aria-hidden="true">›</span>',id,'provider')).join('');
  screen('B005',note||'choose',heading('로그인 방법 선택','close')+(note?warning(note):'')+
    '<p>검수용 인증 결과를 선택해 복귀 과정을 살펴보세요. 외부 로그인 창은 열리지 않아요.</p>'+
    '<div class="options">'+actions+'</div>');
}
function entrance(){
  interrupt();context=null;
  screen('B004','outside',heading('검수 입구','')+notice('물결 너머의 작은 문','다시 들어가려면 로그인 방법을 선택해 주세요.')+
    btn('start','입장 연습','','primary'));
}
function challenge(){
  const extras=[['popup','팝업 차단'],['denied','승인 거절'],['offline','연결 실패'],['expired','세션 만료'],['mismatch','다른 계정 복귀']];
  screen('B006','challenge',heading(nextAction())+badge(method()+' · 모의 인증')+
    notice('돌아올 때의 결과를 선택하세요','승인을 고르면 서버에서 현재 계정을 다시 확인해요. 실제 서비스로 이동하지 않아요.')+
    btn('approve','검수 승인','','primary')+btn('cancel','인증 취소')+
    '<details><summary>오류 상황 연습</summary><div class="grid">'+
    extras.map(([v,t])=>btn('simulate',t,v)).join('')+'</div></details>');
}
function approved(){
  screen('B006','approved',heading('로그인 결과')+badge(method()+' · 모의 승인')+
    notice('검수 계정이 일치해요','계속하기를 누르면 같은 계정인지 마지막으로 확인해요.','ok')+
    group(btn('cancel','취소'),btn('continue','계속하기','','primary')));
}
function profile(){
  context.purpose='login';context.ready=false;
  screen('B016','verified',heading('회원 정보','leave')+badge('검수 계정 확인 완료')+
    '<div class="pair"><span>연습한 로그인 방법</span><strong>'+method()+'</strong></div>'+
    '<p>확인한 계정의 이름, 이메일, 저장판과 잔액은 이 검수 화면에 표시하지 않아요.</p>'+
    group(btn('relogin','다시 로그인','','quiet'),btn('switch','계정 변경','','quiet'))+
    btn('logout','로그아웃 연습')+btn('withdraw','회원 탈퇴 확인 연습'));
}
function change(kind){
  context.ready=false;
  const logout=kind==='logout';
  screen('B017',kind,heading(logout?'로그아웃 연습':'계정 변경')+
    notice(logout?'이 화면에서 나갈까요?':'다른 계정으로 시작할까요?',
      '확인하면 이 화면의 정보와 대기 중인 결과를 비우고 로그인 방법 선택으로 돌아가요. 실제 계정 연결은 유지돼요.')+
    group(btn('cancel','취소'),btn('confirm-change',logout?'나가기':'변경',kind,'primary')));
}
function withdraw(ready=false){
  context.purpose='withdraw';context.ready=ready;
  screen('B017',ready?'rechecked':'review',heading('회원 탈퇴 확인 연습')+badge('연습한 방법 · '+method())+
    notice('게임 기록과 구매 내역','처리 기준과 미답변 문의 안내는 정식 서비스 연동 전이에요. 이 화면에서는 기록을 변경하거나 지우지 않아요.')+
    (ready?notice('같은 검수 계정을 확인했어요','마지막 확인을 누르면 계정 일치 여부만 다시 조회해요.','ok'):
      btn('reauth','같은 계정으로 재인증 연습','','primary'))+
    group(btn('cancel','취소'),btn('withdraw-check','마지막 확인','','warm',ready?'':'disabled')));
}
function stopped(reason){
  interrupt();
  if(reason==='mismatch'||reason==='invalid'){selectProvider(reason);return;}
  if(sensitive()){
    context.ready=false;
    screen('B017',reason,heading('탈퇴 확인 중단')+warning(reason)+
      '<p>재인증 후 같은 계정임을 확인해야 처음부터 다시 진행할 수 있어요.</p>'+
      group(btn('cancel','취소'),btn('reauth','재인증 연습','','primary')));return;
  }
  const provider=context?.provider;
  context=null;
  screen('B006',reason,heading('로그인 확인')+(provider?badge(providers[provider]+' · 연습'):'')+warning(reason)+
    group(btn('other','다른 방법 선택'),btn('retry','다시 로그인',provider||'','primary')));
}
function reviewed(){
  context.ready=false;context.purpose='login';
  screen('B017','reviewed',heading('확인 절차 완료','')+
    notice('같은 계정으로 확인을 마쳤어요','실제 탈퇴 요청은 보내지 않았어요. 계정과 게임 기록은 그대로예요.','ok')+
    btn('return','회원 정보로','','primary'));
}
async function readAccount(controller){
  const response=await fetch('/user/me',{method:'GET',mode:'same-origin',credentials:'same-origin',
    cache:'no-store',redirect:'error',signal:controller.signal});
  if(response.status===401||response.status===403)throw Error('expired');
  if(!response.ok)throw Error('offline');
  const record=(await response.json())?.user;
  // Drop everything else, including display names and monetary fields.
  if(record?.provider!=='qa'||record.deactivated===true||typeof record._id!=='string'||
    !/^[a-f0-9]{24}$/i.test(record._id))throw Error('invalid');
  return record._id;
}
async function check(done){
  if(!enabled||operation||!context||document.hidden)return;
  const current=context,controller=new AbortController(),version=++serial;
  operation={controller,version};
  const timer=setTimeout(()=>controller.abort(),10000);
  screen(sensitive()?'B017':'B006','checking',heading('계정 확인 중')+badge(nextAction())+
    '<p role="status">현재 검수 계정과 대조하고 있어요.</p>'+btn('cancel','확인 취소'));
  try{
    const id=await readAccount(controller);
    if(operation?.version!==version||current!==context)return;
    if(controller.signal.aborted||document.hidden)throw Error('offline');
    if(current.account&&current.account!==id)throw Error('mismatch');
    current.account=id;operation=null;done();
  }catch(error){
    if(operation?.version!==version||current!==context)return;
    stopped(['expired','invalid','mismatch'].includes(error.message)?error.message:'offline');
  }finally{clearTimeout(timer);}
}
function begin(provider){
  if(!Object.hasOwn(providers,provider))return;
  interrupt();context={provider,account:null,ready:false,purpose:'login'};
  check(challenge);
}
function cancel(){
  const {screen:code,status:step}=app.dataset;
  if(code==='B004')return;
  if(code==='B005'){entrance();return;}
  if(code==='B016'){selectProvider();return;}
  if(operation){interrupt();selectProvider(sensitive()?'stopped':'cancel');return;}
  if(code==='B017'){
    if(!['review','rechecked','reviewed','switch','logout'].includes(step)){selectProvider('stopped');return;}
    context.ready=false;context.purpose='login';check(profile);return;
  }
  if(sensitive()){context.ready=false;withdraw();return;}
  selectProvider('cancel');
}
function act(action,value){
  if(!enabled||document.hidden)return;
  const {screen:code,status:step}=app.dataset;
  if(action==='cancel'){cancel();return;}
  if(operation)return;
  if(code==='B004'&&action==='start'){selectProvider();return;}
  if(code==='B005'){
    if(action==='close')entrance();
    else if(action==='provider')begin(value);
    return;
  }
  if(code==='B006'){
    if(action==='other'){selectProvider();return;}
    if(action==='retry'){if(value)begin(value);else selectProvider();return;}
    if(!context)return;
    if(step==='challenge'&&action==='simulate'&&['popup','denied','offline','expired','mismatch'].includes(value)){
      stopped(value);return;
    }
    if(step==='challenge'&&action==='approve'){check(sensitive()?()=>withdraw(true):approved);return;}
    if(step==='approved'&&action==='continue')check(profile);
    return;
  }
  if(!context?.account)return;
  if(code==='B016'){
    if(action==='leave')selectProvider();
    else if(action==='relogin'){context.purpose='relogin';check(challenge);}
    else if(action==='logout'||action==='switch')change(action);
    else if(action==='withdraw')withdraw();
    return;
  }
  if(code!=='B017')return;
  if(action==='confirm-change'&&step===value&&['logout','switch'].includes(step)){
    selectProvider(step==='logout'?'logout':'switched');return;
  }
  if(action==='return'&&step==='reviewed'){check(profile);return;}
  if(action==='reauth'&&sensitive()&&!context.ready){check(challenge);return;}
  if(action==='withdraw-check'&&step==='rechecked'&&sensitive()&&context.ready){
    // Consume this UI confirmation immediately. No deletion endpoint exists here.
    context.ready=false;check(reviewed);
  }
}
function suspend(){
  if(!enabled||!context)return;
  if(sensitive())stopped('paused');else selectProvider('paused');
}
view.addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');
  if(button&&!button.disabled&&view.contains(button))act(button.dataset.action,button.dataset.value);
});
window.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&enabled&&!event.repeat){event.preventDefault();cancel();}
});
window.addEventListener('pagehide',suspend);
window.addEventListener('pageshow',event=>{if(event.persisted)suspend();});
window.addEventListener('blur',suspend);
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();});
if(enabled)selectProvider();
else view.textContent='지정된 로컬 검수 화면에서만 열 수 있어요.';
})();
