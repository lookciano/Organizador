const $=q=>document.querySelector(q), esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=d=>'<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>'
const plus=icon('M12 5v14M5 12h14'),clock=icon('M3 12a9 9 0 1 0 3-6L3 9m0-6v6h6m3-2v5l4 2')
$('#menu').innerHTML=icon('M3 4h18v16H3zM9 4v16')
$('#find').insertAdjacentHTML('afterbegin',icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'))
$('#context').insertAdjacentHTML('afterbegin',icon('M5 3h10l4 4v14H5zM9 11h6m-6 5h6'))
const art='<svg viewBox="0 0 430 124" preserveAspectRatio="xMaxYMax meet"><circle cx="260" cy="61" r="39" fill="#f4d599"/><path fill="#c8e4da" d="M0 124Q70 72 141 88T287 76T430 59V124"/><path fill="#a2cfc1" d="M58 124Q179 69 265 97T430 78V124"/><path fill="#7eb6a6" d="M185 124Q320 83 430 105V124"/><g stroke="#397e70" fill="none" stroke-width="1.4" stroke-linejoin="round"><path id="tower" d="M316 122 331 56 326 22 335 6 344 22 339 56 354 122M311 27H359L344 21H326L311 27V33M359 27V33M305 43H365L342 36H328L305 43V49M365 43V49M299 60H371L340 54H330L299 60V66M371 60V66M317 120 348 96 325 82 342 69 330 60M353 120 322 96 345 82 328 69 340 60M326 22 342 37 330 54M344 22 328 37 340 54"/><use href="#tower" transform="translate(-5 44) scale(.53)"/><path stroke-width=".8" d="M0 39Q91 88 160 62Q248 99 311 33M0 55Q80 93 157 70Q236 105 305 49M0 72Q83 96 154 79Q230 109 299 66M359 33Q399 52 430 42M365 49Q402 65 430 56M371 66Q400 79 430 71"/></g></svg>'
let area='1',filter='',rows=[],ai=false,topic,version,loaded=false,request=0
const latest=id=>rows.findLast(r=>r.topic===id),points=id=>latest(id)?.items||[],visible=id=>points(id).filter(x=>!filter||x.site===filter)
const dlg=$('dialog'),box=$('dialog textarea'),drafts={}
function groups(items,number=false){
 return [...new Set(items.map(x=>x.site))].map(s=>'<div class="group">'+esc(s)+'</div><ul>'+items.map((x,i)=>x.site===s?'<li>'+(number?'<span class="meta">#'+(i+1)+' </span>':'')+esc(x.text)+'</li>':'').join('')+'</ul>').join('')
}
const expanded=new Set()
let query='',lotFilter=''
function tree(){
 const q=norm(query)
 const found=n=>!q||norm(n.path+' '+n.lot+' '+(n.tie||'')).includes(q)
 function controls(n){
   return '<button class="icon" aria-label="Histórico de '+esc(n.label)+'" data-log="'+n.id+'">'+clock+'</button><button class="icon" aria-label="Atualizar '+esc(n.label)+'" data-open="'+n.id+'">'+plus+'</button>'
 }
 function branch(n){
   const sub=n.children.map(branch).join('')
   if(!sub&&!found(n))return ''
   const updates=visible(n.id)
   const notes=updates.length?'<ul class="notes">'+updates.map(x=>'<li>'+esc(x.text)+'</li>').join('')+'</ul>':''
   if(!n.children.length)return '<div class="leaf discipline"><div class="flex"><button class="topic" data-open="'+n.id+'"><span class="num">'+n.num+'</span>'+esc(n.label)+'</button><span class="right"></span>'+controls(n)+'</div>'+notes+'</div>'
   const title=esc(n.code)+' · '+esc(n.site)+(n.tie?'<small>'+esc(n.tie)+'</small>':'')
   return '<details class="station" data-node="'+n.id+'" '+(expanded.has(n.id)||q||filter?'open':'')+'><summary><span class="num">'+n.num+'</span><b>'+title+'</b><span class="right meta">'+n.children.length+' disciplinas</span></summary>'+notes+'<div class="flex actions"><button data-open="'+n.id+'">'+plus+'Atualizar subestação</button><button data-log="'+n.id+'">'+clock+'Histórico</button></div>'+sub+'</details>'
 }
 const content=Object.entries(lots).map(([lot,key])=>{
   if(lotFilter&&lotFilter!==lot)return ''
   const body=projectSites.filter(n=>n.lot===lot&&(!filter||n.site===filter)).map(branch).join('')
   return body?'<h3 class="lot">'+key+' · Grande Sertão '+key.slice(-1)+'</h3>'+body:''
 }).join('')
 return content||(filter==='Geral'?'<p>Os registros gerais ficam no resumo da área.</p>':'<p>Nenhum item encontrado para essa seleção.</p>')
}
function projectPanel(){
 return '<div class="flex"><h2>Subestações por lote</h2></div><div class="lotbar">'+[['','Todos'],...Object.entries(lots)].map(([id,key])=>'<button data-lot="'+id+'" aria-pressed="'+(lotFilter===id)+'">'+key+'</button>').join('')+'</div><label class="treeSearch"><input id="projectQuery" type="search" value="'+esc(query)+'" placeholder="Buscar subestação ou disciplina" aria-label="Pesquisar projetos construtivos"></label><div id="tree">'+tree()+'</div>'
}
document.addEventListener?.('toggle',e=>{
 const id=e.target.dataset?.node
 if(id&&e.target.isConnected&&!query)e.target.open?expanded.add(id):expanded.delete(id)
},true)
function nav(){
 let q=norm($('#search').value)
 $('nav').innerHTML=Object.keys(names).filter(id=>id!=='0'&&(q?norm((projectNodes[id]?.code||'')+' '+names[id]).includes(q):!id.includes('.'))).sort((a,b)=>number[a].localeCompare(number[b],'pt',{numeric:true})).map(id=>'<button data-go="'+id+'" class="'+(area===id?'active':'')+'"><span>'+number[id]+'</span>'+esc(projectNodes[id]?.path||names[id])+'</button>').join('')||'<p>Nenhum tópico encontrado.</p>'
}
function render(){
 nav()
 const ids=children[area].filter(id=>area!=='6'||!lotFilter||projectNodes[id].lot===lotFilter)
 const highlights=(area==='6'&&lotFilter?ids:[area,...ids]).flatMap(id=>visible(id).slice(-1).map(x=>({id,...x}))).sort((a,b)=>latest(b.id).seq-latest(a.id).seq)
 const options=area==='6'?['Geral',...projectSites.map(n=>n.site),...new Set(points('6').map(x=>x.site).filter(s=>s!=='Geral'&&!projectSites.some(n=>n.site===s)))]:['Geral',...new Set([...stations,...rows.flatMap(r=>r.items.map(x=>x.site)),filter].filter(s=>s&&s!=='Geral'))]
 $('#report').innerHTML='<div class="hero">'+art+'<h4>Área '+number[area].padStart(2,'0')+'</h4><h1>'+names[area]+'</h1></div><section><div class="flex"><h2>'+(ids.length?'Resumo executivo':'Resumo')+'</h2><select aria-label="Filtrar subestação" class="right"><option value="">Todas as subestações</option>'+options.map(s=>'<option '+(s===filter?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select></div>'+
 (!loaded?'<p>Buscando registros…</p>':!highlights.length?'<p>'+(filter?'Sem atualizações para esta seleção.':'Ainda não há atualizações. Registre a primeira informação para iniciar o resumo.')+'</p>':ids.length?'<ul style="margin-top:14px">'+highlights.slice(0,5).map(x=>'<li><b>'+esc(projectNodes[x.id]?.path||names[x.id])+'</b>'+(projectNodes[x.id]?'':' · '+esc(x.site))+' — '+esc(x.text.length>155?x.text.slice(0,152)+'…':x.text)+'</li>').join('')+'</ul>':groups(visible(area)))+
 '<footer><button class="primary" data-open="'+area+'">'+plus+'Atualizar área</button><button data-log="'+area+'">'+clock+'Histórico</button></footer></section>'+
 (area==='6'?projectPanel():ids.length?'<div class="flex"><h2>Itens da área</h2><span class="meta right">'+ids.length+' itens</span></div><div class="list">'+ids.map(id=>'<article><div class="flex"><button class="topic" data-open="'+id+'"><span class="num">'+number[id]+'</span>'+names[id]+'</button><button class="right icon" aria-label="Histórico de '+names[id]+'" data-log="'+id+'">'+clock+'</button><button class="icon" aria-label="Atualizar '+names[id]+'" data-open="'+id+'">'+plus+'</button></div>'+(visible(id).length?'<div class="points">'+groups(visible(id))+'</div>':'')+'</article>').join('')+'</div>':'')
 if(area==='6')$('#projectQuery').oninput=e=>{query=e.target.value;$('#tree').innerHTML=tree()}
 $('#report select').onchange=e=>{filter=e.target.value;lotFilter='';render()}
}
function editor(id,history=false){
 topic=id;version=latest(id)?.seq||0
 $('#title').textContent=projectNodes[id]?.path||names[id]
 $('#current').innerHTML=groups(points(id),true)
 $('#help').textContent=(ai&&id!=='0')?'Escreva naturalmente, inclusive para corrigir registros anteriores.':'O contexto orienta a IA em todos os tópicos.'
 if(projectNodes[id])$('#help').textContent='Subestação definida pelo item. '+(ai?'Escreva uma atualização ou correção.':'Um ponto por linha. Exemplo: Corrija #1 para entrega em 20/12.')
 box.value=drafts[id]||''
 $('dialog .error').textContent=''
 $('dialog details').open=history
 const logs=key=>rows.filter(r=>r.topic===key).reverse().map(r=>'<div class="log"><small>'+esc(r.author)+' · '+new Date(r.time).toLocaleString('pt-BR')+'</small>'+esc(r.msg)+'</div>').join('')
 const archive=projectNodes[id]?.archive
 const previous=archive?logs(archive):''
 $('#history').innerHTML=(logs(id)||'<p>Sem registros neste item.</p>')+
   (previous?'<h3>Histórico anterior · Telecom e CFTV</h3><small>Registros da antiga caixa conjunta, apenas para consulta.</small>'+previous:'')
 dlg.showModal()
 if(history)$('dialog details').scrollIntoView();else box.focus()
}
$('#search').oninput=nav
$('#menu').onclick=$('#shade').onclick=()=>document.body.classList.toggle('fold')
$('#context').onclick=()=>editor('0')
$('#close').onclick=()=>dlg.close()
dlg.onclose=()=>drafts[topic]=box.value
document.onclick=e=>{
 let b=e.target.closest('button');if(!b)return
 if(b.hasAttribute('data-lot')){lotFilter=b.dataset.lot;filter='';render();return}
 let {go,open,log}=b.dataset
 if(go){area=parent[go];filter='';query='';lotFilter='';$('#search').value='';if(innerWidth<=800)document.body.classList.remove('fold');render();scrollTo(0,0);if(go.includes('.'))editor(go)}
 if(open||log)editor(open||log,!!log)
}
async function sync(){
 let token=++request
 try{
 const r=await fetch('/relatorio-vivo/api'),data=await r.json()
 if(token!==request)return
 if(r.status===401){location.replace('/');return}
 if(r.status===403){location.replace('/');return}
 if(!r.ok)throw Error(data.error)
 let changed=!loaded||rows.length!==data.rows.length||ai!==data.ai
 rows=data.rows;ai=data.ai;loaded=true
 $('#status').textContent=ai?'IA configurada':'IA indisponível'
 if(changed)render()
 }catch(e){$('#status').textContent='Sem conexão';if(!loaded)$('#report').textContent=e.message}
}
$('dialog form').onsubmit=async e=>{
 e.preventDefault()
 if(!box.value.trim()||!loaded)return
 $('#send').disabled=true;$('#close').disabled=true;box.readOnly=true;dlg.oncancel=e=>e.preventDefault()
 try{
 let r=await fetch('/relatorio-vivo/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:topic,msg:box.value,version})})
 let data=await r.json()
 if(r.status===401||r.status===403)throw Error('Sessão expirada. Copie sua mensagem antes de entrar novamente.')
 if(r.status===409){drafts[topic]=box.value;await sync();editor(topic)}
 if(!r.ok)throw Error(data.error)
 box.value='';dlg.close();if(!projectNodes[topic]){filter='';lotFilter=''}await sync();render()
 }catch(e){$('dialog .error').textContent=e.message}
 finally{$('#send').disabled=false;$('#close').disabled=false;box.readOnly=false;dlg.oncancel=null}
}
render();sync();setInterval(()=>{if(!document.hidden)sync()},12000)

$('#back').onclick=()=>location.assign('/')

const incoming=$('#incoming'), choice=$('#choice'), destination=$('#destination')
const notice=$('#notice'), savedButton=$('#showSaved')
let routing=false,savedId=''
const destinationPath=id=>[names[parent[id]],parent[id]===id?'':projectNodes[id]?.path||names[id]].filter(Boolean).join(' → ')
const routes=Object.keys(names).filter(id=>id!=='0').sort((a,b)=>number[a].localeCompare(number[b],'pt',{numeric:true}))
destination.innerHTML='<option value="">Selecione o destino</option>'+routes.map(id=>'<option value="'+id+'">'+esc(destinationPath(id))+'</option>').join('')
function feedback(message,problem=false){
 notice.classList.toggle('problem',problem)
 notice.textContent=message
}
function pending(value){
 routing=value
 incoming.readOnly=value
 for(const control of document.querySelectorAll('#inbox button,#inbox select'))control.disabled=value
 $('#accept').disabled=value||!destination.value
}
function resetInput(){
 choice.hidden=true
 $('#startActions').hidden=false
 savedButton.hidden=true
 destination.value=''
 feedback('')
}
function targetChanged(){
 const id=destination.value
 $('#targetPath').textContent=id?'Registrar em '+destinationPath(id)+'?':''
 $('#accept').disabled=routing||!id
}
function suggest(id,question){
 savedButton.hidden=true
 choice.hidden=false
 $('#startActions').hidden=true
 destination.value=id
 feedback(question||(!id?'Escolha o local da atualização.':''))
 targetChanged()
}
async function postReport(endpoint,body){
 const response=await fetch('/relatorio-vivo/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await response.json()
 if(!response.ok)throw Object.assign(Error(data.error||'Não foi possível concluir a solicitação.'),{status:response.status})
 return data
}
async function submitInput(confirmed){
 if(routing||!loaded){if(!loaded)feedback('Aguarde a conexão com o relatório.',true);return}
 const msg=incoming.value.trim()
 if(!msg){feedback('Escreva a atualização antes de enviar.',true);incoming.focus();return}
 let id=confirmed?destination.value:''
 savedButton.hidden=true
 pending(true)
 try{
   if(!confirmed){
     feedback('Identificando o destino…')
     const result=await postReport('route',{msg})
     id=routes.includes(result.id)?result.id:''
     if(result.decision!=='save'||!id){suggest(id,result.question);return}
   }
   if(!id){suggest('','Escolha o destino da informação.');return}
   feedback('Atualizando '+destinationPath(id)+'…')
   await postReport('api',{id,msg,version:latest(id)?.seq||0})
   savedId=id
   incoming.value=''
   resetInput()
   feedback('Registrado em '+destinationPath(id)+'.')
   savedButton.hidden=false
   await sync()
 }catch(error){
   if(error.status===409)await sync()
   if(id&&!choice.hidden)targetChanged()
   if(id&&choice.hidden)suggest(id,'')
   feedback(error.status?error.message:'Conexão interrompida. Confira o histórico antes de reenviar.',true)
 }finally{pending(false)}
}
$('#inbox').onsubmit=e=>{e.preventDefault();if(choice.hidden)submitInput(false)}
$('#manual').onclick=()=>{suggest('','');destination.focus()}
$('#accept').onclick=()=>submitInput(true)
$('#editInput').onclick=()=>{resetInput();incoming.focus()}
$('#cancelInput').onclick=()=>{incoming.value='';resetInput();feedback('Entrada cancelada. Nada foi registrado.')}
incoming.oninput=()=>{if(!routing)resetInput()}
destination.onchange=targetChanged
savedButton.onclick=()=>{
 area=parent[savedId];query='';filter='';lotFilter='';$('#search').value=''
 if(projectNodes[savedId])expanded.add(savedId.split('.').slice(0,2).join('.'))
 render()
 editor(savedId,true)
}
