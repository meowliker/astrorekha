import { canAccess, type AdminAccess, type Workspace } from './admin-workspaces';

export type CardSize = 'compact' | 'standard' | 'large' | 'wide';
export type DashboardCard = { id: string; title: string; description: string; href: string; icon: string; tone: string; scope: Workspace | 'administrator' | 'any-funnel'; size?: CardSize };
export type DashboardGroup = { id: string; title: string; cards: DashboardCard[] };
const card = (id: string, title: string, description: string, href: string, icon: string, tone: string, scope: DashboardCard['scope'], size?: CardSize): DashboardCard => ({id,title,description,href,icon,tone,scope,size});
const main = [
  card('revenue','Revenue Dashboard','Sales, refunds, products and profitability','/admin/revenue','revenue','green','astrorekha'),
  card('orders','Orders','Search payments, customers, purchased items and order status','/admin/orders','orders','cyan','astrorekha'),
  card('tracking','Tracking','Campaigns, UTM sales, hourly orders and live purchases','/admin/tracking','tracking','rose','astrorekha'),
  card('pricing','Pricing Management','Bundle prices, upsells and coin packages','/admin/pricing','pricing','blue','astrorekha'),
  card('ab-tests','A/B Tests','Pricing experiments and conversion metrics','/admin/ab-tests','tests','violet','astrorekha'),
];
const soulmate = (us: boolean): DashboardCard[] => {
  const prefix = us ? 'us-soulmate' : 'soulmate', label = us ? 'US Soulmate' : 'Soulmate';
  return [
    card(`${prefix}-profit`,`${label} Revenue`,'Sales, costs, net profit and return on ad spend',`/admin/${prefix}/profit`,'revenue','green',prefix),
    card(`${prefix}-orders`,`${label} Orders`,'Purchases, customer answers, generation and delivery status',`/admin/${prefix}/orders`,'orders','rose',prefix),
    card(`${prefix}-tracking`,`${label} Tracking`,'Campaigns, UTMs, hourly performance and saved views',`/admin/${prefix}/tracking`,'tracking','cyan',prefix),
    card(`${prefix}-analytics`,`${label} Analytics`,'Landings, checkout rate, conversion and campaign traffic',`/admin/${prefix}/analytics`,'analytics','violet',prefix),
  ];
};
export const DASHBOARD_GROUPS: DashboardGroup[] = [
  {id:'overview',title:'Overview',cards:[
    card('account-balances','Account Balances','Active ad accounts, balance snapshots and automatic balance history','/admin/account-balances','wallet','green','administrator','wide'),
    card('consolidated-profit','Consolidated Profit Sheet','India and US totals across funnels and sources','/admin/consolidated-profit','revenue','cyan','administrator','wide'),
  ]},
  {id:'astrorekha',title:'AstroRekha workspace',cards:main},
  {id:'soulmate',title:'Soulmate workspace',cards:soulmate(false)},
  {id:'us-soulmate',title:'US Soulmate workspace',cards:soulmate(true)},
  {id:'us-astro-map',title:'US Astro Map workspace',cards:[
    card('us-astro-map-profit','Astro Map Revenue','USD sales, refunds, fees and isolated profit sheet','/admin/us-astro-map/profit','revenue','green','us-astro-map'),
    card('us-astro-map-orders','Astro Map Orders','Quiz answers, report uploads, review, invoices and email delivery','/admin/us-astro-map/orders','orders','rose','us-astro-map'),
    card('us-astro-map-tracking','Astro Map Tracking','Campaign and UTM sales for the Astro Map funnel','/admin/us-astro-map/tracking','tracking','cyan','us-astro-map'),
    card('us-astro-map-analytics','Astro Map Analytics','Visits, quiz progress, email capture and purchase conversion','/admin/us-astro-map/analytics','analytics','violet','us-astro-map'),
  ]},
  {id:'us-main',title:'US AstroRekha workspace',cards:main.map(c=>({...c,id:`us-main-${c.id}`,href:`/admin/us-main/${c.id}`,scope:'us-main'}))},
  {id:'operations',title:'Operations',cards:[
    card('analytics-access','Analytics Access','Viewer accounts and analytics access','/admin/analytics-access','analytics','violet','operations'),
    card('system-status','System Status','Service health, monitoring history and alert destinations','/admin/monitoring','activity','cyan','operations'),
    card('whatsapp','WhatsApp Sends','Invoice messages and failed deliveries','/admin/whatsapp','messages','green','astrorekha'),
    card('support','Customer Support','Investigate accounts, recover paid reports and review support replies','/support','shield','green','operations'),
    card('workspace-access','Workspace access','Manage which workspaces each admin can view and edit','/admin/access','shield','violet','administrator'),
  ]},
  {id:'google',title:'Google Ads workspace',cards:[card('google-workspace','Google Ads workspace','Google campaigns, orders, analytics and profit sheets for each funnel','/admin/google','analytics','cyan','any-funnel','wide')]},
];
export const DASHBOARD_CARDS = new Map(DASHBOARD_GROUPS.flatMap(g=>g.cards.map(c=>[c.id,c] as const)));
export type GridColumns = 1 | 2 | 4;
export type GridSlot = {row:number;column:number};
export type LayoutCard = {id:string;title:string;description:string;size:CardSize;slots?:Partial<Record<GridColumns,GridSlot>>};
export type LayoutGroup = {id:string;title:string;cards:LayoutCard[]};
export type DashboardLayout = {version:1;groups:LayoutGroup[]};
const defaultCard = (c:DashboardCard):LayoutCard => ({id:c.id,title:c.title,description:c.description,size:c.size||'standard'});
export const defaultDashboardLayout = ():DashboardLayout => ({version:1,groups:DASHBOARD_GROUPS.map(g=>({id:g.id,title:g.title,cards:g.cards.map(defaultCard)}))});
const record = (x:unknown):Record<string,unknown> => x && typeof x==='object' && !Array.isArray(x) ? x as Record<string,unknown> : {};
const label = (x:unknown,fallback:string,max:number) => typeof x==='string' && x.trim() ? x.trim().slice(0,max) : fallback;
/** Only display preferences are accepted. Destinations and access rules always come from the catalogue. */
export function normalizeDashboardLayout(input:unknown):DashboardLayout {
  const data=record(input); if(data.version!==1||!Array.isArray(data.groups))return defaultDashboardLayout();
  const seenGroups=new Set<string>(),seenCards=new Set<string>();const groups:LayoutGroup[]=[];
  for(const value of data.groups.slice(0,50)){
    const g=record(value),definition=DASHBOARD_GROUPS.find(x=>x.id===g.id);
    if(!definition||seenGroups.has(definition.id))continue;seenGroups.add(definition.id);
    const cards:LayoutCard[]=[];
    for(const value of (Array.isArray(g.cards)?g.cards:[]).slice(0,100)){
      const c=record(value),def=DASHBOARD_CARDS.get(String(c.id));if(!def||seenCards.has(def.id))continue;seenCards.add(def.id);
      const size=['compact','standard','large','wide'].includes(String(c.size))?c.size as CardSize:def.size||'standard';
      const slots=normalizeDashboardSlots(c.slots,size);
      cards.push({id:def.id,title:label(c.title,def.title,80),description:label(c.description,def.description,240),size,...(Object.keys(slots).length?{slots}:{})});
    }
    groups.push({id:definition.id,title:label(g.title,definition.title,80),cards});
  }
  for(const def of DASHBOARD_GROUPS){let group=groups.find(g=>g.id===def.id);if(!group){group={id:def.id,title:def.title,cards:[]};groups.push(group);}for(const c of def.cards)if(!seenCards.has(c.id)){group.cards.push(defaultCard(c));seenCards.add(c.id);}}
  return {version:1,groups};
}
export function visibleDashboardLayout(layout:DashboardLayout,access:AdminAccess):DashboardLayout {
  return {...layout,groups:layout.groups.map(g=>({...g,cards:g.cards.filter(c=>{const def=DASHBOARD_CARDS.get(c.id);return def && (def.scope==='any-funnel'?(['astrorekha','soulmate','us-main','us-soulmate'] as Workspace[]).some(w=>canAccess(access,w)):canAccess(access,def.scope));})})).filter(g=>g.cards.length)};
}
export function moveDashboardCard(layout:DashboardLayout,id:string,targetGroup:string,beforeId?:string):DashboardLayout {
  const moving=layout.groups.flatMap(g=>g.cards).find(c=>c.id===id);if(!moving||id===beforeId||!layout.groups.some(g=>g.id===targetGroup))return layout;
  return {...layout,groups:layout.groups.map(g=>{const cards=g.cards.filter(c=>c.id!==id);if(g.id===targetGroup){const at=beforeId?cards.findIndex(c=>c.id===beforeId):-1;cards.splice(at<0?cards.length:at,0,moving);}return {...g,cards:g.id===targetGroup||g.cards.some(c=>c.id===id)?cards.map(c=>({...c,slots:undefined})):cards};})};
}
export function moveDashboardGroup(layout:DashboardLayout,id:string,beforeId?:string):DashboardLayout {
  if(id===beforeId)return layout;const group=layout.groups.find(g=>g.id===id);if(!group)return layout;
  const groups=layout.groups.filter(g=>g.id!==id),at=groups.findIndex(g=>g.id===beforeId);groups.splice(at<0?groups.length:at,0,group);return {...layout,groups};
}

export const CARD_SIZES: CardSize[] = ['compact','standard','large','wide'];
/** Snap a dragged width to one of four grid spans, including the gaps. */
export function dashboardSizeForWidth(width:number, gridWidth:number, gap=16):CardSize {
  const span=Math.max(1,Math.min(4,Math.round((width+gap)/((gridWidth+gap)/4))));
  return CARD_SIZES[span-1];
}

export function dashboardCardSpan(size:CardSize,columns:GridColumns):number {
  return columns===1?1:columns===2?(size==='compact'||size==='standard'?1:2):CARD_SIZES.indexOf(size)+1;
}
function normalizeDashboardSlots(value:unknown,size:CardSize):Partial<Record<GridColumns,GridSlot>> {
  const source=record(value),slots:Partial<Record<GridColumns,GridSlot>>={};
  for(const columns of [1,2,4] as const){const slot=record(source[columns]);if(Number.isInteger(slot.row)&&Number(slot.row)>=1&&Number(slot.row)<=32&&Number.isInteger(slot.column)&&Number(slot.column)>=1&&Number(slot.column)+dashboardCardSpan(size,columns)-1<=columns)slots[columns]={row:Number(slot.row),column:Number(slot.column)};}
  return slots;
}
/** Reserve saved positions first; fill remaining cells without overlapping any card. */
export function dashboardGrid(cards:LayoutCard[],columns:GridColumns):Map<string,GridSlot> {
  const result=new Map<string,GridSlot>(),occupied=new Set<string>();
  const fits=(slot:GridSlot,span:number)=>slot.column>=1&&slot.column+span-1<=columns&&Array.from({length:span},(_,i)=>`${slot.row}:${slot.column+i}`).every(cell=>!occupied.has(cell));
  const place=(card:LayoutCard,slot:GridSlot)=>{result.set(card.id,slot);for(let i=0;i<dashboardCardSpan(card.size,columns);i++)occupied.add(`${slot.row}:${slot.column+i}`);};
  for(const card of cards){const slot=normalizeDashboardSlots(card.slots,card.size)[columns];if(slot&&fits(slot,dashboardCardSpan(card.size,columns)))place(card,slot);}
  for(const card of cards){if(result.has(card.id))continue;let row=1,column=1;while(!fits({row,column},dashboardCardSpan(card.size,columns))){column++;if(column>columns){column=1;row++;}}place(card,{row,column});}
  return result;
}
export function canPlaceDashboardCard(cards:LayoutCard[],id:string,columns:GridColumns,slot:GridSlot):boolean {
  const card=cards.find(c=>c.id===id);if(!card||!Number.isInteger(slot.row)||slot.row<1||slot.row>32||!Number.isInteger(slot.column)||slot.column<1||slot.column+dashboardCardSpan(card.size,columns)-1>columns)return false;
  const plan=dashboardGrid(cards,columns),end=slot.column+dashboardCardSpan(card.size,columns);
  return cards.every(c=>{if(c.id===id)return true;const at=plan.get(c.id)!;return at.row!==slot.row||at.column>=end||at.column+dashboardCardSpan(c.size,columns)<=slot.column;});
}
export function placeDashboardCard(layout:DashboardLayout,id:string,groupId:string,columns:GridColumns,slot:GridSlot,visibleIds?:string[]):DashboardLayout {
  const group=layout.groups.find(g=>g.id===groupId),cards=group?.cards.filter(c=>!visibleIds||visibleIds.includes(c.id));
  if(!group||!cards||!canPlaceDashboardCard(cards,id,columns,slot))return layout;
  const plan=dashboardGrid(cards,columns);plan.set(id,slot);
  return {...layout,groups:layout.groups.map(g=>g.id!==groupId?g:{...g,cards:g.cards.map(c=>plan.has(c.id)?{...c,slots:{...c.slots,[columns]:plan.get(c.id)!}}:c)})};
}
