'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createLedger,Refusal}=require('./domain.cjs');
const {start}=require('./server.cjs');
function data(ledger,id='A-102',amount){
    const a=ledger.read().accounts.find(a=>a.id===id[0]);
    const tx=a.transactions.find(t=>t.id===id);
    return {accountId:a.id,revision:a.revision,sourceId:id,kind:tx.rule.kind,bucket:tx.bucket,
        reason:tx.rule.reason,evidence:tx.rule.evidence,amount:amount??tx.rule.cap};
}
function prepare(l,id,amount){
    const draft=data(l,id,amount),preview=l.handle('submit',{action:'preview',draft}).preview;
    const command={action:'submit',acknowledged:true,requestId:randomUUID(),previewId:preview.previewId,draft};
    return {command,preview};
}
function apply(l,id,amount){return l.handle('submit',prepare(l,id,amount).command).accounts.find(a=>a.id===id[0]).cases[0];}
const next=(c,action)=>({action,acknowledged:true,accountId:c.accountId,sourceId:c.sourceId,caseVersion:c.caseVersion,caseId:c.id,requestId:randomUUID()});
function step(l,c,action,role=action){return l.handle(role,next(c,action)).accounts.find(a=>a.id===c.accountId).cases.find(t=>t.id===c.id);}
const refuses=(fn,code)=>assert.throws(fn,e=>e instanceof Refusal&&e.message===code);
test('two fixture accounts, isolated previews and no leaked mutable state',()=>{
    const l=createLedger(),before=l.read();
    const {preview}=prepare(l,'A-102');
    assert.deepEqual(preview.before,{paid:30,free:12,total:42});
    assert.deepEqual(preview.after,{paid:30,free:17,total:47});
    preview.before.free=0;
    assert.deepEqual(l.read(),before);
    assert.equal(l.read().accounts[1].balance.free,2);
});
test('preview binds all source fields and expires without account changes',()=>{
    let now=1;
    const l=createLedger(()=>now),before=l.read(),{command}=prepare(l,'A-103');
    for(const patch of [{amount:2},{accountId:'B'},{sourceId:'B-101'},{kind:'grant'},{reason:'other'},{bucket:'paid'},{evidence:'other'}])
        refuses(()=>l.handle('submit',{...command,draft:{...command.draft,...patch}}),'CHANGED');
    for(const amount of [0,-1,'3',1.25,100]){
        refuses(()=>l.handle('submit',{action:'preview',draft:{...command.draft,amount}}),'AMOUNT');
    }
    refuses(()=>l.handle('submit',{action:'preview',draft:{...command.draft,bucket:'paid'}}),'SOURCE');
    refuses(()=>l.handle('submit',{...command,note:'extra'}),'INVALID');
    now+=120000;refuses(()=>l.handle('submit',command),'EXPIRED');
    assert.deepEqual(l.read(),before);
});
test('role order, target and original transaction cannot be switched',()=>{
    const l=createLedger(),c=apply(l,'A-102'),before=l.read();
    refuses(()=>l.handle('review',{action:'preview',draft:data(l)}),'ROLE');
    refuses(()=>step(l,c,'review','submit'),'ROLE');
    refuses(()=>step(l,c,'approve'),'STEP');
    refuses(()=>l.handle('review',{...next(c,'review'),accountId:'B'}),'TARGET');
    refuses(()=>l.handle('review',{...next(c,'review'),sourceId:'A-103'}),'TARGET');
    refuses(()=>l.handle('review',{...next(c,'review'),acknowledged:false}),'INVALID');
    assert.deepEqual(l.read(),before);
});
test('same request and approval return one immutable receipt, one credit and distinct actors',()=>{
    const l=createLedger(),other=l.read().accounts[1],{command}=prepare(l,'A-102',4);
    const r=l.handle('submit',command);
    assert.deepEqual(l.handle('submit',command),r);
    const reviewed=step(l,r.accounts[0].cases[0],'review');
    const approval=next(reviewed,'approve');
    const after=l.handle('approve',approval),a=after.accounts[0];
    assert.deepEqual(l.handle('approve',approval),after);
    refuses(()=>l.handle('approve',{...approval,sourceId:'A-101'}),'ID_REUSED');
    refuses(()=>l.handle('review',approval),'ID_REUSED');
    refuses(()=>step(l,reviewed,'approve'),'CLOSED');
    refuses(()=>prepare(l,'A-102'),'SOURCE_LOCKED');
    assert.deepEqual(a.audit.map(e=>e.actor),['QA-03','QA-02','QA-01']);
    assert.deepEqual(a.transactions[0].after,{paid:30,free:16,total:46});
    assert.deepEqual(a.transactions[0].before,{paid:30,free:12,total:42});
    assert.equal(a.transactions.length,5);assert.equal(a.audit[0].requestId,approval.requestId);
    assert.deepEqual(after.accounts[1],other);
});
test('insufficient free balance stays on hold despite the paid balance, no fallback or negative debit',()=>{
    const l=createLedger(),c=apply(l,'B-101');
    assert.equal(c.status,'hold');assert.equal(c.shortage,6);assert.equal(c.after,null);
    const before=l.read();
    refuses(()=>step(l,c,'approve'),'STEP');
    refuses(()=>step(l,c,'review'),'STEP');
    step(l,c,'reject','review');
    assert.deepEqual(l.read().accounts[1].balance,before.accounts[1].balance);
    const add=apply(l,'B-104');
    step(l,step(l,add,'review'),'approve');
    const recover=apply(l,'B-101');
    step(l,step(l,recover,'review'),'approve');
    assert.deepEqual(l.read().accounts[1].balance,{paid:18,free:1,total:19});
    assert.deepEqual(l.read().accounts[0],before.accounts[0]);
});
test('concurrent previews, competing requests and stale approval never cause a second recovery',()=>{
    const l=createLedger(),old=prepare(l,'A-104'),duplicate=prepare(l,'A-103');
    const main=step(l,apply(l,'A-103'),'review');
    refuses(()=>l.handle('submit',duplicate.command),'SOURCE_LOCKED');
    const waiting=step(l,apply(l,'A-102'),'review');
    step(l,main,'approve');
    const a=l.read().accounts[0];
    assert.equal(a.balance.free,6);
    assert.equal(a.cases.find(t=>t.id===waiting.id).hold,'STALE');
    refuses(()=>step(l,waiting,'approve'),'STALE');
    refuses(()=>l.handle('submit',old.command),'STALE');
    assert.equal(a.transactions.filter(t=>t.sourceId==='A-103').length,1);
});
test('rejection leaves the balance alone, paid recovery uses only the approved amount',()=>{
    const l=createLedger(),reviewed=step(l,apply(l,'B-103'),'review');
    step(l,reviewed,'reject','approve');
    refuses(()=>step(l,reviewed,'approve'),'CLOSED');
    const c=apply(l,'B-103',2);
    step(l,step(l,c,'review'),'approve');
    assert.deepEqual(l.read().accounts[1].balance,{paid:16,free:2,total:18});
});
test('local HTTP refuses other origins, unrelated URLs and missing session keys, one concurrent commit',async()=>{
    const s=await start();
    try{
        const origin=new URL(s.url).origin;
        const r=await fetch(s.url),text=await r.text();
        const token=text.match(/name="qa-session" content="([^"]+)"/)[1];
        const endpoint=s.url+'session';
        assert.equal((await fetch(endpoint)).status,403);
        assert.equal((await fetch(s.url+'qa/domain.cjs')).status,404);
        assert.equal((await fetch(endpoint,{headers:{Origin:'null'}})).status,403);
        assert.equal((await fetch(origin+'/daily/wallet')).status,404);
        const send=async(role,command)=>{
            const res=await fetch(endpoint,{method:'POST',headers:{Origin:origin,'X-QA-Ledger':token,
                'X-QA-Role':role,'Content-Type':'application/json'},body:JSON.stringify(command)});
            assert.equal(res.status,200);
            return res.json();
        };
        const draft=data(createLedger());
        const {preview}=await send('submit',{action:'preview',draft});
        const result=await send('submit',{action:'submit',requestId:randomUUID(),draft,previewId:preview.previewId,acknowledged:true});
        const review=await send('review',next(result.accounts[0].cases[0],'review'));
        const approval=next(review.accounts[0].cases[0],'approve');
        const concurrent=await Promise.all([send('approve',approval),send('approve',approval),send('approve',approval)]);
        assert(concurrent.every(t=>t.accounts[0].revision===1&&t.receipt.requestId===approval.requestId&&t.accounts[0].balance.total===47));
    }finally{await s.close();}
});
function soloRequest(l,id='A-103',amount){
    const draft=data(l,id,amount),preview=l.handle('solo',{action:'preview',draft}).preview;
    return {action:'submit',acknowledged:true,requestId:randomUUID(),draft,previewId:preview.previewId};
}
test('dc50 one-person recovery requires its own approval, cannot issue, repeat, or take a split-role case',()=>{
    const l=createLedger(),before=l.read();
    refuses(()=>soloRequest(l,'A-102'),'ROLE');
    const split=prepare(l,'A-103').command;
    refuses(()=>l.handle('solo',split),'ROLE');
    const cmd=soloRequest(l,'A-103');
    refuses(()=>l.handle('submit',cmd),'ROLE');
    const c=l.handle('solo',cmd).accounts[0].cases[0];
    assert.equal(c.solo,true);
    assert.deepEqual(l.read().accounts[0].balance,before.accounts[0].balance);
    refuses(()=>step(l,c,'review'),'ROLE');
    refuses(()=>step(l,c,'approve'),'ROLE');
    refuses(()=>step(l,c,'reject','review'),'ROLE');
    const approval=next(c,'approve');
    const receipt=l.handle('solo',approval);
    assert.deepEqual(l.handle('solo',approval),receipt);
    assert.deepEqual(receipt.accounts[0].balance,{paid:30,free:6,total:36});
    assert.deepEqual(receipt.accounts[0].audit.map(x=>x.actor),['QA-04','QA-04']);
    assert.equal(receipt.accounts[0].audit[0].requestId,approval.requestId);
    assert.equal(receipt.accounts[0].audit[1].requestId,cmd.requestId);
    assert.deepEqual(receipt.accounts[1],before.accounts[1]);
    refuses(()=>soloRequest(l,'A-103'),'SOURCE_LOCKED');
    refuses(()=>prepare(l,'A-103'),'SOURCE_LOCKED');
    const independent=apply(l,'B-103');
    refuses(()=>step(l,independent,'approve','solo'),'ROLE');
    refuses(()=>step(l,independent,'reject','solo'),'ROLE');
    const reviewed=step(l,independent,'review');
    refuses(()=>step(l,reviewed,'approve','solo'),'ROLE');
});
test('one-person recovery with a shortage or stale version is held and must be reviewed again',()=>{
    const l=createLedger(),before=l.read(),short=l.handle('solo',soloRequest(l,'B-101')).accounts[1].cases[0];
    assert.equal(short.hold,'FUNDS');
    refuses(()=>step(l,short,'approve','solo'),'STEP');
    step(l,short,'reject','solo');
    assert.deepEqual(l.read().accounts[1].balance,before.accounts[1].balance);
    const pending=l.handle('solo',soloRequest(l,'B-103')).accounts[1].cases[0];
    const other=apply(l,'B-104');step(l,step(l,other,'review'),'approve');
    const b=l.read().accounts[1],held=b.cases.find(c=>c.id===pending.id);
    assert.equal(held.hold,'STALE');
    refuses(()=>step(l,pending,'approve','solo'),'STALE');
    refuses(()=>step(l,held,'approve','solo'),'STEP');
    step(l,held,'reject','solo');
    const fresh=l.handle('solo',soloRequest(l,'B-103',1)).accounts[1].cases[0];
    step(l,fresh,'approve','solo');
    assert.deepEqual(l.read().accounts[1].balance,{paid:17,free:9,total:26});
    assert.deepEqual(l.read().accounts[0],before.accounts[0]);
});
