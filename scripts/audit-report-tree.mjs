// Inspeção offline do modelo de referência. Não inicia o servidor nem acessa o banco.
import {readFile} from 'node:fs/promises';
import {buildStationRegistry} from '../server/stations.mjs';
import {reportStation} from '../server/report-stations.mjs';

const model=JSON.parse(await readFile(new URL('../estrutura-inicial.json',import.meta.url),'utf8'));
const nodes=[];
function visit(children,parent_id=null,parents=[]){
  for(const {id,titulo,filhos} of children){
    const path=[...parents,titulo];
    nodes.push({id,parent_id,title:titulo,node_path:path.join(' > ')});
    visit(filhos,id,path);
  }
}
visit(model.secoes);
const registry=buildStationRegistry(nodes);
const rows=[['ID','Caminho no modelo inicial','Subestação ou frente pelo caminho','Observação']];
let resolved=0,ambiguous=0;
for(const node of nodes){
  const {names,warning}=reportStation(node,registry);
  if(warning)ambiguous++;
  else if(names.length)resolved++;
  rows.push([node.id,node.node_path,names.join(' / '),warning||(names.length?'Conferir com o local cadastrado':'O caminho não determina o local')]);
}
console.error({total:nodes.length,resolved,ambiguous,other:nodes.length-resolved-ambiguous});
console.log('\uFEFF'+rows.map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(';')).join('\r\n'));
