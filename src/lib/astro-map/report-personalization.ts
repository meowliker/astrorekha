/** Calculated chart data is kept separate from editorial interpretation. */
import type { MapReport } from './report';
import cities from './report-cities.json';

type Placement = { number:number; position:number };
type Chart = { latitude:number; longitude:number; cusps:number[]; ascendant:number; midheaven:number; houses:Record<string,Placement> };
export type NatalAspect = { first:string; second:string; kind:'conjunction'|'sextile'|'square'|'trine'|'opposition'; orb:number; strength:number };
export type ChartContext = {
 approximate?:boolean; version:string; fingerprint:string; birthData:MapReport['birthData']; utc:string; julianDay:number;
 engine:{library:string;version:string;ephemeris:string;zodiac:string;houseSystem:string};
 positions:Record<string,{longitude:number;latitude:number;speed:number}>;
 aspects:NatalAspect[]; natal:Chart;
 relocations:Record<string,({available:true}&Chart)|{available:false;latitude:number;longitude:number;reason:string}>;
 verification:{maxMcErrorDegrees:number;mcErrorsDegrees:Record<string,number>};
};
export type PersonalizedMapReport = MapReport & { personalization?:ChartContext };
const PLANETS=['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'];
const ORBS={conjunction:8,sextile:4,square:6,trine:6,opposition:8};
const TARGETS={conjunction:0,sextile:60,square:90,trine:120,opposition:180};
const separation=(a:number,b:number)=>Math.abs(((a-b+180)%360+360)%360-180);

/** Reject stale/mismatched context instead of silently producing an unenriched report. */
export function validateChartContext(report:PersonalizedMapReport):ChartContext {
 const c=report.personalization;
 if(!c||!['natal-relocation-v1','natal-relocation-v2'].includes(c.version)||(c.version==='natal-relocation-v1'&&report.approximate)||(c.version==='natal-relocation-v2'&&c.approximate!==report.approximate))throw new Error('Confirmed birth details and calculated chart context are required');
 for(const key of ['year','month','day','hour','minute','latitude','longitude','timezone','place'] as const)
  if(c.birthData[key]!==report.birthData[key])throw new Error(`Chart context does not match birth ${key}`);
 const b=report.birthData;
 const utc=Date.UTC(b.year,b.month-1,b.day,b.hour,b.minute)-b.timezone*3600000;
 if(Date.parse(c.utc)!==utc||Math.abs(c.julianDay-(utc/86400000+2440587.5))>1e-7)throw new Error('Chart context has a different birth instant');
 if(!['Placidus',...(c.version==='natal-relocation-v2'?['Equal']:[])].includes(c.engine.houseSystem)||c.engine.zodiac!=='tropical'||!Number.isFinite(c.verification.maxMcErrorDegrees)||c.verification.maxMcErrorDegrees>.02)throw new Error('Chart calculation verification failed');
 for(const planet of PLANETS){const error=c.verification.mcErrorsDegrees?.[planet];if(!Number.isFinite(error)||error<0||error>.02)throw new Error('Chart map verification is incomplete');}
 if(Math.abs(Math.max(...PLANETS.map(p=>c.verification.mcErrorsDegrees[p]))-c.verification.maxMcErrorDegrees)>1e-8)throw new Error('Chart map verification mismatch');
 const validateChart=(chart:Chart)=>{
  if(chart.cusps.length!==12||![...chart.cusps,chart.ascendant,chart.midheaven].every(n=>Number.isFinite(n)&&n>=0&&n<360))throw new Error('Invalid chart angles');
  for(const planet of PLANETS){const p=chart.houses[planet];if(!p||!Number.isFinite(p.position)||p.position<1||p.position>=13||p.number!==Math.floor(p.position))throw new Error('Invalid chart placement');}
 };
 validateChart(c.natal);
 if(c.natal.latitude!==b.latitude||c.natal.longitude!==b.longitude)throw new Error('Natal chart location mismatch');
 for(const planet of PLANETS){const p=c.positions[planet];if(!p||![p.longitude,p.latitude,p.speed].every(Number.isFinite)||p.longitude<0||p.longitude>=360)throw new Error('Invalid natal position');}
 const expected=new Map<string,{orb:number;strength:number}>();
 PLANETS.forEach((first,i)=>PLANETS.slice(i+1).forEach(second=>{
  const angle=separation(c.positions[first].longitude,c.positions[second].longitude);
  for(const kind of Object.keys(ORBS) as NatalAspect['kind'][]){const orb=Math.abs(angle-TARGETS[kind]);if(orb<=ORBS[kind])expected.set(`${first}|${second}|${kind}`,{orb,strength:1-orb/ORBS[kind]});}
 }));
 if(expected.size!==c.aspects.length)throw new Error('Incomplete natal aspects');
 for(const a of c.aspects){const key=`${a.first}|${a.second}|${a.kind}`,e=expected.get(key);if(!e||![a.orb,a.strength].every(Number.isFinite)||Math.abs(e.orb-a.orb)>1e-8||Math.abs(e.strength-a.strength)>1e-8)throw new Error('Natal aspect mismatch');expected.delete(key);}
 for(const city of cities.cities){
  const chart=c.relocations[`${city.city}|${city.country}`];
  if(!chart||chart.latitude!==city.latitude||chart.longitude!==city.longitude)throw new Error('Relocation context does not match the city data');
  if(chart.available)validateChart(chart);
 }
 return c;
}

// Versioned editorial rules. These weights are not empirical probabilities.
const HOUSE_FIT:Record<string,Record<number,number>>={
 'Romantic connection':{7:1,5:.8,11:.35,1:.25},
 'Career advancement':{10:1,6:.65,2:.35,11:.3},
 'Family harmony':{4:1,7:.4,1:.25},
 'Financial prosperity':{2:1,10:.8,8:.4,6:.4,11:.4},
 'Creative inspiration':{5:1,3:.6,1:.5,12:.3},
 'Spiritual growth':{9:1,12:.8,4:.4,1:.3},
 'Personal transformation':{1:1,8:.65,9:.4,12:.25},
 'Adventure and travel':{9:1,3:.65,11:.35,1:.3},
};
const HOUSE_THEMES:Record<number,string>={1:'self-expression and personal initiative',2:'income, skills and everyday resources',3:'conversation, writing and local connections',4:'home, privacy and emotional roots',5:'creativity, enjoyment and romance',6:'daily work, service and sustainable routines',7:'partnership and one-to-one cooperation',8:'trust, shared resources and deeper change',9:'travel, study and a wider perspective',10:'career, visibility and public contribution',11:'friendship, community and shared ambitions',12:'quiet reflection, imagination and private renewal'};
const PLANET_THEMES:Record<string,string>={Sun:'confidence',Moon:'emotional security',Mercury:'communication',Venus:'affection and enjoyment',Mars:'initiative',Jupiter:'growth and optimism',Saturn:'commitment and responsibility',Uranus:'independence',Neptune:'imagination and idealism',Pluto:'depth and personal power'};
function aspectQuality(a:NatalAspect,other:string,goal:string){
 if(a.kind==='trine'||a.kind==='sextile')return 1;
 if(a.kind==='square'||a.kind==='opposition')return -1;
 if(['Sun','Moon','Mercury','Venus','Jupiter'].includes(other))return .7;
 if(other==='Saturn')return ['Career advancement','Financial prosperity'].includes(goal)?.35:-.5;
 if(other==='Uranus')return ['Personal transformation','Adventure and travel','Creative inspiration'].includes(goal)?.5:-.5;
 if(other==='Neptune')return ['Spiritual growth','Creative inspiration'].includes(goal)?.5:-.5;
 if(other==='Pluto')return goal==='Personal transformation'?.25:-.5;
 return goal==='Personal transformation'?.25:-.25;
}
const pairText:Record<string,[string,string]>={
 'Moon|Venus':['Warmth and emotional reassurance are closely linked in your reading. Shared pleasures can help closeness feel natural.','Affection and emotional reassurance may pull in different directions. Say what helps you feel cared for instead of relying on hints.'],
 'Moon|Pluto':['Emotional depth can support honest self-understanding. Make room for trust to develop gradually.','Your reading highlights strong emotional responses and a need for trust. Choose relationships where boundaries are respected and closeness does not become control.'],
 'Moon|Jupiter':['Your reading connects emotional wellbeing with openness and generosity. Learning, hospitality and a supportive community can help you feel more at home.','Your reading asks you to balance generosity with your own emotional needs. Leave room for rest rather than saying yes to everything.'],
 'Venus|Pluto':['Your approach to connection can have depth and commitment. Keep mutual choice at the center.','Attraction may feel especially compelling in your reading. Let consistency and mutual respect matter as much as chemistry.'],
 'Sun|Mars':['Confidence and initiative reinforce one another in your reading. A clear project gives that energy a constructive direction.','Your reading suggests balancing initiative with patience. Choose a manageable goal before pushing harder.'],
 'Sun|Saturn':['Confidence can develop through steady commitment. Meaningful responsibility may suit you when expectations are realistic.','Your reading links confidence with a strong sense of duty. Choose settings where responsibility comes with encouragement, not constant self-pressure.'],
 'Jupiter|Pluto':['Your reading connects growth with depth and purposeful change. A substantial learning or leadership project may hold your attention.','Your reading invites care around ambition and influence. Keep growth connected to your values and other people\'s agency.'],
 'Jupiter|Neptune':['Imagination can broaden your sense of possibility. Give inspiring ideas a practical outlet.','Your reading suggests a strong pull toward possibility and idealism. Check the details of an opportunity before committing to the promise.'],
 'Saturn|Uranus':['Your reading suggests that structure and independence can work together. A steady routine may give you the freedom to try something new without losing your footing.','Your reading highlights a tension between stability and independence. Make changes in steps that preserve what already supports you.'],
};
function patternText(a:NatalAspect,quality:number,goal:string){
 if(goal==='Creative inspiration'&&[a.first,a.second].includes('Venus')){
  if([a.first,a.second].includes('Moon')&&quality>=0)return 'Your reading links emotional sensitivity with a sense of beauty. Art, design or storytelling can give your feelings a tangible form.';
  if([a.first,a.second].includes('Pluto')&&quality<0)return 'Creative work may draw you into strong feelings or an all-or-nothing approach. Give yourself room to revise without demanding perfection.';
 }
 const pair=Object.keys(pairText).find(key=>key.split('|').every(p=>p===a.first||p===a.second));
 if(pair)return pairText[pair][quality>=0?0:1];
 const first=PLANET_THEMES[a.first],second=PLANET_THEMES[a.second];
 return quality>=0?`Your reading brings ${first} and ${second} into a supportive relationship. Look for ways to express both in your everyday choices.`:`Your reading asks you to balance ${first} with ${second}. Give both needs room rather than letting one dominate your decisions.`;
}

export function personalizeLocation(context:ChartContext,cityKey:string,goal:string,primaryPlanet:string,lineWeights:Record<string,number>){
 const chart=context.relocations[cityKey];
 if(!chart?.available)return null;
 const factors=context.aspects.filter(a=>a.first===primaryPlanet||a.second===primaryPlanet).map(a=>{
  const other=a.first===primaryPlanet?a.second:a.first;
  const quality=aspectQuality(a,other,goal);
  return {aspect:a,quality,impact:quality*a.strength};
 }).sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact)||a.aspect.first.localeCompare(b.aspect.first)||a.aspect.second.localeCompare(b.aspect.second));
 // A bounded natal modifier; stable birth patterns do not change when a city changes.
 const natalMultiplier=1+Math.max(-.1,Math.min(.1,factors.reduce((sum,f)=>sum+f.impact,0)*.04));
 const weights=new Map<string,number>();
 for(const [id,weight] of Object.entries(lineWeights)){const planet=PLANETS.find(p=>id.startsWith(p.toLowerCase()+'-'))!;weights.set(planet,Math.max(weights.get(planet)||0,weight));}
 const placements=[...weights].map(([planet,weight])=>({planet,house:chart.houses[planet].number,natalHouse:context.natal.houses[planet].number,contribution:8*weight/100*(HOUSE_FIT[goal][chart.houses[planet].number]||0)})).sort((a,b)=>b.contribution-a.contribution||a.planet.localeCompare(b.planet));
 const relocationBonus=Math.min(10,(placements[0]?.contribution||0)+.25*(placements[1]?.contribution||0));
 const relevant=placements.find(p=>p.planet===primaryPlanet)!;
 const strongest=factors.find(f=>f.quality>=0),balance=factors.find(f=>f.quality<0);
 const pattern=[strongest&&patternText(strongest.aspect,strongest.quality,goal),balance&&patternText(balance.aspect,balance.quality,goal)].filter(Boolean).join(' ');
 const primaryText=relevant.house!==relevant.natalHouse?`Compared with your birthplace, the focus for ${PLANET_THEMES[primaryPlanet]} shifts from ${HOUSE_THEMES[relevant.natalHouse]} toward ${HOUSE_THEMES[relevant.house]}.`:`Here, the focus for ${PLANET_THEMES[primaryPlanet]} remains on ${HOUSE_THEMES[relevant.house]}, continuing a theme in your birthplace reading.`;
 const extra=placements.find(p=>p.planet!==primaryPlanet&&p.contribution>0&&p.house!==relevant.house);
 const locationText=primaryText+(extra?` There is also an emphasis on ${HOUSE_THEMES[extra.house]}, through ${PLANET_THEMES[extra.planet]}.`:'');
 return {natalMultiplier,relocationBonus,pattern,locationText,placements,natalFactors:factors};
}
