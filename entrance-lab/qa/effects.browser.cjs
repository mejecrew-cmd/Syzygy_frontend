'use strict';
// Single local browser. The real AudioContext and the actual two WAVs run.
// Only the native source lifecycle is observed by this isolated test page.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {options,external}=require('./prepare-art.cjs');
const opts=options(),folder=external(opts.out);
const api=opts.playwright?require('node:module').createRequire(path.resolve(opts.playwright,'package.json')):require;
let chromium;
try{({chromium}=api('playwright-core'));}catch{({chromium}=api('playwright'));}
const server=require('./serve.cjs')({profile:'A',entry:opts.entry,art:opts.art});
const report={passed:false,checks:[],errors:[],external:[],requests:[],profileReads:0,starts:[]};
const check=title=>report.checks.push(title);
fs.mkdirSync(folder,{recursive:true});
let browser;
async function run(){
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  const base='http://127.0.0.1:'+server.address().port;
  const chrome=opts.chrome||process.env.CHROME_PATH||path.join(process.env.ProgramFiles||'','Google/Chrome/Application/chrome.exe');
  browser=await chromium.launch({headless:true,executablePath:fs.existsSync(chrome)?chrome:undefined,
    args:['--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync']});
  const context=await browser.newContext({viewport:{width:360,height:740},locale:'ko-KR',serviceWorkers:'block'});
  let blockSnow=false;
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==base||request.method()!=='GET'){
      report.external.push([request.method(),url.pathname]);
      return route.abort();
    }
    if(url.pathname==='/user/me')report.profileReads++;
    if(url.pathname.includes('/sfx/')){
      if(request.headers().cookie)report.errors.push('Cookie sent with local audio');
      report.requests.push(url.pathname);
      if(blockSnow&&url.pathname.endsWith('/SnowGust.wav'))return route.fulfill({status:404,body:''});
    }
    return route.continue();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(8500);
  page.on('pageerror',err=>report.errors.push(err.message));
  await page.addInitScript(()=>{
    window.stats={starts:[],stops:[],ended:[]};
    const p=AudioContext.prototype,make=p.createBufferSource;
    p.createBufferSource=function(){
      const node=make.call(this),start=node.start.bind(node),stop=node.stop.bind(node);
      node.start=(...args)=>{
        const data=node.buffer.getChannelData(0);
        let peak=0;
        for(const n of data)peak=Math.max(peak,Math.abs(n));
        start(...args);
        stats.starts.push({seconds:node.buffer.duration,peak,state:this.state,
          scene:document.querySelector('#story').dataset.scene});
      };
      node.stop=(...args)=>{stop(...args);stats.stops.push(node.buffer.duration);};
      node.addEventListener('ended',()=>stats.ended.push(node.buffer.duration));
      return node;
    };
  });
  const action=id=>page.locator('[data-action="'+id+'"]').first().click();
  const preview=()=>action('preview');
  const toggle=page.locator('#opening-sfx'),inner=page.locator('#story-sfx');
  const scene=id=>page.locator('#story[open][data-scene="'+id+'"]').waitFor();
  const starts=async n=>{
    if(n)await page.waitForFunction(expected=>stats.starts.length>=expected,n);
    const data=await page.evaluate(()=>stats.starts);
    assert.equal(data.length,n);
    for(const s of data){
      assert(['fridge','arrival'].includes(s.scene));
      assert.equal(s.state,'running');assert(s.peak>.0001);
      assert(Math.abs(s.seconds-(s.scene==='fridge'?0.788:1.584))<.001);
    }
    return data;
  };
  const stopped=async n=>assert.equal(await page.evaluate(()=>stats.stops.length),n);
  await page.goto(base+'/entrance-lab/');
  assert(!await toggle.isChecked());
  assert.equal(await page.getByRole('checkbox',{name:'오프닝 효과음'}).count(),1);
  await preview();await scene('fridge');assert(!await inner.isChecked());
  await action('next');await scene('arrival');await action('skip');
  await toggle.focus();await page.keyboard.press('Space');assert(await toggle.isChecked());
  await page.reload();assert(await toggle.isChecked());
  await page.evaluate(()=>{scrollTo(0,300);window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await page.evaluate(()=>document.querySelector('[data-action=preview]').click());
  await scene('fridge');await action('close');
  await starts(0);assert.deepEqual(report.requests,[]);
  check('Mute at start, keyboard opt-in, reload, scroll, persisted restore and synthetic click all silent');
  await preview();await scene('fridge');await starts(1);
  await action('next');await scene('arrival');await starts(2);await stopped(1);
  await action('language');await scene('arrival');await starts(2);
  assert.equal(await page.getByRole('checkbox',{name:'Opening sounds'}).count(),1);
  assert(await inner.isChecked());
  await inner.uncheck();await stopped(2);await inner.check();await starts(2);
  await action('next');await scene('key');await action('next');await scene('dinner');
  await action('next');await scene('rooms');await action('finish');
  await starts(2);assert.equal(report.profileReads,0);
  assert.equal(report.requests.length,2);
  check('Actual non-silent buffers on fridge and arrival only, language re-render, stop, 5-cut preview');
  await preview();await starts(3);
  await action('next');await starts(4);
  await action('prev');await starts(5);await stopped(4);
  await action('skip');await stopped(5);
  await preview();await starts(6);
  await page.keyboard.press('Escape');await stopped(6);
  await preview();await starts(7);await action('close');await stopped(7);
  assert.equal(report.requests.length,2);
  check('Replay, previous, skip, Escape, close, cached clips without repeat requests');
  await action('enter');await scene('fridge');await starts(8);
  await action('next');await starts(9);await action('skip');
  await page.locator('#story[data-stage=home]').waitFor();await stopped(9);
  await action('close');await action('enter');await page.locator('#story[data-stage=home]').waitFor();
  await starts(9);await action('close');
  assert.equal(report.profileReads,3);
  check('Verified QA visit plays once, skip rechecks the account, returning home is silent');
  await preview();await starts(10);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await stopped(10);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await starts(10);
  await preview();await starts(11);
  // Foreground Chromium does not reliably become hidden when CDP freezes
  // the target. Exercise the visibility listener directly, then independently
  // verify a real browser navigation hides the page and terminates playback.
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    try{document.dispatchEvent(new Event('visibilitychange'));}
    finally{delete document.hidden;}
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.locator('#story').waitFor({state:'hidden'});
  await stopped(11);await starts(11);
  check('Simulated page hide and visibility change stop playback, restoring does not replay');
  await preview();report.starts=await starts(12);
  await page.evaluate(()=>window.addEventListener('pagehide',()=>{
    sessionStorage.setItem('qa-pagehide-stop-count',String(stats.stops.length));
  },{once:true}));
  blockSnow=true;
  await page.reload();assert(await toggle.isChecked());
  const count=await page.evaluate(()=>{
    const n=sessionStorage.getItem('qa-pagehide-stop-count');
    sessionStorage.removeItem('qa-pagehide-stop-count');return n;
  });
  assert.equal(count,'12');await starts(0);
  check('Real reload during playback stops audio at pagehide and retains the opt-in without replay');
  await preview();await starts(1);
  const failure=page.waitForResponse(r=>r.url().endsWith('SnowGust.wav')&&r.status()===404);
  await action('next');await failure;await scene('arrival');
  await action('next');await scene('key');await starts(1);await action('skip');
  await toggle.uncheck();await page.reload();assert(!await toggle.isChecked());
  await preview();await scene('fridge');await action('next');await scene('arrival');await starts(0);
  assert.equal(report.requests.length,4);assert.equal(report.profileReads,3);
  check('Missing WAV allows story progression, muted preference persists across reload');
  assert.deepEqual(report.external,[]);assert.deepEqual(report.errors,[]);
  report.passed=true;
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  if(browser)await browser.close();
  server.close();
  fs.writeFileSync(path.join(folder,'effects-report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(report.passed?'PASS':'FAIL',report.checks.length,'checks',report.requests.length,'audio GETs',report.profileReads,'QA profile reads');
});
