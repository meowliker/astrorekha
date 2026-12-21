/** Shared location interpretation model for previews and report fulfillment. */
import cities from './report-cities.json';
import { GOAL_LINES, lineDistance } from './report';
import type { AstrocartographyLine, AstrocartographyCityHighlight } from '../astrocartography-report';
import { personalizeLocation, validateChartContext, type PersonalizedMapReport } from './report-personalization';

export const REPORT_CITY_COUNT = cities.cities.length;
export const ASPECTS = [
  { goal: 'Romantic connection', title: 'Love & connection', keywords: 'PARTNERSHIP / INTIMACY / ATTRACTION',
    overview: 'A fulfilling relationship needs both connection and room to be yourself. Your relationship lines separate the experience of meeting others from the confidence you bring into those encounters. Read Venus for attraction and shared enjoyment, and the Moon for emotional responsiveness and the feeling of being understood.',
    experience: 'Use this part of your map to explore the social settings in which affection can develop naturally. A promising experience is less about a dramatic first impression and more about enjoying repeated contact, expressing your needs and noticing whether care flows in both directions.',
    balance: 'Chemistry and comfort are different from compatibility. Keep your own friendships, routines and boundaries as you get to know someone. The map does not identify a particular partner or promise a relationship.',
    experiment: 'Plan a week around two recurring activities you already enjoy. Notice who follows through, how relaxed you feel and whether your values align beyond the excitement of a new setting.',
    question: 'Can I feel both connected and fully myself here?' },
  { goal: 'Career advancement', title: 'Career & direction', keywords: 'VISIBILITY / LEARNING / MASTERY',
    overview: 'Your career map contains several kinds of ambition. Sun MC emphasizes visibility and ownership; Jupiter MC points toward a wider professional horizon; Mercury MC highlights communication and connections; Saturn MC concentrates on discipline and durable expertise. Your recommendation weighs these meanings alongside distance and the other relevant lines nearby.',
    experience: 'A place that suits your working life should support the kind of contribution you want to make. Compare public-facing work with learning, networking and specialist practice. An opportunity that looks impressive may feel different from a role that gives you autonomy, clear expectations and time to improve.',
    balance: 'Recognition can become performance pressure, while responsibility can become overwork. Let a useful career environment support skill, compensation and a sustainable rhythm together.',
    experiment: 'Choose one concrete professional goal. Speak with three people in your field, test a workday routine and compare actual roles, access to mentors and realistic living costs.',
    question: 'What can I build here without sacrificing the life around my work?' },
  { goal: 'Family harmony', title: 'Home & belonging', keywords: 'ROOTS / COMFORT / SUPPORT',
    overview: 'Home is more than a destination: it is the set of conditions that lets you recover, connect and be private. Your IC lines bring attention to this foundation. Moon IC emphasizes emotional familiarity, Venus IC encourages ease and appreciation, and Sun IC points toward a clearer sense of identity within your private life.',
    experience: 'Look beyond the first impression of a neighborhood. Notice how ordinary evenings, chores and time alone feel. A meaningful sense of belonging may come through family, chosen community or simply the freedom to create a home that reflects your own priorities.',
    balance: 'Familiarity can be comforting without being the right fit. Separate your own needs from inherited expectations, and discuss privacy, care and responsibilities with everyone who would share the move.',
    experiment: 'Try an ordinary weekday in your preferred area. Explore groceries, transport and quiet spaces, then describe the support you would need during a difficult week.',
    question: 'Would this place support me on an ordinary day, not only a holiday?' },
  { goal: 'Financial prosperity', title: 'Resources & ambition', keywords: 'VALUE / OPPORTUNITY / CONSISTENCY',
    overview: 'This area considers your relationship with opportunity and effort, rather than predicting money. Jupiter MC symbolizes expansion and perspective, Venus MC highlights the value of relationships and creative contribution, and Saturn MC emphasizes structures that can support consistent work over time.',
    experience: 'Think about which environment makes it easier to use your abilities responsibly. One place may invite a wider professional network, another a clearer offer or a more disciplined routine. The useful question is how an opportunity becomes a practical, repeatable activity.',
    balance: 'An attractive idea is not the same as a viable budget. Line proximity cannot estimate earnings, investment returns or affordability. Confirm real costs and professional options before treating a location as financially suitable.',
    experiment: 'Write a comparison of likely income, essential spending, moving costs and a cash buffer. Identify which assumptions still need independent evidence.',
    question: 'Which opportunities can I realistically support with my skills and resources?' },
  { goal: 'Creative inspiration', title: 'Creativity & expression', keywords: 'BEAUTY / IMAGINATION / IDEAS',
    overview: 'Your creative lines describe different entry points into making something. Venus AC emphasizes taste and personal expression, Neptune AC invites imagery and intuition, and Mercury AC supports experimentation with words, ideas and observation. A useful creative place helps you turn inspiration into a practice.',
    experience: 'Pay attention to what you actually make when you feel stimulated. You may want conversation and collaboration, or a quieter space in which impressions can settle. The strongest fit is an environment where your preferred medium becomes part of your day.',
    balance: 'Novelty can feel like progress even when a project stays unfinished. Protect focused time, agree on expectations with collaborators and allow room for editing as well as inspiration.',
    experiment: 'Give yourself a small brief: a page of writing, a set of photographs or a short design study. Repeat it over several days and compare the quality of attention each place supports.',
    question: 'Does this environment help me finish work as well as imagine it?' },
  { goal: 'Spiritual growth', title: 'Meaning & inner life', keywords: 'REFLECTION / PERSPECTIVE / GROUNDING',
    overview: 'Inner life can deepen through contemplation, learning or a renewed feeling of home. Neptune IC emphasizes imagination in private life, Jupiter AC invites broader perspectives through experience, and Moon IC returns attention to emotional needs. These themes offer different ways to create room for reflection.',
    experience: 'Look for a rhythm that helps you notice your thoughts without needing every moment to feel extraordinary. Solitude, study, community and ordinary care can all contribute to a sense of meaning.',
    balance: 'Keep inspiration connected to sleep, practical routines and clear agreements. A compelling teacher or retreat is not automatically a good fit; preserve your freedom to question claims and leave.',
    experiment: 'Try ten minutes of a simple reflective practice each day. Record changes in attention and daily functioning, and keep contact with people who know you well.',
    question: 'Does this practice make my everyday life clearer and more grounded?' },
  { goal: 'Personal transformation', title: 'Growth & reinvention', keywords: 'IDENTITY / FREEDOM / RENEWAL',
    overview: 'Transformation can mean changing a role, making a difficult choice or becoming more honest about your priorities. Pluto AC explores depth and personal power, Uranus AC emphasizes freedom and experimentation, and Sun AC supports a clearer sense of identity. Their themes differ even when all three suggest a new chapter.',
    experience: 'A new setting can reveal habits that were easy to miss in familiar surroundings. Use that contrast to choose what to keep and what to change. You do not need to reinvent every part of your life at once.',
    balance: 'Intensity alone is not evidence of growth. Keep support available, make reversible experiments where possible and notice whether change creates more agency rather than more pressure.',
    experiment: 'Choose one behavior that represents the next chapter you want. Practice it for two weeks while maintaining one stabilizing routine and a trusted point of contact.',
    question: 'Which change feels chosen, sustainable and true to my priorities?' },
  { goal: 'Adventure and travel', title: 'Adventure & discovery', keywords: 'CURIOSITY / EXPLORATION / NEW PERSPECTIVES',
    overview: 'Adventure can expand your world through study, conversation or a break from routine. Jupiter AC emphasizes learning through experience, Uranus AC favors experimentation and independence, and Mercury AC invites observation and exchange. Read the leading line as a theme for exploration, not an itinerary.',
    experience: 'Consider the kind of unfamiliarity you enjoy. You might prefer a flexible solo day, a learning experience or repeated conversations with people outside your usual circle. A meaningful trip needs enough structure to let curiosity feel manageable.',
    balance: 'A map match does not assess current travel conditions, visas, health needs or personal safety. Check those separately before making plans, and keep time and budget for changes.',
    experiment: 'Create a short exploratory itinerary with one learning activity and one unplanned afternoon. Record what surprised you and what you would want to repeat.',
    question: 'What kind of discovery would make this trip meaningful to me?' },
];

export const LINE_READINGS: Record<string,string> = {
 'sun-ac':'Explore confidence through your own choices, appearance and daily initiative. This is a self-expression theme: practice taking up space without needing to become the center of every situation.',
 'sun-dc':'Partnership can mirror your strengths and your need for recognition. Notice whether you admire someone while still keeping your own voice, and whether appreciation moves in both directions.',
 'sun-mc':'Visibility and ownership are the central themes. Present your work, take responsibility for a clear contribution and notice whether recognition reflects what you actually want to do.',
 'sun-ic':'Explore a private life that feels like your own. Home can become a setting for reconnecting with identity, establishing roots and choosing which family expectations still fit.',
 'moon-ac':'Notice how quickly you respond to your surroundings. Emotional openness and sensitivity can become useful sources of self-knowledge when supported by rest, routines and clear personal boundaries.',
 'moon-dc':'Look for emotional responsiveness in close relationships. Shared care and familiarity matter here, but noticing another person\'s needs should not require abandoning your own.',
 'moon-mc':'Consider how care, emotional intelligence and responsiveness enter your public role. Notice whether your work lets you connect with people without taking responsibility for every feeling around you.',
 'moon-ic':'Home, family memory and emotional security take priority. Explore the routines and relationships that help you settle; distinguish genuine support from familiarity that keeps you in an old role.',
 'mercury-ac':'Curiosity becomes a way of expressing yourself. Try new conversations, languages or forms of writing, and notice which exchanges sharpen your thinking rather than merely fill your attention.',
 'mercury-dc':'Communication is central to collaboration and partnership. Use questions, listening and clear agreements to discover whether a lively exchange can also support reliability and mutual understanding.',
 'mercury-mc':'Explore work involving communication, analysis, teaching or exchange. Build connections around specific ideas, and create enough focused time to turn a busy network into useful output.',
 'mercury-ic':'Create a home that supports study, conversation and mental space. Notice whether variety refreshes you or keeps your private life too busy to feel restorative.',
 'venus-ac':'Personal style, enjoyment and approachability are the focus. Explore what feels beautiful and natural to you; let social ease support authenticity rather than pressure to be agreeable.',
 'venus-dc':'Partnership, affection and cooperation are the main themes. Look for shared enjoyment and reciprocal effort, while keeping honest conversations about needs, boundaries and long-term compatibility.',
 'venus-mc':'Relationships, taste and diplomacy enter your public contribution. Consider where creative work or collaborative skill can be expressed with clear standards and fair recognition.',
 'venus-ic':'Explore a home shaped by comfort, beauty and warm connection. Small everyday pleasures can matter more than appearances; agree on shared expectations instead of avoiding necessary discussions.',
 'mars-ac':'Initiative and self-assertion come forward. Choose an active project or physical routine that lets you practice courage, while leaving space to pause before reacting.',
 'mars-dc':'Partnership may highlight differences in pace, desire or assertiveness. Practice clear requests and constructive disagreement; intensity does not replace respect or shared responsibility.',
 'mars-mc':'Direct energy toward a specific professional challenge. Competition and drive can organize effort, provided your goals allow recovery and do not turn every interaction into a contest.',
 'mars-ic':'Private life may invite action: changing routines, rearranging space or addressing a long-postponed issue. Keep household decisions collaborative and give yourself a constructive outlet for frustration.',
 'jupiter-ac':'Broaden your perspective through learning and experience. Explore interests that stretch your sense of possibility, and choose commitments you can follow through on after the initial enthusiasm.',
 'jupiter-dc':'Relationships can become a setting for mentorship, shared learning and wider horizons. Appreciate encouragement while checking whether expectations and promises remain realistic.',
 'jupiter-mc':'Explore professional expansion through study, mentorship or a broader audience. Let optimism prompt action, then confirm the skills, resources and effort a new opportunity actually requires.',
 'jupiter-ic':'Consider what spaciousness means in your private life: room to host, learn or feel supported. Growth at home works best when generosity fits your practical capacity.',
 'saturn-ac':'Identity can develop through discipline and chosen commitments. Practice a manageable routine and measure progress patiently; self-respect should not depend on constant productivity.',
 'saturn-dc':'Partnership emphasizes reliability, boundaries and responsibility. Clarify commitments directly and notice whether stability is shared, rather than one person carrying all the weight.',
 'saturn-mc':'Long-term mastery is the defining theme. Build expertise through deliberate work and realistic milestones, while checking that responsibility comes with support and room for a life beyond work.',
 'saturn-ic':'Home and family may bring attention to foundations and obligations. Establish dependable structures, but leave room for warmth, assistance and rest rather than turning privacy into isolation.',
 'uranus-ac':'Experiment with identity and independence. Test an unfamiliar routine or community without needing to reject everything familiar; freedom becomes more useful when you can sustain it.',
 'uranus-dc':'Relationships invite flexibility and room for individuality. Discuss how much independence each person needs, and distinguish refreshing difference from an absence of dependable connection.',
 'uranus-mc':'Explore unconventional work, fresh methods or a less standard career direction. Pilot an idea before reorganizing your livelihood around it, and keep room for revision.',
 'uranus-ic':'Rethink what home needs to look like. Flexible living arrangements or new routines may appeal, but preserve the basic continuity and support that help you feel secure.',
 'neptune-ac':'Imagination and sensitivity color self-expression. Explore art or reflection while keeping a clear sense of your own needs; another person\'s idealized view is not your identity.',
 'neptune-dc':'Partnership can stir idealism and compassion. Let warmth coexist with specific agreements, and check what you know about someone rather than relying only on what you hope is true.',
 'neptune-mc':'Meaning and imagination can guide your public work. Creative or service-oriented interests benefit from clear responsibilities, timelines and evidence of progress.',
 'neptune-ic':'Create private space for reflection, art or quiet. A restorative atmosphere still needs practical routines and clear household agreements so that retreat does not become avoidance.',
 'pluto-ac':'Explore how you use personal power and respond to change. Choose honest self-examination and supported experiments rather than assuming that pressure or intensity must be transformative.',
 'pluto-dc':'Close relationships can reveal control, trust and vulnerability. Build mutual agency through clear boundaries, and pay attention to whether each person can disagree or step back freely.',
 'pluto-mc':'Consider your relationship with ambition, influence and institutional power. Deep commitment can support meaningful work when your methods remain consistent with your values.',
 'pluto-ic':'Private life can invite a deeper look at roots and longstanding patterns. Give change time, retain supportive relationships and choose what you want to carry forward deliberately.',
};

/** Versioned editorial interpretation, not an empirically calibrated prediction model.
 * Planet/angle relevance is primary; distance moderates it. Additional supportive
 * lines add context, while goal-specific pressure themes reduce the preference.
 */
export const RECOMMENDATION_VERSION = "goal-fit-v2-natal-relocation";
export const GOAL_RULES: Record<string, { weights:Record<string,number>; pressures:Record<string,number>; rationale:string }> = {
 "Romantic connection": {weights:{"venus-dc":100,"venus-ac":75,"moon-dc":65},pressures:{"saturn-dc":40,"pluto-dc":30,"mars-dc":25,"neptune-dc":30,"saturn-ac":20},rationale:"Venus DC has the strongest relationship relevance: partnership, reciprocity and shared enjoyment. Venus AC adds social ease; Moon DC adds emotional responsiveness."},
 "Career advancement": {weights:{"sun-mc":100,"jupiter-mc":95,"mercury-mc":75,"saturn-mc":50},pressures:{"neptune-mc":35,"pluto-mc":20,"mars-mc":10},rationale:"Sun MC and Jupiter MC receive the most emphasis for visibility and expansion. Mercury MC supports communication; Saturn MC supports mastery but is not treated as an automatic first choice for career ease."},
 "Family harmony": {weights:{"moon-ic":100,"venus-ic":90,"sun-ic":80},pressures:{"mars-ic":35,"uranus-ic":30,"saturn-ic":30,"pluto-ic":25},rationale:"Moon IC leads for belonging and emotional grounding. Venus IC adds comfort and cooperation, while Sun IC supports a home that reflects your identity."},
 "Financial prosperity": {weights:{"jupiter-mc":100,"venus-mc":85,"saturn-mc":60},pressures:{"neptune-mc":40,"uranus-mc":25,"mars-mc":15},rationale:"Jupiter MC emphasizes opportunity, Venus MC collaborative and creative value, and Saturn MC consistency. These are work-and-resource themes, not estimates of income or investment returns."},
 "Creative inspiration": {weights:{"venus-ac":100,"mercury-ac":90,"neptune-ac":85},pressures:{"saturn-ac":25,"saturn-mc":15,"pluto-ac":15},rationale:"Venus AC leads for aesthetic expression; Mercury AC supports ideas and exchange; Neptune AC supports imagination. The balance favors creative practice over intensity alone."},
 "Spiritual growth": {weights:{"jupiter-ac":100,"neptune-ic":95,"moon-ic":75},pressures:{"pluto-ic":25,"mars-ic":20,"neptune-ac":10},rationale:"Jupiter AC favors perspective and learning; Neptune IC contemplative private space; Moon IC emotional grounding. The reading balances openness with stability."},
 "Personal transformation": {weights:{"sun-ac":100,"uranus-ac":90,"pluto-ac":80},pressures:{"mars-ac":25,"pluto-dc":25,"saturn-ic":15},rationale:"Sun AC leads for a clearer identity, Uranus AC for experimentation, and Pluto AC for deep change. Greater intensity is not automatically considered a better fit."},
 "Adventure and travel": {weights:{"jupiter-ac":100,"uranus-ac":85,"mercury-ac":80},pressures:{"neptune-ac":25,"saturn-ac":25,"mars-ac":15},rationale:"Jupiter AC emphasizes learning through experience; Uranus AC independence; Mercury AC curiosity and conversation. The recommendation concerns the symbolic theme of a trip, not travel suitability."},
};
export const OVERVIEW_LINE_IDS = ["venus-dc","sun-mc","moon-ic","jupiter-mc","venus-ac","neptune-ic","sun-ac","jupiter-ac"];
export type LineContext = {lineId:string;planet:string;angle:string;distanceKm:number;contribution:number};
export type RecommendedLocation = AstrocartographyCityHighlight & {
 score:number; supporting:LineContext[]; pressures:LineContext[]; rationale:string;
 personalization?:NonNullable<ReturnType<typeof personalizeLocation>>;
 baseScore:number;
};
const proximity = (distance:number) => Math.max(0,1-distance/700);
/** Public for behavior checks; all distances must come from the calculated map. */
export function evaluateGoalFit(goal:string, distances: {line:AstrocartographyLine;distanceKm:number}[]) {
 const rule=GOAL_RULES[goal];
 if(!rule)throw new Error("Unknown report life area");
 const contribution=(entry:{line:AstrocartographyLine;distanceKm:number},weights:Record<string,number>)=>({lineId:entry.line.id,planet:entry.line.planet,angle:entry.line.angle,distanceKm:entry.distanceKm,contribution:(weights[entry.line.id]||0)*proximity(entry.distanceKm)});
 const positive=distances.map(entry=>contribution(entry,rule.weights)).filter(entry=>entry.contribution>0).sort((a,b)=>b.contribution-a.contribution||a.lineId.localeCompare(b.lineId));
 if(!positive.length)return null;
 const pressures=distances.map(entry=>contribution(entry,rule.pressures)).filter(entry=>entry.contribution>0).sort((a,b)=>b.contribution-a.contribution||a.lineId.localeCompare(b.lineId)).slice(0,2);
 const supporting=positive.slice(1,3);
 const score=positive[0].contribution + .2*supporting.reduce((sum,item)=>sum+item.contribution,0) - (pressures[0]?.contribution||0) - .5*(pressures[1]?.contribution||0);
 if(score<=0)return null;
 return {primary:positive[0],supporting,pressures,score};
}
export function buildLocationInsights(report: PersonalizedMapReport) {
 const context=report.personalization?validateChartContext(report):null;
 const byLine = new Map<string,AstrocartographyCityHighlight[]>();
 const cityDistances=cities.cities.map(city=>({city,distances:report.approximate?[]:report.lines.map(line=>({line,distanceKm:lineDistance(city.latitude,city.longitude,line)}))}));
 if(!report.approximate)for(const line of report.lines){
  byLine.set(line.id,cityDistances.map(({city,distances})=>({...city,lineId:line.id,planet:line.planet,angle:line.angle,category:line.category,distanceKm:distances.find(entry=>entry.line.id===line.id)!.distanceKm,headline:`${line.planet} ${line.angle} near ${city.city}`,note:LINE_READINGS[line.id]})).sort((a,b)=>a.distanceKm-b.distanceKm||a.city.localeCompare(b.city)));
 }
 const aspects=ASPECTS.map(aspect=>{
  const lines=GOAL_LINES[aspect.goal].map(id=>report.lines.find(line=>line.id===id)).filter((line):line is AstrocartographyLine=>Boolean(line));
  const locations:RecommendedLocation[]=report.approximate?[]:cityDistances.flatMap(({city,distances})=>{
   const fit=evaluateGoalFit(aspect.goal,distances);
   if(!fit)return [];
   const primary=distances.find(entry=>entry.line.id===fit.primary.lineId)!.line;
   const personalization=context?personalizeLocation(context,`${city.city}|${city.country}`,aspect.goal,primary.planet,GOAL_RULES[aspect.goal].weights):undefined;
   if(context&&!personalization)return [];
   const score=personalization?fit.score*personalization.natalMultiplier+personalization.relocationBonus:fit.score;
   return [{...city,lineId:primary.id,planet:primary.planet,angle:primary.angle,category:primary.category,distanceKm:fit.primary.distanceKm,headline:`${primary.planet} ${primary.angle} near ${city.city}`,note:LINE_READINGS[primary.id],score,baseScore:fit.score,personalization:personalization||undefined,supporting:fit.supporting,pressures:fit.pressures,rationale:GOAL_RULES[aspect.goal].rationale}];
  });
  locations.sort((a,b)=>b.score-a.score||a.distanceKm-b.distanceKm||a.city.localeCompare(b.city)||a.country.localeCompare(b.country));
  return {...aspect,lines,locations:locations.slice(0,5),rationale:GOAL_RULES[aspect.goal].rationale};
 });
 return {byLine,aspects};
}
