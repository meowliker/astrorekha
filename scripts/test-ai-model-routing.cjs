const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const root = path.resolve(__dirname, '..');
process.env.TS_NODE_COMPILER_OPTIONS = JSON.stringify({module:'CommonJS',moduleResolution:'node'});
process.env.ANTHROPIC_MODEL = 'claude-sonnet-5-5';
require('ts-node/register');
const resolve = Module._resolveFilename;
Module._resolveFilename = function(id, ...args) { return resolve.call(this, id.startsWith('@/') ? path.join(root,'src',id.slice(2)) : id, ...args); };
// Check every SDK generation path, including infrequently used reports and cron jobs.
let calls = 0;
function walk(dir) { for(const e of fs.readdirSync(dir,{withFileTypes:true})) {
 const file = path.join(dir,e.name); if(e.isDirectory()) walk(file);
 else if(/\.tsx?$/.test(file)) {
  const text=fs.readFileSync(file,'utf8');
  for(const match of text.matchAll(/anthropic\.messages\.create\(\{([\s\S]*?)(?:max_tokens:)/g)) {
   calls++; assert.ok(match[1].includes('...CLAUDE_GENERATION_OPTIONS'),file+' must use shared model options');
  }
  if(!file.endsWith('ai-usage-logger.ts')) assert.ok(!/claude-sonnet-4-5-20250929/.test(text),file+' still references retired model');
 }
}}
walk(path.join(root,'src'));assert.ok(calls>=15);
let reply='A complete chart interpretation.',stop='end_turn';const requests=[];
class MockAnthropic { constructor(){this.messages={create:async options=>{
 requests.push(options); assert.equal(options.model,'claude-sonnet-5-5');assert.deepEqual(options.thinking,{type:'between_tools'});
 assert.equal(options.temperature,undefined);
 return {id:'test',usage:{},stop_reason:stop,content:[{type:'thinking',thinking:''},{type:'text',text:reply}]};
}}}}
const load=Module._load;Module._load=function(id,...args){
 if(id==='@anthropic-ai/sdk')return MockAnthropic;
 if(id==='@/lib/ai-usage-logger')return {logClaudeUsage:async()=>{}};
 return load.call(this,id,...args);
};
global.fetch=()=>{throw Error('Unexpected live network request')};
(async()=>{
 const {generateBirthChartReport}=require('../src/lib/birth-chart-report-generator');
 const r=await generateBirthChartReport({}, {}, {});assert.equal(Object.keys(r.sections).length,10);assert.equal(r.sections.career,reply);
 reply='';await assert.rejects(()=>generateBirthChartReport({}, {}, {}));
 reply='Truncated';stop='max_tokens';await assert.rejects(()=>generateBirthChartReport({}, {}, {}));stop='end_turn';
 reply=JSON.stringify({matchLevel:'Good match'});
 const {POST}=require('../src/app/api/compatibility-insights/route');const {NextRequest}=require('next/server');
 const response=await POST(new NextRequest('https://example.test/api/compatibility-insights',{method:'POST',body:JSON.stringify({sign1:'Aries',sign2:'Leo',scores:{},aspects:{}})}));
 assert.equal(response.status,200);assert.equal((await response.json()).data.matchLevel,'Good match');
 assert.ok(requests.at(-1).max_tokens>=4096,'Full compatibility schema needs adequate output space');
 const helpers=require('../src/lib/anthropic');await helpers.generatePalmReading({});await helpers.generateDailyHoroscope('Aries');
 console.log(`PASS: ${calls} generation calls use shared supported settings; ten report sections, incomplete-output rejection, thinking-block compatibility parsing and helpers verified.`);
})().catch(e=>{console.error(e);process.exitCode=1});
