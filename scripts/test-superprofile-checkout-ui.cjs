const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'CommonJS',moduleResolution:'node',jsx:'react-jsx'}});
const resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(__dirname,'../src',n.slice(2)):n,p,...r)};
const nav=require.resolve('next/navigation');const id='ARSP'+'a'.repeat(32);require.cache[nav]={id:nav,filename:nav,loaded:true,exports:{useSearchParams:()=>new URLSearchParams({txnid:id})}};
const React=require('react'),{create,act}=require('react-test-renderer'),Page=require('../src/app/payment/superprofile/page').default;
global.IS_REACT_ACT_ENVIRONMENT=true;
test('owned checkout presents optional unchecked analytics, saves choice, opens exact hosted page and keeps original status link',async()=>{let calls=[],tabs=[],component,redirect;global.fetch=async(url,init)=>{calls.push({url,init});return Response.json(init?.method==='POST'?{ready:true}:{ready:true,title:'Palm + Birth Chart',amount:990.02,automaticReference:true,checkoutUrl:'https://superprofile.bio/vp/'+'b'.repeat(24)+'?utm_content=fixture',consentFinalized:false})};global.window={location:{replace(path){redirect=path}},open:()=>{const tab={location:{href:''},opener:'original',close(){}};tabs.push(tab);return tab}};
 await act(async()=>{component=create(React.createElement(Page))});
 const checkbox=component.root.findByType('input');assert.equal(checkbox.props.checked,false);
 const links=component.root.findAllByType('a');assert.ok(links.some(a=>a.props.href==='/payment/processing?txnid='+id));
 await act(async()=>{await component.root.findAllByType('button').find(b=>b.props.children==='Open SuperProfile checkout').props.onClick()});
 assert.equal(calls.filter(c=>c.init?.method==='POST').length,1);assert.equal(JSON.parse(calls.find(c=>c.init?.method==='POST').init.body).analytics,false);
 assert.equal(redirect,'/payment/processing?txnid='+id);
 assert.equal(tabs[0].opener,null);assert.match(tabs[0].location.href,/^https:\/\/superprofile.bio\/vp\//);
 await act(async()=>component.unmount());
});
test('failed consent save closes blank tab and never opens a payable provider page',async()=>{let tab,component;global.fetch=async(_,init)=>Response.json(init?.method==='POST'?{error:'Please retry'}:{ready:true,title:'Fixture',amount:1,automaticReference:true,checkoutUrl:'https://superprofile.bio/vp/fixture',consentFinalized:false},{status:init?.method==='POST'?503:200});global.window={open:()=>tab={location:{href:''},close(){this.closed=true}},location:{replace(){}}};await act(async()=>{component=create(React.createElement(Page))});await act(async()=>{await component.root.findAllByType('button').find(b=>b.props.children==='Open SuperProfile checkout').props.onClick()});assert.equal(tab.closed,true);assert.equal(tab.location.href,'');assert.equal(component.root.findByProps({role:'alert'}).props.children,'Please retry');await act(async()=>component.unmount());});

test('stalled checkout load stops waiting and retry preserves the existing order',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let calls=[],component,stall=true;
 global.fetch=(url,init)=>{calls.push({url,init});if(stall)return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));return Promise.resolve(Response.json({ready:true,title:'Fixture',amount:499,automaticReference:true,checkoutUrl:'https://superprofile.bio/vp/fixture',consentFinalized:true}));};
 global.window={location:{replace(){throw Error('Unexpected navigation')}}};
 await act(async()=>{component=create(React.createElement(Page))});
 await act(async()=>{t.mock.timers.tick(30000)});
 assert.match(component.root.findByProps({role:'alert'}).props.children,/taking longer/);
 assert.ok(component.root.findAllByType('a').some(a=>a.props.href==='/payment/processing?txnid='+id));
 stall=false;
 await act(async()=>{await component.root.findAllByType('button').find(b=>b.props.children==='Retry checkout setup').props.onClick()});
 assert.ok(calls.every(c=>c.url==='/api/superprofile/checkout?txnid='+id));
 assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
 assert.equal(component.root.findAllByProps({role:'alert'}).length,0);
 await act(async()=>component.unmount());
});

test('stalled consent closes its blank tab without opening checkout or creating another order',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});let tab,component,calls=[];
 global.fetch=(url,init)=>{calls.push({url,init});if(init.method==='POST')return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));return Promise.resolve(Response.json({ready:true,title:'Fixture',amount:499,automaticReference:true,checkoutUrl:'https://superprofile.bio/vp/fixture',consentFinalized:false}));};
 global.window={open:()=>tab={location:{href:''},close(){this.closed=true}},location:{replace(){}}};
 await act(async()=>{component=create(React.createElement(Page))});
 await act(async()=>{component.root.findAllByType('button').find(b=>b.props.children==='Open SuperProfile checkout').props.onClick()});
 await act(async()=>{t.mock.timers.tick(30000)});
 assert.equal(tab.closed,true);assert.equal(tab.location.href,'');
 assert.match(component.root.findByProps({role:'alert'}).props.children,/taking longer/);
 assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
 assert.ok(calls.every(c=>c.url.startsWith('/api/superprofile/checkout?txnid='+id)));
 await act(async()=>component.unmount());
});

test('a verified success URL permits single-tab checkout after consent',async()=>{
 let component,opened=0,destination,saved=false;
 const checkoutUrl='https://superprofile.bio/vp/'+'a'.repeat(24)+'?checkout=true';
 global.window={location:{assign(path){destination=path;assert.ok(saved)}},open(){opened++;return null}};
 global.fetch=async(url,init)=>{
  if(init?.method==='POST'){saved=true;assert.equal(JSON.parse(init.body).analytics,false);return Response.json({ready:true})}
  return Response.json({ready:true,automaticReference:true,directReturn:true,checkoutUrl,consentFinalized:false})
 };
 await act(async()=>{component=create(React.createElement(Page))});
 await act(async()=>{await component.root.findAllByType('button').find(b=>b.props.children==='Open SuperProfile checkout').props.onClick()});
 assert.equal(opened,0);assert.equal(destination,checkoutUrl);
 await act(async()=>component.unmount());
});
