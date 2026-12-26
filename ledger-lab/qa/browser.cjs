'use strict';
const {createRequire}=require('node:module');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {tmpdir}=require('node:os');
const resolveBrowser=()=>{
    try{return require('playwright-core');}
    catch{return createRequire('C:/UW/Tools/mejeUImaker/mejeUImaker/package.json')('playwright-core');}
};
const {chromium}=resolveBrowser();
const {start}=require('./server.cjs');
const root=fs.mkdtempSync(path.join(tmpdir(),'ledger-qa-')),shots=path.join(root,'screens');
console.log('QA evidence',root);
const scratch=path.join(root,'scratch');
for(const d of [shots,scratch])fs.mkdirSync(d,{recursive:true});
process.env.TEMP=process.env.TMP=process.env.TMPDIR=scratch;
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
async function main(){
    const server=await start(),log=[],external=[],errors=[],requests=[];
    let browser;
    try{
        browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking',
            '--disable-sync','--disable-component-update','--disable-gpu','--renderer-process-limit=2']});
        const ctx=await browser.newContext({viewport:{width:1280,height:860},locale:'ko-KR',hasTouch:true,serviceWorkers:'block'});
        const page=await ctx.newPage();
        page.setDefaultTimeout(10500);
        page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/*',async r=>{
            const req=r.request();
            if(!req.url().startsWith(server.url)){external.push(req.url());return r.abort();}
            requests.push([req.method(),req.url().slice(server.url.length)]);
            return r.continue();
        });
        const ready=()=>page.waitForSelector('#account:enabled');
        const act=async s=>{await page.locator(s).click();await ready();};
        const stage=async s=>{await act('[data-role='+s+']');};
        const task=async name=>{await act('[data-do='+name+']');await page.locator('#confirm[open]').waitFor();};
        const yes=async()=>{await page.locator('#ack').check();await act('#ok');};
        const tx=async id=>act('[data-row="'+id+'"]');
        const text=async (selector,part)=>assert((await page.locator(selector).innerText()).includes(part),selector+' expected '+part);
        const shot=async name=>{
            await page.waitForTimeout(100);
            const width=page.viewportSize().width;
            const sizes=await page.evaluate(()=>({max:document.documentElement.scrollWidth,viewport:innerWidth,
                dialog:document.querySelector('dialog[open]')?.getBoundingClientRect().width??0,
                small:[...document.querySelectorAll('button')].filter(b=>b.offsetWidth&&b.offsetHeight<43).map(b=>b.innerText)}));
            assert(sizes.max<=sizes.viewport&&sizes.dialog<=width,JSON.stringify(sizes));assert.deepEqual(sizes.small,[]);
            await page.screenshot({path:path.join(shots,name+'.png'),fullPage:!name.endsWith('-confirm')});
            log.push({name,width,viewport:sizes.viewport});
        };
        await page.goto(server.url);await ready();
        await text('#balance','42');await text('#detail','기상 도장');await shot('01-desktop');
        await page.fill('#search','A-103');await text('#detail','수집 행사');
        await page.fill('#search','zzz');await text('#list','검색 결과가 없습니다');
        await page.fill('#search','');await tx('A-102');await act('[data-do=minus]');
        await task('preview');assert(await page.locator('#ok').isDisabled());await text('#content','4 D');
        await act('#cancel');await text('#balance','42');
        await act('[data-do=plus]');await task('preview');await shot('02-preview');await yes();
        await text('#detail','검토 대기');await text('#balance','42');
        await stage('approve');assert.equal(await page.locator('[data-do=approve]').count(),0);
        await stage('review');await task('review');await yes();await text('#detail','승인 대기');
        await stage('approve');await task('approve');
        await page.evaluate(()=>{
            const real=window.fetch;
            let drop=true;
            window.fetch=async(...args)=>{
                const response=await real(...args);
                if(drop&&args[1]?.method==='POST'){drop=false;await response.text();throw Error('test-only dropped body');}
                return response;
            };
        });
        await yes();await text('#notice','다시 확인');await text('#balance','47');await text('#detail','처리 완료');
        await shot('03-receipt');
        assert.equal(await page.locator('[data-do=approve]').count(),0);
        await act('[data-do=audit]');assert.equal(await page.locator('.item').count(),3);
        await text('#detail','QA-03');
        await page.reload();await ready();await text('#balance','47');await text('#detail','처리 완료');
        console.log('PASS search, quantity, preview cancellation, separation, lost approval response, reload and audit');
        await page.setViewportSize({width:360,height:812});
        await page.selectOption('#account','B');await text('#balance','20');await text('#detail','6 D 부족');
        await shot('04-mobile-hold');await task('preview');await text('#dialog-title','보류로 제출');await yes();
        await text('#detail','보류');await text('#balance','20');await stage('review');
        assert.equal(await page.locator('[data-do=review]').count(),0);
        await task('reject');await yes();await text('#detail','반려');await text('#balance','20');
        await stage('submit');await page.locator('[data-row="B-103"]').tap();await task('preview');await yes();
        await stage('review');await task('review');await yes();await stage('approve');await task('approve');await yes();
        await text('#balance','17');await text('#detail','처리 완료');await text('#balance','15');
        await page.setViewportSize({width:432,height:864});await act('[data-do=audit]');await shot('05-mobile-audit');
        await page.selectOption('#account','A');await text('#balance','47');
        console.log('PASS mobile hold and rejection, paid recovery, target isolation and touch');
        await stage('submit');await tx('A-103');await task('preview');
        await page.evaluate(()=>{
            const real=window.fetch;let losses=2;
            window.fetch=async(...args)=>{if(losses-->0)throw Error('test only: offline');return real(...args);};
        });
        await page.locator('#ack').check();await page.locator('#ok').click();
        await page.locator('#recover').waitFor();assert(await page.locator('#account').isDisabled());
        await page.locator('#recover').click();await page.locator('#retry').waitFor();await act('#retry');
        await text('#detail','검토 대기');await text('#balance','47');
        assert.equal(await page.locator('#list .item').count(),2);
        await page.reload();await ready();await act('[data-tab=cases]');await text('#detail','검토 대기');
        await stage('review');await task('reject');await yes();await text('#detail','반려');
        await stage('solo');await text('#detail','수집 행사');await tx('A-102');
        assert.equal(await page.locator('[data-do=preview]').count(),0);
        await tx('A-103');await task('preview');
        await page.evaluate(()=>{
            const s=document.querySelector('#account');
            s.value='B';s.dispatchEvent(new Event('change'));
        });
        assert.equal(await page.locator('#confirm[open]').count(),0);
        await text('#balance','17');await text('#detail','6 D 부족');
        await task('preview');await yes();await text('#detail','보류');await text('#balance','17');
        assert.equal(await page.locator('[data-do=approve]').count(),0);
        await task('reject');await yes();await text('#detail','반려');
        await page.setViewportSize({width:320,height:800});
        await page.selectOption('#account','A');await text('#balance','47');await text('#detail','수집 행사');
        await task('preview');await yes();await text('#detail','1인 회수');await text('#detail','회수 승인 대기');await text('#balance','47');
        await stage('approve');assert.equal(await page.locator('[data-do=approve]').count(),0);
        await stage('solo');await task('approve');await shot('06-solo-confirm');await yes();
        await text('#detail','처리 완료');await text('#balance','41');await text('#detail','QA-04');
        await act('[data-do=audit]');assert.equal(await page.locator('.item').count(),2);
        await text('#detail','QA-04');await text('#detail','QA-A');await text('#detail','47 D');await text('#detail','41 D');await shot('07-solo-audit');
        await page.reload();await ready();await text('#balance','41');
        await tx('A-103');assert.equal(await page.locator('[data-do=preview]').count(),0);
        console.log('PASS one-operator recovery, account switch, insufficient funds, split approval blocked, audit and replay guard');
        assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
        assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
        console.log('PASS two connection failures, locked account, explicit read then same command only, no storage');
        fs.writeFileSync(path.join(root,'browser.json'),JSON.stringify({shots:log,requests:requests.length,external:external.length,
            pageErrors:errors,chromium:browser.version(),contexts:1,passed:true},null,2));
    }finally{try{await browser?.close();}finally{await server.close();}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
