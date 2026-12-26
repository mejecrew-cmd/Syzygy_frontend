'use strict';
// Manual low-memory pass. This harness never serves Unity, real users, network assets or a database.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const serve=require('./serve.cjs');
const {options,external,verifiedArt,digest}=require('./prepare-art.cjs');
const opts=options();
const api=opts.playwright?
  require('node:module').createRequire(path.resolve(opts.playwright,'package.json')):require;
let chromium;
try{({chromium}=api('playwright-core'));}catch{({chromium}=api('playwright'));}
const here=external(opts.out),shots=path.join(here,'captures');
const art=opts['no-art']?null:opts.art;
if(art)assert.equal(verifiedArt(art,true).size,10,'Expected ten SHA-checked review images');
fs.mkdirSync(shots,{recursive:true});
const user=n=>({user:{provider:'qa',_id:String(n).repeat(24),deactivated:false,displayName:'PRIVATE_FIXTURE',diamonds:192871}});
const report={mode:art?'verified-images':'fallback-only',artChecks:[],screens:[],widths:[],checks:[],errors:[],external:[],profileReads:0,head:[]};
const server=serve({profile:'A',art,entry:opts.entry});
let browser;
async function run(){
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const chrome=opts.chrome||process.env.CHROME_PATH||(process.env.ProgramFiles?path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'):'');
  browser=await chromium.launch({headless:true,executablePath:fs.existsSync(chrome)?chrome:undefined,
    args:['--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync']});
  const ctx=await browser.newContext({viewport:{width:360,height:740},locale:'ko-KR',
    deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(15000);
  let profile=1, failArt=false, hold=false, release, pending;
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base || !['GET','HEAD'].includes(req.method())){
      report.external.push(url.origin+url.pathname);
      return route.abort();
    }
    if(url.pathname==='/user/me'){
      report.profileReads++;
      const id=profile;
      if(hold){
        hold=false;
        pending=new Promise(ok=>{release=ok;});
        await pending;
      }
      try{
        return await route.fulfill({status:id?200:401,json:id?user(id):{}});
      }catch{ return; } // cancelled request
    }
    if(req.method()==='HEAD')report.head.push(url.pathname);
    if(failArt&&url.pathname.startsWith('/entrance-review-art/'))return route.fulfill({status:404,body:''});
    return route.continue();
  });
  page.on('pageerror',e=>report.errors.push(e.message));
  const start=async()=>{
    await page.goto(base+'/entrance-lab/');
    await page.locator('#app').waitFor();
  };
  const modal=kind=>page.locator('#story[open][data-stage="'+kind+'"]').waitFor();
  const click=action=>page.locator('button[data-action="'+action+'"]:visible').first().click();
  const heading=()=>page.locator('#story-title').innerText();
  const pos=()=>page.evaluate(()=>scrollY);
  // A completed request can still be undecoded or have failed. Check the actual
  // screenshot against the decoded, same-origin source, including its CSS crop.
  const ready=async()=>{
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('figure img')].map(img=>img.decode().catch(()=>{})));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await page.waitForFunction(()=>!document.querySelector('figure[data-image=loading]'));
    await page.evaluate(async()=>{
      await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getTiming().iterations)).map(a=>a.finished.catch(()=>{})));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
  };
  const frame=async(selector,file,fallback)=>{
    await page.waitForFunction(({selector,state})=>{
      const target=document.querySelector(selector);
      return target?.dataset.image===state;
    },{selector,state:fallback?'fallback':'ready'},{timeout:11500});
    return page.evaluate(({selector,file,fallback})=>{
      const region=document.querySelector(selector);
      if(!region||region.dataset.file!==file)throw Error('Unexpected scene artwork '+selector);
      const visible=node=>{
        if(!node)throw Error('Missing element '+selector);
        const r=node.getBoundingClientRect(),s=getComputedStyle(node);
        const x=r.x+r.width/2,y=r.y+r.height/2;
        if(r.width<=1||r.height<=1||r.y<-1||r.bottom>innerHeight+1||r.x<-1||r.right>innerWidth+1||
          s.visibility!=='visible'||parseFloat(s.opacity)<.95||!node.contains(document.elementFromPoint(x,y)))
          throw Error('Not visibly inside viewport '+selector+' '+node.tagName);
      };
      visible(region);
      if(fallback){
        const caption=region.querySelector('figcaption');
        visible(caption);
        if(region.querySelector('img')||!caption.innerText.includes(region.dataset.alt))
          throw Error('No accessible fallback for '+selector);
      }else{
        const image=region.querySelector('img');
        visible(image);
        if(!image.complete||!image.naturalWidth||!image.naturalHeight||
           new URL(image.currentSrc).pathname!=='/entrance-review-art/'+file||image.alt!==region.dataset.alt)
          throw Error('Wrong image source '+selector);
      }
      if(selector==='#portrait'){
        visible(document.querySelector('#pair'));visible(document.querySelector('#bio'));
        visible(document.querySelector('#members [aria-pressed=true]'));
        if(document.querySelector('#app').dataset.member!=='AII'||!document.querySelector('#bio').innerText.includes('아이토'))
          throw Error('Selected member biography is missing');
      }
      if(selector==='#story-art'){
        visible(document.querySelector('#story-title'));
        visible(document.querySelector('#story-body'));
      }
      return {selector,file,fallback};
    },{selector,file,fallback});
  };
  const pixels=async(buffer,selector)=>{
    const stats=await page.evaluate(async({png,selector})=>{
      const bytes=Uint8Array.from(atob(png),s=>s.charCodeAt(0));
      const snapshot=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const image=document.querySelector(selector+' img');
      const r=image.getBoundingClientRect(),style=getComputedStyle(image);
      const width=Math.round(r.width),height=Math.round(r.height);
      const paint=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
      const scale=(style.objectFit==='contain'?Math.min:Math.max)(width/image.naturalWidth,height/image.naturalHeight);
      const dw=image.naturalWidth*scale,dh=image.naturalHeight*scale;
      const [x,y]=style.objectPosition.split(' ').map(n=>parseFloat(n)/100);
      paint.drawImage(image,(width-dw)*x,(height-dh)*y,dw,dh);
      const expected=paint.getImageData(0,0,width,height).data;
      paint.clearRect(0,0,width,height);
      paint.drawImage(snapshot,r.x,r.y,r.width,r.height,0,0,width,height);
      snapshot.close();
      const actual=paint.getImageData(0,0,width,height).data;
      // Block means tolerate fractional device pixels and texture downsampling.
      let samples=0,delta=0,dark=0,darkDelta=0;
      for(let row=8;row<height-12;row+=4){
        for(let col=8;col<width-12;col+=4){
          const diff=[0,0,0],rgb=[0,0,0];
          let n=0;
          for(let j=0;j<4;j++)for(let i=0;i<4;i++){
            const p=((row+j)*width+col+i)*4;
            if(expected[p+3]<240)continue;
            n++;
            for(let k=0;k<3;k++){
              diff[k]+=expected[p+k]-actual[p+k];
              rgb[k]+=expected[p+k];
            }
          }
          if(n<8)continue;
          const error=diff.reduce((sum,d)=>sum+Math.abs(d),0)/(n*3);
          delta+=error;samples++;
          if(Math.min(...rgb)/n<165){dark++;darkDelta+=error;}
        }
      }
      const mean=(d,n)=>Math.round(d/Math.max(1,n)*100)/100;
      return {samples,dark,meanDelta:mean(delta,samples),darkDelta:mean(darkDelta,dark)};
    },{png:buffer.toString('base64'),selector});
    assert(stats.samples>100&&stats.dark>20&&stats.meanDelta<=19&&stats.darkDelta<=30,
      'Image pixels missing or mismatched '+selector+' '+JSON.stringify(stats));
    return stats;
  };
  const capture=async(name,fullPage=false,subject=null)=>{
    const file=name+'.png';
    await ready();
    const spot=subject?await frame(...subject,failArt||!art):null;
    const buffer=await page.screenshot({path:path.join(shots,file),animations:'disabled',fullPage});
    if(spot){
      if(!spot.fallback)spot.compare=await pixels(buffer,spot.selector);
      report.artChecks.push({capture:file,...spot});
    }
    report.screens.push(file);
  };
  const safe=async()=>{
    const data=await page.evaluate(()=>JSON.stringify([document.body.innerText,localStorage,sessionStorage,location.href]));
    assert.doesNotMatch(data,/PRIVATE_FIXTURE|192871|1{24}|2{24}/);
  };
  const fits=async()=>{
    const ok=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll('dialog[open],button:not([hidden])')].every(node=>{
        const r=node.getBoundingClientRect();
        return !r.height || (r.width>=35 && r.left>=-1 && r.right<=innerWidth+1);
      }));
    assert(ok,'layout overflow or hidden control');
  };
  await page.goto(base+'/entrance-lab/?n=1');
  assert(await page.locator('#app').isHidden());
  await start();
  for(const [width,height] of [[360,740],[390,844],[432,864],[1280,800]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>scrollTo(0,0));
    await page.waitForTimeout(90);
    await fits();
    assert.equal(await page.locator('#app > .bar select').count(),1);
    assert.equal(await page.locator('[data-locale]').count(),0);
    if(width===360)await capture('01-start-360',false,['#planet','entry-bean-planet-v4.webp']);
    if(width===1280)await capture('02-introduction-desktop',true);
    for(const [id,caption] of [['DOLBO','히티'],['SEYO','세요'],['KONO','쿠쿠'],['KIKY','키키'],['AII','아이']]){
      await page.locator('#members [data-member="'+id+'"]').click();
      assert((await page.locator('#pair').innerText()).includes(caption));
      assert((await page.locator('#portrait').getAttribute('data-alt')).includes(caption));
    }
    await fits();
    if(width===432)await capture('03-aii-432',false,['#portrait','entry-characters-v2.webp']);
    await page.locator('.game [data-action=preview]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    const before=await pos();
    await page.locator('.game [data-action=preview]').click();await modal('preview');
    await fits();
    assert.equal(await page.locator('#story').getAttribute('data-scene'),'fridge');
    if(width===360)await capture('04-fridge-360',false,['#story-art','opening-fridge-door-v6.webp']);
    await click('next');await click('next');
    assert.equal(await page.locator('#story').getAttribute('data-scene'),'key');
    await click('language');
    assert((await heading()).includes('keyring'));
    if(width===432)await capture('05-key-en-432',false,['#story-art','opening-key-discovery-v2.webp']);
    await click('language');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(170);
    assert(Math.abs(await pos()-before)<=3,'story close changed scroll position');
    report.widths.push(width);
  }
  assert.equal(report.profileReads,0);
  report.checks.push('four widths, five members, order, language, close, scroll');
  await page.setViewportSize({width:390,height:844});
  await page.locator('#lang').selectOption('en');
  await page.locator('#reduce').check();
  await page.locator('#friends').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const saved=await pos();
  await page.reload();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#app').getAttribute('data-member'),'AII');
  assert.equal(await page.locator('#lang').inputValue(),'en');
  assert(await page.locator('#reduce').isChecked());
  assert(Math.abs(await pos()-saved)<=3,'reload changed scroll position');
  await page.locator('#lang').selectOption('ko');
  report.checks.push('reload preserves language, member, reduce motion, scroll');
  hold=true;
  await page.evaluate(()=>{const b=document.querySelector('button[data-action=enter]');b.click();b.click();});
  await modal('loading');
  for(let i=0;i<40&&!release;i++)await page.waitForTimeout(25);
  assert.equal(report.profileReads,1);
  await click('close');
  assert(release);release();await page.waitForTimeout(200);
  assert(await page.locator('#story').isHidden());
  report.checks.push('one request for rapid taps, closed late response dropped');
  await click('enter');await modal('arrive');
  for(const id of ['arrival','key','dinner','rooms']){
    await click('next');assert.equal(await page.locator('#story').getAttribute('data-scene'),id);
  }
  await capture('06-first-rooms',false,['#story-art','opening-bedtime-v1.webp']);
  await click('finish');await modal('home');
  await safe();await capture('07-first-end',false,['#story-art','opening-wonder-v6.webp']);
  await click('close');
  const n=report.profileReads;
  await click('preview');await modal('preview');
  assert.equal(await page.locator('#story').getAttribute('data-scene'),'fridge');
  await click('skip');assert.equal(report.profileReads,n);
  await page.reload();await click('enter');await modal('home');
  await click('launch');await modal('missingBuild');
  assert.deepEqual(report.head,['/Build/Syzygy_frontend.loader.js']);
  await capture('08-missing-build');
  await click('close');
  report.checks.push('all first cuts, preview independent, same profile restored, no loader fallback');
  profile=2;
  await click('enter');await modal('arrive');
  profile=1;await click('skip');await modal('switch');
  await safe();await capture('09-changed-account');
  await click('close');
  profile=2;await click('enter');await modal('arrive');await click('skip');await modal('home');
  await click('close');await safe();
  report.checks.push('switch blocked at commit, skip reaches same home as finish');
  failArt=true;await page.reload();await click('preview');await modal('preview');
  await page.locator('#story-art figcaption').waitFor();
  await capture('10-missing-art',false,['#story-art','opening-fridge-door-v6.webp']);
  await click('next');await page.locator('#story-art figcaption').waitFor();
  assert.equal(await page.locator('#story').getAttribute('data-scene'),'arrival');
  await click('close');
  profile=0;
  await click('enter');await page.waitForURL(base+'/entry-lab/');
  await page.locator('#app[data-screen="B005"]').waitFor();
  await capture('11-guest-entry');
  report.checks.push('missing art keeps navigation, guest reaches existing local provider screen');
  assert.deepEqual(report.external,[]);assert.deepEqual(report.errors,[]);
  assert.equal(report.artChecks.length,7);
  report.pictures=report.artChecks.filter(item=>item.compare).length;
  assert.equal(report.pictures,art?6:0);
  report.scripts=Object.fromEntries(['index.html','entrance.css','entrance.mjs','engine.mjs','content.mjs',
    'qa/browser.cjs','qa/serve.cjs','qa/prepare-art.cjs','qa/art-list.json'].map(name=>[name,digest(fs.readFileSync(path.resolve(__dirname,'..',name)))]));
  report.passed=true;
  console.log('PASS local entrance',report.widths,report.checks.length,'checks',report.screens.length,'screens');
}
run().catch(error=>{report.passed=false;report.failure=error.message;console.error(error);process.exitCode=1;})
  .finally(async()=>{
    if(browser)await browser.close();
    server.close();
    fs.writeFileSync(path.join(here,'browser-report.json'),JSON.stringify(report,null,2)+'\n');
  });
