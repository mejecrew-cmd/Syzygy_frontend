'use strict';
// Dedicated loopback backend and ephemeral MongoDB. Browser requests cannot
// reach another host. No QA authentication headers or real account are used.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {tmpdir}=require('node:os');
const {mkdtempDisposable}=require('node:fs/promises');
const {createRequire}=require('node:module');
const entry=path.resolve(__dirname,'..'),lab=path.resolve(entry,'../..');
const backend=createRequire(path.join(lab,'Syzygy_backend/package.json'));
const {runtimeEnv}=backend('./scripts/check-game-flow');
const {startServer}=backend('./services/httpRuntime');
const {loadRuntimeConfig}=backend('./config/runtime');
const {createLogger}=backend('./utils/operationalLogger');
const {samplePolicy}=backend('./domain/signupTrial');
const {UserModel}=backend('./models');
const Receipt=backend('./models/RewardReceiptModel');
const {MongoMemoryReplSet}=createRequire(path.join(lab,'qa/package.json'))('mongodb-memory-server');
const {chromium}=require('playwright-core');
const fixtureBase='http://127.0.0.1:47861';
const launchKey='uniz.signup.launch.v1';
const images=process.env.SIGNUP_SCREENSHOTS;
const read=name=>fs.readFileSync(path.join(entry,name),'utf8');
function pageHtml(){
  const html=read('index.html');
  if(!process.env.SIGNUP_DRAFT_PATH)return html;
  const rows=fs.readFileSync(process.env.SIGNUP_DRAFT_PATH,'utf8').split(/\r?\n/);
  assert.equal(rows[51],'유니즈월드 이용약관');
  assert.equal(rows[101],'유니즈월드 개인정보 처리방침');
  assert.equal(rows[130],'화면별 약관과 개인정보 안내');
  function doc(type,content){
    const text=content.join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;');
    return '<div hidden id="draft-'+type+'">'+text+'</div>';
  }
  return html.replace('</body>',doc('terms',rows.slice(51,101))+doc('privacy',rows.slice(101,130))+'</body>');
}
const assets=new Map([
  ['/entry-lab/',['text/html',pageHtml()]],['/entry-lab/entry.css',['text/css',read('entry.css')]],
  ['/entry-lab/entry.js',['text/javascript',read('entry.js')]],
  // Navigation target only. Loading the WebGL player is a separate test.
  ['/index.html',['text/html','<p>Local handoff check</p>']]
]);
const pending='/user/signup/pending',start='/user/signup/trial/start',email='/user/signup/trial/email';
const starter='/user/signup/trial/starter';
const create='/user/googleLogin/createUser',profile='/user/me';
const api=new Set(['GET '+starter,'POST '+starter,'GET '+start,'POST '+start,'GET '+pending,'POST '+email,'POST '+create,'GET '+profile]);
const requests=[],errors=[],passed=[];
const pass=name=>{passed.push(name);console.log('PASS',name);};
async function smoke(browser,target,width){
  const ctx=await browser.newContext({viewport:{width,height:820},locale:'ko-KR',timezoneId:'Asia/Seoul',
    serviceWorkers:'block',acceptDownloads:false});
  const hooks={};
  const captured=[];
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),key=req.method()+' '+url.pathname;
    if(url.origin!==fixtureBase){errors.push('unexpected destination');return route.abort();}
    const file=assets.get(url.pathname);
    if(req.method()==='GET'&&file)return route.fulfill({status:200,contentType:file[0]+'; charset=utf-8',body:file[1]});
    if(!api.has(key)||url.search||req.headers()['x-qa-user-id']||req.headers()['x-qa-auth-secret']){
      errors.push('unexpected request '+key);return route.abort();
    }
    if(hooks.local){
      assert.equal(key,'GET '+profile);
      return route.fulfill({json:{user:{provider:'qa',_id:hooks.local,displayName:'must-not-display',diamonds:9876543}}});
    }
    if(hooks.dropBefore===key){hooks.dropBefore=null;return route.abort('connectionfailed');}
    const response=await route.fetch({url:target+url.pathname,maxRedirects:0});
    const status=response.status();
    const record={method:req.method(),path:url.pathname,status};
    captured.push(record);requests.push(record);
    if(key==='POST '+create)assert.deepEqual(Object.keys(req.postDataJSON()).sort(),
      ['signupRef','termsVersion','privacyVersion','adsVersion','newsVersion','privacyAccepted','termsAccepted',
      'newsAccepted','adsAccepted','signupOffsetMinutes','wakeMinutes','bedMinutes'].sort());
    if(hooks.next&&hooks.next.key===key){
      const fn=hooks.next.fn;hooks.next=null;
      return fn(route,response);
    }
    return route.fulfill({response});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(5500);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('popup',()=>errors.push('popup'));
  const el=selector=>page.locator(selector);
  const btn=(action,value)=>el('[data-action="'+action+'"]'+(value?'[data-value="'+value+'"]':'')).first();
  const idle=()=>el('#app[aria-busy=false]').waitFor();
  const click=async(action,value)=>{await btn(action,value).click();await idle();};
  const hit=(action,value)=>click('signup-'+action,value);
  async function check(status,screen){
    await idle();
    const actual=await el('#app').getAttribute('data-status');
    if(actual!==status)console.error('Expected',status,'got',actual,'last calls',captured.slice(-3),'errors',errors);
    assert.equal(actual,status);
    if(screen)assert.equal(await el('#app').getAttribute('data-screen'),screen);
    assert.doesNotMatch(await el('#view').innerHTML(),/must-not-display|9876543|[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  const shot=async name=>{
    if(!images)return;
    await page.screenshot({path:path.join(images,name+'.png'),fullPage:true});
  };
  const home=async (query='')=>{
    await page.goto(fixtureBase+'/entry-lab/'+query);
    if(!query)await check('choose','B005');
  };
  const begin=async (provider='google',scenario='birthday')=>{
    await home();await hit('trial');await check('signup-provider');
    await hit('provider',provider);await hit('scenario',scenario);
  };
  const choices=async()=>{
    await el('#agree-terms').check();
    await hit('schedule');await check('schedule','B009');
  };
  const review=async(offset='540')=>{
    await el('#signup-offset').selectOption(offset);await hit('review');await check('review-signup','B009');
  };
  const inject=(key,fn)=>{hooks.next={key,fn};};
  return {page,ctx,hooks,captured,el,btn,click,hit,check,shot,home,begin,choices,review,inject};
}
async function cases(browser,target,time){
  const records=()=>UserModel.collection.find({}).toArray();
  const count=()=>UserModel.countDocuments();
  {
    const {ctx,page,hooks,captured,home,click,hit,check,el,shot}=await smoke(browser,target,320);
    hooks.local='1'.repeat(24);
    await home('?external=1');assert.equal(await el('[data-action]').count(),0);
    await home();await click('provider','apple');await click('approve');await click('continue');await check('verified','B016');
    await click('withdraw');await click('reauth');await click('approve');await click('withdraw-check');await check('reviewed','B017');
    await home();await click('provider','twitter');await click('approve');await hit('practice');await hit('grace');
    await check('grace');await shot('01-grace');await hit('exit');
    await click('provider','tiktok');await click('approve');await hit('practice');await hit('scenario','birthday');
    await hit('skip-email');await el('#agree-terms').check();hooks.local='2'.repeat(24);
    await hit('schedule');await check('signup-unavailable');
    await home();await click('provider','google');await click('approve');await hit('practice');await hit('scenario','birthday');
    await hit('skip-email');await el('#agree-terms').check();await hit('schedule');
    await el('#signup-offset').selectOption('-480');await hit('review');await hit('submit');await check('signed-up');
    assert.equal(await el('[data-action=signup-launch]').count(),0);
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.equal(captured.length,0);assert.equal(await count(),0);await ctx.close();
    pass('320px local practice, four providers, withdrawal review, account change, no signup writes');
  }
  {
    const {ctx,begin,check,hit,el,shot,captured}=await smoke(browser,target,390);
    await begin('google','eve');await check('underage','B008');
    assert.match(await el('main').innerText(),/국내에서는 만 14세부터 가입할 수 있어요\./);
    await shot('02-eve');await hit('exit');await check('choose');
    await begin('apple','failed');await check('unverified');await shot('03-failed');await hit('age-retry');
    await hit('scenario','expired');await check('expired');await shot('04-expired');await hit('age-retry');
    await hit('scenario','birthday');await check('email','B007');await shot('05-birthday');
    assert.equal(await count(),0);assert.equal(await Receipt.countDocuments(),0);
    assert.ok(!captured.some(x=>x.path===create));await ctx.close();
    pass('390px server age eve, failed, expired and birthday retry without account or reward');
  }

  {
    const {ctx,page,check,el,begin,captured,hit,shot,choices,review,inject,btn}=await smoke(browser,target,412);
    await begin();await hit('skip-email');await check('consent','B008');
    for(const id of ['agree-terms','agree-news','agree-ads'])assert.ok(!await el('#'+id).isChecked());
    await hit('schedule');await check('consent');
    assert.match(await el('[role=alert]').innerText(),/필수/);await shot('06-missing-terms');
    await hit('document','privacy');await check('document','B018');
    if(process.env.SIGNUP_DRAFT_PATH)assert.match(await el('.manuscript').innerText(),/7\. 권리 행사와 피해 구제/);
    await shot('07-privacy');await page.keyboard.press('Escape');await check('consent');
    assert.equal(await el('#agree-terms').isChecked(),false);
    await el('#agree-terms').check();await hit('document','terms');
    if(process.env.SIGNUP_DRAFT_PATH)assert.match(await el('.manuscript').innerText(),/제13조/);
    await shot('08-terms');await hit('back');await check('consent');
    assert.equal(await el('#agree-terms').isChecked(),true);
    await hit('back');await check('email');await hit('skip-email');assert.equal(await el('#agree-terms').isChecked(),true);
    await shot('09-decline');await choices();
    await hit('review');await check('schedule');assert.match(await el('[role=alert]').innerText(),/시간대/);
    await el('#signup-offset').selectOption('345');
    await el('#signup-wake').fill('04:59');await hit('review');await check('schedule');
    assert.match(await el('[role=alert]').innerText(),/깨우기/);
    await el('#signup-wake').fill('05:00');await el('#signup-bed').fill('20:59');
    await hit('review');await check('schedule');assert.match(await el('[role=alert]').innerText(),/재우기/);
    await shot('10-invalid-bed');await el('#signup-bed').fill('23:59');await el('#signup-bed').blur();assert.equal(await el('[role=alert]').count(),0);assert.match(await el('#daily-windows').innerText(),/07:00부터 11:00 전까지.*23:59부터/);await shot('11-schedule');
    await hit('review');await check('review-signup');assert.match(await el('main').innerText(),/GMT\+05:45/);
    await hit('back');await hit('back');await check('consent');await choices();
    assert.equal(await el('#signup-offset').inputValue(),'345');assert.equal(await el('#signup-bed').inputValue(),'23:59');
    assert.equal(await count(),0);await review('345');await shot('12-confirm');
    inject('GET '+pending,async(route,response)=>{
      const data=await response.json();data.signupPolicy.termsVersion='qa-terms-v2';
      return route.fulfill({response,json:data});
    });
    await hit('submit');await check('consent');
    assert.ok(!await el('#agree-terms').isChecked());assert.equal(await count(),0);await shot('13-reconsent');
    await choicesAfterUpdate();
    async function choicesAfterUpdate(){
      // The injected display version is withdrawn on the next check. Both
      // transitions require a new affirmative choice.
      await el('#agree-terms').check();await hit('schedule');await check('consent');
      assert.ok(!await el('#agree-terms').isChecked());await choices();
    }
    await review('345');
    await btn('signup-submit').evaluate(b=>{b.click();b.click();});
    await check('signed-up','B016');await shot('14-signed');
    assert.equal(captured.filter(x=>x.path===create).length,1);assert.equal(await count(),1);
    const [record]=await records();
    assert.equal(record.signupOffsetMinutes,345);
    assert.equal(record.signupRecord.schedule.wakeMinutes,300);
    assert.equal(record.signupRecord.schedule.bedMinutes,1439);
    assert.equal(record.signupRecord.userEmail,null);
    assert.deepEqual(record.signupRecord.consents.map(x=>x.choice),['AGREE','DECLINE','DECLINE']);
    assert.equal(await page.evaluate(()=>sessionStorage.length),0);
    await page.evaluate(()=>{const original=Storage.prototype.setItem;window.resetStore=()=>Storage.prototype.setItem=original;
      Storage.prototype.setItem=()=>{throw Error('unavailable');};});
    await hit('launch');await check('signed-up');
    assert.match(await el('[role=alert]').innerText(),/저장/);await shot('15-blocked-storage');
    await page.evaluate(()=>window.resetStore());
    const next=page.waitForURL(fixtureBase+'/index.html?from=signup');
    await btn('signup-launch').click();await next;
    const mark=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),launchKey);
    assert.equal(mark.accountId,String(record._id));assert.ok(Math.abs(Date.now()-mark.issuedAt)<5000);
    assert.equal(await page.evaluate(()=>sessionStorage.length),1);await ctx.close();
    pass('412px docs preserve choices, missing terms, invalid schedule, GMT+05:45, reconsent, double click, storage block and handoff');
  }

  {
    const {page,ctx,begin,shot,check,el,home,hit,choices,review,inject,captured}=await smoke(browser,target,360);
    await begin('tiktok');await hit('send');await check('email');
    assert.ok(await el('[data-action=signup-send]').isDisabled());await shot('16-email');
    await home('?signup=resume');await check('email');assert.ok(await el('[data-action=signup-send]').isDisabled());
    for(let attempt=0;attempt<5;attempt++){
      await el('#signup-code').fill('654321');await hit('verify');await check('email');
    }
    assert.equal(await el('#signup-code').count(),0);await shot('17-locked-code');
    time.now+=61000;await home('?signup=resume');await hit('send');
    await el('#signup-code').fill('123456');await hit('verify');await check('consent');
    await el('#agree-news').check();await hit('back');await check('email');
    await hit('clear');await hit('skip-email');assert.ok(!await el('#agree-news').isChecked());
    time.now+=61000;await home('?signup=resume');await hit('send');
    await el('#signup-code').fill('123456');await hit('verify');await check('consent');
    await el('#agree-news').check();await el('#agree-terms').check();await hit('document','privacy');await hit('back');
    assert.equal(await el('#agree-news').isChecked(),true);assert.equal(await el('#agree-ads').isChecked(),false);
    await shot('18-optional-mail');await choices();await el('#signup-wake').fill('08:59');
    await el('#signup-bed').fill('21:00');await el('#signup-bed').blur();
    assert.match(await el('#daily-windows').innerText(),/08:59부터 11:00 전까지.*21:00부터/);await review('-720');
    inject('POST '+create,async(route,response)=>{assert.equal(response.status(),200);return route.fulfill({response,body:'{'});});
    await hit('submit');await check('unconfirmed');await shot('19-lost-reply');
    assert.equal(await count(),2);const after=captured.length;
    await hit('result');await check('signed-up');await shot('20-recovered');
    assert.deepEqual(captured.slice(after).map(x=>x.method+' '+x.path),['GET '+start,'GET '+profile]);
    assert.equal(captured.filter(x=>x.path===create).length,1);
    const saved=(await records()).find(x=>x.signupOffsetMinutes===-720);
    assert.equal(saved.signupRecord.schedule.wakeMinutes,539);assert.equal(saved.signupRecord.schedule.bedMinutes,1260);
    assert.equal(saved.signupRecord.userEmail.address,'trial@example.invalid');
    assert.deepEqual(saved.signupRecord.consents.map(x=>x.choice),['AGREE','AGREE','DECLINE']);
    inject('GET '+profile,async (route,response)=>{
      const data=await response.json();data.user._id='3'.repeat(24);
      return route.fulfill({response,json:data});
    });
    await hit('launch');await check('signup-unavailable');await shot('21-account-switch');
    assert.equal(await page.evaluate(()=>sessionStorage.length),0);
    assert.ok(!await el('[data-action=signup-launch]').count());await ctx.close();
    pass('360px resume, email lockout/retry/clear, optional consents independent, lost response GET only, changed profile blocks launch');
  }

  {
    const {ctx,page,begin,hit,choices,review,el,inject,check,shot,captured}=await smoke(browser,target,1280);
    await begin('apple');await hit('skip-email');await choices();await review('840');
    inject('GET '+pending,async (route,response)=>{
      const data=await response.json();data.signupPolicy.signupRef='1f00b1fc-7a73-4bdf-bab9-91317be9c90b';
      return route.fulfill({response,json:data});
    });
    await hit('submit');await check('signup-unavailable');assert.ok(!captured.some(r=>r.path===create));
    await begin('apple');await hit('send');time.now+=600000;
    await el('#signup-code').fill('123456');await hit('verify');await check('email');
    assert.equal(await el('#signup-code').count(),0);
    await hit('skip-email');await choices();await review('840');time.now+=300000;
    await hit('submit');await check('signup-unavailable');await shot('22-session-expired');
    assert.ok(!captured.some(r=>r.path===create));assert.equal(await count(),2);
    await begin('apple');await hit('skip-email');await choices();await review('840');
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await check('paused','B005');
    assert.equal(await el('#signup-offset').count(),0);
    await ctx.close();pass('1280px replacement session, expiring code, pending timeout and blur prevent submission');
  }

  {
    const {ctx,page,begin,hit,hooks,home,review,check,captured,shot,el,choices}=await smoke(browser,target,375);
    await begin('twitter');await hit('skip-email');await choices();await review('540');
    hooks.dropBefore='POST '+create;
    await hit('submit');await check('unconfirmed');
    assert.equal(await count(),2);
    const before=captured.length;
    await hit('result');await check('review-signup');
    assert.deepEqual(captured.slice(before).map(x=>x.method+' '+x.path),['GET '+start,'GET '+pending]);
    assert.match(await el('[role=alert]').innerText(),/대기/);
    await shot('23-still-pending');assert.equal(await count(),2);
    await hit('submit');await check('signed-up');
    assert.equal(await count(),3);const after=captured.length;
    await home('?signup=resume');await check('signed-up');
    assert.match(await el('main').innerText(),/가입 기록을 찾았어요/);
    assert.equal(await page.evaluate(()=>sessionStorage.length),0);
    assert.deepEqual(captured.slice(after).map(x=>x.method+' '+x.path),['GET '+start,'GET '+profile]);
    await shot('24-resumed');await page.reload();await check('signed-up');
    assert.equal(await count(),3);assert.equal(captured.filter(x=>x.path===create).length,1);
    assert.equal(await Receipt.countDocuments(),0);
    await ctx.close();pass('375px dropped before POST, matching pending review, explicit submit and receipt-only reload');
  }

}
async function starterCases(browser,target,app){
  // Existing trial accounts stay on their original policy, including no grant.
  app.locals.starterTestPolicy=backend('./domain/signupStarter').samplePolicy();
  const {ctx,page,begin,hit,home,check,choices,review,captured,inject,shot,el}=await smoke(browser,target,390);
  const claims=()=>captured.filter(x=>x.path===starter&&x.method==='POST').length;
  const actor=()=>UserModel.collection.findOne({'signupRecord.provider':'apple','signupRecord.schedule.wakeMinutes':420,
    signupOffsetMinutes:-300});
  await begin('apple');await hit('skip-email');await choices();await review('-300');
  await hit('submit');await check('signed-up');
  assert.equal((await actor()).diamonds,0);
  await hit('launch');await check('starter-offer','B010');
  await shot('25-offer');
  await hit('exit');await check('choose');
  assert.equal(claims(),0);assert.equal((await actor()).diamonds,0);
  await home('?signup=resume');await check('signed-up');await hit('launch');await check('starter-offer');
  inject('POST '+starter,(route,response)=>{
    assert.equal(response.status(),200);
    return route.fulfill({status:200,contentType:'application/json',body:'{'});
  });
  await hit('starter-claim');await check('starter-retry','B010');
  await shot('26-retry');
  assert.equal((await actor()).diamonds,30);assert.equal(claims(),1);
  const cutoff=captured.length;
  await hit('starter-read');await check('starter-received','B010');
  assert.ok(captured.slice(cutoff).every(x=>x.method==='GET'));
  assert.match(await el('main').innerText(),/30개/);
  await shot('27-received');
  await page.reload();await check('signed-up');
  await hit('launch');await check('starter-received');
  assert.equal(claims(),1);
  inject('GET '+starter,async(route,response)=>{
    const state=await response.json();
    state.balance.free++;
    return route.fulfill({json:state});
  });
  await hit('starter-enter');await check('starter-retry');
  assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),launchKey),null);
  await hit('starter-read');await check('starter-received');
  inject('GET '+starter,async(route,response)=>{
    const state=await response.json();
    state.receiptId='missing';
    return route.fulfill({json:state});
  });
  await hit('starter-enter');await check('starter-retry');
  assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),launchKey),null);
  await hit('starter-read');await check('starter-received');
  const nav=page.waitForURL('**/index.html?from=signup');
  await el('[data-action=signup-starter-enter]').click();await nav;
  assert.equal(claims(),1);assert.equal((await actor()).diamonds,30);
  await ctx.close();pass('390px START offer, exit, resume, lost grant response, read-only recovery, wallet mismatch and reconnect');
}
async function main(){
  const tmp=await mkdtempDisposable(path.join(tmpdir(),'uniz-signup-browser-'));
  let mongo,server,browser;
  try{
    if(images)fs.mkdirSync(images,{recursive:true});
    mongo=await MongoMemoryReplSet.create({replSet:{count:1,ip:'127.0.0.1'}});
    const config=loadRuntimeConfig({...await runtimeEnv(tmp.path,mongo.getUri('signup-browser')),ALLOWED_ORIGINS:fixtureBase});
    server=await startServer(config,{logger:createLogger('silent')});
    server.app.locals.signupTestPolicy=samplePolicy();
    const time={now:Date.now()};
    server.app.locals.clock=()=>new Date(time.now);
    const target='http://127.0.0.1:'+server.server.address().port;
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
      args:['--disable-background-networking','--disable-component-update','--no-first-run']});
    await cases(browser,target,time);
    await starterCases(browser,target,server.app);
    assert.deepEqual(errors,[]);
    const report={passed,requests};
    if(images)fs.writeFileSync(path.join(images,'audit.json'),JSON.stringify(report,null,2)+'\n');
    console.log('Passed',passed.length,'groups,',requests.length,'HTTP requests');
  }finally{
    try{await browser?.close();await server?.close();}
    finally{await mongo?.stop();await tmp.remove();}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
