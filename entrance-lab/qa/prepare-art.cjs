'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {parseArgs}=require('node:util');
const root=path.resolve(__dirname,'..');
const rows=require('./art-list.json');
function options(args=process.argv.slice(2)){
  return parseArgs({args,strict:true,options:{
    kit:{type:'string'},art:{type:'string'},entry:{type:'string'},out:{type:'string'},
    chrome:{type:'string'},playwright:{type:'string'},qa:{type:'boolean'},'no-art':{type:'boolean'}
  }}).values;
}
function canonical(p){
  const full=path.resolve(p);
  if(fs.existsSync(full))return fs.realpathSync(full);
  const up=path.dirname(full);
  if(up===full)throw Error('Missing volume');
  return path.join(canonical(up),path.basename(full));
}
function under(p,dir){
  const rel=path.relative(dir,p);
  return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));
}
function external(p,kit){
  if(!p)throw Error('Specify a separate local output directory.');
  const full=canonical(p);
  if(under(full,canonical(path.resolve(root,'..')))||(kit&&under(full,canonical(kit))))
    throw Error('Review files must be kept outside the frontend and Kit.');
  return full;
}
function digest(data){return crypto.createHash('sha256').update(data).digest('hex');}
function verify(row,file){
  if(!/^[a-z0-9-]+\.webp$/.test(row.name)||row.source!=='Entrance/site/assets/'+row.name)
    throw Error('Unexpected filename');
  if(!fs.lstatSync(file).isFile())throw Error('Not a regular image file');
  const raw=fs.readFileSync(file);
  if(raw.length!==row.size||digest(raw)!==row.sha256)throw Error('Unexpected image contents: '+row.name);
  return raw;
}
function verifiedArt(folder,strict=false){
  const found=new Map();
  if(!folder)return found;
  const base=external(folder);
  for(const row of rows){
    const file=path.join(base,row.name);
    if(!fs.existsSync(file)&&!strict)continue;
    verify(row,file);
    found.set(row.name,file);
  }
  return found;
}
function prepare(opts){
  if(!opts.kit||!opts.art)throw Error('Use --kit <Kit> --art <external folder>');
  const kit=canonical(opts.kit),folder=external(opts.art,kit);
  const sums=fs.readFileSync(path.join(kit,'SHA256SUMS.txt'),'utf8').replace(/^\uFEFF/,'').split(/\r?\n/);
  const index=new Map(sums.map(row=>[row.slice(66).replaceAll('\\','/'),row.slice(0,64)]));
  if(rows.length!==10||new Set(rows.map(r=>r.name)).size!==10)throw Error('Invalid asset list');
  const checked=rows.map(row=>{
    const file=path.resolve(kit,row.source);
    if(!under(canonical(file),kit)||index.get(row.source)!==row.sha256)throw Error('Kit checksum mismatch');
    const target=path.join(folder,row.name);
    if(fs.existsSync(target))verify(row,target);
    return {row,target,raw:verify(row,file)};
  });
  fs.mkdirSync(folder,{recursive:true});
  for(const {target,raw} of checked){
    if(!fs.existsSync(target))fs.writeFileSync(target,raw,{flag:'wx'});
  }
  console.log('PASS external art',verifiedArt(folder,true).size,'files');
}
module.exports={options,root,rows,external,verifiedArt,digest};
if(require.main===module)prepare(options());
