"use client";
import {useEffect,useRef,useState} from "react";
import dynamic from "next/dynamic";
import {api} from "@/lib/api";
import {DevelopmentReply,developmentCrossingText} from "@/lib/development";
import {C,Card,CardTitle,Note,Row} from "./apex";
const DevelopmentMap=dynamic(()=>import("./DevelopmentMap"),{ssr:false});

export default function DevelopmentCheck({propertyId,lat,lng}:{propertyId:number;lat:number|null;lng:number|null}) {
  const [check,setCheck]=useState<DevelopmentReply|null>(null);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const inFlight=useRef(false);
  const generation=useRef(0);
  useEffect(()=>{
    const current=++generation.current;
    setCheck(null);setOpen(false);setError(null);setBusy(false);inFlight.current=false;
    const controller=new AbortController();
    // Our saved record only: never contacts Viking Atlas on page view/scroll.
    api<DevelopmentReply>(`/api/development/${propertyId}`,{signal:controller.signal},{background:true})
      .then(value=>{if(current===generation.current)setCheck(value);})
      .catch(e=>{if(current===generation.current&&!controller.signal.aborted)setError(e.message||"Saved development check could not be loaded.");});
    return()=>{controller.abort();generation.current++;};
  },[propertyId]);
  async function show(){
    if(inFlight.current)return;
    if(check?.status==="completed"){setOpen(v=>!v);return;}
    const current=generation.current;
    inFlight.current=true;setBusy(true);setError(null);
    try{
      const value=check?.status==="pending"
        ?await api<DevelopmentReply>(`/api/development/${propertyId}`)
        :await api<DevelopmentReply>(`/api/development/${propertyId}/check`,{method:"POST"});
      if(current===generation.current){setCheck(value);setOpen(value.status==="completed");}
    }catch(e:any){if(current===generation.current)setError(e.message||"Development check could not complete.");}
    finally{if(current===generation.current){inFlight.current=false;setBusy(false);}}
  }
  const result=check?.result;
  const unavailable=!!check&&!check.available&&check.status==="not_checked";
  return <Card style={{marginTop:24}}>
    <section aria-label="Development checks">
      <CardTitle sub="Recorded parcel and public infrastructure, checked only when you request it.">Development</CardTitle>
      <div style={{marginTop:16,display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
        <button type="button" onClick={show} disabled={busy||!check||unavailable||check.status==="failed"||check.status==="expired"}
          aria-expanded={open} style={{padding:"11px 17px",border:`1px solid ${C.border}`,borderRadius:10,background:C.dark,color:C.darkText,fontWeight:650,cursor:busy?"wait":"pointer",opacity:unavailable?0.6:1}}>
          {busy?"Checking this property…":check?.status==="completed"?(open?"Close development check":"View saved development check"):check?.status==="pending"?"Check saved status":"Check development"}
        </button>
        {check?.saved_at&&<span style={{fontSize:13,color:C.good}}>✓ Saved to this property · {new Date(check.saved_at).toLocaleDateString("en-NZ")}</span>}
      </div>
      <div role="status" aria-live="polite" style={{fontSize:13,color:C.label,marginTop:10}}>
        {unavailable?(lat==null||lng==null?"A reliable map location is needed before checking this property.":"Development checks are not connected yet."):check?.status==="pending"?"A check has already been requested. No second request will be purchased.":check?.status==="failed"?"The previous check did not complete. An administrator must review it before another paid attempt.":check?.status==="expired"?"This saved check is unavailable. No automatic refresh has been purchased.":!open&&check?.status==="completed"?"Reopens the saved result without buying another check.":null}
      </div>
      {error&&<p role="alert" style={{color:C.danger,fontSize:13}}>{error}</p>}
      {open&&result&&<div style={{marginTop:20}}>
        {lat!=null&&lng!=null&&result.geojson&&result.geojson.features.length>0&&<DevelopmentMap result={result} lat={lat} lng={lng}/>}
        <div style={{marginTop:18}}>
          <Row label="Parcel at the listing location" value={result.parcel.found?result.parcel.appellation||`LINZ parcel ${result.parcel.linz_id}`:"Not returned"}/>
          <Row label="Recorded pipe crossings" value={developmentCrossingText(result)}/>
          <Row label="Connection capacity / council consent" value="Not confirmed"/>
          <Row label="Council coverage" value={result.council?.pipe_feed_available===false?"Not available":result.council?.name||"Not specified"}/>
        </div>
        {!!result.pipes_crossing_parcel?.length&&<ul style={{fontSize:13,lineHeight:1.7}}>{result.pipes_crossing_parcel.map((pipe,i)=><li key={i}>{[pipe.network,pipe.diameter_mm!=null?`${pipe.diameter_mm} mm`:null,pipe.material,pipe.install_date].filter(Boolean).join(" · ")||"Pipe details not supplied"}</li>)}</ul>}
        {result.parcel.found&&<Note>The parcel is selected from the listing’s mapped location. Confirm its title and boundary before relying on it; units may share a parent parcel.</Note>}
        {result.warnings?.map((warning,i)=><Note key={i}>{warning}</Note>)}
        {result.limitations&&<Note>{result.limitations}</Note>}
        <Note>{check.notice}</Note>
        <div style={{fontSize:12,color:C.label,marginTop:12}}>Source: Viking Atlas · {result.attribution?.map(item=>[item.name,item.licence].filter(Boolean).join(" — ")).join(" · ")||"Publisher attribution not supplied"}</div>
      </div>}
    </section>
  </Card>;
}
