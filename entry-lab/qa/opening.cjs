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
const {randomUUID}=require('node:crypto');
const {MongoMemoryReplSet}=createRequire(path.join(lab,'qa/package.json'))('mongodb-memory-server');
const {chromium}=require('playwright-core');

const {external,verifiedArt}=require('../../entrance-lab/qa/prepare-art.cjs');
const fixtureBase='http://127.0.0.1:47863';
const login='/entry-lab/?signup=resume&unizOpening=review',entryPage='/entrance-lab/?unizOpening=review';
const openingGame='/index.html?from=signup&unizOpening=review&unizMeal=review';
const prefix='uniz.signup.launch.v1',opening='/user/signup/trial/opening';
const start='/user/signup/trial/start',starter='/user/signup/trial/starter';
const images=external(process.env.OPENING_SCREENSHOTS);
const shellRoot=path.resolve(process.env.OPENING_GAME_DIR||path.join(entry,'..'));
const shell=fs.readFileSync(path.join(shellRoot,'index.html'),'utf8');
const names=['Web','Syzygy_frontend'].filter(n=>shell.includes('Build/'+n+'.loader.js'));
assert.equal(names.length,1);
const files=new Map(),heads=new Map();
for(const [area,sources] of [['entry-lab',['index.html','entry.css','entry.js']],
  ['entrance-lab',['index.html','entrance.css','engine.mjs','content.mjs','entrance.mjs','sfx/SnowGust.wav','sfx/FridgeKnock.wav']]]){
  for(const file of sources){
    const mime=({'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.wav':'audio/wav'})[path.extname(file)];
    files.set('/'+area+'/'+(file==='index.html'?'':file),[mime,fs.readFileSync(path.join(entry,'..',area,file))]);
  }
}
for(const [name,file] of verifiedArt(process.env.OPENING_ART_DIR,true))
  files.set('/entrance-lab/art/'+name,['image/webp',fs.readFileSync(file)]);
for(const [ext,mime] of Object.entries({'loader.js':'text/javascript','framework.js':'text/javascript','wasm':'application/wasm','data':'application/octet-stream'})){
  const file=names[0]+'.'+ext;
  const size=fs.statSync(path.join(shellRoot,'Build',file)).size;
  assert(size>0);heads.set('/Build/'+file,{'Content-Type':mime,'Content-Length':String(size)});
}
const allowed=new Set(['GET /user/me','GET '+start,'POST '+start,'GET /user/signup/pending','POST /user/googleLogin/createUser',
  'GET '+starter,'POST '+starter,'GET /daily/wake','GET /daily/garden','GET '+opening]);
const report={player:'Navigation target only. Local build files probed from disk. No Unity execution.',build:names[0],
  server:'Isolated trial Passport + temporary MongoDB',cases:[],http:{},probes:0,fixtureOpeningPosts:0,webOpeningPosts:0};
const errors=[];
async function exercise(browser,target,server,width){
  const small=width<500,legacy=width===1280,gift=width===390;
  const world=width===432;
  const game=openingGame+(world?'&unizWorld=review':'');
  if(world||legacy){
    server.app.locals.wardrobeTestPolicy=backend('./domain/wardrobe').samplePolicy();
    server.app.locals.roomLayoutTestPolicy=backend('./domain/roomLayoutTrial').samplePolicy();
  }else{
    delete server.app.locals.wardrobeTestPolicy;
    delete server.app.locals.roomLayoutTestPolicy;
  }
  const mark=name=>{report.cases.push(width+' '+name);console.log('PASS',width,name);};
  const activate=()=>server.app.locals.openingTestPolicy=backend('./domain/signupOpening').samplePolicy();
  if(legacy)delete server.app.locals.openingTestPolicy;else activate();
  if(gift)server.app.locals.starterTestPolicy=backend('./domain/signupStarter').samplePolicy();
  else delete server.app.locals.starterTestPolicy;
  const ctx=await browser.newContext({viewport:{width,height:850},locale:'ko-KR',timezoneId:'Asia/Seoul',hasTouch:small,
    isMobile:small,serviceWorkers:'block',acceptDownloads:false});
  const calls=[];
  let fault='',profile,last,probes=0;
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname,key=req.method()+' '+p;
    if(url.origin!==fixtureBase||url.hash){errors.push('unexpected destination');return route.abort();}
    if(req.method()==='GET'&&files.has(p)){
      const [contentType,body]=files.get(p);return route.fulfill({contentType,body});
    }
    if(key==='GET /index.html'){
      if(req.isNavigationRequest()){
        assert.equal(p+url.search,game);
        return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Handoff</title>'});
      }
      return route.fulfill({contentType:'text/html',body:shell});
    }
    if(req.method()==='HEAD'&&heads.has(p)){
      ++probes;++report.probes;
      if(fault==='build'&&p.endsWith('.wasm')){fault='';return route.fulfill({status:404});}
      return route.fulfill({status:200,headers:heads.get(p)});
    }
    if(key==='POST '+opening)++report.webOpeningPosts;
    if(!allowed.has(key)||url.search||req.headers()['x-qa-user-id']||req.headers()['x-qa-auth-secret']){
      errors.push('unexpected '+key);return route.abort();
    }
    if([starter,opening,'/daily/wake','/daily/garden'].includes(p))assert.equal(req.headers()['x-daily-account'],profile);
    const response=await route.fetch({url:target+p,maxRedirects:0});
    try{
      calls.push(key);report.http[key]=(report.http[key]||0)+1;
      const data=await response.json();
      if(!response.ok()&&p!=='/user/signup/pending')console.log('status',key,response.status(),data.error?.code);
      if(p==='/user/me'&&data.user)profile=data.user._id;
      if(p===opening){
        last=data;
        if(fault==='disconnect'){fault='';return route.abort('connectionfailed');}
        if(fault==='wrong'){fault='';return route.fulfill({json:{...data,accountId:'1'.repeat(24)}});}
        if(fault==='rooms'){fault='';return route.fulfill({json:{...data,rooms:data.rooms.slice(1)}});}
      }
      if(fault==='clock'&&p==='/daily/wake'){fault='';data.clock.wakeMinutes=90;return route.fulfill({json:data});}
      return route.fulfill({response});
    }finally{await response.dispose();}
  });
  const page=await ctx.newPage();page.setDefaultTimeout(8500);
  page.on('pageerror',()=>errors.push('browser exception'));
  const el=s=>page.locator(s);
  const tap=async(a,v)=>{
    const button=el('[data-action="'+a+'"]'+(v?'[data-value="'+v+'"]':'')).first();
    if(small)await button.tap();else await button.click();
  };
  const hit=(a,v)=>tap('signup-'+a,v);
  const step=async name=>{
    await el('#app[data-status="'+name+'"][aria-busy=false]').waitFor();
    assert.doesNotMatch(await el('#view').innerText(),/[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  const shot=async name=>page.screenshot({path:path.join(images,width+'-'+name+'.png'),fullPage:true});
  const marker=()=>page.evaluate(k=>sessionStorage.getItem(k),prefix);
  const home=async()=>{await page.goto(fixtureBase+entryPage);await el('#app:not([hidden])').waitFor();};
  const preview=async()=>{
    const before=calls.length;
    await home();await tap('preview');
    await el('#story[open] #story-art[data-image=ready],#story[open] #story-art img').first().waitFor();
    await tap('next');await tap('skip');
    assert.equal(calls.length,before);
  };
  const visit=async()=>{
    await tap('enter');await page.waitForURL(fixtureBase+login);
  };
  const signed=async()=>{await step('signed-up');await hit('launch');};
  const receipt=()=>UserModel.collection.findOne({_id:new UserModel.base.Types.ObjectId(profile)});
  try{

    if(legacy){await page.goto(fixtureBase+'/entry-lab/');await hit('trial');}
    else{
      await preview();await visit();
      mark('guest preview independent of signup, B01 leads to server mode');
    }
    await step('signup-provider');
    await hit('provider',gift?'apple':'google');await hit('scenario','birthday');await step('email');
    await hit('skip-email');await step('consent');await el('#agree-terms').check();await hit('schedule');await step('schedule');
    await el('#signup-offset').selectOption('345');await el('#signup-wake').fill('07:11');await el('#signup-bed').fill('22:27');
    await hit('review');await step('review-signup');await hit('submit');await step('signed-up');
    if(legacy){activate();await preview();await visit();await signed();}
    else await hit('launch');
    if(gift){
      await step('starter-offer');assert.equal((await receipt()).diamonds,0);
      await hit('starter-claim');await step('starter-received');await hit('starter-enter');
    }
    const initial=legacy?'opening-legacy':'opening-unseen';
    await step(initial);assert.equal(await marker(),null);
    const copy=await el('#view').innerText();
    assert.match(copy,/07:11/);assert.match(copy,/22:27/);assert.match(copy,/GMT\+05:45/);
    assert.equal((await receipt()).diamonds,gift?30:0);
    assert.equal((await receipt()).signupOpening,undefined);assert.equal(report.webOpeningPosts,0);
    await shot('before');
    mark(legacy?'existing account restores directly without retroactive grant':'first visit readiness, language, schedule and starter state');
    if(!legacy){
      fault='clock';await hit('opening-enter');await step('opening-retry');assert.equal(await marker(),null);
      await hit('opening-read');await step(initial);
      fault='build';await hit('opening-enter');await step('opening-retry');assert.match(await el('#view').innerText(),/파일/);
      await shot('missing-build');assert.equal(await marker(),null);await hit('opening-read');await step(initial);
      fault='disconnect';await hit('opening-enter');await step('opening-retry');assert.equal(await marker(),null);
      await hit('opening-read');await step(initial);
      assert.equal((await receipt()).signupOpening,undefined);
      mark('invalid daily clock, missing build and lost opening response never mark seen');
    }
    const launch=async()=>{
      const before=probes;
      await hit('opening-enter');await page.waitForURL(fixtureBase+game);
      assert.equal(probes-before,4);
      const token=JSON.parse(await marker());
      assert.deepEqual(Object.keys(token).sort(),['accountId','issuedAt']);
      assert.equal(token.accountId,profile);
      assert.ok(Math.abs(Date.now()-token.issuedAt)<30000);
    };
    if(world){
      delete server.app.locals.roomLayoutTestPolicy;
      await hit('opening-enter');await step('opening-unseen');assert.equal(await marker(),null);
      server.app.locals.roomLayoutTestPolicy=backend('./domain/roomLayoutTrial').samplePolicy();
      await hit('opening-enter');await step('opening-unseen');assert.equal(await marker(),null);
      mark('reconfirm current world availability before launch');
    }
    await launch();
    mark('only explicit start navigates with fresh same-tab marker and four build probes');
    if(!legacy){
      assert.equal(last.status,'unseen');
      // Fixture agent stands in for Unity after navigation. It alone may record a view.
      const r=await ctx.request.post(target+opening,{headers:{Origin:fixtureBase,'X-Daily-Account':profile},maxRedirects:0,
        data:{action:'view',accountId:profile,signupRef:last.signupRef,version:last.version,requestId:randomUUID()}});
      ++report.fixtureOpeningPosts;if(!r.ok())console.log('Fixture rejected',(await r.json()).error?.code);assert.equal(r.status(),200);
      const seen=await r.json();assert.equal(seen.status,'seen');assert.equal(seen.rooms.length,5);await r.dispose();
      const previous=await receipt();
      await preview();await visit();await signed();await step('opening-seen');await shot('after');
      assert.equal(await marker(),null);
      assert.deepEqual((await receipt()).signupOpening,previous.signupOpening);
      assert.equal((await receipt()).diamonds,previous.diamonds);
      mark('replay independent, return skips received gift and restores five room assignments');
      fault='rooms';await hit('opening-enter');await step('opening-retry');assert.equal(await marker(),null);
      await hit('opening-read');await step('opening-seen');
      fault='wrong';await hit('opening-enter');await step('signup-unavailable');assert.equal(await marker(),null);
      await preview();await visit();await signed();await step('opening-seen');await launch();
      assert.deepEqual((await receipt()).signupOpening,previous.signupOpening);
      mark('partial room response and account mismatch blocked, explicit reconnection');
    }
    assert.equal(calls.filter(x=>x==='POST '+starter).length,gift?1:0);
    assert.equal(calls.filter(x=>x==='POST /user/googleLogin/createUser').length,1);
  }catch(e){
    console.error('State',width,await el('#app').count()?await el('#app').getAttribute('data-status'):'handed off',
      'last requests',calls.slice(-6),'issue',errors.slice(-3));
    throw e;
  }finally{await ctx.close();}
}
async function main(){
  if(!process.env.MONGOMS_SYSTEM_BINARY||process.env.MONGOMS_RUNTIME_DOWNLOAD!=='false')throw Error('Local MongoDB only');
  const tmp=await mkdtempDisposable(path.join(tmpdir(),'uniz-signup-browser-'));
  let mongo,server,browser;
  try{
    if(images)fs.mkdirSync(images,{recursive:true});
    mongo=await MongoMemoryReplSet.create({replSet:{count:1,ip:'127.0.0.1'}});
    const config=loadRuntimeConfig({...await runtimeEnv(tmp.path,mongo.getUri('signup-browser')),ALLOWED_ORIGINS:fixtureBase});
    server=await startServer(config,{logger:createLogger('silent')});
    server.app.locals.signupTestPolicy=samplePolicy();
    const time={now:Date.parse('2026-12-27T09:00:00+05:45')};
    server.app.locals.clock=()=>new Date(time.now);
    const target='http://127.0.0.1:'+server.server.address().port;
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
      args:['--disable-background-networking','--disable-component-update','--no-first-run']});
    for(const w of [390,432,320,1280])await exercise(browser,target,server,w);
    assert.deepEqual(errors,[]);
    assert.equal(report.webOpeningPosts,0);
    if(images)fs.writeFileSync(path.join(images,'audit.json'),JSON.stringify(report,null,2)+'\n');
    console.log('Passed',report.cases.length,'groups,',Object.values(report.http).reduce((x,y)=>x+y,0),'web HTTP requests');
  }finally{
    try{await browser?.close();await server?.close();}
    finally{await mongo?.stop();await tmp.remove();}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
