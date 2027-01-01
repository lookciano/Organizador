import {canonicalStation,canonicalStations,normalizeStation,stationKey} from './stations.mjs';

const unique=names=>[...new Set(names.filter(Boolean))];
const compatible=(a,b)=>a===b||normalizeStation(a)===normalizeStation(b)&&(a==='Jussiape'||b==='Jussiape');
const specific=names=>names.filter(n=>n!=='Jussiape'||!names.some(s=>s.startsWith('Jussiape (')));

// The tree is evidence, not permission to copy a shared fact to every child.
export function reportStation(item,registry){
  const raw=String(item.location||'').trim();
  if(!registry.length)return {names:unique(raw.split(/\s*[,;]\s*/)),warning:''};
  const path=String(item.node_path||'').split(/\s*[>›]\s*/);
  const tree=specific(unique(path.flatMap(part=>canonicalStations(part,registry))));
  const field=unique(canonicalStations(raw,registry));
  const matches=tree.filter(t=>field.some(f=>compatible(f,t)));
  if(tree.length&&field.length&&(!matches.length||tree.length===1&&field.some(f=>!compatible(f,tree[0]))))
    return {names:[],warning:'Conferir local. Estrutura indica '+tree.join(' / ')+' e cadastro indica '+raw+'.'};
  if(raw&&!field.length)
    return {names:[],warning:'Local não reconhecido no cadastro · '+raw};
  if(tree.length===1&&field.length<=1)return {names:specific(unique([...tree,...field])),warning:''};
  if(tree.length>1&&field.length===1&&matches.length>1)return {names:[],warning:'Conferir frente · '+tree.join(' / ')};
  if(field.length)return {names:field,warning:''};
  if(tree.length>1)return {names:[],warning:'Mais de uma subestação ou frente na estrutura · '+tree.join(' / ')};
  return {names:[],warning:''};
}

export function reportLocations(bullet,scope,registry){
  const groups=new Map();
  const notes=new Set();
  for(const l of bullet.locations||[]){
    const raw=String(l.name||'').trim(), detail=String(l.text||'').trim();
    if(!raw||!detail)continue;
    let name=canonicalStation(raw,registry)||raw;
    if(scope.names.length===1&&compatible(name,scope.names[0]))name=specific(unique([scope.names[0],name]))[0];
    if(scope.warning||canonicalStations(raw,registry).length>1||registry.length&&scope.names.length&&!scope.names.some(n=>compatible(n,name))){
      notes.add('Conferir local · '+raw+' — '+detail);
      continue;
    }
    const key=stationKey(name,registry);
    if(!groups.has(key))groups.set(key,{name,details:new Set()});
    groups.get(key).details.add(detail);
  }
  const locations=[...groups.values()].map(({name,details})=>({name,text:[...details].join(' ')}));
  let text=String(bullet.text||'').trim();
  if(notes.size){
    if(text==='Acompanhamento por local.')text='';
    text=[text,...notes].filter(Boolean).join(' ');
  }
  return {...bullet,text,locations};
}

// A date belongs to a location only if a record mentions it. Match aliases as
// complete words, with the scope preserved (normalizeStation strips brackets).
export function mentionsStation(text,name,registry){
  const fold=value=>' '+normalizeStation(String(value).replace(/[()]/g,' '))+' ';
  const body=fold(text);
  const entry=registry.find(e=>e.canonical===name);
  const labels=entry?.labels||[name];
  return labels.some(label=>{
    const needle=fold(label);
    if(needle.trim()==='')return false;
    let pos=body.indexOf(needle);
    while(pos>=0){
      const rest=body.slice(pos+needle.length);
      if(!/^(?:i{1,3}|iv|v|vi|\d{1,2}) /.test(rest)||/ (?:i{1,3}|iv|v|vi|\d{1,2}) $/.test(needle))return true;
      pos=body.indexOf(needle,pos+1);
    }
    return false;
  });
}
