"use client";
import {useEffect, useRef, useState} from "react";
import "leaflet/dist/leaflet.css";
import {aerialTilesAsync} from "@/lib/imagery";
import {DevelopmentResult, developmentFeatureKind} from "@/lib/development";

const colors: Record<string,string> = {parcel:"#f4d35e", water:"#4fafff", wastewater:"#fd9b64", stormwater:"#77e6c4", other:"#e8e8ee"};
export default function DevelopmentMap({result,lat,lng}:{result:DevelopmentResult;lat:number;lng:number}) {
  const host=useRef<HTMLDivElement>(null);
  const [error,setError]=useState<string|null>(null);
  useEffect(()=>{
    let cancelled=false; let map:any=null;
    (async()=>{
      const L=(await import("leaflet")).default;
      const photo=await aerialTilesAsync();
      if(cancelled||!host.current)return;
      map=L.map(host.current,{center:[lat,lng],zoom:18,scrollWheelZoom:false,maxZoom:photo.maxZoom});
      let drawn=false,failed=0;
      L.tileLayer(photo.url,{attribution:photo.attribution,maxZoom:photo.maxZoom,maxNativeZoom:photo.maxNativeZoom})
        .on("tileload",()=>{drawn=true;if(!cancelled)setError(null);})
        .on("tileerror",()=>{if(!drawn&&++failed>=4&&!cancelled)setError("Satellite imagery is unavailable. The recorded overlay is still shown.");}).addTo(map);
      const geometry=L.geoJSON(result.geojson as any,{
        style:(feature:any)=>{
          const kind=developmentFeatureKind(feature?.properties,feature?.geometry?.type);
          return {color:colors[kind],weight:kind==="parcel"?3:4,fillOpacity:kind==="parcel"?.05:.2,dashArray:kind==="stormwater"?"8 5":undefined};
        },
        pointToLayer:(feature:any,point:any)=>L.circleMarker(point,{radius:5,color:colors[developmentFeatureKind(feature.properties,feature.geometry?.type)],weight:2}),
        onEachFeature:(feature:any,layer:any)=>{
          const text=document.createElement("div");
          const props=feature.properties??{};
          text.textContent=[developmentFeatureKind(props,feature.geometry?.type),props.material,props.diameter_mm?`${props.diameter_mm} mm`:null,props.install_date].filter(Boolean).join(" · ");
          layer.bindPopup(text);
        }
      }).addTo(map);
      if(geometry.getBounds().isValid())map.fitBounds(geometry.getBounds(),{padding:[20,20],maxZoom:19});
    })().catch(()=>{if(!cancelled)setError("The satellite map could not load. Saved results are available below.");});
    return()=>{cancelled=true;map?.remove();};
  },[result,lat,lng]);
  return <div>
    <div ref={host} role="img" aria-label="Satellite view with saved parcel and council infrastructure overlay" style={{height:360,borderRadius:12,overflow:"hidden",background:"#28332e"}}/>
    <div style={{display:"flex",gap:16,flexWrap:"wrap",fontSize:12,marginTop:9}}>
      {Object.entries({parcel:"Parcel",water:"Water",wastewater:"Wastewater",stormwater:"Stormwater"}).map(([kind,label])=><span key={kind}><span aria-hidden style={{display:"inline-block",width:15,height:3,background:colors[kind],verticalAlign:"middle",marginRight:5}}/>{label}</span>)}
    </div>
    {error&&<p role="status" style={{fontSize:13,color:"#8b5610"}}>{error}</p>}
  </div>;
}
