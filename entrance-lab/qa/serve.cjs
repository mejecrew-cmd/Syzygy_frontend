'use strict';
// A separate preview harness. Does not expose the Kit, a WebGL build or any real authentication endpoint.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {options,root,verifiedArt}=require('./prepare-art.cjs');
const sizes={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8',
  js:'text/javascript; charset=utf-8',webp:'image/webp',wav:'audio/wav',json:'application/json'};
const auth=label=>label==='A'||label==='B'?{provider:'qa',_id:(label==='A'?'1':'2').repeat(24),deactivated:false}:null;

function preview({profile='guest',art,entry}={}){
  const content=root;
  const rehearsal=entry?path.resolve(entry):path.join(root,'..','entry-lab');
  if(!['index.html','entry.js','entry.css'].every(name=>fs.existsSync(path.join(rehearsal,name))))
    throw Error('Missing frontend entry-lab. Supply --entry <existing entry-lab>.');
  const files=new Map();
  for(const file of ['index.html','entrance.css','entrance.mjs','engine.mjs','content.mjs'])
    files.set('/entrance-lab/'+(file==='index.html'?'':file),path.join(content,file));
  files.set('/entrance-lab/index.html',files.get('/entrance-lab/'));
  for(const file of ['FridgeKnock.wav','SnowGust.wav'])
    files.set('/entrance-lab/sfx/'+file,path.join(content,'sfx',file));
  for(const file of ['index.html','entry.css','entry.js'])
    files.set('/entry-lab/'+(file==='index.html'?'':file),path.join(rehearsal,file));

  for(const [name,file] of verifiedArt(art))files.set('/entrance-review-art/'+name,file);
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const reply=(code,ext,data)=>{
      res.writeHead(code,{'Content-Type':sizes[ext],'Content-Length':Buffer.byteLength(data)});
      res.end(req.method==='HEAD'?undefined:data);
    };
    if(req.headers.host!=='127.0.0.1:'+server.address().port ||
      (req.headers.origin && req.headers.origin!=='http://'+req.headers.host) ||
      !['GET','HEAD'].includes(req.method))return reply(403,'json','{}');
    if(req.url==='/user/me'){
      const user=auth(profile);
      return reply(user?200:401,'json',JSON.stringify({user}));
    }
    const file=files.get(req.url.split('?')[0]);
    if(!file||!fs.existsSync(file))return reply(404,'json','{}');
    return reply(200,path.extname(file).slice(1),fs.readFileSync(file));
  });
  return server;
}
module.exports=preview;
if(require.main===module){
  const opts=options();
  const server=preview({profile:opts.qa?'A':'guest',art:opts['no-art']?null:opts.art,entry:opts.entry});
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/entrance-lab/'));
}
