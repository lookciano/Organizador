export function structure({projects,disciplines,lots,ties}){
// Storage keys stay fixed when the presentation order changes.
const original=[
['Equipamentos Principais','Reatores','Compensador Síncrono','Disjuntores','TP e TCs','TC de Neutro','Chaves Seccionadoras','Chaves de By-Pass','Bobinas de Bloqueio','Reator de Neutro','Para-raios','Pórticos','Painéis QDCA e QDCC','Cubículos','Banco de Baterias','GMG','Caixa de Junção e Caixa de Cabos','Transformador de Serviço Auxiliar','Painel de Rede Corporativa'],
['Comissionamento','Startup das Subestações','Acessos às Subestações','Testes de Aceitação em Fábrica'],
[],['SPCS Telecom','CFTV — TAESA','CFTV — Grande Sertão'],['Materiais e Equipamentos','Cabos de Força e Controle','Cabos de Instrumentação'],['Projetos Construtivos'],['Regulatório'],['Ações Críticas e Encaminhamentos','Críticos da semana','Responsáveis','Reuniões e decisões']]
const names={'0':'Contexto do projeto'}
original.forEach((a,i)=>a.forEach((v,j)=>names[(i+1)+(j?'.'+j:'')]=v))
const order=['1','5','4','2','6','7','8']
const children={},parent={},number={}
for(const [i,key] of order.entries()){
 const existing=Object.keys(names).filter(id=>id.startsWith(key+'.'))
 children[key]=key==='1'?existing.slice(0,10):key==='5'?
  [...Array.from({length:8},(_,idx)=>'1.'+(11+idx)),...existing,'4.1','4.2']:key==='4'?[]:existing
 ;[key,...children[key]].forEach((id,j)=>{
   parent[id]=key
   number[id]=String(i+1)+(j?'.'+j:'')
 })
}
const stations=['Ceará Mirim II','Ourolândia II','Pau Ferro','Garanhuns II','Jussiape (GST)','Jussiape (TAESA)','Jussiape','Ibicoara','Igaporã III','João Pessoa II','Messias','Pilões III','Campina Grande III','Extremoz II','São João do Paraíso','Capelinha 3','Itabira 5']
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ouruland/g,'ouroland').replace(/[^a-z0-9]+/g,' ').trim()
const projectNodes={}
const projectSites=[]
// TELECOM is reserved for the historical combined discipline.
const fields=[['CIV','Civil'],['ELM','Eletromecânico'],['ELE','Elétrico'],['TEL','Telecom'],['CFTV','CFTV']]
for(const p of projects){
 const site=p.site==='Jussiape'?p.site+' · '+p.lot:p.site
 const sid='6.'+p.code.split(' ')[1]
 function node(id,label,num,path){
   const n={id,label,num,path,site,code:p.code,lot:p.lot,children:[]}
   projectNodes[id]=n
   return n
 }
 const lot=lots[p.lot]
 const index=projectSites.filter(n=>n.lot===p.lot).length+1
 const station=node(sid,site,'5.'+lot.slice(-1)+'.'+index,lot+' / '+p.code+' · '+p.site)
 station.tie=ties[p.code]||''
 projectSites.push(station)
 for(const [j,[key,title]] of fields.entries()){
   const group=node(sid+'.'+key,title,station.num+'.'+(j+1),station.path+' / '+title)
   if(key==='TEL'||key==='CFTV')group.archive=sid+'.TELECOM'
   station.children.push(group)
 }
}

for(const n of Object.values(projectNodes)){
 names[n.id]=n.label
 parent[n.id]='6'
 number[n.id]=n.num
 children['6'].push(n.id)
}

return {names,order,children,parent,number,stations,norm,projectNodes,projectSites,lots,ties}
}
