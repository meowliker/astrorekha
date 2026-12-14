const assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
process.env.TS_NODE_COMPILER_OPTIONS=JSON.stringify({module:'CommonJS',moduleResolution:'node'});require('ts-node/register');
const resolve=Module._resolveFilename;Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.resolve(__dirname,'../src',id.slice(2)):id,...args)};
const prompts=[];
let content=[{type:'text',text:'A complete chart-specific interpretation.'}],stop='end_turn';
const load=Module._load;Module._load=function(id,...args){
 if(id==='@/lib/anthropic')return {anthropic:{messages:{create:async options=>{prompts.push(options.messages[0].content);assert.equal(options.thinking.type,'between_tools');return {content,stop_reason:stop,usage:{}}}}}};
 if(id==='@/lib/ai-usage-logger')return {logClaudeUsage:async()=>{}};
 return load.call(this,id,...args);
};
const {hasCompleteBirthChartSections}=require('../src/lib/birth-chart-report-validation');
const {reportReady}=require('../src/lib/support/policy');
const {generateBirthChartReport}=require('../src/lib/birth-chart-report-generator');
(async()=>{const good=await generateBirthChartReport({}, {}, {});assert.equal(Object.keys(good.sections).length,10);
 assert.equal(hasCompleteBirthChartSections(good.sections),true);
 assert.equal(reportReady('birthChart',{status:'complete',sections:good.sections},true),true);
 const broken={...good.sections,career:'We could not generate this section right now.'};
 assert.equal(reportReady('birthChart',{status:'complete',sections:broken},true),false);
 assert.equal(hasCompleteBirthChartSections({career:'Only one section'}),false);
 const {vedicReportPlacements}=require('../src/lib/vedic-report-placements');
 const chart={
   chart:{ascendant:{sidereal:{sign:'Taurus'}},planets:{Sun:{tropical:{sign:'Leo'},sidereal:{sign:'Cancer'}},Mars:{sidereal:{sign:'Aries'}}}},
   data:{planets:{Sun:{zodiac_sign:'Karka'}},planet_positions:[
     {name:'Ascendant',rasi:{name:'Vrishabha'},position:2},
     {name:'Mercury',rasi:{name:'Karka'},position:4},
     {name:'Jupiter',rasi:{name:'Kanya'},position:6}
   ]},
   dasha:{current_period:{mahadasha:'Ketu'},mahadashas:[{ruler:'Ketu',end_date:'2031-02-21'}]}
 };
 const normalized=vedicReportPlacements(chart);
 assert.equal(normalized.planets.Sun.sign,'Cancer');
 assert.equal(normalized.planets.Mercury.house,3);
 assert.equal(normalized.planets.Mars.house,12);
 assert.equal(normalized.planets.Jupiter.house,5);
 assert.equal(normalized.tenth_house,'Aquarius');
 assert.equal(normalized.tenth_lord,'Saturn');
 assert.equal(normalized.mahadasha_end,'2031-02-21');
 assert.equal(vedicReportPlacements({chart:chart.chart}).planets.Sun.house,3);
 assert.equal(vedicReportPlacements({}).tenth_house,undefined);
 const partial=vedicReportPlacements({planet_positions:[{name:'Moon',position:4,rasi:{name:'Karka'}}]});
 assert.equal(partial.planets.Moon.sign,'Cancer');
 assert.equal(partial.planets.Moon.house,undefined);
 await generateBirthChartReport(chart,{},{});
 assert(prompts.some(p=>p.includes('Mercury in Cancer house 3') && p.includes('10th house lord: Saturn')));
 for (const text of ['Before I write this section, I should flag something.', 'Before I can write your Wealth & Finance section', 'Your chart data came through with blanks where the planets should be.']) {
   content=[{type:'text',text}];
   assert.equal(reportReady('birthChart',{status:'complete',sections:{...good.sections,career:text}},true),false);
   await assert.rejects(()=>generateBirthChartReport(chart,{},{}),/empty or incomplete/);
 }
 content=[{type:'thinking',thinking:''}];await assert.rejects(()=>generateBirthChartReport({}, {}, {}),/empty or incomplete/);
 content=[{type:'text',text:'A cut-off interpretation'}];stop='max_tokens';await assert.rejects(()=>generateBirthChartReport({}, {}, {}),/empty or incomplete/);
 console.log('PASS: ten complete sections accepted; thinking-only and truncated sections never published as complete.');
})().catch(e=>{console.error(e);process.exitCode=1});
