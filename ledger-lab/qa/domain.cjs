'use strict';
// Deliberately self-contained QA state. Nothing reads from or persists to a DB.
const {randomUUID}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const roles=Object.freeze({submit:'QA-01',review:'QA-02',approve:'QA-03',solo:'QA-04'});
const mobileId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuid=s=>typeof s==='string'&&s.length===36&&mobileId.test(s);
class Refusal extends Error{constructor(code,status=409){super(code);this.status=status;}}
function check(condition,code='INVALID',status=400){if(!condition)throw new Refusal(code,status);}
function exact(obj,keys){
    check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&
        keys.every(k=>Object.hasOwn(obj,k)));
}
const money=(paid,free)=>({paid,free,total:paid+free});
function account(id,records){
    let current=money(0,0);
    const transactions=records.map(([name,bucket,delta,kind,cap,reason],i)=>{
        const before=current;
        const key=id+'-10'+(i+1);
        current=money(before.paid+(bucket==='paid'?delta:0),before.free+(bucket==='free'?delta:0));
        const rule=kind?{kind,cap,reason,evidence:'QA-'+key+'-V1'}:null;
        return {id:key,name,bucket,delta,before,after:current,rule};
    });
    return {id,revision:0,balance:current,transactions,cases:[],audit:[]};
}
function makeAccounts(){
    return [
        account('A',[
            ['시험 충전','paid',30],
            ['기상 도장','free',0,'grant',5,'도장 보상 누락'],
            ['수집 행사','free',12,'recover',6,'행사 보상 중복'],
            ['시험 이용권 취소','paid',0,'grant',8,'사용 취소 복원 누락']
        ]),
        account('B',[
            ['탐험 보상','free',10,'recover',8,'탐험 보상 초과'],
            ['시험 이용권 사용','free',-8],
            ['시험 충전','paid',18,'recover',3,'충전 수량 중복'],
            ['독서 보상','free',0,'grant',7,'독서 보상 누락']
        ])
    ];
}
const selection=['accountId','revision','sourceId','bucket','kind','amount','reason','evidence'];
const actionFields=['action','accountId','caseId','caseVersion','sourceId','requestId','acknowledged'];
function quote(a,d){
    exact(d,selection);
    check(a.revision===d.revision,'STALE',409);
    const source=a.transactions.find(t=>t.id===d.sourceId);
    check(source?.rule&&source.bucket===d.bucket&&d.accountId===a.id&&source.rule.kind===d.kind&&
        source.rule.evidence===d.evidence&&source.rule.reason===d.reason,'SOURCE',409);
    check(Number.isSafeInteger(d.amount)&&d.amount>=1&&d.amount<=source.rule.cap,'AMOUNT');
    const delta=d.kind==='grant'?d.amount:-d.amount;
    const paid=a.balance.paid+(d.bucket==='paid'?delta:0);
    const free=a.balance.free+(d.bucket==='free'?delta:0);
    const shortage=Math.max(0,-paid,-free);
    return {...d,before:a.balance,after:shortage?null:money(paid,free),shortage};
}
const freeSource=(a,id)=>check(!a.cases.some(c=>c.sourceId===id&&c.status!=='rejected'),'SOURCE_LOCKED',409);
function createLedger(clock=Date.now){
    let accounts=makeAccounts(),counter=0,revision=0;
    const previews=new Map(),receipts=new Map();
    const get=(list,id)=>{
        const a=list.find(x=>x.id===id);check(a,'TARGET',409);return a;
    };
    const view=(receipt=null,preview=null)=>structuredClone({mode:'local-qa',revision,accounts,receipt,preview});
    function handle(role,command){
        check(typeof role==='string'&&Object.hasOwn(roles,role),'ROLE',403);
        check(command&&typeof command==='object'&&!Array.isArray(command));
        const now=clock(),actor=roles[role];
        if(command.action==='preview'){
            check(role==='submit'||role==='solo','ROLE',403);
            exact(command,['action','draft']);
            const a=get(accounts,command.draft?.accountId);
            const details=quote(a,command.draft);
            check(role!=='solo'||details.kind==='recover','ROLE',403);
            freeSource(a,details.sourceId);
            const preview={...details,previewId:randomUUID(),expiresAt:now+120000};
            if(previews.size>=64)previews.delete(previews.keys().next().value);
            previews.set(preview.previewId,{role,preview,draft:structuredClone(command.draft)});
            return view(null,preview);
        }
        const {requestId,action}=command;
        check(uuid(requestId)&&command.acknowledged===true);
        if(action==='submit')exact(command,['action','draft','previewId','requestId','acknowledged']);
        else exact(command,actionFields);
        const prior=receipts.get(requestId);
        if(prior){
            check(prior.role===role&&isDeepStrictEqual(prior.command,command),'ID_REUSED',409);
            return view(prior.receipt);
        }
        check(role==='solo'?['submit','approve','reject'].includes(action):
            action===role||(action==='reject'&&role!=='submit'),'ROLE',403);
        check(receipts.size<256,'LIMIT',409);
        // Commit only after every role, subject, source, amount, version and balance check.
        const next=structuredClone(accounts);
        const a=get(next,action==='submit'?command.draft?.accountId:command.accountId);
        let c;
        function record(item,event,before=a.balance,after=a.balance){
            a.audit.unshift({requestId,caseId:item.id,sourceId:item.sourceId,event,actor,at:now,
                before,after,reason:item.reason,amount:item.amount,bucket:item.bucket,kind:item.kind});
        }
        if(action==='submit'){
            const cached=previews.get(command.previewId);
            check(cached&&cached.preview.expiresAt>now,'EXPIRED',409);
            check(cached.role===role&&(role!=='solo'||cached.draft.kind==='recover'),'ROLE',403);
            check(isDeepStrictEqual(cached.draft,command.draft),'CHANGED',409);
            const details=quote(a,command.draft);
            freeSource(a,details.sourceId);
            c={...details,id:'L-'+String(counter+1).padStart(3,'0'),caseVersion:1,
                solo:role==='solo',submittedAt:now,submittedBy:actor,requestId,reviewedBy:null,approvedBy:null,
                status:details.shortage?'hold':'pending',hold:details.shortage?'FUNDS':null};
            a.cases.unshift(c);record(c,c.status==='hold'?'hold':'submit');
        }else{
            c=a.cases.find(row=>row.id===command.caseId);
            check(c&&c.sourceId===command.sourceId,'TARGET',409);
            check(c.status!=='done'&&c.status!=='rejected','CLOSED',409);
            check(command.caseVersion===c.caseVersion,'STALE',409);
            // dc50, 133–135. A recovery operator may confirm their own draft in a second step.
            // Neither path may take over the other, even if the original transaction is valid.
            check(c.solo===(role==='solo'),'ROLE',403);
            if(action==='reject'){
                check(((role==='review'||role==='solo')&&['pending','hold'].includes(c.status))||
                    (role==='approve'&&c.status==='reviewed'),'ROLE',403);
                c.status='rejected';c.rejectedBy=actor;c.rejectedAt=now;
                record(c,'reject');
            }else{
                check(c.status===(action==='review'||c.solo?'pending':'reviewed'),'STEP',409);
                const current=quote(a,Object.fromEntries(selection.map(k=>[k,c[k]])));
                check(current.after&&isDeepStrictEqual(current.before,c.before)&&
                    isDeepStrictEqual(current.after,c.after),'STALE',409);
                if(action==='review'){
                    check(c.submittedBy!==actor,'ROLE',403);
                    c.reviewedBy=actor;c.reviewId=requestId;c.reviewedAt=now;c.status='reviewed';
                    record(c,'review');
                }else{
                    if(c.solo)check(c.kind==='recover'&&actor===roles.solo&&c.submittedBy===actor&&c.reviewedBy===null,'ROLE',403);
                    else check(c.reviewedBy===roles.review&&c.submittedBy===roles.submit&&
                        actor!==c.reviewedBy&&actor!==c.submittedBy,'ROLE',403);
                    check(!a.transactions.some(t=>t.sourceId===c.sourceId),'SOURCE_LOCKED',409);
                    c.status='done';c.approvedBy=actor;c.approvalId=requestId;c.approvedAt=now;
                    a.balance=c.after;a.revision++;
                    a.transactions.unshift({id:'TX-'+c.id,caseId:c.id,sourceId:c.sourceId,name:c.reason,
                        delta:c.kind==='grant'?c.amount:-c.amount,bucket:c.bucket,before:c.before,after:c.after,rule:null});
                    record(c,'approve',c.before,c.after);
                    for(const pending of a.cases){
                        if(pending.status!=='pending'&&pending.status!=='reviewed')continue;
                        pending.status='hold';pending.caseVersion++;pending.hold='STALE';
                        record(pending,'stale');
                    }
                }
            }
            c.caseVersion++;
        }
        if(action==='submit'){previews.delete(command.previewId);counter++;}
        accounts=next;revision++;
        const receipt={action,caseId:c.id,accountId:a.id,requestId,status:c.status};
        receipts.set(requestId,{role,command:structuredClone(command),receipt});
        return view(receipt);
    }
    return {read:()=>view(),handle};
}
module.exports={createLedger,Refusal};
