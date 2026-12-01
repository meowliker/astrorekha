const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
process.env.TS_NODE_COMPILER_OPTIONS = JSON.stringify({module:'CommonJS',moduleResolution:'node'});
require('ts-node/register');
const root=path.resolve(__dirname,'..'), resolve=Module._resolveFilename;
Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(root,'src',id.slice(2)):id,...args);};
let state;
const savedProfile={birth_day:'4',birth_month:'11',birth_year:'1989',birth_hour:'9',birth_minute:'35',birth_period:'PM',birth_place:'Bahrain, Bahrain'};
const correctChart={birth_data:{date:'1989-11-04',time:'21:35:00',place:'Bahrain, Bahrain',ayanamsa_lahiri:24},ascendant:{total_longitude:112},
 planets:{Sun:{sidereal:{sign:'Libra',formatted:'18 Libra'},tropical:{sign:'Scorpio'}},Moon:{sidereal:{sign:'Sagittarius'},nakshatra:{name:'Uttara Ashadha',pada:1}}}};
const result={chart:correctChart,dasha:{current_period:{label:'Rahu / Venus'}}};
const db={from(table){const q={select(){return q},eq(key,value){state.filters.push({table,key,value});return q},order(){return q},limit(){return q},
 maybeSingle:async()=>({data:state.tables[table]||null,error:state.errorTable===table?{message:'offline'}:null}),
 upsert:async value=>{state.writes.push({table,value});return {error:null}}};return q;}};
const load=Module._load;
Module._load=function(id,parent,main){
 if(id==='@/lib/supabase-admin')return {getSupabaseAdmin:()=>db};
 if(id==='@/lib/paid-report-profile')return {loadPaidReportProfile:async id=>{state.profileId=id;return state.profile}};
 if(id==='@/lib/astro-client')return {fetchFromAstroEngine:async(endpoint,input)=>{state.engine.push(input);if(state.engineFails)throw Error('offline');return result}};
 return load.call(this,id,parent,main);
};
global.fetch=()=>{throw Error('Live network disabled')};
const {formatBirthDate}=require('../src/lib/birth-details');
const {loadChatAccountContext}=require('../src/lib/chat-account-context');
function reset(){state={profile:{...savedProfile},filters:[],writes:[],engine:[],tables:{
 palm_readings:{birth_date:'1989-11-04',reading:{tabs:{love:{partnerCharacteristics:'Patient and thoughtful partner'},mounts:{description:'Distinct Venus mount'}},palm_image_url:'https://private.test/image'}},
 natal_charts:result,
 birth_chart_reports:{status:'complete',birth_chart_id:'chart_1989_11_04_21_35_Bahrain__Bahrain_vedic',sections:{career:'Communication and teaching talents'}}}};}
(async()=>{
 assert.equal(formatBirthDate({birthDay:'4',birthMonth:'11',birthYear:'1989'}),'4 November 1989');
 assert.equal(formatBirthDate({birthDay:'4',birthMonth:'November',birthYear:'1989'}),'4 November 1989');
 assert.equal(formatBirthDate({birthDay:'31',birthMonth:'2',birthYear:'1989'}),null);
 reset();let text=await loadChatAccountContext('self',false);
 assert.match(text,/Birth Date: 4 November 1989 \(ISO 1989-11-04\)/);
 assert.match(text,/21:35/);assert.match(text,/Patient and thoughtful partner/);assert.match(text,/Communication and teaching talents/);
 assert.match(text,/"sun":"Libra"/);assert.match(text,/Western\/tropical Sun sign: Scorpio/);assert.match(text,/Uttara Ashadha/);
 assert.ok(!text.includes('private.test'));assert.equal(state.engine.length,0);assert.equal(state.writes.length,0);
 assert.equal(state.profileId,'self');assert.ok(state.filters.filter(f=>['id','user_id'].includes(f.key)).every(f=>f.value==='self'));
 reset();state.tables.natal_charts=null;await loadChatAccountContext('self',false);
 assert.deepEqual(state.engine[0],{year:1989,month:11,day:4,hour:21,minute:35,second:0,place:'Bahrain, Bahrain'});
 assert.equal(state.writes[0].table,'natal_charts');assert.equal(state.writes[0].value.id,'self');
 reset();state.tables.natal_charts={chart:{...correctChart,birth_data:{...correctChart.birth_data,time:'00:35:00'}}};
 state.tables.birth_chart_reports.birth_chart_id='chart_1989_11_04_00_35_Bahrain__Bahrain_vedic';
 text=await loadChatAccountContext('self',false);assert.equal(state.engine.length,1);assert.ok(!text.includes('Communication and teaching talents'));
 reset();state.tables.natal_charts=null;state.engineFails=true;text=await loadChatAccountContext('self',false);
 assert.match(text,/temporarily unavailable/);assert.match(text,/Patient and thoughtful partner/);assert.ok(!text.includes('CALCULATED VEDIC CHART'));
 reset();state.tables.palm_readings.deleted_at='2026-01-01';text=await loadChatAccountContext('self',false);assert.ok(!text.includes('Patient and thoughtful partner'));
 reset();state.tables.palm_readings.birth_date='1990-01-01';text=await loadChatAccountContext('self',false);assert.ok(!text.includes('Patient and thoughtful partner'));
 reset();state.tables.palm_readings.reading={heart_line:{depth:'deep'}};text=await loadChatAccountContext('self',false);assert.match(text,/heart_line.depth: deep/);
 reset();text=await loadChatAccountContext('self',true);assert.ok(!text.includes('CALCULATED VEDIC'));assert.equal(state.engine.length,0);assert.match(text,/Patient and thoughtful partner/);
 reset();state.errorTable='palm_readings';await assert.rejects(loadChatAccountContext('self',false),/could not be loaded/);
 console.log('PASS: unambiguous dates, account-scoped saved reports, both palm formats, fresh chart, stale rejection, failure handling, Western isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
