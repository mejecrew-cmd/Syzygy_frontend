'use strict';
// Dedicated loopback backend and ephemeral MongoDB. Browser requests cannot
// reach another host. QA authentication headers apply to the legacy seed only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {tmpdir}=require('node:os');
const {mkdtempDisposable}=require('node:fs/promises');
const {createRequire}=require('node:module');
const daily=path.resolve(__dirname,'..'),lab=path.resolve(daily,'../..');
const backend=createRequire(path.join(lab,'Syzygy_backend/package.json'));
const {runtimeEnv}=backend('./scripts/check-game-flow');
const {startServer}=backend('./services/httpRuntime');
const {loadRuntimeConfig}=backend('./config/runtime');
const {createLogger}=backend('./utils/operationalLogger');
const {samplePolicy}=backend('./domain/signupTrial');
const {UserModel}=backend('./models');
const {MongoMemoryReplSet}=createRequire(path.join(lab,'qa/package.json'))('mongodb-memory-server');
const {chromium}=require('playwright-core');
const base='http://127.0.0.1:47862';
const images=process.env.SCHEDULE_SCREENSHOTS;
const files=new Map([['/clock-test/',['text/html','<!doctype html><title>Clock fixture</title>']]]);
for(const [name,mime] of [['index.html','text/html'],['daily.js','text/javascript'],['daily.css','text/css']]){
  files.set('/daily-lab/'+(name==='index.html'?'':name),[mime,fs.readFileSync(path.join(daily,name),'utf8')]);
}
const start='/user/signup/trial/start',create='/user/googleLogin/createUser';
const paths=new Set(['POST '+start,'POST '+create,'GET /user/me','GET /daily/garden/catalog',
  'GET /daily/garden','GET /daily/wake','GET /daily/sleep','GET /daily/rewards',
  'POST /daily/wake','POST /daily/sleep']);
const reports=[],errors=[];
async function check(browser,target,server,qaSecret,plan){
  const {name,width,offsetMinutes:offset,wakeMinutes:wake,bedMinutes:bed,legacy}=plan;
  const date=plan.dst?'2027-03-14':'2027-03-02',prior=plan.dst?'2027-03-13':'2027-03-01';
  const utc=Date.parse(date+'T00:00:00Z');
  const local=mins=>utc+(mins-offset)*60000;
  // At 01:59 in New York the next wake is 05:00 daylight time, 121 minutes away.
  let now=plan.dst?Date.parse('2027-03-14T06:59:00Z'):local(wake-1);
  const untilWake=local(wake)-now;
  server.app.locals.clock=()=>new Date(now);
  const ctx=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',
    locale:'ko-KR',timezoneId:'America/New_York'});
  let account='';
  const calls=[];
  if(legacy){
    const seed=await UserModel.collection.insertOne({provider:'qa',subject:'clock-legacy-'+name,displayName:'QA',
      deactivated:false,registrationDate:new Date(now-86400000),days:[],diamonds:0,pDiamonds:0});
    account=String(seed.insertedId);
  }
  const mismatch={clock:false,user:false};
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==base||url.search||url.hash){errors.push('unexpected destination');return route.abort();}
    const asset=files.get(path);
    if(asset&&req.method()==='GET')return route.fulfill({status:200,contentType:asset[0]+'; charset=utf-8',body:asset[1]});
    const key=req.method()+' '+path;
    if(!paths.has(key)){errors.push('unexpected request '+key);return route.abort();}
    const headers=req.headers();
    assert.ok(!headers['x-qa-user-id']&&!headers['x-qa-auth-secret']);
    if(path.startsWith('/daily/'))assert.equal(headers['x-daily-account'],account);
    if(legacy)Object.assign(headers,{'x-qa-user-id':account,'x-qa-auth-secret':qaSecret});
    const response=await route.fetch({url:target+path,headers,maxRedirects:0});
    try{
      calls.push({path,method:req.method(),at:now,status:response.status()});
      if(mismatch.clock&&key==='GET /daily/wake'){
        const data=await response.json();data.clock.wakeMinutes++;
        return await route.fulfill({response,json:data});
      }
      if(mismatch.user&&key==='GET /user/me'){
        const data=await response.json();data.user._id='1'.repeat(24);
        return await route.fulfill({response,json:data});
      }
      return await route.fulfill({response});
    }finally{await response.dispose();}
  });
  const page=await ctx.newPage();page.setDefaultTimeout(5400);
  page.on('pageerror',err=>errors.push(err.message));
  const el=s=>page.locator(s);
  const btn=(action,value)=>el('[data-action="'+action+'"]'+(value?'[data-value="'+value+'"]':'')).first();
  const slot=name=>el('[data-slot="'+name+'"]');
  const ready=async screen=>{
    await el('#app[data-screen="'+screen+'"]').waitFor();
    await el('[data-action=tab]:enabled').first().waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  const shot=async id=>{
    if(images)await page.screenshot({path:path.join(images,name+'-'+id+'.png'),fullPage:true});
  };
  const getCount=endpoint=>calls.filter(x=>x.path==='/daily/'+endpoint&&x.method==='GET').length;
  const writes=()=>calls.filter(x=>x.path.startsWith('/daily/')&&x.method==='POST');
  const daily=async()=>{
    await page.goto(base+'/daily-lab/');await ready('C095');
    await btn('tab','day').click();await ready('day');
  };
  const phase=async (key,pattern)=>assert.match(await slot(key).innerText(),pattern);
  try{
    await page.goto(base+'/clock-test/');
    if(!legacy){
      account=await page.evaluate(async ({start,create,offset,wake,bed})=>{
        const post=async (url,data)=>{
          const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
          if(!response.ok)throw Error('signup fixture '+response.status);
          return response.json();
        };
        const {signupPolicy:p}=await post(start,{provider:'google',scenario:'birthday'});
        const {user}=await post(create,{signupRef:p.signupRef,termsAccepted:true,privacyAccepted:true,
          termsVersion:p.termsVersion,privacyVersion:p.privacyVersion,newsVersion:p.newsVersion,adsVersion:p.adsVersion,
          newsAccepted:false,adsAccepted:false,signupOffsetMinutes:offset,wakeMinutes:wake,bedMinutes:bed});
        return user._id;
      },{start,create,offset,wake,bed});
    }
    const simulated=Date.parse('2027-01-03T22:00:00Z');
    await page.clock.install({time:simulated});await page.clock.pauseAt(simulated+1000);
    if(plan.mealOnly){
      await page.goto(base+'/daily-lab/');await ready('C095');
      await btn('tab','meal').click();await ready('C025');
      assert.match(await el('.window').first().innerText(),/GMT−05:00/);
      assert.equal(await btn('mealEnter','breakfast').count(),0);
      await shot('01-before');
      now=local(wake);await page.clock.fastForward(untilWake+80);
      await el('.window').first().getByText(/GMT−04:00/).waitFor();
      assert.equal(await btn('mealEnter','breakfast').count(),0);await shot('02-after');
      now=local(420);await page.clock.fastForward((420-wake)*60000+80);
      await btn('mealEnter','breakfast').waitFor();await ready('C025');
      assert.equal(getCount('wake'),0);assert.equal(writes().length,0);await shot('03-breakfast');
      assert.deepEqual(calls.filter(x=>x.status!==200),[]);
      reports.push({name,width,calls});
      console.log('PASS',name,width,calls.length,'HTTP, no wake calls or writes');return;
    }
    await daily();
    await phase('wake',plan.wakePattern);await phase('wake',/예정/);
    await phase('breakfast',plan.foodPattern);await phase('bedtime',plan.bedPattern);
    assert.match(await el('.day').innerText(),plan.zonePattern);
    assert.equal(await btn('wakeEnter').count(),0);
    await btn('dates').click();assert.equal(await el('.dates-grid [aria-pressed=true]').getAttribute('data-value'),prior);
    await shot('01-before');
    const readBefore=getCount('wake');
    now=local(wake)-1;await page.clock.fastForward(untilWake-1);
    assert.equal(getCount('wake'),readBefore);assert.equal(await btn('wakeEnter').count(),0);
    now=local(wake);await page.clock.fastForward(80);await btn('wakeEnter').waitFor();await ready('day');
    const selected=await el('.dates-grid [aria-pressed=true]').getAttribute('data-value');
    assert.equal(selected,date);
    if(plan.dst)assert.match(await el('.day').innerText(),/GMT−04:00/);
    assert.equal(getCount('wake'),readBefore+1);assert.equal(writes().length,0);
    await phase('wake',/시작 가능/);await shot('02-after');
    if(wake>=420)await phase('breakfast',/시작 가능/);
    else await phase('breakfast',/예정/);
    await btn('dates').click();
    await btn('wakeEnter').click();await btn('wakeStart').waitFor();await ready('day');
    assert.deepEqual(writes().map(x=>x.path),['/daily/wake']);await phase('wake',/진행/);
    await shot('03-entered');

    now=local(bed)-60000;await daily();
    await phase('bedtime',/예정/);assert.equal(await btn('sleepEnter').count(),0);
    now=local(bed);await page.clock.fastForward(60080);
    await btn('sleepEnter').waitFor();await ready('day');await phase('bedtime',/시작 가능/);await shot('04-bedtime');
    await btn('sleepEnter').click();await btn('sleepClose').waitFor();await ready('day');
    assert.deepEqual(writes().map(x=>x.path),['/daily/wake','/daily/sleep']);
    if(!legacy){
      now=local(1440)-60000;await daily();
      now=local(1440);await page.clock.fastForward(60080);
      await el('.day').getByText(/2027-03-03 · 계정/).waitFor();await ready('day');
      await phase('wake',/예정/);
      assert.match(await el('.day').innerText(),/출석은 2027-03-02 기준/);
      const food=Math.max(wake,420);
      now=local(1440+food)-60000;await daily();
      await btn('tab','meal').click();await ready('C025');
      const breakfast=btn('mealEnter','breakfast');
      assert.equal(await breakfast.count(),0);
      assert.match(await el('.window').first().innerText(),plan.mealPattern);
      await shot('05-meals');
      now=local(1440+food);await page.clock.fastForward(60080);
      await breakfast.waitFor();await ready('C025');await shot('06-open-meal');
      assert.equal(writes().length,2);
      if(name==='early'){
        mismatch.clock=true;await btn('tab','day').click();await btn('refresh').last().waitFor();
        await el('.notice').waitFor();assert.equal(await btn('wakeEnter').count(),0);await shot('07-invalid');
        mismatch.clock=false;await daily();
        now=local(1440+539);await daily();mismatch.user=true;now=local(1440+540);await page.clock.fastForward(60080);
        await el('.notice').waitFor();assert.equal(await el('[data-slot]').count(),0);
      }
    }
    assert.deepEqual(calls.filter(x=>x.status!==200),[]);
    assert.equal(writes().length,2);
    reports.push({name,width,calls});
    console.log('PASS',name,width,calls.length,'HTTP',writes().length,'direct actions');
  }catch(e){
    console.error(name,'last calls',calls.slice(-4),'errors',errors,'state',await el('#app').getAttribute('data-screen'));
    throw e;
  }finally{await ctx.close();}
}
async function main(){
  if(!process.env.MONGOMS_SYSTEM_BINARY||process.env.MONGOMS_RUNTIME_DOWNLOAD!=='false')throw Error('Use local MongoDB.');
  const tmp=await mkdtempDisposable(path.join(tmpdir(),'uniz-schedule-browser-'));
  let mongo,server,browser;
  try{
    if(images)fs.mkdirSync(images,{recursive:true});
    mongo=await MongoMemoryReplSet.create({replSet:{count:1,ip:'127.0.0.1'}});
    const env={...await runtimeEnv(tmp.path,mongo.getUri('schedule-browser')),ALLOWED_ORIGINS:base};
    const config=loadRuntimeConfig(env);
    server=await startServer(config,{logger:createLogger('silent')});
    server.app.locals.signupTestPolicy=samplePolicy();
    const target='http://127.0.0.1:'+server.server.address().port;
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
      args:['--disable-background-networking','--disable-component-update','--no-first-run']});
    for(const plan of [
      {name:'early',width:390,offsetMinutes:345,wakeMinutes:375,bedMinutes:1352,
        zonePattern:/GMT\+05:45/,wakePattern:/06:15–09:00/,foodPattern:/07–11시/,bedPattern:/22:32–24:00/,mealPattern:/07:00 – 11:00.*GMT\+05:45/},
      {name:'late',width:320,offsetMinutes:-480,wakeMinutes:487,bedMinutes:1439,
        zonePattern:/GMT−08:00/,wakePattern:/08:07–09:00/,foodPattern:/08:07–11:00/,bedPattern:/23:59–24:00/,mealPattern:/08:07 – 11:00.*GMT−08:00/},
      {name:'legacy',width:1280,offsetMinutes:540,wakeMinutes:300,bedMinutes:1260,legacy:true,
        zonePattern:/GMT\+09:00/,wakePattern:/05–09시/,foodPattern:/07–11시/,bedPattern:/21–24시/}
    ])await check(browser,target,server,env.QA_TEST_AUTH_SECRET,plan);
    await server.close();server=null;
    const legacyConfig=loadRuntimeConfig({...env,APP_TIME_ZONE:'America/New_York',MONGODB_URI:mongo.getUri('schedule-dst')});
    server=await startServer(legacyConfig,{logger:createLogger('silent')});
    await check(browser,'http://127.0.0.1:'+server.server.address().port,server,env.QA_TEST_AUTH_SECRET,
      {name:'dst',width:412,offsetMinutes:-240,wakeMinutes:300,bedMinutes:1260,legacy:true,dst:true,
        zonePattern:/GMT−05:00/,wakePattern:/05–09시/,foodPattern:/07–11시/,bedPattern:/21–24시/});
    await check(browser,'http://127.0.0.1:'+server.server.address().port,server,env.QA_TEST_AUTH_SECRET,
      {name:'dstMeal',width:412,offsetMinutes:-240,wakeMinutes:300,legacy:true,dst:true,mealOnly:true});
    assert.deepEqual(errors,[]);
    if(images)fs.writeFileSync(path.join(images,'audit.json'),JSON.stringify(reports,null,2)+'\n');
    console.log('PASS total',reports.flatMap(r=>r.calls).length,'HTTP');
  }finally{
    try{await browser?.close();await server?.close();}
    finally{await mongo?.stop();await tmp.remove();}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
