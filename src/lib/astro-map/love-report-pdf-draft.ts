import {installUnicodeText, readablePdfText, fittedPdfFontSize} from './pdf-unicode';
/** Shared relationship report renderer; no network or database side effects. */
import {jsPDF} from 'jspdf';
import {buildNatalPreview,drawNatalSquare,zodiacSign} from './natal-report-pdf-draft';
import type {PersonalizedMapReport} from './report-personalization';
import {loveReadings} from './report-readings';
const C={ink:'#F5F3FF',muted:'#B8B2C3',paper:'#0D0B12',rule:'#352C45',accent:'#AD92ED',night:'#07060A',panel:'#191421',rose:'#FB718F'};
const clean=readablePdfText;

export function buildLovePreview(report:PersonalizedMapReport){
 const natal=buildNatalPreview(report),{context}=natal;
 return {context,...loveReadings(context)};
}

export async function renderLoveReportDraft(report:PersonalizedMapReport, options:{review?:boolean}={}){
 const model=buildLovePreview(report),{context}=model,b=report.birthData;
 const doc=installUnicodeText(new jsPDF({compress:true}));
 doc.setCreationDate(new Date(report.generatedAt));
 doc.setProperties({title:`${report.name} - AstroRekha Love Report`,author:'AstroRekha',subject:'Personal love and relationship reading'});
 let current=0;
 const sections:{title:string;page:number}[]=[];
 const date=new Date(Date.UTC(b.year,b.month-1,b.day)).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
 const time=`${b.hour%12||12}:${String(b.minute).padStart(2,'0')} ${b.hour>=12?'PM':'AM'}${report.approximate?' (time unknown)':''}`;
 function text(value:string,x:number,y:number,size=11,color=C.ink,bold=false,width=174,leading=size*.48){
  doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);
  const lines=doc.splitTextToSize(clean(value),width) as string[];
  if(y+(lines.length-1)*leading>272)throw new Error(`Love report page ${current} overflow: ${value.slice(0,45)}`);
  doc.text(lines,x,y,{lineHeightFactor:leading/(size*.352778)});
  return y+lines.length*leading;
 }
 function rule(y:number){doc.setDrawColor(C.rule);doc.setLineWidth(.25);doc.line(18,y,192,y);}
 function page(kicker='',title='',subtitle='',record=false){
  if(current)doc.addPage();current++;
  doc.setFillColor(C.paper);doc.rect(0,0,210,297,'F');
  doc.setFillColor('#8B5CF6');doc.rect(0,0,210,2,'F');
  text('astrorekha',18,17,13,C.rose,true);text('YOUR LOVE REPORT',151,17,8,C.muted,false,41);rule(24);
  if(kicker)text(kicker.toUpperCase(),18,36,8.5,C.accent,true);
  if(title){let size=25;doc.setFont('helvetica','bold');doc.setFontSize(size);while(doc.getTextWidth(clean(title))>174&&size>13){size-=.5;doc.setFontSize(size);}text(title,18,51,size,C.ink,true);}
  if(subtitle)text(subtitle,18,63,10,C.muted);
  if(record)sections.push({title,page:current});
 }
 function box(label:string,body:string,y:number,height=28){
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,height,3,3,'FD');
  text(label.toUpperCase(),24,y+8,8.5,C.accent,true,162);
  const end=text(body,24,y+17,10.2,C.ink,false,162);
  if(end>y+height-2)throw new Error(`Love report box overflow: ${label}`);
 }
 function tag(label:string,value:string,x:number,y:number,width=80){text(label.toUpperCase(),x,y,8,C.muted,true,width);text(value,x,y+9,fittedPdfFontSize(doc,value,width,14,13),C.ink,false,width);}

 page();doc.setFillColor(C.night);doc.rect(0,0,210,297,'F');
 text('astrorekha',18,22,18,C.rose,true);
 text('YOUR PERSONAL LOVE REPORT',18,42,9,C.accent,true);
 text('Love, in your\nown way.',18,68,35,C.ink,true,174,16);
 text('Connection with depth. Room to be yourself.',18,107,12,C.muted);
 text(report.name,18,128,fittedPdfFontSize(doc,report.name,174,22,21),C.ink,true);
 // A vector motif of two distinct, overlapping circles: closeness with individual space.
 doc.setFillColor('#16101F');doc.circle(85,190,33,'F');doc.circle(125,190,33,'F');
 doc.setDrawColor('#AE82E8');doc.setLineWidth(.75);doc.circle(85,190,33,'S');
 doc.setDrawColor(C.rose);doc.circle(125,190,33,'S');
 doc.setDrawColor('#554265');doc.setLineWidth(.2);doc.circle(85,190,37,'S');doc.circle(125,190,37,'S');
 doc.setFillColor(C.rose);doc.circle(105,190,1.2,'F');
 doc.setFont('helvetica','bold');doc.setFontSize(8.5);doc.setTextColor(C.accent);doc.text('CURIOSITY  /  TRUST  /  SHARED GROWTH',105,242,{align:'center'});
 text(`${date}  /  ${time}`,18,260,11,C.ink);text(b.place,18,270,fittedPdfFontSize(doc,b.place,174,5,10),C.muted);

 page('Your personal reading','Inside your love report','A closer look at how you connect, care and grow with another person.');
 const contentsPage=current;

 page('01 / Your starting point','A reading centered on you','Your confirmed birth details form the foundation of this report.',true);
 tag('Prepared for',report.name,18,83,174);rule(103);
 tag('Date of birth',date,18,118);tag('Time of birth',time,108,118);
 tag('Place of birth',b.place,18,148,174);rule(174);
 text('YOUR RELATIONSHIP THREAD',18,194,9,C.accent,true);
 text(model.central,18,208,10.5);
 if(report.approximate||context.engine.houseSystem==='Equal')text(report.approximate?'Your birth time is unknown. Time-sensitive parts of this reading are approximate.':'A consistent alternative chart layout is used for this high-latitude birthplace.',18,237,8,C.muted);
 box('A personal perspective','This astrological reading explores your relationship themes. It does not identify a destined partner or predict a particular romantic outcome.',244,29);

 page('02 / Your relationship picture','The chart behind your reading','Your personal placements, arranged in the same square chart.',true);
 drawNatalSquare(doc,context,105,144,65);
 const legend=[['SU','Sun','#FB718F'],['MO','Moon','#C4B5FD'],['ME','Mercury','#67E8F9'],['VE','Venus','#F472B6'],['MA','Mars','#FDA4AF'],['JU','Jupiter','#C084FC'],['SA','Saturn','#94A3B8'],['UR','Uranus','#22D3EE'],['NE','Neptune','#818CF8'],['PL','Pluto','#D8B4FE']];
 legend.forEach(([abbr,planet,color],i)=>{const x=18+i%2*88,y=226+Math.floor(i/2)*8;text(abbr,x,y,8.5,color,true,9);text(`${planet} / ${zodiacSign(context.positions[planet].longitude)}`,x+11,y,9,C.ink,false,73);});
 text('Each numbered space is an area of life. The following pages focus on the themes most relevant to love and connection.',18,268,8.5,C.muted);

 page('03 / Your love at a glance','What connection asks of you','Four themes to carry through the rest of your reading.',true);
 const summary=model.summary;
 summary.forEach(([label,title,body],i)=>{
  const y=80+i*46;
  doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,y,174,41,3,3,'FD');
  text(label,24,y+8,8,C.rose,true);text(title,24,y+18,13,C.ink,true);
  const end=text(body,24,y+27,8.7,C.muted,false,162,4.0);if(end>y+40)throw new Error(`Love summary overflow: ${title}`);
 });

 for(const [index,chapter] of model.chapters.entries()){
  page(`04 / Your way of loving / ${index+1} of ${model.chapters.length}`,chapter.title,chapter.subtitle,true);
  text(chapter.anchor.toUpperCase(),18,81,8.5,C.rose,true);
  let y=text(chapter.opening,18,94,10.7);
  y=text(chapter.depth,18,y+6,10.7);
  text('WHAT SUPPORTS CONNECTION',18,y+8,9,C.accent,true);
  y=text(chapter.support,18,y+18,10.7);
  text('BRING IT INTO EVERYDAY LIFE',18,y+8,9,C.accent,true);
  y=text(chapter.practice,18,y+18,10.3,C.muted);
  const yy=Math.max(244,y+10);box('A question to take with you',chapter.prompt,yy,29);
  if(yy+29>274)throw new Error(`Love chapter needs more space: ${chapter.title}`);
 }

 for(let start=0;start<model.patterns.length;start+=3){
  if(start===0)page('05 / Your connected patterns','Where warmth meets depth','The personal themes that deserve a little extra attention.',true);
  else page();
  const top=start===0?81:43;
  model.patterns.slice(start,start+3).forEach((p,i)=>{
   const y=top+i*61;const [first,second]=p.key.split('|');
   text(p.title,18,y,14,C.ink,true);text(`${first} + ${second}`,18,y+10,8.5,C.rose,true);
   const end=text(p.body,18,y+20,10.3,C.muted,false,174,4.8);
   const last=text(p.practice,18,end+4,10,C.accent);
   if(last>y+55)throw new Error(`Love pattern overflow: ${p.key}`);
   if(i<2)rule(y+54);
  });
 }

 page('06 / A partner who meets you','What may suit you in a partner','Look for qualities in behavior, not a perfect label or zodiac match.',true);
 model.qualities.forEach((q,i)=>{
  const y=81+i*39;
  text(q.title,18,y,12,C.ink,true);text(q.anchor.toUpperCase(),18,y+8,7.5,C.rose);
  const a=text('WHAT MAY DRAW YOU IN',18,y+16,7.5,C.accent,true,80);
  const b=text('WHAT HELPS IT LAST',108,y+16,7.5,C.accent,true,84);
  const left=text(q.draw,18,a+2,9.3,C.muted,false,80,4.3),right=text(q.sustain,108,b+2,9.3,C.muted,false,84,4.3);
  if(Math.max(left,right)>y+35)throw new Error(`Partner-quality overflow: ${q.title}`);
  if(i<4)rule(y+33);
 });

 page('07 / Meet yourself where you are','Use the reading in your own life','You do not need to be in one particular relationship stage.',true);
 const stages=[
  ['IF YOU ARE SINGLE','Stay open without turning every encounter into a verdict. Your curiosity can help you meet people through interests and shared experiences. Notice reciprocity as well as attraction, and let a person become known through their actions. There is no need to force a connection to match the promise you initially saw in it.'],
  ['IF YOU ARE GETTING TO KNOW SOMEONE','Let the pace leave room for both enjoyment and observation. Your reading values lively exchange, but consistency matters too. Express a preference, ask a real question and notice how difference is handled. A small, honest conversation can tell you more about the connection than another round of guessing.'],
  ['IF YOU ARE IN A RELATIONSHIP','Choose one theme to discuss together rather than turning the report into a description of your partner. You might explore how each person receives care, how you share responsibility or what individual space means. Invite their own account and look for an agreement that both people can actually practice.'],
 ];
 stages.forEach(([title,body],i)=>{const y=83+i*51;text(title,18,y,9,C.accent,true);text(body,18,y+12,11);if(i<2)rule(y+43);});
 box('Keep the focus personal','Use these themes to understand your own choices. Another person\'s needs and perspective are best learned through listening and shared experience.',244,29);

 page('08 / Words you can make your own','Conversations that create room','Adapt these invitations to the situation and to your own voice.',true);
 model.conversations.forEach((item,i)=>{
  const y=81+i*47;
  text(item.title,18,y,12,C.ink,true);
  let end=text(item.why,18,y+9,9.5,C.muted);
  end=text(`"${item.words}"`,23,end+2,10.3,C.accent,false,164);
  end=text(item.follow,18,end+3,9.3,C.muted);
  if(end>y+42)throw new Error(`Conversation needs more space: ${item.title}`);
  if(i<3)rule(y+40);
 });

 page('09 / A month of thoughtful connection','Keep what helps you connect','Small, honest practices are enough to begin.',true);
 const weeks=[
  ['Week 1 / Notice what feels like care','Observe the moments when you feel relaxed, heard or interested. Write down the specific behavior that helped, rather than only the feeling you hoped to have. Begin with the kind of care that your own experience shows is helpful.'],
  ['Week 2 / Say one thing clearly','Choose one preference, need or boundary to express in a kind, direct way. Keep it specific enough that another person can understand it. Let your thoughtful communication support honesty rather than postpone it.'],
  ['Week 3 / Make room for shared enjoyment','Invite a small experience that allows curiosity or creativity. Leave room for the other person\'s preference. If you are single, make space for an interest or community you enjoy without requiring it to produce a romantic outcome.'],
  ['Week 4 / Review the actual pattern','Look back at actions, agreements and how you felt over time. Keep one practice that supported clarity or connection. Your steadier side can turn insight into a rhythm without making personal growth another performance.'],
 ];
 weeks.forEach(([title,body],i)=>{const y=81+i*36;text(title.toUpperCase(),18,y,8.5,C.accent,true);text(body,18,y+10,10.3);if(i<3)rule(y+29);});
 box('Love with room for yourself','Your chart offers themes to reflect on, not a fixed romantic future. Let care, respect and your own experience guide what you choose next.',231,29);
 text('If you have any concerns or queries, please contact us at team@astrorekha.com.',18,270,9.3,C.ink);

 doc.setPage(contentsPage);
 sections.forEach((section,i)=>{
  const y=80+i*8.3;
  text(section.title,18,y,10,C.ink,false,155);text(String(section.page).padStart(2,'0'),182,y,10,C.accent,true,10);
  doc.link(18,y-4,174,7.5,{pageNumber:section.page});rule(y+3.5);
  doc.outline.add(null,section.title,{pageNumber:section.page});
 });
 text('BEGIN WITH WHAT MATTERS NOW',18,252,8.5,C.accent,true);
 text('Read the whole story or start with one current question. The reflections and conversations are invitations to explore, not instructions to become someone else.',18,263,9,C.muted);
 const pages=doc.getNumberOfPages();
 for(let i=1;i<=pages;i++){
  doc.setPage(i);rule(278);doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(C.muted);doc.text(options.review===false?'PERSONALIZED REPORT':'LOCAL REVIEW EDITION',18,285);
  doc.setFontSize(8);doc.text(`${String(i).padStart(2,'0')} / ${pages}`,192,285,{align:'right'});
 }
 const pdf=Buffer.from(doc.output('arraybuffer'));
 if(pdf.length>3*1024*1024)throw new Error('Love report exceeds the attachment limit');
 return {pdf,pages};
}
