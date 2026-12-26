'use strict';
// Run in an independent Node process. Only the three public assets and this
// process's synthetic state can be reached. No public server registration.
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {createLedger,Refusal}=require('./domain.cjs');
async function start(){
    if(process.env.NODE_ENV==='production')throw Error('로컬 검수에서만 실행할 수 있습니다.');
    const root=path.resolve(__dirname,'..'),token=randomUUID(),ledger=createLedger();
    const base='/ledger-lab/';
    const assets=new Map([['','text/html'],['ledger.js','text/javascript'],['ledger.css','text/css']].map(([p,type])=>
        [base+p,{type,data:fs.readFileSync(path.join(root,p||'index.html'),'utf8').replace('__QA_SESSION__',token)}]));
    let origin;
    const server=http.createServer({requestTimeout:6000,headersTimeout:6000,keepAliveTimeout:1000},async(req,res)=>{
        res.setHeader('Cache-Control','private, no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
        const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
        if(req.socket.remoteAddress!=='127.0.0.1'||'http://'+req.headers.host!==origin||
            (req.headers.origin!==undefined&&req.headers.origin!==origin))return json(403,{code:'LOCAL_ONLY'});
        if(req.method==='GET'&&assets.has(req.url)){
            const {type,data}=assets.get(req.url);
            res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});return res.end(data);
        }
        if(req.url!==base+'session'||!['GET','POST'].includes(req.method))return json(404,{code:'NOT_FOUND'});
        if(req.headers['x-qa-ledger']!==token)return json(403,{code:'SESSION'});
        if(req.method==='GET')return json(200,ledger.read());
        if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return json(403,{code:'LOCAL_ONLY'});
        let size=0,parts=[];
        try{
            for await(const part of req){
                size+=part.length;
                if(size>2048)return json(413,{code:'INVALID'});
                parts.push(part);
            }
            const command=JSON.parse(Buffer.concat(parts).toString('utf8'));
            return json(200,ledger.handle(req.headers['x-qa-role'],command));
        }catch(e){
            if(e instanceof Refusal)return json(e.status,{code:e.message});
            if(e instanceof SyntaxError)return json(400,{code:'INVALID'});
            return json(500,{code:'FAILED'});
        }
    });
    await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
    origin='http://127.0.0.1:'+server.address().port;
    return {url:origin+base,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();})};
}
module.exports={start};
if(require.main===module)start().then(app=>{
    console.log('브라우저에서 아래 로컬 검수 주소를 여세요.\n'+app.url+'\nCtrl+C로 종료하면 가상 내역이 초기화됩니다.');
    process.once('SIGINT',()=>app.close());
}).catch(e=>{console.error(e.message);process.exitCode=1;});
