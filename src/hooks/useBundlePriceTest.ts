'use client';
import {trackCustomEvent} from '@/lib/pixel-events';
import {useEffect,useState} from 'react';
import {BUNDLE_PRICE_TEST_ID,type PriceAssignment} from '@/lib/bundle-price-test';
export function useBundlePriceTest() {
 const [state,setState]=useState<{ready:boolean;assignment:PriceAssignment|null;error:string}>({ready:false,assignment:null,error:''});
 useEffect(()=>{
  let cancelled=false;
  async function load(){
   try{
    let visitorId='';
    try{visitorId=localStorage.getItem('ar_price_visitor_v1')||'';}catch{}
    if(!/^[a-f0-9-]{36}$/.test(visitorId)){visitorId=crypto.randomUUID();try{localStorage.setItem('ar_price_visitor_v1',visitorId);}catch{}}
    const r=await fetch('/api/bundle-price-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'assign',visitorId,route:window.location.pathname}),signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw new Error('Unable to load prices. Please reload to try again.');
    const data=await r.json();if(!cancelled)setState({ready:true,assignment:data.assignment,error:''});
   }catch(e){if(!cancelled)setState({ready:false,assignment:null,error:e instanceof Error?e.message:'Unable to load prices.'});}
  }
  void load();return()=>{cancelled=true};
 },[]);
 return state;
}
export async function recordPriceExposure(assignment:PriceAssignment){
 try{
  const r=await fetch('/api/bundle-price-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'exposure',assignmentId:assignment.id}),keepalive:true});
  if(!r.ok)return;
  const data=await r.json();
  if(data.recorded){const tags={experiment_id:BUNDLE_PRICE_TEST_ID,experiment_variant:assignment.variant};window.gtag?.('event','experiment_exposure',tags);trackCustomEvent('PriceExperimentExposure',tags,{eventId:`${assignment.id}:exposure`});}
 }catch{/* Analytics never blocks checkout. */}
}
