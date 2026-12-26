'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const webRoot=path.resolve(__dirname,'..');
const server=path.resolve(process.argv[2]||path.join(webRoot,'../../Syzygy_backend/scripts/release-review/server.cjs'));
const folder=path.resolve(process.argv[3]||tmpdir());
fs.mkdirSync(folder,{recursive:true});
const out=fs.mkdtempSync(path.join(folder,'release-'));
const temp=path.join(out,'scratch');fs.mkdirSync(temp);
process.env.TEMP=process.env.TMP=process.env.TMPDIR=temp;
const playwright=()=>{
    try{return require('playwright-core');}
    catch{return createRequire('C:/UW/Tools/mejeUImaker/mejeUImaker/package.json')('playwright-core');}
};
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const proof={screens:[],passed:false,checks:[],requests:[],errors:[],blocked:[]};
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(proof,null,2));
async function main(){
    console.log('Evidence',out);
    const review=await require(server).start({webRoot});
    const origin=new URL(review.url).origin;
    assert.equal(new URL(review.url).hostname,'127.0.0.1');
    let browser,page;
    try{
        browser=await playwright().chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-sync',
            '--disable-component-update','--disable-gpu','--renderer-process-limit=2','--no-first-run']});
        const ctx=await browser.newContext({viewport:{width:1280,height:880},deviceScaleFactor:1,locale:'ko-KR',timezoneId:'America/Los_Angeles',
            acceptDownloads:false,reducedMotion:'reduce',serviceWorkers:'block'});
        let loss='',drop='';
        await ctx.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url());
            if(url.origin!==origin){proof.blocked.push(url.origin);return route.abort();}
            if(req.method()==='POST'){
                assert.equal(url.pathname,'/api/release');
                const c=req.postDataJSON();
                assert.equal(req.headers()['idempotency-key'],c.requestId);
                proof.requests.push([c.action,c.requestId]);
                if(drop===c.action){drop='';return route.abort('failed');}
                if(loss===c.action){
                    loss='';
                    const reply=await route.fetch({maxRedirects:0});
                    try{assert.equal(reply.status(),200);}finally{await reply.dispose();}
                    return route.abort('failed');
                }
            }
            return route.continue();
        });
        page=await ctx.newPage();
        page.setDefaultTimeout(11000);
        page.on('pageerror',e=>proof.errors.push(e.message));
        const one=selector=>page.locator(selector).first();
        const ready=()=>one('#app[aria-busy=false]').waitFor();
        const hit=async selector=>{await one(selector).click();await ready();};
        const action=(key,v)=>hit('[data-act="'+key+'"]'+(v?'[data-value="'+v+'"]':''));
        const role=name=>hit('[data-role="'+name+'"]');
        const tab=name=>hit('[data-tab="'+name+'"]');
        const text=s=>one(s).innerText();
        const count=s=>page.locator(s).count();
        const assertNoError=async()=>assert.equal(await count('#error:not([hidden])'),0);
        const shot=async(name)=>{
            const width=page.viewportSize().width;
            const issues=await page.evaluate(()=>{
                const cuts=[];
                if(document.documentElement.scrollWidth>innerWidth+1)cuts.push('document');
                for(const el of document.querySelectorAll('button,dialog[open],.diff,.record,.card,.permissions,.tabs,.check')){
                    if(!el.getClientRects().length)continue;
                    if(el.scrollWidth>el.clientWidth+2||el.getBoundingClientRect().right>innerWidth+2)
                        cuts.push(el.id||el.className||el.textContent.slice(0,22));
                }
                return cuts;
            });
            await page.screenshot({path:path.join(out,name+'.png'),fullPage:!(await count('dialog[open]'))});
            proof.screens.push({name,width,issues});save();
            assert.deepEqual(issues,[],name+' layout');
        };
        const size=width=>page.setViewportSize({width,height:width<=360?780:880});
        const accept=async (name,reason,snap)=>{
            await action(name);
            await one('dialog[open]').waitFor();
            if(reason){
                assert.ok(await one('[data-act=confirm]').isDisabled());
                await one('#decision').fill(reason);
            }
            if(snap){
                await one('#decision').scrollIntoViewIfNeeded();
                const visible=await page.evaluate(()=>['#dialog-title','#decision','[data-act=confirm]'].every(sel=>{
                    const el=document.querySelector('dialog '+sel);
                    const r=el.getBoundingClientRect();
                    return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
                        el.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));
                }));
                assert.ok(visible,'decision and confirmation must be visible together');
                await shot(snap);
            }
            await action('confirm');
            await assertNoError();
        };
        const openDraft=async()=>{
            await action('preview');await assertNoError();
            assert.equal(await count('#preview [data-code]'),0);
            assert.ok(await one('[data-act=submit]').isEnabled());
        };
        const submit=async()=>{
            const id=await one('#version').inputValue();
            await openDraft();await accept('submit');
            assert.ok((await text('#detail')).includes(id));
            return id;
        };
        const checked=message=>{proof.checks.push(message);console.log('PASS',message);save();};
        await page.goto(review.url);await ready();await assertNoError();
        await shot('01-editor');
        assert.match(await text('#summary'),/2026-12-25 09:00:00/);
        await one('#quantity').fill('1');await one('#w0').fill('59');
        await one('#item1').selectOption('QA_FAN-01');
        await action('preview');
        for(const k of ['QUANTITY','DUPLICATE','TOTAL'])assert.ok(await count('[data-code='+k+']'));
        assert.ok(await one('[data-act=submit]').isDisabled());
        await size(320);await shot('02-errors');
        await action('example');await openDraft();
        await one('#reason').fill('입력 변경 뒤 재검토');
        assert.equal(await count('[data-act=submit]'),0);
        const first=await submit();
        await role('approver');await accept('hold','기간 재검토');
        loss='approve';await accept('approve','승인 응답 유실 검수','03-approval');
        assert.equal(proof.requests.filter(([a])=>a==='approve').length,1);
        assert.match(await text('#detail'),/승인 완료/);
        await role('operator');await accept('schedule','검수 예약');
        await accept('cancel','적용 전 취소');
        assert.match(await text('#detail'),/예약 취소/);
        checked('320px validation, preview invalidation, hold, lost approval response, scheduling and cancellation');
        await size(432);await role('editor');
        const version=await submit();assert.notEqual(version,first);
        await role('approver');await accept('approve','다시 승인');
        await role('operator');drop='schedule';await accept('schedule','요청 유실 검수');
        await action('retry');await assertNoError();
        const retry=proof.requests.slice(-2);
        assert.equal(retry[0][0],'schedule');assert.deepEqual(retry[0],retry[1]);
        await shot('04-scheduled');
        await role('editor');await action('preview');
        assert.ok(await count('[data-code=OVERLAP]'));
        await one('#country').selectOption('US');await openDraft();
        checked('432px exact retry and per-country collision rules');
        await role('tester');
        await accept('startRound');await accept('resolve');
        assert.match(await text('#rounds'),/2D/);
        await accept('advance');
        assert.ok((await text('#summary')).includes(version));
        await accept('claim');
        assert.equal(await count('[data-act=claim]'),0);
        await accept('startRound');
        await size(360);await shot('05-pinned');
        await role('operator');await action('pick',version);
        await accept('restore','이전값과 진행 중 회차 유지','06-restore');
        assert.match(await text('#summary'),/QA_BASE_KR/);
        await role('tester');await accept('resolve');
        assert.match(await text('#rounds'),/QA_FAN-02/);
        await accept('claim');
        await accept('startRound');
        assert.match(await text('#rounds article'),/QA_BASE_KR/);
        await page.reload();await ready();
        await tab('rounds');await shot('07-reconnected');
        assert.match(await text('#rounds'),/QA_FAN-02/);
        checked('360px confirmed result, restore with a live round, one claim and new base round after recovery');
        await size(1280);await tab('history');
        await one('#search').fill(version);
        assert.equal(await count('[data-event=restore]'),1);
        assert.equal(await count('[data-event=apply]'),1);
        await shot('08-history');
        await action('clear');
        assert.equal(await count('[data-event=approve]'),2);
        assert.equal(await count('[data-event=claim]'),2);
        assert.deepEqual(proof.errors,[]);assert.deepEqual(proof.blocked,[]);
        checked('History search, actor audit, no duplicated approvals, no external requests');
        proof.passed=true;
    }catch(e){
        if(page)await page.screenshot({path:path.join(out,'failure.png'),fullPage:true,timeout:4500}).catch(()=>{});
        throw e;
    }finally{
        try{if(browser)await browser.close();}
        finally{await review.close();save();}
    }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
