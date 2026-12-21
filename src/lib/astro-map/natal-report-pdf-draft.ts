import {installUnicodeText, readablePdfText, fittedPdfFontSize} from './pdf-unicode';
/** Shared natal report renderer used by previews and the confirmed-order bundle. */
import {jsPDF} from 'jspdf';
import {validateChartContext,type PersonalizedMapReport,type ChartContext} from './report-personalization';
import {natalReadings} from './report-readings';

export const ZODIAC_SIGNS=['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces'];
const PLANETS=['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'];
const ABBR:Record<string,string>={Sun:'SU',Moon:'MO',Mercury:'ME',Venus:'VE',Mars:'MA',Jupiter:'JU',Saturn:'SA',Uranus:'UR',Neptune:'NE',Pluto:'PL'};
const COLORS:Record<string,string>={Sun:'#FB718F',Moon:'#C4B5FD',Mercury:'#67E8F9',Venus:'#F472B6',Mars:'#FDA4AF',Jupiter:'#C084FC',Saturn:'#94A3B8',Uranus:'#22D3EE',Neptune:'#818CF8',Pluto:'#D8B4FE'};
const C={ink:'#F5F3FF',muted:'#B8B2C3',paper:'#0D0B12',rule:'#352C45',accent:'#AD92ED',night:'#07060A',panel:'#191421',rose:'#FB718F'};
const clean=readablePdfText;
export function zodiacSign(longitude:number){
 if(!Number.isFinite(longitude)||longitude<0||longitude>=360)throw new Error('Invalid zodiac longitude');
 return ZODIAC_SIGNS[Math.floor(longitude/30)];
}
export function buildNatalPreview(report:PersonalizedMapReport){
 const context=validateChartContext(report);
 const counts=Array.from({length:12},(_,i)=>({house:i+1,count:PLANETS.filter(p=>context.natal.houses[p].number===i+1).length}));
 return {context,...natalReadings(context),counts};
}

/** Square house chart: only the presentation changes; calculated houses stay authoritative. */
export function drawNatalSquare(doc:jsPDF,context:ChartContext,cx:number,cy:number,r:number,compact=false){
 const side=r*2,x=cx-r,y=cy-r;
 const point=(u:number,v:number)=>({x:x+u*side,y:y+v*side});
 const line=(a:number,b:number,c:number,d:number)=>{const p=point(a,b),q=point(c,d);doc.line(p.x,p.y,q.x,q.y);};
 doc.setFillColor('#13101D');doc.setDrawColor('#7960A1');doc.setLineWidth(.45);
 doc.rect(x,y,side,side,'FD');
 // The outer square, diagonals and midpoint diamond form twelve fixed house compartments.
 doc.setLineWidth(.3);
 line(0,0,1,1);line(1,0,0,1);
 line(.5,0,1,.5);line(1,.5,.5,1);line(.5,1,0,.5);line(0,.5,.5,0);
 const regions=[
  {house:1,u:.5,v:.145,label:'SELF'},
  {house:2,u:.25,v:.055,label:'RESOURCES'},
  {house:3,u:.095,v:.185,label:'EXPRESSION'},
  {house:4,u:.25,v:.44,label:'HOME'},
  {house:5,u:.095,v:.65,label:'CREATIVITY'},
  {house:6,u:.25,v:.89,label:'DAILY LIFE'},
  {house:7,u:.5,v:.70,label:'PARTNERSHIP'},
  {house:8,u:.75,v:.89,label:'SHARED LIFE'},
  {house:9,u:.905,v:.635,label:'LEARNING'},
  {house:10,u:.75,v:.44,label:'CONTRIBUTION'},
  {house:11,u:.905,v:.185,label:'COMMUNITY'},
  {house:12,u:.75,v:.055,label:'REFLECTION'},
 ];
 for(const region of regions){
  const p=point(region.u,region.v);
  doc.setFont('helvetica','bold');doc.setFontSize(compact?8:9);doc.setTextColor(C.accent);
  doc.text(String(region.house),p.x,p.y,{align:'center'});
  doc.setFont('helvetica','normal');doc.setFontSize(compact?5.8:6.3);doc.setTextColor(C.muted);
  doc.text(region.label,p.x,p.y+side*.031,{align:'center'});
  if(region.house===1){
   doc.setFont('helvetica','bold');doc.setFontSize(compact?8:9);doc.setTextColor(C.rose);
   doc.text(`${zodiacSign(context.natal.ascendant).toUpperCase()} RISING`,p.x,p.y+side*.084,{align:'center'});
  }
  const planets=PLANETS.filter(planet=>context.natal.houses[planet].number===region.house);
  planets.forEach((planet,i)=>{
   doc.setFont('helvetica','bold');doc.setFontSize(planets.length>3?5.5:compact?8:9);doc.setTextColor(COLORS[planet]);
   const cols=planets.length>3?3:1, row=Math.floor(i/cols), col=i%cols;
   doc.text(ABBR[planet],p.x+(col-(cols-1)/2)*side*.038,p.y+side*((region.house===1?.12:.077)+row*(cols===1?.039:.027)),{align:'center'});
  });
 }
}

export async function renderNatalReportDraft(report:PersonalizedMapReport, options:{review?:boolean}={}){
 const model=buildNatalPreview(report),{context}=model,b=report.birthData;
 const doc=installUnicodeText(new jsPDF({compress:true}));
 doc.setCreationDate(new Date(report.generatedAt));
 doc.setProperties({title:`${report.name} - AstroRekha Natal Chart Report`,author:'AstroRekha',subject:'Personal natal chart reading'});
 const sections:{title:string;page:number}[]=[];
 let current=0;
 const date=new Date(Date.UTC(b.year,b.month-1,b.day)).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
 const time=`${b.hour%12||12}:${String(b.minute).padStart(2,'0')} ${b.hour>=12?'PM':'AM'}${report.approximate?' (time unknown)':''}`;
 function text(value:string,x:number,y:number,size=11,color=C.ink,bold=false,width=174,leading=size*.48){
  doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);
  const lines=doc.splitTextToSize(clean(value),width) as string[];
  if(y+(lines.length-1)*leading>272)throw new Error(`Page ${current} text overflow: ${value.slice(0,50)}`);
  doc.text(lines,x,y,{lineHeightFactor:leading/(size*.352778)});
  return y+lines.length*leading;
 }
 function rule(y:number){doc.setDrawColor(C.rule);doc.setLineWidth(.25);doc.line(18,y,192,y);}
 function page(kicker='',title='',subtitle='',record=false){
  if(current)doc.addPage();current++;
  doc.setFillColor(C.paper);doc.rect(0,0,210,297,'F');
  doc.setFillColor('#8B5CF6');doc.rect(0,0,210,2,'F');
  text('astrorekha',18,17,13,C.rose,true);text('NATAL CHART REPORT',149,17,8,C.muted,false,43);rule(24);
  if(kicker)text(kicker.toUpperCase(),18,36,8.5,C.accent,true);
  if(title){
   let size=25;doc.setFont('helvetica','bold');doc.setFontSize(size);
   while(doc.getTextWidth(clean(title))>174&&size>13){size-=.5;doc.setFontSize(size);}
   text(title,18,51,size,C.ink,true);
  }
  if(subtitle)text(subtitle,18,63,10,C.muted);
  if(record)sections.push({title,page:current});
 }
 function callout(label:string,body:string,y:number,height=29){
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,height,3,3,'FD');
  text(label.toUpperCase(),24,y+8,8.5,C.accent,true,162);
  const end=text(body,24,y+17,10.2,C.ink,false,162);
  if(end>y+height-2)throw new Error(`Callout overflow: ${label}`);
 }
 function tag(label:string,value:string,x:number,y:number,width=80){text(label.toUpperCase(),x,y,8,C.muted,true,width);text(value,x,y+9,fittedPdfFontSize(doc,value,width,14,13),C.ink,false,width);}

 page();doc.setFillColor(C.night);doc.rect(0,0,210,297,'F');
 text('astrorekha',18,22,18,C.rose,true);
 text('YOUR PERSONAL NATAL CHART REPORT',18,42,9,C.accent,true);
 text('The world within.',18,66,35,C.ink,true);
 text('Your nature. Your patterns. Your possibilities.',18,82,12,C.muted);
 text(report.name,18,104,fittedPdfFontSize(doc,report.name,174,12,21),C.ink,true);
 drawNatalSquare(doc,context,108,181,64,true);
 text(`${date}  /  ${time}`,18,260,11,C.ink);
 text(b.place,18,270,fittedPdfFontSize(doc,b.place,174,5,10),C.muted);

 page('Your personal reading','Inside your report','A guide to your nature, relationships and the life you are shaping.');
 const contentsPage=current;

 page('01 / Your starting point','Made from your moment','Your confirmed birth details anchor every part of this reading.',true);
 tag('Prepared for',report.name,18,83,174);rule(103);
 tag('Date of birth',date,18,118);tag('Time of birth',time,108,118);
 tag('Place of birth',b.place,18,148,174);rule(174);
 text('YOUR CENTRAL THREAD',18,194,9,C.accent,true);
 text(model.central,18,208,10.5);
 if(report.approximate||context.engine.houseSystem==='Equal')text(report.approximate?'Your birth time is unknown. Time-sensitive parts of this reading are approximate.':'A consistent alternative chart layout is used for this high-latitude birthplace.',18,237,8,C.muted);
 callout('Read with room for yourself','This is an astrological interpretation for reflection. Take what helps you understand your choices; no chart defines every part of who you are.',244,29);

 page('02 / The birth chart','Your personal chart','A view of the planets and signs at the moment of your birth.',true);
 drawNatalSquare(doc,context,105,144,65);
 PLANETS.forEach((planet,i)=>{
  const x=18+(i%2)*88,y=226+Math.floor(i/2)*8;
  text(ABBR[planet],x,y,8.5,COLORS[planet],true,8);
  text(`${planet} / ${zodiacSign(context.positions[planet].longitude)}`,x+11,y,9,C.ink,false,73);
 });
 text('Each numbered space represents an area of life. Your rising sign is at the top; the planet signs are listed above.',18,268,8.5,C.muted);

 page('03 / Your core pattern','Three parts of one person','Your core self, inner needs and way of meeting the world.',true);
 const bigThree=model.bigThree;
 bigThree.forEach(([label,title,body],i)=>{
  const y=80+i*58;
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,53,3,3,'FD');
  text(label,24,y+9,8.5,C.rose,true);text(title,24,y+20,15,C.ink,true);
  const end=text(body,24,y+30,10,C.muted,false,162,4.7);
  if(end>y+51)throw new Error('Core pattern card overflow');
 });
 text('Read these themes together, and let your own experience guide what you choose to practice.',18,266,9.5,C.accent);

 for(const [index,chapter] of model.chapters.entries()){
  page(`04 / Your nature / ${index+1} of ${model.chapters.length}`,chapter.title,chapter.subtitle);
  if(index===0)sections.push({title:'Your nature / the Sun, Moon and rising sign',page:current});
  if(chapter.planet==='Mercury')sections.push({title:'Your expression / Mercury, Venus and Mars',page:current});
  if(chapter.planet==='Jupiter')sections.push({title:'Your growth / Jupiter and Saturn',page:current});
  if(chapter.planet==='Uranus')sections.push({title:'Your deeper patterns / Uranus, Neptune and Pluto',page:current});
  text(`${chapter.planet==='Ascendant'?`${chapter.sign.toUpperCase()} RISING`:`${chapter.planet.toUpperCase()} IN ${chapter.sign.toUpperCase()}`}  /  ${chapter.focus.toUpperCase()}`,18,81,8.5,C.rose,true);
  let y=text(chapter.opening,18,94,10.7);
  y=text(chapter.depth,18,y+6,10.7);
  text('WHAT SUPPORTS YOU',18,y+8,9,C.accent,true);
  y=text(chapter.support,18,y+18,10.7);
  text('A BALANCE TO PRACTICE',18,y+8,9,C.accent,true);
  y=text(chapter.balance,18,y+18,10.3,C.muted);
  const yy=Math.max(244,y+10);
  callout('A question to take with you',chapter.prompt,yy,29);
  if(yy+29>274)throw new Error(`Chapter needs more room: ${chapter.planet} (${yy})`);
 }

 for(let start=0;start<model.patterns.length;start+=5){
  if(start===0)page('05 / How your themes connect','The patterns between the pieces','Ways your strengths, needs and challenges work together.',true);
  else page();
  const top=start===0?82:45;
  model.patterns.slice(start,start+5).forEach((pattern,i)=>{
   const y=top+i*38;
   const [first,second]=pattern.key.split('|');
   text(pattern.title,18,y,11,C.ink,true,130);
   text(`${first} + ${second}`,151,y,8,C.rose,false,41);
   const end=text(pattern.body,18,y+10,9.8,C.muted,false,174,4.6);
   if(end>y+33)throw new Error(`Pattern row overflow: ${pattern.key}`);
   if(i<4)rule(y+32);
  });
 }

 for(const [index,section] of model.life.entries()){
  page(`06 / Your life in focus / ${index+1} of 4`,section.title,section.subtitle,true);
  text(section.anchor.toUpperCase(),18,82,8.5,C.rose,true);
  let y=95;
  for(const paragraph of section.paragraphs)y=text(paragraph,18,y,11)+9;
  text('PUT IT INTO PRACTICE',18,y+3,9,C.accent,true);
  y=text(section.practice,18,y+14,10.8);
  const yy=Math.max(244,y+12);callout('A question to take with you',section.prompt,yy,29);
  if(yy+29>274)throw new Error(`Life-area layout overflow: ${section.title}`);
 }

 page('07 / Make it yours','A thoughtful next chapter','Use your reading as a starting point for choices you can practice.',true);
 const steps=[
  ['Week 1 / Notice','Choose one pattern that feels useful to explore. Write down a few ordinary moments when it appears, without turning it into a fixed label about yourself.'],
  ['Week 2 / Express','Give curiosity or creativity a small outlet: a conversation, a page of writing, a short project. Notice how you feel when an idea becomes something tangible.'],
  ['Week 3 / Clarify','Practice one direct request or boundary. Be specific about what you need and leave room for the other person to respond in their own words.'],
  ['Week 4 / Keep what helps','Review what supported your energy, connection and focus. Choose one small practice to continue. You do not need to turn every insight into a new obligation.'],
 ];
 steps.forEach(([title,body],i)=>{const y=83+i*34;text(title.toUpperCase(),18,y,9,C.accent,true);text(body,18,y+10,10.7);if(i<3)rule(y+27);});
 callout('Your chart is a conversation, not a verdict','You can return to this reading as your priorities change. Let experience, reflection and your own choices have the final word.',225,29);
 text('If you have any concerns or queries, please contact us at team@astrorekha.com.',18,267,9.5,C.ink);

 doc.setPage(contentsPage);
 sections.forEach((section,i)=>{
  const y=82+i*11;
  text(section.title,18,y,10.7,C.ink,false,155);text(String(section.page).padStart(2,'0'),182,y,10.7,C.accent,true,10);
  doc.link(18,y-5,174,10,{pageNumber:section.page});rule(y+5);
  doc.outline.add(null,section.title,{pageNumber:section.page});
 });
 text('HOW TO USE YOUR READING',18,249,8.5,C.accent,true);
 text('Begin with your core pattern, then explore the chapters that speak to your current priorities. The life-area sections bring the individual themes together.',18,260,9.5,C.muted);
 const total=doc.getNumberOfPages();
 for(let i=1;i<=total;i++){
  doc.setPage(i);rule(278);doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(C.muted);doc.text(options.review===false?'PERSONALIZED REPORT':'LOCAL REVIEW EDITION',18,285);
  doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(C.muted);doc.text(`${String(i).padStart(2,'0')} / ${total}`,192,285,{align:'right'});
 }
 const pdf=Buffer.from(doc.output('arraybuffer'));
 if(pdf.length>3*1024*1024)throw new Error('Natal PDF exceeds the local attachment limit');
 return {pdf,pages:total};
}
