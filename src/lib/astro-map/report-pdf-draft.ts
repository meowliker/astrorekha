import {installUnicodeText, readablePdfText, fittedPdfFontSize} from './pdf-unicode';
/** Approved report layout used for both previews and automatic fulfillment. */
import { jsPDF } from "jspdf";
import { mapImage } from "./report-pdf";
import { MAP_PLANETS, type MapReport } from "./report";
import { buildLocationInsights, LINE_READINGS, OVERVIEW_LINE_IDS } from "./report-insights";
import { validateChartContext, type PersonalizedMapReport } from "./report-personalization";
import type { AstrocartographyLine } from "../astrocartography-report";

const C = { ink: "#F5F3FF", muted: "#B8B2C3", paper: "#0D0B12", rule: "#352C45", accent: "#AD92ED", night: "#07060A", panel: "#191421", rose: "#FB718F" };
const clean = readablePdfText;
const PLANETS: Record<string, [string,string,string]> = {
  Sun: ["Visibility / identity / confidence", "Notice where you are willing to be seen. Sun themes invite you to take ownership, develop confidence through practice and bring more of your personality into everyday life.", "Recognition is most useful when it reflects work and relationships you value."],
  Moon: ["Belonging / care / inner life", "Moon themes turn attention toward the feeling of home: familiar routines, emotional needs and the people with whom you can relax. Comfort and sensitivity can become more noticeable.", "Distinguish a sense of belonging from a habit of caring for everyone except yourself."],
  Mercury: ["Communication / learning / exchange", "Mercury themes favor curiosity, conversation and the exchange of ideas. Explore how a place supports your learning, writing, friendships and the practical networks that keep life moving.", "A stimulating environment still needs room for concentration and rest."],
  Venus: ["Connection / beauty / enjoyment", "Venus themes invite connection and appreciation. Pay attention to the relationships, creative spaces and ordinary pleasures that make a place feel welcoming rather than simply impressive.", "Ease matters, but it should not replace honest conversations or clear boundaries."],
  Mars: ["Initiative / courage / momentum", "Mars themes emphasize action and self-assertion. Consider where you can pursue a project, move your body and act decisively while staying connected to the needs of other people.", "Channel intensity into purposeful effort rather than urgency or unnecessary conflict."],
  Jupiter: ["Expansion / perspective / possibility", "Jupiter themes encourage a wider horizon through learning, travel, mentorship and shared ambitions. Look for opportunities that stretch your perspective and have a realistic path to follow-through.", "Optimism works best with a practical budget, a clear commitment and room to revise."],
  Saturn: ["Structure / responsibility / mastery", "Saturn themes ask what you are prepared to build over time. A place may become a useful setting for commitment, deliberate practice and the routines that support long-term work.", "Responsibility needs support. Progress does not require constant pressure or isolation."],
  Uranus: ["Freedom / reinvention / change", "Uranus themes invite experimentation. Explore settings that let you question familiar roles, meet different perspectives and make space for a way of living that feels more self-directed.", "Test changes in manageable steps so that freedom can coexist with stability."],
  Neptune: ["Imagination / meaning / sensitivity", "Neptune themes bring attention to imagination, spirituality and the wish to feel connected to something larger. Creative and contemplative practices can help you explore these themes with intention.", "Keep practical agreements clear. Inspiration benefits from grounded expectations."],
  Pluto: ["Depth / renewal / personal power", "Pluto themes ask what needs to change beneath the surface. Consider your relationship with control, commitment and the parts of your life that are ready for a deeper re-evaluation.", "Choose changes you can support and sustain. Intensity alone is not a measure of fit."],
};
const ANGLES = [
  ["AC", "Ascendant", "How you show up", "Identity, self-expression and the way you begin new chapters.", "What version of myself do I practice here?"],
  ["DC", "Descendant", "Who you meet", "Partnership, collaboration and the patterns you encounter through others.", "Which relationships invite mutual growth?"],
  ["MC", "Midheaven", "What you build", "Public life, vocation, visibility and the contribution you want to make.", "What work would feel meaningful and sustainable?"],
  ["IC", "Imum Coeli", "Where you settle", "Home, privacy, roots and the conditions that help you feel supported.", "What would make an ordinary day feel like home?"],
];


export async function renderReportDraft(report: PersonalizedMapReport, options: { review?: boolean } = {}) {
  if (report.lines.length !== 40 || !report.name || report.featuredLines.length < 4) throw new Error("A complete calculated map is required");
  validateChartContext(report);
  const doc = installUnicodeText(new jsPDF({ compress: true }));
  doc.setCreationDate(new Date(report.generatedAt));
  doc.setProperties({ title: `${report.name} - AstroRekha Astrocartography`, author: "AstroRekha", subject: "Personal astrocartography report" });
  const b = report.birthData;
  const insights = buildLocationInsights(report);
  const overviewLines = OVERVIEW_LINE_IDS.map(id=>report.lines.find(line=>line.id===id)!);
  const distance = (km:number) => `${km} km / ${Math.round(km*.621371)} mi`;
  const localTime = `${b.hour % 12 || 12}:${String(b.minute).padStart(2,"0")} ${b.hour >= 12 ? "PM" : "AM"}`;
  const birthDate = new Date(Date.UTC(b.year,b.month-1,b.day)).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric",timeZone:"UTC"});
  const sections: { title: string; page: number }[] = [];
  let pageNumber = 0, dark = false;
  function type(value: string, x: number, y: number, size=11, color=C.ink, font="helvetica", style="normal", width=174, lineHeight=size*.48) {
    doc.setFont(font,style); doc.setFontSize(size); doc.setTextColor(color);
    const lines = doc.splitTextToSize(clean(value),width) as string[];
    if (y+(lines.length-1)*lineHeight>271) throw new Error(`Layout overflow on page ${pageNumber}: ${value.slice(0,50)}`);
    doc.text(lines,x,y,{lineHeightFactor:lineHeight/(size*.352778)});
    return y+lines.length*lineHeight;
  }
  function rule(y:number,x=18,w=174){doc.setDrawColor(C.rule);doc.setLineWidth(.25);doc.line(x,y,x+w,y);}
  function page(kicker = "", title = "", subtitle?: string, record=false) {
    if(pageNumber)doc.addPage();pageNumber++;dark=false;
    doc.setFillColor(C.paper);doc.rect(0,0,210,297,"F");
    doc.setFillColor("#8B5CF6");doc.rect(0,0,210,2,"F");
    type("astrorekha",18,17,13,C.rose,"helvetica","bold");type("ASTROCARTOGRAPHY",137,17,8,C.muted);
    rule(24);
    if(kicker)type(kicker.toUpperCase(),18,36,8.5,C.accent,"helvetica","bold");
    if(title)type(title,18,51,25,C.ink,"helvetica","bold");
    if(subtitle)type(subtitle,18,62,10,C.muted);
    if(record)sections.push({title,page:pageNumber});
  }
  function tag(label:string,value:string,x:number,y:number,w=80){type(label.toUpperCase(),x,y,8,C.muted,"helvetica","bold",w);return type(value,x,y+8,fittedPdfFontSize(doc,value,w,13,12),C.ink,"helvetica","normal",w);}
  function legend(lines:AstrocartographyLine[],y:number){lines.forEach((line,i)=>{const x=18+(i%2)*88,yy=y+Math.floor(i/2)*8;doc.setDrawColor(line.color);doc.setLineWidth(.7);doc.setLineDashPattern(({AC:[1,1],DC:[3,1,.6,1],MC:[],IC:[2,1]})[line.angle],0);doc.line(x,yy-1,x+7,yy-1);doc.setLineDashPattern([],0);type(`${line.planet} ${line.angle} - ${line.angleLabel}`,x+11,yy,8.5,C.ink,"helvetica","normal",74);});return y+Math.ceil(lines.length/2)*8;}
  async function map(lines:AstrocartographyLine[],y:number,cities:MapReport["cityHighlights"]=[],w=174,x=18,labels: boolean | "key"=true){const image=await mapImage(lines,cities,labels);doc.addImage(new Uint8Array(image),"PNG",x,y,w,w/2);return y+w/2;}
  function box(title:string,body:string,y:number){doc.setFillColor(C.panel);doc.roundedRect(18,y,174,30,2,2,"F");type(title.toUpperCase(),23,y+8,8,C.accent,"helvetica","bold");type(body,23,y+16,10,C.ink,"helvetica","normal",164);}

  pageNumber=1;dark=true;doc.setFillColor(C.night);doc.rect(0,0,210,297,"F");
  type("astrorekha",18,22,18,C.rose,"helvetica","bold");
  type("YOUR PERSONAL ASTROCARTOGRAPHY REPORT",18,42,9,C.accent,"helvetica","bold");
  type("Your world.\nYour possibilities.",18,68,35,"#FCFAF7","helvetica","bold",180,16);
  type(clean(report.name),18,112,fittedPdfFontSize(doc,report.name,174,18,20),"#FCFAF7");
  await map(overviewLines,127,[],210,0);
  type(`${birthDate}  /  ${localTime}`,18,248,11,"#F5EDF4");
  type(b.place,18,258,fittedPdfFontSize(doc,b.place,174,13,11),"#C4B9C9");
  type(report.approximate?"An exploratory map using your selected default birth time.":"A personal atlas of place, purpose and possibility.",18,271,10,C.rose);

  page("Your personal atlas","Inside your report","Eight life areas. Forty planetary lines. A clearer way to explore.",false);
  const contentsPage=pageNumber;

  page("01 / Your starting point","A map made from your moment","Your confirmed birth details form the foundation of this report.",true);
  tag("Prepared for",report.name,18,80,174);rule(98);
  tag("Date of birth",birthDate,18,111);tag("Local birth time",`${localTime}${report.approximate?" (default)":""}`,108,111);
  tag("Birthplace",b.place,18,139,174);
  rule(164);
  type("A WORLD OF POSSIBILITIES, THROUGH YOUR OWN LENS",18,181,9,C.accent,"helvetica","bold");
  type("Your reading brings together your personal strengths, the patterns that deserve care, and the different ways a place may support your goals. Start with the area of life that matters most to you right now.",18,194,11,C.ink);
  box("Your reading path","Explore your recommended locations, then read the personal guidance for each life area. The planetary atlas lets you look more closely at individual lines.",226);


  page("02 / The world view","Your key planetary lines","Eight focal lines across relationships, work, home and personal growth.",true);
  await map(overviewLines,72);
  let y=legend(overviewLines,171);
  type("HOW TO READ THIS MAP",18,y+8,9,C.accent,"helvetica","bold");
  type("Color identifies the planet; line style identifies the angle. Moon IC represents home and belonging here. Each life-area map shows its own relevant lines, while the planetary atlas covers all forty lines.",18,y+16,10,C.ink);
  type(report.approximate?"Default-time map: no personal location rankings are shown.":"Start here for the big picture, then explore the personal guidance and locations in each life area.",18,260,9,C.muted);

  page("03 / Learn the language","Four angles. Four ways to explore.","The planet describes the theme; the angle gives that theme a setting.",true);
  ANGLES.forEach(([code,name,title,meaning,prompt],i)=>{const yy=80+i*45;type(code,18,yy+3,25,C.accent,"times");type(`${name} / ${title}`,43,yy,13,C.ink,"helvetica","bold");type(meaning,43,yy+9,10,C.ink,"helvetica","normal",149);type(prompt,43,yy+27,9,C.muted,"helvetica","italic",149);if(i<3)rule(yy+35);});

  for(let start=0;start<insights.aspects.length;start+=4){
    if(start===0)page("04 / Your location compass","Your location recommendations","Places to explore through the lens of your personal strengths and goals.",true);
    else page();
    const cardsTop=start===0?78:38;
    insights.aspects.slice(start,start+4).forEach((aspect,index)=>{
      const yy=cardsTop+index*44,city=aspect.locations[0];
      doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,yy,174,37,3,3,"FD");
      type(aspect.title.toUpperCase(),24,yy+9,8.5,C.accent,"helvetica","bold");
      type(city ? city.city : "No close match",24,yy+21,17,C.ink,"helvetica","bold",103);
      type(city ? city.country : "Confirmed birth time needed",24,yy+30,9,C.muted,"helvetica","normal",100);
      type(city ? distance(city.distanceKm) : "Not ranked",135,yy+17,10,C.ink,"helvetica","bold",52);
      type(city ? `from ${city.planet} ${city.angle}` : "",135,yy+27,9,C.rose,"helvetica","normal",52);
    });
    type("One place may support more than one part of your life. Read the guidance for each recommendation to understand its opportunities and the balance it asks of you.",18,cardsTop+187,9,C.muted);
  }

  for(const [index,aspect] of insights.aspects.entries()){
    const winner=aspect.locations[0];
    page(`05 / Life area ${index+1} of 8`,aspect.title,aspect.keywords,true);
    await map(aspect.lines,69,aspect.locations,132,39);
    y=legend(aspect.lines,145);
    const cardY=y+4;
    doc.setFillColor("#251B37");doc.setDrawColor("#7960C9");doc.roundedRect(18,cardY,174,44,3,3,"FD");
    type(winner?"YOUR RECOMMENDED LOCATION":"YOUR LOCATION READING",24,cardY+9,8.5,C.accent,"helvetica","bold");
    if(winner){
      type(winner.city,24,cardY+20,20,C.ink,"helvetica","bold",160);
      type(winner.country,24,cardY+30,10,C.muted);
      type(`${distance(winner.distanceKm)} from your ${winner.planet} ${winner.angle} line`,24,cardY+39,10,C.rose,"helvetica","bold");
    }else{
      type(report.approximate?"A confirmed birth time is needed for personal rankings.":"No city falls inside the comparison cutoff for these lines.",24,cardY+22,12,C.ink,"helvetica","normal",160);
    }
    if(aspect.locations.length>1){
      type(`More locations for ${aspect.title}`,18,cardY+56,10,C.accent,"helvetica","bold");
      type("LOCATION (COUNTRY)",24,cardY+65,7.5,C.muted,"helvetica","bold",90);
      type("PLANETARY LINE",121,cardY+65,7.5,C.muted,"helvetica","bold",32);
      type("DISTANCE",157,cardY+65,7.5,C.muted,"helvetica","bold",35);
      rule(cardY+68);
      aspect.locations.slice(1).forEach((city,i)=>{
        const rowY=cardY+75+i*9;
        type(`${i+2}.`,18,rowY,8.5,C.accent,"helvetica","bold",6);
        const end=type(`${city.city} (${city.country})`,24,rowY,8.5,C.ink,"helvetica","normal",92,3.8);
        if(end>rowY+8)throw new Error(`Location row needs more space: ${city.city}`);
        type(`${city.planet} ${city.angle}`,121,rowY,8.5,C.rose,"helvetica","normal",32);
        type(distance(city.distanceKm),157,rowY,8,C.muted,"helvetica","normal",35);
      });
    }

    page();
    y=type(aspect.overview,18,41,10.5,C.ink);
    type(winner?`WHY ${winner.city.toUpperCase()} IS RECOMMENDED`:"HOW YOUR LINES WORK",18,y+9,9,C.accent,"helvetica","bold");
    const personal=winner?.personalization;
    const explanation=winner&&personal?`${personal.pattern} ${personal.locationText}${winner.pressures.length?` A useful balance here: ${LINE_READINGS[winner.pressures[0].lineId]}`:""}`:"Read the themes below alongside your own priorities and experience.";
    y=type(explanation,18,y+18,10,C.ink);
    y+=7;
    for(const line of aspect.lines){
      doc.setFillColor(line.color);doc.circle(20,y-1,1,"F");
      y=type(`${line.planet} ${line.angle}: ${LINE_READINGS[line.id]}`,25,y,9.5,C.muted,"helvetica","normal",167)+4;
    }
    type("PUT IT INTO PRACTICE",18,y+5,9,C.accent,"helvetica","bold");
    y=type(aspect.experiment,18,y+14,10.5,C.ink);
    y=type(aspect.balance,18,y+5,9.5,C.muted);
    const reflectionY=y+12;
    doc.setFillColor(C.panel);doc.roundedRect(18,reflectionY,174,23,2,2,"F");
    type(aspect.question,24,reflectionY+9,10,C.accent,"helvetica","bold",162);
    if(reflectionY+23>273)throw new Error(`Aspect detail overflows: ${aspect.title} (${y})`);
  }

  for(const planet of MAP_PLANETS){
    const lines=report.lines.filter(l=>l.planet===planet),[keywords,meaning]=PLANETS[planet];
    page("06 / The planetary atlas",`${planet} / ${keywords.split(" / ")[0]}`,keywords);
    if(planet===MAP_PLANETS[0])sections.push({title:"Your planetary atlas / all ten planets",page:pageNumber});
    type(meaning,18,78,9.5,C.muted,"helvetica","normal",80);
    await map(lines,72,[],84,108);
    type("AC / SELF    DC / RELATIONSHIPS",108,119,7,C.accent,"helvetica","bold",84);
    type("MC / WORK    IC / HOME",108,125,7,C.accent,"helvetica","bold",84);
    ANGLES.forEach(([code,,title],i)=>{
      const line=lines.find(l=>l.angle===code)!;
      const city=insights.byLine.get(line.id)?.[0], yy=133+i*34;
      doc.setFillColor(C.panel);doc.setDrawColor(C.rule);doc.roundedRect(18,yy,174,31,2,2,"FD");
      type(`${planet} ${code} / ${title}`,23,yy+7,10,C.accent,"helvetica","bold",164);
      const end=type(LINE_READINGS[line.id],23,yy+14,9.2,C.ink,"helvetica","normal",164,4.1);
      if(end>yy+25)throw new Error(`Planet reading too long: ${line.id}`);
      type(city?`Nearest compared: ${city.city}, ${city.country} / ${distance(city.distanceKm)}${city.distanceKm>700?" (beyond cutoff)":""}`:"Personal location rankings need a confirmed birth time.",23,yy+27,7.8,C.rose,"helvetica","normal",164);
    });
  }

  page("07 / Make it yours","A thoughtful next 30 days","Use the report to turn curiosity into a practical experiment.",true);
  [
    ["Week 1","Name what matters","Choose one focus area. Describe the routines, relationships and opportunities you want more of, in concrete everyday terms."],
    ["Week 2","Compare three places","Use the same criteria for every option: housing, work, community, travel access and room for the things you enjoy."],
    ["Week 3","Test a possibility","Plan a short visit if practical, talk with residents or explore local communities online. Notice ordinary life, not only highlights."],
    ["Week 4","Review what you learned","Compare your expectations with your experience. Keep the options that fit your priorities and responsibilities; revise the rest."],
  ].forEach(([week,title,body],i)=>{const yy=82+i*43;type(week.toUpperCase(),18,yy,8.5,C.accent,"helvetica","bold");type(title,50,yy,14,C.ink,"times");type(body,50,yy+10,10,C.ink,"helvetica","normal",142);if(i<3)rule(yy+33);});

  page("08 / Your next chapter","Make the journey your own","A promising place begins with what matters to you.",true);
  type("Choose the life you want to explore",18,85,16,C.ink,"helvetica","bold");
  type("You do not need to pursue every destination at once. Begin with one priority: a stronger sense of belonging, a more fulfilling working life, meaningful connection or room to grow. Return to its reading and choose the places that invite your curiosity.",18,99,11,C.ink);
  rule(133);
  type("Let experience deepen the reading",18,149,16,C.ink,"helvetica","bold");
  type("Use your shortlist to start conversations, plan a visit or imagine a different daily rhythm. Notice what feels welcoming, what asks more of you and what supports the life you want to build. Your preferences and practical circumstances remain an essential part of the decision.",18,163,11,C.ink);
  box("Your own pace, your own direction","This is astrological guidance for reflection and exploration, not a promise of a particular outcome. Let it work alongside your experience and practical research.",204);
  type("WE ARE HERE TO HELP",18,253,9,C.accent,"helvetica","bold");
  type("If you have any concerns or queries, please contact us at team@astrorekha.com.",18,265,10,C.ink);

  doc.setPage(contentsPage);
  sections.forEach((section,index)=>{
    const yy=81+index*10.5;
    type(section.title,18,yy,11,C.ink,"helvetica","normal",153);
    type(String(section.page).padStart(2,"0"),181,yy,11,C.accent,"helvetica","bold",12);
    doc.link(18,yy-5,174,9,{pageNumber:section.page});
    rule(yy+5);
  });
  type("HOW TO USE YOUR ATLAS",18,252,8.5,C.accent,"helvetica","bold");
  type("Start with one life area, read its location match, then compare the individual lines in the planetary atlas. All location matches use your supplied birth details.",18,261,9,C.muted);
  for (const section of sections) doc.outline.add(null,section.title,{pageNumber:section.page});
  const total=doc.getNumberOfPages();
  for(let i=1;i<=total;i++){
    doc.setPage(i);dark=i===1;doc.setDrawColor(dark?"#3E3346":C.rule);doc.setLineWidth(.25);doc.line(18,278,192,278);
    const label=options.review?"LOCAL REVIEW EDITION":report.approximate?`BIRTH TIME UNKNOWN / DEFAULT ${localTime}`:"PERSONAL & CONFIDENTIAL";
    doc.setFont("helvetica","normal");doc.setFontSize(7.5);doc.setTextColor(dark?"#BEB2C7":C.muted);doc.text(label,18,285);
    doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(dark?"#BEB2C7":C.muted);doc.text(`${String(i).padStart(2,"0")} / ${total}`,192,285,{align:"right"});
  }
  const result=Buffer.from(doc.output("arraybuffer"));
  if(result.length>3*1024*1024)throw new Error("Draft exceeds the delivery attachment limit");
  return result;
}
