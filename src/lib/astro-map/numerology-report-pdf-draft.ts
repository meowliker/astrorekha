import {installUnicodeText, readablePdfText, fittedPdfFontSize} from './pdf-unicode';
/** Shared numerology renderer using original names and disclosed calculation spellings. */
import {jsPDF} from 'jspdf';
import {calculateNumerologyReport} from '../numerology-report';
import {numerologySpelling,numberProfile,numerologyReadings} from './numerology-readings';

export interface NumerologyPreviewInput { name:string; year:number; month:number; day:number }
const C={ink:'#F5F3FF',muted:'#B8B2C3',paper:'#0D0B12',rule:'#352C45',accent:'#AD92ED',night:'#07060A',panel:'#191421',rose:'#FB718F'};
const clean=readablePdfText;
const PRESENTATION=[
 {key:'radical',label:'Birthday number',theme:'INITIATIVE',description:'The courage to begin, take ownership and develop an independent direction.'},
 {key:'destiny',label:'Life path',theme:'EXPRESSION',description:'A recurring invitation to create, communicate and make ideas accessible.'},
 {key:'name',label:'Name number',theme:'DEPTH',description:'An emphasis on inquiry, independent thought and the search for meaning.'},
 {key:'soulUrge',label:'Inner motivation',theme:'FOUNDATION',description:'The value of dependable effort, clear agreements and workable structure.'},
 {key:'personality',label:'Outward expression',theme:'VOICE',description:'An engaging way of sharing ideas, with room for imagination and clarity.'},
] as const;

export function buildNumerologyPreview(input:NumerologyPreviewInput){
 if(!input||typeof input.name!=='string'||!input.name.trim()||input.name.length>120)throw new Error('Provide a full name of up to 120 characters.');
 const name=input.name.normalize('NFC').trim().replace(/\s+/g,' '),spelling=numerologySpelling(name);
 if(![input.year,input.month,input.day].every(Number.isInteger)||input.year<1900||input.year>2100)throw new Error('Provide a valid birth date.');
 const d=new Date(Date.UTC(input.year,input.month-1,input.day));
 if(d.getUTCFullYear()!==input.year||d.getUTCMonth()+1!==input.month||d.getUTCDate()!==input.day)throw new Error('Provide a valid birth date.');
 const calculation=calculateNumerologyReport({name:spelling,birthDay:input.day,birthMonth:input.month,birthYear:input.year});
 const signature=calculation.coreNumbers.map(n=>`${n.key}:${n.value}`).join('|');
 const numbers=PRESENTATION.map(p=>{const value=calculation.coreNumbers.find(n=>n.key===p.key)!.value;return {...p,...numberProfile(value),value};});
 return {name,date:d.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}),numbers,signature,calculation,spelling,...numerologyReadings(numbers,spelling)};
}

export async function renderNumerologyReportDraft(input:NumerologyPreviewInput, options:{review?:boolean}={}){
 const model=buildNumerologyPreview(input),doc=installUnicodeText(new jsPDF({compress:true}));
 doc.setProperties({title:`${model.name} - AstroRekha Numerology Report`,author:'AstroRekha',subject:'Personal number profile and reflective guidance'});
 let current=0;
 const sections:{title:string;page:number}[]=[];
 function text(value:string,x:number,y:number,size=11,color=C.ink,bold=false,width=174,leading=size*.48){
  doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);
  const lines=doc.splitTextToSize(clean(value),width) as string[];
  if(y+(lines.length-1)*leading>272)throw new Error(`Numerology page ${current} overflow: ${value.slice(0,45)}`);
  doc.text(lines,x,y,{lineHeightFactor:leading/(size*.352778)});
  return y+lines.length*leading;
 }
 function rule(y:number){doc.setDrawColor(C.rule);doc.setLineWidth(.25);doc.line(18,y,192,y);}
 function page(kicker='',title='',subtitle='',record=false){
  if(current)doc.addPage();current++;
  doc.setFillColor(C.paper);doc.rect(0,0,210,297,'F');doc.setFillColor('#8B5CF6');doc.rect(0,0,210,2,'F');
  text('astrorekha',18,17,13,C.rose,true);text('YOUR NUMEROLOGY REPORT',142,17,8,C.muted,false,50);rule(24);
  if(kicker)text(kicker.toUpperCase(),18,36,8.5,C.accent,true);
  if(title){let size=25;doc.setFont('helvetica','bold');doc.setFontSize(size);while(doc.getTextWidth(clean(title))>174&&size>13){size-=.5;doc.setFontSize(size);}text(title,18,51,size,C.ink,true);}
  if(subtitle)text(subtitle,18,63,10,C.muted);
  if(record)sections.push({title,page:current});
 }
 function box(label:string,body:string,y:number,height=28){
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,height,3,3,'FD');
  text(label.toUpperCase(),24,y+8,8.5,C.accent,true,162);
  const end=text(body,24,y+17,10.2,C.ink,false,162);
  if(end>y+height-2)throw new Error(`Numerology box overflow: ${label}`);
 }
 function numeral(value:number,x:number,y:number,size:number,color=C.accent){doc.setFont('helvetica','bold');doc.setFontSize(size);doc.setTextColor(color);doc.text(String(value),x,y,{align:'center'});}

 page();doc.setFillColor(C.night);doc.rect(0,0,210,297,'F');
 text('astrorekha',18,22,18,C.rose,true);text('YOUR PERSONAL NUMEROLOGY REPORT',18,42,9,C.accent,true);
 text('Your numbers.\nYour direction.',18,68,35,C.ink,true,174,16);
 text('A closer look at your strengths, motivations and possibilities.',18,107,11.5,C.muted);
 text(model.name,18,128,fittedPdfFontSize(doc,model.name,174,22,21),C.ink,true);
 // Five connected medallions mirror the five calculated parts of the profile.
 const nodes=[{x:105,y:180,n:model.numbers[2].value,r:21},{x:64,y:163,n:model.numbers[0].value,r:13},{x:149,y:163,n:model.numbers[1].value,r:13},{x:71,y:214,n:model.numbers[3].value,r:13},{x:141,y:214,n:model.numbers[4].value,r:13}];
 doc.setDrawColor(C.rule);doc.setLineWidth(.4);doc.circle(105,189,54,'S');
 for(const node of nodes.slice(1))doc.line(105,180,node.x,node.y);
 nodes.forEach((node,i)=>{doc.setFillColor(i===0?'#251B35':C.panel);doc.setDrawColor(i===0?C.rose:C.accent);doc.setLineWidth(i===0?.65:.35);doc.circle(node.x,node.y,node.r,'FD');numeral(node.n,node.x,node.y+(i===0?5.4:3.1),i===0?39:24,i===0?C.rose:C.ink);});
 text(model.numbers.slice(0,4).map(n=>n.theme).join('  /  '),24,253,8.8,C.accent,true,170);
 text(model.date,18,269,11,C.muted);

 page('Your personal reading','Inside your numerology report','Your number profile, its connected themes and ways to put it into practice.');
 const contentsPage=current;

 page('01 / Your starting point','A reading centered on you','Prepared from your supplied full name and date of birth.',true);
 text('PREPARED FOR',18,84,8.5,C.muted,true);text(model.name,18,98,fittedPdfFontSize(doc,model.name,174,14,24),C.ink,true);rule(111);
 text('DATE OF BIRTH',18,127,8.5,C.muted,true);text(model.date,18,140,18,C.ink,true);rule(154);
 text('SPELLING USED FOR NUMEROLOGY',18,168,8.5,C.accent,true);text(model.spelling,18,180,fittedPdfFontSize(doc,model.spelling,174,14,11),C.ink,true);
 text('YOUR CENTRAL THREAD',18,197,9,C.accent,true);
 text(`Your profile connects ${model.numbers.filter(n=>n.value>0).map(n=>n.theme.toLowerCase()).filter((n,i,a)=>a.indexOf(n)===i).join(', ')}. Explore these themes in your choices, work and relationships.`,18,209,10);
 text('Letter-based numbers use the spelling above. Your original name is preserved; birth time and place do not change these numbers.',18,231,9,C.muted);
 box('Read with your own experience in mind','Numerology is a symbolic tradition for reflection, not a scientific assessment or a prediction of fixed outcomes. Keep the ideas that help you think clearly.',244,29);

 page('02 / Your number portrait','Five numbers. One connected story.','Each number describes a different theme in this reading.',true);
 model.numbers.forEach((n,i)=>{
  const y=79+i*35;
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,30,3,3,'FD');
  doc.setFillColor('#281E38');doc.circle(31,y+15,9,'F');numeral(n.value,31,y+18,24,i===2?C.rose:C.accent);
  text(n.label,46,y+9,12,C.ink,true,90);text(n.theme,146,y+9,7.7,C.rose,true,40);
  const end=text(n.description,46,y+18,9.7,C.muted,false,137,4.5);
  if(end>y+29)throw new Error(`Number portrait overflow: ${n.key}`);
 });
 text('Repeated numbers highlight a theme in more than one role. Each part of the reading offers a perspective, not a fixed description of you.',18,264,9,C.muted);

 const allChapters=[...model.core,...model.applied];
 for(const [index,chapter] of allChapters.entries()){
  const core=index<model.core.length;
  page(core?'03 / Your core numbers':'04 / Your numbers in everyday life',chapter.title,chapter.subtitle,true);
  text(chapter.anchor.toUpperCase(),18,81,8.3,C.rose,true);
  let y=text(chapter.opening,18,94,10.7);
  y=text(chapter.depth,18,y+6,10.7);
  text('WHAT SUPPORTS THIS THEME',18,y+8,8.5,C.accent,true);
  y=text(chapter.support,18,y+18,10.7);
  text('BRING IT INTO EVERYDAY LIFE',18,y+8,8.5,C.accent,true);
  y=text(chapter.practice,18,y+18,10.3,C.muted);
  const boxY=Math.max(244,y+8);
  if(boxY+26>274)throw new Error(`Numerology chapter needs more space (${y.toFixed(1)}): ${chapter.title}`);
  box('A question to take with you',chapter.prompt,boxY,26);
 }

 page('05 / Room for balance','When your strengths pull apart','Three tensions to notice without turning them into fixed labels.',true);
 model.tensions.forEach((p,i)=>{
  const y=82+i*57;
  doc.setFillColor('#281E38');doc.roundedRect(18,y-4,24,10,2,2,'F');text(p.pair,22,y+2,10,C.rose,true,20);
  text(p.title,48,y+2,13,C.ink,true,144);
  let end=text(p.body,18,y+16,10.7,C.muted);
  end=text(p.practice,18,end+4,10,C.accent);
  if(end>y+49)throw new Error(`Numerology tension overflow: ${p.pair}`);
  if(i<2)rule(y+49);
 });
 box('Balance is a choice in context','You can be thoughtful and decisive, expressive and private, organized and open to change. Use the quality the situation actually needs.',244,29);

 page('06 / Your four-week practice','Make the reading useful','One manageable focus each week, with room to adapt.',true);
 model.weeks.forEach((week,i)=>{
  const y=81+i*43;
  text(week.title.toUpperCase(),18,y,9,C.accent,true);
  let end=text(week.body,18,y+11,10.5);
  end=text(week.result,18,end+3,9.4,C.muted);
  if(end>y+37)throw new Error(`Numerology week overflow: ${week.title}`);
  if(i<3)rule(y+36);
 });

 page('07 / Your next chapter','Keep the insight. Choose the direction.','A personal reading becomes valuable through what you notice and do.',true);
 text('YOUR PROFILE HAS ROOM FOR MORE THAN ONE WAY OF BEING.',18,85,9,C.rose,true);
 text('Your profile offers several ways to reflect on a choice. You do not need to express every theme at once or turn a number into a rule. Let the situation, your values and the experience of trying something guide the next step.',18,101,12);
 const closing=model.numbers.slice(0,3).map(n=>[n.theme,numberProfile(n.value).practice]);
 closing.forEach(([title,body],i)=>{const y=151+i*25;text(title,18,y,8.5,C.accent,true);text(body,18,y+10,10.5,C.muted);});
 box('Your next step','Choose one insight that feels relevant now. Try it in a small way, notice the result and let your experience guide what comes next.',231,29);
 text('If you have any concerns or queries, please contact us at team@astrorekha.com.',18,270,9.3);

 doc.setPage(contentsPage);
 sections.forEach((section,i)=>{const y=80+i*10.5;text(section.title,18,y,9.8,C.ink,false,154);text(String(section.page).padStart(2,'0'),182,y,10,C.accent,true,10);doc.link(18,y-4,174,8,{pageNumber:section.page});rule(y+4);doc.outline.add(null,section.title,{pageNumber:section.page});});
 text('BEGIN WITH WHAT MATTERS NOW',18,257,8.5,C.accent,true);text('Read in order or follow a current question. Each chapter closes with a reflection you can carry into everyday life.',18,268,9,C.muted);
 const pages=doc.getNumberOfPages();
 for(let i=1;i<=pages;i++){doc.setPage(i);rule(278);doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(C.muted);doc.text(options.review===false?'PERSONALIZED REPORT':'LOCAL REVIEW EDITION',18,285);doc.setFontSize(8);doc.text(`${String(i).padStart(2,'0')} / ${pages}`,192,285,{align:'right'});}
 return {pdf:Buffer.from(doc.output('arraybuffer')),pages,model};
}
