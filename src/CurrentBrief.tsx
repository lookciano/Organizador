import {useState} from "react";
import type {ReactNode} from "react";

export type BriefRow={
  ids:string[];title:string;detail:string;priority:number;reviewed:boolean;
  warning:string;due?:string;fact?:string;owner?:string;
};
export type BriefGroup={name:string;rows:BriefRow[]};

const day=(stamp:string)=>stamp.split("-").reverse().join("/");
const info=(row:BriefRow)=>[row.warning,row.owner,row.fact&&"Fato em "+day(row.fact),row.due&&"Prazo "+day(row.due),row.reviewed&&"Revisado"].filter(Boolean).join(" · ");
const primary=(rows:BriefRow[])=>rows.slice(0,Math.max(2,rows.filter(row=>row.priority===0).length));

export function CurrentBrief({groups,copy,open,saved}:{
  groups:BriefGroup[];copy:(text:string)=>ReactNode;open?:(id:string)=>void;saved:boolean;
}){
  const [selected,setSelected]=useState("");
  const [all,setAll]=useState(false);
  const site=groups.some(g=>g.name===selected)?selected:"";
  const visible=groups.filter(g=>!site||g.name===site);
  const hidden=visible.reduce((n,g)=>n+g.rows.length-primary(g.rows).length,0);
  const lines=(g:BriefGroup)=>all?g.rows:primary(g.rows);
  const text=visible.map(g=>[g.name,...lines(g).map(r=>"• "+[r.title+" — "+r.detail,info(r)].filter(Boolean).join(" · "))].join("\n")).join("\n\n");
  return <section className="current-brief" aria-label="Síntese atual">
    <div className="current-toolbar">
      <strong>{all?"Todos os assuntos":"Prioridades por local"}</strong>
      {copy(text)}
      {groups.length>1&&<select aria-label="Filtrar síntese por local" value={site} onChange={e=>{setSelected(e.target.value);setAll(false);}}>
        <option value="">Todos os locais</option>
        {groups.map(g=><option key={g.name} value={g.name}>{g.name}</option>)}
      </select>}
    </div>
    {!saved&&<small>Com base nas fichas atuais. A síntese da IA ainda não está atualizada.</small>}
    {visible.map(g=><section key={g.name} className="current-site">
      <h4>{g.name} <small>· {g.rows.length}</small></h4>
      {lines(g).map((row,index)=><article key={index}>
        <div>{row.priority===0&&<b className="current-blocked">Bloqueado</b>}
          <strong>{row.title}</strong>
        </div>
        {row.detail!==row.title&&<p>{row.detail}</p>}
        {info(row)&&<small className={row.warning?"station-warning":""}>{info(row)}</small>}
        {open&&row.ids.map((id,n)=><button type="button" key={id} onClick={()=>open(id)}>
          {row.ids.length===1?"Abrir ficha":"Ficha "+(n+1)}
        </button>)}
      </article>)}
    </section>)}
    {hidden>0&&<button type="button" className="button secondary" aria-expanded={all} onClick={()=>setAll(!all)}>
      {all?"Mostrar prioridades":"Ver mais "+hidden+" no recorte"}
    </button>}
  </section>;
}
