(() => {
'use strict';
// Local UI rehearsal only. The selected provider is a scenario label.
// A QA profile check never authorizes a real OAuth operation or deletion.
const serverEntrance=location.search==='?signup=resume&unizOpening=review';
const resumeSignup=serverEntrance||location.search==='?signup=resume';
const enabled=['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&
  ['http:','https:'].includes(location.protocol)&&window.top===window&&
  location.pathname==='/entry-lab/'&&(!location.search||resumeSignup)&&!location.hash;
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
let context=null,operation=null,serial=0,screenTimer;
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
  clearInterval(screenTimer);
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
    '<div class="options">'+actions+'</div>'+
    btn('signup-trial','임시 서버에서 신규 가입','','quiet'));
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
    group(btn('cancel','취소'),btn('continue','계속하기','','primary'))+
    (context.purpose==='login'?btn('signup-practice','신규 가입 화면 연습','','quiet'):''));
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
async function readAccount(controller,expectedWallet=null){
  return (await readProfile(controller,expectedWallet)).id;
}
async function readProfile(controller,expectedWallet=null){
  const response=await fetch('/user/me',{method:'GET',mode:'same-origin',credentials:'same-origin',
    cache:'no-store',redirect:'error',signal:controller.signal});
  if(response.status===401||response.status===403)throw Error('expired');
  if(!response.ok)throw Error('offline');
  const record=(await response.json())?.user;
  // Never keep the user object. On a starter receipt, require a fresh wallet match.
  if(expectedWallet&&(record?.diamonds!==expectedWallet.free||record?.pDiamonds!==expectedWallet.paid))
    throw Error('walletChanged');
  if(record?.provider!=='qa'||record.deactivated===true||typeof record._id!=='string'||
    !/^[a-f0-9]{24}$/i.test(record._id))throw Error('invalid');
  return {id:record._id,free:record.diamonds,paid:record.pDiamonds,
    roster:Object.keys(roomIds).every(ae=>record.aes?.[ae]&&typeof record.aes[ae]==='object'&&!Array.isArray(record.aes[ae]))};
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

/* Signup rehearsals. The existing QA user only rehearses in memory. A new
 * account can be written exclusively on the explicit, opt-in trial server. */
const trialStart='/user/signup/trial/start',pendingPath='/user/signup/pending';
const launchKey='uniz.signup.launch.v1',emailFixture='trial@example.invalid';
const scenarios={birthday:'만 14세 생일 당일',eve:'생일 전날',failed:'확인 실패',expired:'확인 만료'};
const requiredVersions=['termsVersion','privacyVersion','newsVersion','adsVersion'];
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const virtualPolicy={region:'KR',termsVersion:'terms-demo',privacyVersion:'privacy-demo',
  newsVersion:'news-demo',adsVersion:'ads-demo',emailStatus:'none',resendAfterSeconds:0};
const newDraft=trial=>({trial,policy:null,terms:false,news:false,ads:false,
  wake:'07:00',bed:'22:00',offset:'',account:null});
const enrol=()=>context?.signup;
const validSignupRef=ref=>typeof ref==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ref);
const validAccount=id=>typeof id==='string'&&/^[a-f0-9]{24}$/i.test(id);
const signupHeader=(title,stage)=>heading(title,'signup-exit')+
  badge((enrol().trial?'임시 서버':'화면 연습')+' · '+stage);
const backNext=(action,label)=>group(btn('signup-back','이전'),btn(action,label,'','primary'));
const problem=message=>message?'<p role="alert" class="error">'+message+'</p>':'';
const ticks=()=>Math.floor(Date.now()/1000);
const two=n=>String(n).padStart(2,'0');
function clearLaunch(){
  try{sessionStorage.removeItem(launchKey);}catch{ /* A blocked store cannot be used to enter the game. */ }
}
function trialUnavailable(message='가입 검수용 서버를 확인할 수 없어요.'){
  interrupt();context=null;
  screen('B006','signup-unavailable',heading('가입 확인 중단','')+
    notice(message,'입장 화면에서 로그인 방법을 다시 선택하세요.','alert')+btn('other','입장 화면으로','','primary'));
}
function signupExit(){
  if(enrol()?.trial)clearLaunch();
  if(resumeSignup)history.replaceState(null,'',location.pathname);
  selectProvider();
}
async function requestSignup(signal,url,body){
  const response=await fetch(url,{method:body?'POST':'GET',credentials:'same-origin',mode:'same-origin',
    cache:'no-store',redirect:'error',signal,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok)throw Error(data?.error?.code||'offline');
  return data;
}
function parsePolicy(payload){
  const p=payload?.signupPolicy;
  if(p?.region!=='KR'||!['eligible','underage','unverified','expired'].includes(p.ageStatus)||
    !requiredVersions.every(key=>typeof p[key]==='string'&&p[key].length>0&&p[key].length<=128)||
    !validSignupRef(p.signupRef)||
    !['none','sent','verified','expired'].includes(p.emailStatus)||
    (p.email!=null&&p.email!==emailFixture))throw Error('invalid');
  return p;
}
async function capability(signal){
  const state=await requestSignup(signal,trialStart);
  if(state?.enabled!==true)throw Error('invalid');
  return state;
}
// Every async step belongs to one draft. Cancelling, leaving the tab or a
// subsequent attempt invalidates both reads and writes, even if abort is late.
async function runSignup(label,task,onSuccess,onError,opening=false){
  if(!enabled||operation||!enrol()||document.hidden)return;
  const draft=enrol(),actor=context.account,controller=new AbortController(),version=++serial;
  operation={controller,version};
  const timer=setTimeout(()=>controller.abort(),12000);
  screen(opening?'B010':'B006','checking',heading(opening?'게임 준비 중':'가입 확인 중','')+badge(label)+
    '<p role="status">결과를 기다리고 있어요.</p>'+btn('cancel','확인 중단'));
  const current=()=>operation?.version===version&&enrol()===draft&&!document.hidden;
  try{
    if(!draft.trial&&await readAccount(controller)!==actor)throw Error('mismatch');
    if(!current())return;
    const result=await task(controller.signal,draft);
    if(!current())return;
    if(controller.signal.aborted)throw Error('offline');
    operation=null;
    try{onSuccess(result);}catch{trialUnavailable();}
  }catch(e){
    if(!current())return;
    operation=null;
    if(['expired','invalid','mismatch','SIGNUP_REQUIRED','SIGNUP_CHANGED','ACCOUNT_EXISTS'].includes(e.message)){
      trialUnavailable(({expired:'인증 시간이 지났어요.',SIGNUP_REQUIRED:'가입 대기 시간이 지났어요.',
        ACCOUNT_EXISTS:'이미 가입한 계정이에요.',invalid:'검수 계정이나 가입 정보를 확인할 수 없어요.'})[e.message]||
        '계정이 달라져 이전 입력을 지웠어요.');return;
    }
    if(onError)onError(e.message);else trialUnavailable();
  }finally{clearTimeout(timer);}
}
function startSignup(trial,resume=false){
  if(trial){
    clearLaunch();
    context={purpose:'signup',provider:null,account:null};
  }
  context.signup=newDraft(trial);
  if(!trial){scenarioScreen();return;}
  runSignup('가입 환경 확인',async signal=>{
    const state=await capability(signal);
    if(state.finalizedSignupRef||state.accountId){
      if(!validSignupRef(state.finalizedSignupRef)||!validAccount(state.accountId))throw Error('invalid');
      if(await readAccount({signal})!==state.accountId)throw Error('mismatch');
      return {receipt:state};
    }
    if(!resume)return {};
    try{return {policy:parsePolicy(await requestSignup(signal,pendingPath))};}
    catch(e){
      // The opted-in entrance also serves a visitor without a pending signup.
      if(serverEntrance&&e.message==='SIGNUP_REQUIRED')return {};
      throw e;
    }
  },({policy,receipt})=>{
    if(receipt){
      const draft=enrol();
      draft.policy={signupRef:receipt.finalizedSignupRef,starter:receipt.starter};
      draft.account=receipt.accountId;draft.receiptOnly=true;
      draft.opening=receipt.openingEnabled===true;
      signedUp();
    }else if(policy)acceptPolicy(policy,emailStep);
    else signupProviders();
  });
}
function signupProviders(){
  screen('B005','signup-provider',signupHeader('새 계정으로 시작','모의 소셜 인증')+
    '<p>선택한 방법으로 임시 서버에서 가입 절차를 시험해요. 외부 계정에 연결하지 않아요.</p>'+
    '<div class="grid">'+Object.entries(providers).map(([id,label])=>btn('signup-provider',label,id)).join('')+'</div>'+
    btn('signup-exit','입장 화면으로'));
}
function scenarioScreen(){
  screen('B006','signup-scenario',signupHeader('연령 확인','국내 신규 가입')+
    notice(method()||'모의 소셜 인증','검수용 확인 결과를 선택하세요. 생년월일은 입력하지 않아요.')+
    Object.entries(scenarios).map(([key,label])=>btn('signup-scenario',label,key,key==='birthday'?'primary':'')).join('')+
    (enrol().trial?'':btn('signup-grace','탈퇴 유예 계정 확인','','quiet'))+btn('signup-back','이전'));
}
function beginScenario(scenario){
  const provider=context.provider;
  if(!Object.hasOwn(scenarios,scenario)||!Object.hasOwn(providers,provider))return;
  const trial=enrol().trial;
  context.signup=newDraft(trial);
  runSignup('연령 확인',async signal=>{
    if(!trial)return {...virtualPolicy,ageStatus:({birthday:'eligible',eve:'underage',failed:'unverified',expired:'expired'})[scenario]};
    const started=parsePolicy(await requestSignup(signal,trialStart,{provider,scenario}));
    const policy=parsePolicy(await requestSignup(signal,pendingPath));
    if(policy.signupRef!==started.signupRef)throw Error('SIGNUP_CHANGED');
    return policy;
  },policy=>acceptPolicy(policy,emailStep));
}
function ageStop(state){
  const denied=state==='underage',grace=state==='grace';
  const title=grace?'탈퇴 유예 중인 계정이에요.':denied?'국내에서는 만 14세부터 가입할 수 있어요.':
    state==='expired'?'연령 확인 시간이 지났어요.':'연령을 확인하지 못했어요.';
  screen('B008',state,signupHeader(grace?'계정 복구 안내':'가입 안내','가입 보류')+
    notice(title,grace?'기존 계정의 복구 여부를 먼저 확인하세요. 이 연습에서는 탈퇴 상태를 바꾸지 않아요.':
      '계정을 만들거나 첫 보상을 지급하지 않았어요.','alert')+
    (grace||denied?'':btn('signup-age-retry','다시 확인','','primary'))+btn('signup-exit','입장 화면으로'));
}
function acceptPolicy(policy,next,clearing=false){
  const draft=enrol(),prior=draft.policy;
  if(prior&&prior.signupRef!==policy.signupRef){trialUnavailable('다른 계정의 가입 요청이에요.');return;}
  if(draft.trial){
    if(!Object.hasOwn(providers,policy.provider)||(context.provider&&policy.provider!==context.provider)){
      trialUnavailable('로그인 방법이 달라져 이전 입력을 지웠어요.');return;
    }
    context.provider=policy.provider;
    draft.codeUntil=ticks()+Math.max(0,Math.min(600,Number(policy.emailExpiresInSeconds)||0));
  }
  if(draft.trial||prior!==policy)draft.waitUntil=ticks()+Math.max(0,Math.min(60,Number(policy.resendAfterSeconds)||0));
  draft.policy=policy;
  if(policy.ageStatus!=='eligible'){ageStop(policy.ageStatus);return;}
  if(prior&&requiredVersions.some(key=>prior[key]!==policy[key])){
    draft.terms=draft.news=draft.ads=false;
    consentStep('문서가 변경됐어요. 새 문서를 읽고 다시 선택해 주세요.');return;
  }
  if(!clearing&&prior?.emailStatus==='verified'&&policy.emailStatus!=='verified'){
    draft.news=draft.ads=false;
    emailStep('이메일 인증 상태가 변경됐어요. 다시 확인하거나 건너뛰세요.');return;
  }
  next();
}
function refreshPolicy(next,fail){
  runSignup('가입 정보 확인',async (signal,draft)=>draft.trial?
    parsePolicy(await requestSignup(signal,pendingPath)):draft.policy,policy=>acceptPolicy(policy,next),fail);
}
function mmss(n){return Math.floor(n/60)+':'+two(n%60);}
function emailTimer(){
  const draft=enrol(),resend=view.querySelector('[data-action="signup-send"]');
  if(!draft||!resend)return;
  const wait=Math.max(0,draft.waitUntil-ticks());
  resend.disabled=wait>0;
  resend.textContent=wait?'재발송까지 '+wait+'초':draft.policy.emailStatus==='none'?'인증번호 발송 연습':'다시 보내기';
  const result=view.querySelector('#email-remaining');
  if(result){
    const seconds=Math.max(0,draft.codeUntil-ticks());
    result.textContent=seconds?'남은 시간 '+mmss(seconds):'인증번호가 만료됐어요.';
    view.querySelector('[data-action="signup-verify"]').disabled=!seconds;
  }
}
function emailStep(message=''){
  const draft=enrol(),state=draft.policy.emailStatus,sent=state==='sent',verified=state==='verified';
  screen('B007','email',signupHeader('이메일 확인','1 / 3 · 선택 인증')+
    notice('가입 연령을 확인했어요','이메일은 본인 확인용이에요. 연결을 해제하거나 탈퇴할 때까지 사용해요. 건너뛰어도 가입할 수 있어요.','ok')+
    '<p>검수용 주소만 사용하며 메일을 보내지 않아요.</p>'+
    '<div class="pair"><span>'+emailFixture+'</span><strong>'+(verified?'인증됨':sent?'발송 연습':state==='expired'?'만료':'미인증')+'</strong></div>'+
    problem(message)+(verified?btn('signup-clear','이메일 선택 해제'):btn('signup-send','인증번호 발송 연습','','quiet'))+
    (sent?'<label class="field">인증번호 6자리 <small>검수 번호 123456</small>'+
      '<input id="signup-code" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="번호 입력"></label>'+
      '<small id="email-remaining">번호는 10분 동안 유효해요.</small>'+btn('signup-verify','인증번호 확인','','primary'):'')+
    backNext('signup-skip-email',verified?'동의 화면으로':'건너뛰기'));
  if(!verified){emailTimer();screenTimer=setInterval(emailTimer,1000);}
}
function emailAction(action){
  const code=view.querySelector('#signup-code')?.value;
  if(action==='verify'&&!/^\d{6}$/.test(code||'')){emailStep('인증번호 6자리를 입력해 주세요.');return;}
  runSignup('이메일 인증 확인',async (signal,draft)=>{
    const {policy}=draft;
    if(draft.trial)return parsePolicy(await requestSignup(signal,'/user/signup/trial/email',
      {signupRef:policy.signupRef,action,...(action==='verify'?{code}:{})}));
    if(action==='verify'&&(draft.codeUntil<=ticks()||policy.emailStatus!=='sent'))throw Error('SIGNUP_EMAIL_EXPIRED');
    if(action==='verify'&&code!=='123456')throw Error(++draft.codeErrors>=5?'SIGNUP_EMAIL_EXPIRED':'SIGNUP_EMAIL_CODE');
    return {...policy,emailStatus:({send:'sent',verify:'verified',clear:'none'})[action],resendAfterSeconds:action==='send'?60:0};
  },p=>{
    if(action==='send'){enrol().codeUntil=ticks()+600;enrol().codeErrors=0;}
    if(action==='clear')enrol().news=enrol().ads=false;
    acceptPolicy(p,action==='verify'?consentStep:emailStep,action==='clear');
  },error=>{
    if(error==='SIGNUP_EMAIL_CODE'){emailStep('번호가 일치하지 않아요. 다섯 번 틀리면 새 번호가 필요해요.');return;}
    if(error==='SIGNUP_AGE_REQUIRED'||error==='SIGNUP_UNDERAGE'){ageStop(error==='SIGNUP_UNDERAGE'?'underage':'expired');return;}
    if(error==='SIGNUP_EMAIL_EXPIRED'&&!enrol().trial)enrol().policy.emailStatus='expired';
    refreshPolicy(()=>emailStep(error==='SIGNUP_EMAIL_EXPIRED'?'번호가 만료됐어요. 새 번호를 요청해 주세요.':
      error==='SIGNUP_EMAIL_WAIT'?'잠시 후 다시 보내 주세요.':'결과를 다시 확인했어요. 인증 상태를 확인해 주세요.'));
  });
}

function checkLine(id,label,checked){
  return '<label class="check"><input type="checkbox" id="'+id+'" '+(checked?'checked':'')+'><span>'+label+'</span></label>';
}
function consentStep(message=''){
  const draft=enrol(),verified=draft.policy.emailStatus==='verified';
  screen('B008','consent',signupHeader('가입 동의','2 / 3 · 국내 만 14세 이상 확인')+
    problem(message)+'<div class="agreement">'+
    checkLine('agree-terms','[필수] 유니즈월드 이용약관에 동의합니다.',draft.terms)+
    btn('signup-document','이용약관 전문 보기','terms','link')+'</div>'+
    btn('signup-document','개인정보 처리방침 보기','privacy','quiet')+
    '<p>계정과 게임 진행을 위해 소셜 식별값, 연령 확인 결과, 시간대와 동의 이력을 처리해요. 처리방침 열람은 별도 동의로 기록하지 않아요.</p>'+
    '<div class="agreement">'+
    checkLine('agree-news','[선택] 소식 발송을 위한 이메일 정보 처리에 동의합니다.',draft.news)+
    checkLine('agree-ads','[선택] 이벤트와 상품 소식을 이메일로 받겠습니다.',draft.ads)+
    '<p>수신 동의를 철회하거나 탈퇴할 때까지 이메일과 동의 여부를 사용해요. 선택하지 않아도 가입할 수 있어요.</p>'+
    '<small>'+(verified?'인증된 검수 주소 · tr•••@example.invalid':'이메일 미인증')+' · 실제 발송은 없어요.</small></div>'+
    backNext('signup-schedule','시간대 설정'));
}
function readChoices(){
  const draft=enrol();
  draft.terms=view.querySelector('#agree-terms').checked;
  draft.news=view.querySelector('#agree-news').checked;
  draft.ads=view.querySelector('#agree-ads').checked;
}
const practiceCopy={
  terms:['임시 가입 검수 이용약관','이 환경은 가입 절차를 점검하기 위한 연습용입니다. 실제 서비스의 가입, 결제, 회원 탈퇴, 메일 발송을 제공하지 않습니다.',
    '가입 연습은 국내 만 14세 이상으로 확인된 모의 계정이 이용할 수 있습니다. 본인의 이름이나 연락처를 입력하지 마세요. 검수용 계정과 문서는 실제 서비스에서 사용할 수 없습니다.',
    '화면 연습은 이 창에서만 진행합니다. 임시 서버 검수에서는 연습 계정을 만들고 상태를 확인할 수 있습니다. 검수 도중 멈추거나 입장 화면으로 돌아갈 수 있습니다.'],
  privacy:['임시 검수 개인정보 처리 안내','모의 소셜 제공자와 확인 결과, 동의 판본과 선택, 시간대, 기상·취침 시각을 검수에 사용합니다. 생년월일과 실제 이메일은 받지 않습니다.',
    '화면 연습 정보는 입장 화면으로 돌아갈 때 지웁니다. 임시 서버에서 만든 연습 계정과 동의 이력은 임시 데이터베이스 안에서만 사용합니다.',
    '게임으로 이동할 때 이 탭에 연습 계정 식별자와 요청 시각을 임시로 기록합니다. 이메일 인증과 소식 신청은 선택이며 실제 전송은 없습니다.']
};
function documentStep(kind){
  if(!Object.hasOwn(practiceCopy,kind))return;
  const version=enrol().policy[kind+'Version'];
  // A reviewer can supply the internal manuscript at runtime. Keep drafts out
  // of the public game and never interpret the document as markup.
  const manuscript=document.getElementById('draft-'+kind)?.textContent.trim();
  const paragraphs=manuscript?manuscript.split(/\r?\n/):practiceCopy[kind];
  screen('B018','document',heading(kind==='terms'?'이용약관':'개인정보 처리방침','signup-back')+
    badge('한국어 · '+escapeHTML(version))+
    '<small>'+(manuscript?'내부 검토본 · 시행일 미정':'검수 환경 전용 문안 · 정식 시행 전')+' · 이전 판본 없음</small>'+
    '<article class="manuscript" tabindex="0" aria-label="문서 전문">'+paragraphs.map(line=>
      (/^(제\d+조 |\d+\. )/.test(line)?'<h2>'+escapeHTML(line)+'</h2>':'<p>'+escapeHTML(line)+'</p>')).join('')+'</article>'+
    btn('signup-back','가입 동의로 돌아가기','','primary'));
}
const fromTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
const gmt=n=>'GMT'+(n<0?'−':'+')+two(Math.floor(Math.abs(n)/60))+':'+two(Math.abs(n)%60);
const ranges=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;
const isOffset=value=>/^-?\d+$/.test(value)&&ranges(Number(value),-720,840);
function offsets(selected){
  const device=-new Date().getTimezoneOffset();
  const zones=new Set([...Array.from({length:27},(_,i)=>(i-12)*60),-570,-210,210,270,330,345,390,525,570,630,765]);
  if(ranges(device,-720,840))zones.add(device);
  if(isOffset(selected))zones.add(+selected);
  return '<option value="">시간대를 선택하세요</option>'+Array.from(zones).sort((a,b)=>a-b).map(n=>
    '<option value="'+n+'" '+(String(n)===selected?'selected':'')+'>'+gmt(n)+(n===device?' · 기기 시각':'')+'</option>').join('');
}
function localClock(){
  const draft=enrol(),display=view.querySelector('#localized');
  if(!display||!draft)return;
  const windows=view.querySelector('#daily-windows');
  if(windows){
    const wake=fromTime(draft.wake),bed=fromTime(draft.bed);
    const valid=ranges(wake,300,539)&&ranges(bed,1260,1439);
    windows.hidden=!valid;
    windows.textContent=valid?'아침 식사는 '+(wake<420?'07:00':draft.wake)+'부터 11:00 전까지, 재우기는 '+
      draft.bed+'부터 자정 전까지 시작할 수 있어요.':'';
  }
  if(!isOffset(draft.offset)){display.textContent='선택하면 현지 시각과 일과일이 표시돼요.';return;}
  const now=new Date(Date.now()+Number(draft.offset)*60000);
  const wake=fromTime(draft.wake);
  const local=now.toISOString();
  const day=new Date(now.getTime()-wake*60000);
  display.textContent='현지 시각 '+local.slice(0,10)+' '+local.slice(11,16)+
    (ranges(wake,300,539)?' · 일과일 '+day.toISOString().slice(0,10):'');
}
function readTimes(){
  const draft=enrol();
  draft.offset=view.querySelector('#signup-offset').value;
  draft.wake=view.querySelector('#signup-wake').value;
  draft.bed=view.querySelector('#signup-bed').value;
  const warning=view.querySelector('[role=alert]');
  if(warning){
    const error=scheduleError(draft);
    if(error)warning.textContent=error;else warning.remove();
  }
  localClock();
}
function scheduleStep(message=''){
  const {offset,wake,bed}=enrol();
  screen('B009','schedule',signupHeader('우리의 하루','3 / 3 · 시간대와 일과')+problem(message)+
    '<label class="field">계정 시간대<select id="signup-offset">'+offsets(offset)+'</select></label>'+
    '<small id="localized" aria-live="polite"></small>'+
    '<div class="grid"><label class="field">깨우기<input type="time" min="05:00" max="08:59" id="signup-wake" value="'+escapeHTML(wake)+'"><small>05:00 ~ 08:59</small></label>'+
    '<label class="field">재우기<input type="time" min="21:00" max="23:59" id="signup-bed" value="'+escapeHTML(bed)+'"><small>21:00 ~ 23:59</small></label></div>'+
    '<p class="daily-windows" id="daily-windows" aria-live="polite" hidden></p>'+
    '<p>선택한 시간대의 기상 시각에 일과와 출석의 기준일이 바뀌어요. 다른 지역으로 이동해도 같은 시간대를 사용해요.</p>'+
    backNext('signup-review','설정 확인'));
  localClock();screenTimer=setInterval(localClock,10000);
}
function scheduleError(draft){
  if(!isOffset(draft.offset))return '계정에 저장할 시간대를 선택해 주세요.';
  if(!ranges(fromTime(draft.wake),300,539))return '깨우기 시각은 05:00부터 08:59까지 선택해 주세요.';
  if(!ranges(fromTime(draft.bed),1260,1439))return '재우기 시각은 21:00부터 23:59까지 선택해 주세요.';
  return '';
}
const pair=(name,choice)=>'<div class="pair"><span>'+name+'</span><strong>'+escapeHTML(choice)+'</strong></div>';
function summary(draft){
  const y=v=>v?'동의':'미동의';
  return '<div class="choices">'+pair('로그인 · 언어',method()+' · 한국어')+
    pair('이메일 인증',draft.policy.emailStatus==='verified'?'tr•••@example.invalid':'건너뜀')+
    pair('소식용 정보 처리 / 광고 수신',y(draft.news)+' / '+y(draft.ads))+
    pair('시간대',gmt(Number(draft.offset)))+pair('깨우기 / 재우기',draft.wake+' / 당일 '+draft.bed)+
    '<small id="localized"></small></div>';
}
function reviewStep(message=''){
  const draft=enrol(),error=scheduleError(draft);
  if(error){scheduleStep(error);return;}
  screen('B009','review-signup',signupHeader('이 시간대로 가입할까요?','최종 확인')+
    problem(message)+summary(draft)+notice('선택한 시간대는 계정에 저장되며 변경할 수 없습니다.',
      '이 시간대의 '+draft.wake+'부터 다음 날 '+draft.wake+' 전까지가 한 일과일이에요.','alert')+
    group(btn('signup-back','다시 선택'),btn('signup-submit',draft.trial?'가입 완료':'가입 완료 연습','','primary')));
  localClock();screenTimer=setInterval(localClock,10000);
}

function signupBody({policy,terms,news,ads,offset,wake,bed}){
  const {signupRef,termsVersion,privacyVersion,newsVersion,adsVersion}=policy;
  // privacyAccepted is the legacy wire name for notice presentation only.
  return {signupRef,termsVersion,privacyVersion,newsVersion,adsVersion,termsAccepted:terms,
    privacyAccepted:true,newsAccepted:news,adsAccepted:ads,signupOffsetMinutes:Number(offset),
    wakeMinutes:fromTime(wake),bedMinutes:fromTime(bed)};
}
function signedUp(message=''){
  const draft=enrol();
  screen('B016','signed-up',signupHeader(draft.receiptOnly?'가입 기록을 찾았어요':draft.trial?'가입을 마쳤어요':'가입 연습을 마쳤어요','새로운 하루')+
    notice(draft.receiptOnly?'이 탭의 계정과 가입 기록이 일치해요':draft.trial?'새 검수 계정을 확인했어요':'입력 확인이 끝났어요',
      draft.trial?'같은 계정임을 한 번 더 확인한 뒤 게임으로 이동해요.':'계정을 만들거나 게임 기록을 변경하지 않았어요.','ok')+
    (draft.receiptOnly?'<p>다시 가입하지 않고 현재 계정으로 시작할 수 있어요.</p>':summary(draft))+problem(message)+
    (draft.trial?btn('signup-launch','게임으로','','primary'):btn('signup-member','회원 정보로','','primary'))+
    btn('signup-exit','입장 화면으로'));
  if(!draft.receiptOnly){localClock();screenTimer=setInterval(localClock,10000);}
}
function uncertain(){
  screen('B009','unconfirmed',signupHeader('가입 결과 확인','다시 확인')+
    notice('응답을 확인하지 못했어요','계정이 만들어졌을 수 있어요. 같은 가입 건의 결과만 다시 확인해 주세요.','alert')+
    btn('signup-result','결과 다시 확인','','primary'));
}
async function verifyAccount(signal,draft){
  const receipt=await capability(signal);
  if(!receipt.finalizedSignupRef&&!draft.account){
    // No account receipt. Only the original, still pending attempt may
    // return to explicit confirmation. A lookup never writes.
    return {pending:parsePolicy(await requestSignup(signal,pendingPath))};
  }
  if(receipt.finalizedSignupRef!==draft.policy.signupRef||
    (draft.account&&draft.account!==receipt.accountId))throw Error('mismatch');
  const actor=await readAccount({signal});
  if(actor!==receipt.accountId)throw Error('mismatch');
  if(draft.policy.starter&&!receipt.starter)throw Error('starterChanged');
  if(receipt.starter)validateStarter(receipt.starter,draft.starter||draft.policy.starter);
  if((draft.opening||serverEntrance)&&receipt.openingEnabled!==true)throw Error('opening');
  return {actor,starter:receipt.starter,opening:receipt.openingEnabled===true,world:receipt.worldEnabled===true};
}
function checkResult(launch=false){
  runSignup('같은 가입 건 확인',verifyAccount,account=>{
    if(account.pending){
      acceptPolicy(account.pending,()=>reviewStep('아직 가입 대기 중이에요. 확인 후 가입을 완료해 주세요.'));return;
    }
    enrol().account=account.actor;
    enrol().starter=account.starter;
    enrol().opening=account.opening;
    if(!launch){signedUp();return;}
    if(account.starter)readStarter();
    else if(account.opening)readOpening();
    else enterGame(account.actor);
  },launch?()=>signedUp('이어 갈 계정을 확인할 수 없어요. 다시 시도하세요.'):uncertain);
}
function enterGame(account,opening=false,world=false){
  try{
    const marker=JSON.stringify({accountId:account,issuedAt:Date.now()});
    sessionStorage.setItem(launchKey,marker);
    if(sessionStorage.getItem(launchKey)!==marker)throw Error('storage');
    const extra=opening?'&unizOpening=review&unizMeal=review'+(world?'&unizWorld=review':''):'';
    location.assign('../index.html?from=signup'+extra);
  }catch{
    if(opening)return openingFailure('storage');
    clearLaunch();signedUp('이 탭에서 입장 정보를 저장할 수 없어 멈췄어요. 브라우저 설정을 확인하세요.');
  }
}

// B03-03. A local trial can explicitly attach a versioned proposal at signup.
// The grant belongs to the server. A failed confirmation never triggers a second POST.
function validateStarter(offer,expected){
  if(offer?.ruleId!=='START'||offer.proposal!==true||!Number.isSafeInteger(offer.free)||offer.free<=0||
     typeof offer.version!=='string'||!/^[a-zA-Z0-9._-]{1,32}$/.test(offer.version)||
     (expected&&(expected.version!==offer.version||expected.free!==offer.free)))
    throw Error('starterChanged');
}
async function starterRequest(signal,draft,claim){
  const body=claim?JSON.stringify({signupRef:draft.policy.signupRef,version:draft.starter.version}):undefined;
  const response=await fetch('/user/signup/trial/starter',{signal,credentials:'same-origin',mode:'same-origin',
    cache:'no-store',redirect:'error',method:claim?'POST':'GET',body,headers:{
      'X-Daily-Account':draft.account,...(claim?{'Content-Type':'application/json'}:{})}});
  if(response.status===401||response.status===403)throw Error('expired');
  const result=await response.json();
  if(!response.ok)throw Error(result?.error?.code||'offline');
  if(result?.accountId!==draft.account||result.signupRef!==draft.policy.signupRef)throw Error('mismatch');
  validateStarter(result,draft.starter);
  const ok=n=>Number.isSafeInteger(n)&&n>=0;
  const granted=result.status==='granted';
  if(!ok(result.balance?.paid)||!ok(result.balance?.free)||
      (granted?(!ok(result.grantedAt)||!validSignupRef(result.receiptId)):
      (result.status!=='pending'||result.grantedAt!==null||result.receiptId!==null||claim)))
    throw Error('offline');
  return result;
}
function starterFailure(){
  screen('B010','starter-retry',signupHeader('첫 선물 확인','지급 내역 확인')+
    notice('잔액과 지급 내역을 확인하지 못했어요','같은 계정의 기록을 다시 확인해 주세요. 다시 조회할 때는 선물을 지급하지 않아요.','alert')+
    btn('signup-starter-read','다시 조회','','primary')+btn('signup-exit','입장 화면으로'));
}
function showStarter(result){
  const granted=result.status==='granted';
  const action=granted?'signup-starter-enter':'signup-starter-claim';
  screen('B010',granted?'starter-received':'starter-offer',
    signupHeader(granted?'첫 선물을 받았어요':'첫 선물이 도착했어요','가입 선물 검수안')+
    notice('무료 다이아 '+result.free+'개',granted?
      '지급 내역과 현재 잔액을 확인했어요. 다시 접속해도 같은 선물을 두 번 주지 않아요.':
      '가입한 계정에 한 번만 드려요. 지금 나가도 다음 입장에서 확인할 수 있어요.',granted?'ok':'')+
    pair('현재 무료 다이아',result.balance.free+'개')+pair('현재 유료 다이아',result.balance.paid+'개')+
    '<p>임시 서버에서만 적용하는 제안입니다.</p>'+
    btn(action,granted?'게임으로':'첫 선물 받기','','primary')+btn('signup-exit','입장 화면으로'));
}
function readStarter(action='read'){
  const draft=enrol();
  if(!draft?.trial||!draft.starter||!draft.account)return;
  runSignup('계정과 첫 지급 내역 대조',async signal=>{
    const current=await verifyAccount(signal,draft);
    if(current.actor!==draft.account||!current.starter||current.opening!==draft.opening)throw Error('mismatch');
    const issued=action==='claim'?await starterRequest(signal,draft,true):null;
    const result=await starterRequest(signal,draft,false);
    if(issued&&issued.receiptId!==result.receiptId)throw Error('starterChanged');
    if(action!=='read'&&result.status!=='granted')throw Error('offline');
    if(await readAccount({signal},result.balance)!==draft.account)throw Error('mismatch');
    return result;
  },result=>{
    if(draft.opening&&result.status==='granted'&&(action==='enter'||(action==='read'&&draft.receiptOnly))){
      draft.grant=result.receiptId;
      readOpening();
    }else if(action==='enter')enterGame(draft.account);
    else showStarter(result);
  },starterFailure);
}
// B010 is a read-only handoff. B01 previews never call this API. Unity records
// the first rendered scene and restores the five assignments from the server.
const roomIds={DOLBO:'ROOM-HYUK',SEYO:'ROOM-SEOK',KONO:'ROOM-NATHAN',KIKY:'ROOM-KENNY',AII:'ROOM-AITO'};
const clockTime=n=>two(Math.floor(n/60))+':'+two(n%60);
const amount=n=>Number.isSafeInteger(n)&&n>=0;
function languageLabel(){
  let selected;
  try{selected=localStorage.getItem('uniz-entrance-language');}catch{/* Same default as the game shell. */}
  if(!['ko','en'].includes(selected))selected=/^ko(-|$)/i.test(navigator.language)?'ko':'en';
  return selected==='ko'?'한국어':'English';
}
async function openingRead(signal,path,draft){
  const reply=await fetch(path,{signal,method:'GET',credentials:'same-origin',mode:'same-origin',
    redirect:'error',cache:'no-store',headers:{'X-Daily-Account':draft.account}});
  if(reply.status===401||reply.status===403)throw Error('expired');
  if(!reply.ok)throw Error('offline');
  return reply.json();
}
function validateOpening(draft,value){
  if(value?.accountId!==draft.account||value.signupRef!==draft.policy.signupRef)throw Error('mismatch');
  const {status,version,viewedAt,rooms}=value;
  if(!['unseen','seen','legacy','starterPending'].includes(status)||!Array.isArray(rooms)||
    (status==='legacy'?version!==null:!['qa-opening-v1','qa-opening-v2'].includes(version)))throw Error('opening');
  if(status==='seen'){
    if(!amount(viewedAt)||rooms.length!==5||new Set(rooms.map(r=>r?.ae)).size!==5||
      rooms.some(r=>!Object.hasOwn(roomIds,r?.ae)||roomIds[r.ae]!==r.roomId))throw Error('opening');
  }else if(viewedAt!==null||rooms.length!==0)throw Error('opening');
  if(status==='starterPending')throw Error('starterChanged');
}
async function checkBuild(signal){
  // Inspect only the generated shell's fixed build names. Never execute it or
  // follow a path supplied by the document when probing required files.
  try{
    const {gameFilesReady}=await import('../entrance-lab/engine.mjs');
    if(!await gameFilesReady(fetch,signal))throw Error();
  }catch{throw Error('build');}
}
async function openingSnapshot(signal,draft){
  const identity=await verifyAccount(signal,draft);
  if(!identity.opening||identity.actor!==draft.account)throw Error('mismatch');
  const gift=identity.starter?await starterRequest(signal,draft,false):null;
  if(gift&&(gift.status!=='granted'||(draft.grant&&gift.receiptId!==draft.grant)))throw Error('starterChanged');
  const wake=await openingRead(signal,'/daily/wake',draft);
  const garden=await openingRead(signal,'/daily/garden',draft);
  const c=wake?.clock;
  if(!ranges(c?.offsetMinutes,-720,840)||!ranges(c.wakeMinutes,300,539)||!ranges(c.bedMinutes,1260,1439)||
    !amount(c.opensAt)||!amount(garden?.revision)||!Array.isArray(garden.meal?.windows)||garden.meal.windows.length!==3||
    c.offsetMinutes!==garden.offsetMinutes||c.opensAt!==garden.wakeOpensAt||!/^\d{4}-\d{2}-\d{2}$/.test(wake.day))
    throw Error('clock');
  const value=await openingRead(signal,'/user/signup/trial/opening',draft);
  validateOpening(draft,value);
  const profile=await readProfile({signal},gift?.balance);
  if(profile.id!==draft.account)throw Error('mismatch');
  if(!profile.roster||!garden.stock||typeof garden.stock!=='object'||Array.isArray(garden.stock)||
    !Object.values(garden.stock).every(amount))throw Error('opening');
  if(!amount(profile.free)||!amount(profile.paid))throw Error('walletChanged');
  return {status:value.status,version:value.version,world:identity.world&&value.status!=='legacy',language:languageLabel(),day:wake.day,
    offset:c.offsetMinutes,wake:c.wakeMinutes,bed:c.bedMinutes,free:profile.free,paid:profile.paid,
    grant:gift?.receiptId??null};
}
function showOpening(snapshot,note=''){
  enrol().ready=snapshot;
  const first=snapshot.status==='unseen';
  const title=first?'첫 만남을 준비했어요':'다시 만나 반가워요';
  const detail=first?'냉장고 문 너머에서 다섯 친구가 기다려요. 첫 장면은 게임을 시작하면 열려요.':
    snapshot.status==='seen'?'다섯 친구에게 방을 배정했어요. 거실에서 이어서 놀아요.':'기존 계정의 진행 상태로 돌아가요.';
  screen('B010','opening-'+snapshot.status,signupHeader(title,'게임으로')+problem(note)+
    notice(first?'처음 시작':'이어 하기',detail,'ok')+
    '<section class="home-review" aria-label="게임 시작 전 확인">'+
    pair('현재 로그인',method()?method()+' · 검수 계정':'검수 계정 확인')+
    pair('표시 언어',snapshot.language)+
    pair('일과일',snapshot.day+' · '+gmt(snapshot.offset))+
    pair('깨우기 / 재우기',clockTime(snapshot.wake)+' / '+clockTime(snapshot.bed))+
    pair('다이아','무료 '+snapshot.free+' · 유료 '+snapshot.paid)+
    (snapshot.grant?pair('첫 선물','수령 확인'):'')+'</section>'+
    group(btn('signup-opening-back','돌아가기'),btn('signup-opening-enter',first?'게임 시작':'이어 하기','','primary')));
}
function openingFailure(reason){
  clearLaunch();
  const copy={build:'게임을 시작하는 데 필요한 파일을 불러오지 못했어요.',clock:'기상 시각과 오늘의 일과 정보가 일치하지 않아요.',
    walletChanged:'현재 잔액이 달라졌어요.',starterChanged:'첫 선물의 지급 내역을 확인하지 못했어요.',
    storage:'현재 브라우저에서 입장 정보를 저장할 수 없어요. 이 탭의 저장 설정을 확인해 주세요.'};
  screen('B010','opening-retry',signupHeader('입장 준비를 멈췄어요','다시 확인')+
    notice(copy[reason]||'게임 진행 기록을 확인하지 못했어요.','재시도하면 저장된 기록만 다시 확인해요.','alert')+
    btn('signup-opening-read','다시 조회','','primary')+btn('signup-exit','로그인 화면으로'));
}
function readOpening(launch=false){
  const draft=enrol();
  if(!draft?.trial||!draft.opening||!draft.account)return;
  const before=draft.ready;
  clearLaunch();
  runSignup(launch?'게임 파일과 계정 확인':'일과와 저장 기록 확인',async signal=>{
    if(launch)await checkBuild(signal);
    return openingSnapshot(signal,draft);
  },snapshot=>{
    if(!launch)return showOpening(snapshot);
    if(JSON.stringify(before)!==JSON.stringify(snapshot))return showOpening(snapshot,'저장 상태가 달라졌어요. 다시 확인해 주세요.');
    enterGame(draft.account,true,snapshot.world);
  },openingFailure,true);
}
function failedSignup(reason){
  switch(reason){
    case 'SIGNUP_UNDERAGE':ageStop('underage');return;
    case 'SIGNUP_AGE_REQUIRED':ageStop('expired');return;
    case 'SIGNUP_POLICY_CHANGED':
    case 'CONSENT_REQUIRED':
      enrol().terms=enrol().news=enrol().ads=false;
      refreshPolicy(()=>consentStep('동의 내역을 다시 확인해 주세요.'));return;
    case 'INVALID_SIGNUP_OFFSET':
    case 'INVALID_SIGNUP_SCHEDULE':scheduleStep('시간대와 일과를 다시 선택해 주세요.');return;
    default:uncertain();
  }
}
function submitSignup(){
  const draft=enrol();
  if(!draft.terms){consentStep('필수 약관을 확인해 주세요.');return;}
  if(scheduleError(draft)){scheduleStep(scheduleError(draft));return;}
  // Perform a fresh read before writing. A changed policy invalidates choices.
  refreshPolicy(()=>{
    if(!draft.trial){signedUp();return;}
    runSignup('임시 계정 생성',async signal=>{
      const response=await requestSignup(signal,'/user/googleLogin/createUser',signupBody(draft));
      if(!validAccount(response?.user?._id))throw Error('offline');
      return response.user._id;
    },account=>{draft.account=account;checkResult();},failedSignup);
  });
}
function signupBack(){
  const draft=enrol();
  if(!draft)return;
  switch(app.dataset.status){
    case 'signup-scenario':if(draft.trial)signupProviders();else{delete context.signup;approved();}return;
    case 'document':consentStep();return;
    case 'consent':readChoices();refreshPolicy(emailStep);return;
    case 'schedule':readTimes();refreshPolicy(consentStep);return;
    case 'review-signup':scheduleStep();return;
    default:signupExit();
  }
}
function signupAct(action,value){
  const draft=enrol(),step=app.dataset.status;
  if(action==='signup-back'){signupBack();return;}
  if(action==='signup-exit'){signupExit();return;}
  if(step==='signup-provider'&&action==='signup-provider'&&Object.hasOwn(providers,value)){
    context.provider=value;scenarioScreen();return;
  }
  if(step==='signup-scenario'){
    if(action==='signup-scenario')beginScenario(value);
    if(!draft.trial&&action==='signup-grace')ageStop('grace');
    return;
  }
  if(['expired','unverified'].includes(step)&&action==='signup-age-retry'){scenarioScreen();return;}
  if(step==='email'){
    if(action==='signup-skip-email')refreshPolicy(consentStep);
    else if(['signup-send','signup-verify','signup-clear'].includes(action))emailAction(action.slice(7));
    return;
  }
  if(step==='consent'){
    readChoices();
    if(action==='signup-document')documentStep(value);
    else if(action==='signup-schedule'){
      if(!draft.terms){consentStep('가입하려면 필수 이용약관에 동의해 주세요.');return;}
      refreshPolicy(scheduleStep);
    }
    return;
  }
  if(step==='schedule'&&action==='signup-review'){readTimes();reviewStep();return;}
  if(step==='review-signup'&&action==='signup-submit'){submitSignup();return;}
  if(step==='unconfirmed'&&action==='signup-result'){checkResult();return;}
  if(step==='opening-retry'&&action==='signup-opening-read'){readOpening();return;}
  if(['opening-unseen','opening-seen','opening-legacy'].includes(step)){
    if(action==='signup-opening-enter')readOpening(true);
    else if(action==='signup-opening-back')location.assign('/entrance-lab/?unizOpening=review');
    return;
  }
  if(step==='starter-retry'&&action==='signup-starter-read'){readStarter();return;}
  if(step==='starter-offer'&&action==='signup-starter-claim'){readStarter('claim');return;}
  if(step==='starter-received'&&action==='signup-starter-enter'){readStarter('enter');return;}
  if(step==='signed-up'){
    if(draft.trial&&action==='signup-launch'&&draft.account)checkResult(true);
    if(!draft.trial&&action==='signup-member'){delete context.signup;check(profile);}
  }
}
view.addEventListener('input',()=>{
  if(!enabled||!enrol())return;
  if(app.dataset.status==='schedule')readTimes();
  if(app.dataset.status==='consent'&&view.querySelector('#agree-terms').checked)view.querySelector('[role=alert]')?.remove();
});

function begin(provider){
  if(!Object.hasOwn(providers,provider))return;
  interrupt();context={provider,account:null,ready:false,purpose:'login'};
  check(challenge);
}
function cancel(){
  if(enrol()){
    if(operation||app.dataset.status.startsWith('starter-'))signupExit();
    else signupBack();
    return;
  }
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
  if(enrol()){signupAct(action,value);return;}
  if(code==='B004'&&action==='start'){selectProvider();return;}
  if(code==='B005'){
    if(action==='close')entrance();
    else if(action==='signup-trial')startSignup(true);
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
    if(step==='approved'&&action==='signup-practice'&&context.purpose==='login')check(()=>startSignup(false));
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
if(enabled&&resumeSignup)startSignup(true,true);
else if(enabled)selectProvider();
else view.textContent='지정된 로컬 검수 화면에서만 열 수 있어요.';
})();
