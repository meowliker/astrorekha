// Test-only Supabase-shaped adapter; never loads environment files or opens a network connection.
exports.memoryDb = function () {
 const tables = { users: [], payments: [], settings: [], user_profiles: [], payment_gateway_requests: [] };
 const calls = [];
 const db = { tables, calls, from(table) {
  tables[table] ||= [];
  const filters=[];let operation='select',values,one=false,rowLimit=Infinity,ordering,upsertOptions={};
  const run=async()=>{
   calls.push({table,operation});
   let data=tables[table].filter(r=>filters.every(f=>f(r)));
   if(ordering){const[k,o]=ordering;data.sort((a,b)=>{if(a[k]==null||b[k]==null)return a[k]==null&&b[k]==null?0:(a[k]==null?-1:1)*(o.nullsFirst?1:-1);return (a[k]<b[k]?-1:a[k]>b[k]?1:0)*(o.ascending===false?-1:1)});}
   data=data.slice(0,rowLimit);
   if(operation==='insert'||operation==='upsert'){
    const input=Array.isArray(values)?values:[values];
    for(const row of input){
     const existing=tables[table].find(r=>(upsertOptions.onConflict&&row[upsertOptions.onConflict]&&r[upsertOptions.onConflict]===row[upsertOptions.onConflict])||(row.id&&r.id===row.id)||(table==='payments'&&row.checkout_attempt_id&&r.checkout_attempt_id===row.checkout_attempt_id&&r.user_id===row.user_id&&r.payment_mode===row.payment_mode));
     if(existing&&operation==='insert')return {error:{code:'23505',message:'duplicate attempt'},data:null};
     if(existing){if(!upsertOptions.ignoreDuplicates)Object.assign(existing,row);}else tables[table].push({...row});
    }
    data=input;
   }
   if(operation==='update')data.forEach(r=>Object.assign(r,values));
   if(operation==='delete')tables[table]=tables[table].filter(r=>!data.includes(r));
   if(operation!=="select" && db.onWrite) await db.onWrite(table,operation,data);
   return {data:one?(data[0]?{...data[0]}:null):data.map(r=>({...r})),error:null,count:data.length};
  };
  const q={ select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},contains(k,v){filters.push(r=>Object.entries(v).every(([field,value])=>r[k]?.[field]===value));return q},neq(k,v){filters.push(r=>r[k]!==v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},is(k,v){filters.push(r=>v===null?r[k]==null:r[k]===v);return q},gte(k,v){filters.push(r=>r[k]>=v);return q},or(value){
   if(value.startsWith('payment_status.in.'))filters.push(r=>['created','pending','failed'].includes(r.payment_status)||(r.payment_status==='paid'&&!r.fulfilled_at));
   else if(value.includes('lease_until'))filters.push(r=>!r.lease_until||Date.parse(r.lease_until)<Date.now());
   else if(value.startsWith('ga_purchase_claimed_at.is.null,'))filters.push(r=>!r.ga_purchase_claimed_at||Date.parse(r.ga_purchase_claimed_at)<Date.now()-5*60*1000);
   else if(value.includes('gateway_check_until'))filters.push(r=>!r.gateway_check_until||Date.parse(r.gateway_check_until)<Date.now());
   else if(value.startsWith('gateway.is.null,'))filters.push(r=>r.gateway!=='pinelabs'||(r.app_id==='vedicrekha'&&r.funnel_id==='main'));
   else if(value.includes('.eq.')){const parts=[...value.matchAll(/(\w+)\.eq\.("(?:\\.|[^"\\])*"|[^,]+)/g)].map(m=>[m[1],m[2].startsWith('"')?JSON.parse(m[2]):m[2]]);filters.push(r=>parts.some(([k,v])=>r[k]===v));}
   return q
  },not(k,op,v){if(op!=='is'||v!==null)throw Error('Unsupported fixture filter');filters.push(r=>r[k]!=null);return q},order(k,o={}){ordering=[k,o];return q},limit(n){rowLimit=n;return q},insert(v){operation='insert';values=v;return q},upsert(v,options={}){operation='upsert';values=v;upsertOptions=options;return q},update(v){operation='update';values=v;return q},delete(){operation='delete';return q},maybeSingle(){one=true;return run()},single(){one=true;return run()},abortSignal(){return q},then(ok,bad){return run().then(ok,bad)}};
  return q;
 }};return db;
};
