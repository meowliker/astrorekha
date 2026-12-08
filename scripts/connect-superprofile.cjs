/** Operator-only initial OAuth provisioning. Never prints tokens or touches payment data.
 * Writes an encrypted credential row to a new 0600 file; deployment installs it separately.
 * Env: SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY, SUPERPROFILE_CONNECTION_OUTPUT;
 * optional SUPERPROFILE_CREATOR_ID (expected creator). Run only with owner present.
 */
const {createServer}=require('node:http'),{randomBytes,createHash,createCipheriv,timingSafeEqual}=require('node:crypto');
const fs=require('node:fs/promises'),path=require('node:path');
const issuer='https://mcp.superprofile.bio',resource=issuer+'/mcp',redirect='http://127.0.0.1:3197/callback';
const scopes='products:read product_analytics:read';
async function json(url,body,form=false){const r=await fetch(url,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),headers:body?{'Content-Type':form?'application/x-www-form-urlencoded':'application/json'}:{},body:body?(form?new URLSearchParams(body):JSON.stringify(body)):undefined});if(!r.ok)throw Error('Provider setup request failed');return r.json();}
async function main(){
 const secret=process.env.SUPERPROFILE_CREDENTIAL_ENCRYPTION_KEY||'',output=process.env.SUPERPROFILE_CONNECTION_OUTPUT;
 if(!/^[a-f0-9]{64}$/.test(secret)||!output||!path.isAbsolute(output))throw Error('Set an independent 32-byte hex encryption key and absolute output path');
 try{await fs.access(output);throw Error('Output already exists; choose a new private path');}catch(e){if(e.code!=='ENOENT')throw e;}
 const metadata=await json(issuer+'/.well-known/oauth-authorization-server');
 if(metadata.issuer!==issuer||metadata.authorization_endpoint!==issuer+'/authorize'||metadata.token_endpoint!==issuer+'/token'||metadata.registration_endpoint!==issuer+'/register'||!metadata.code_challenge_methods_supported?.includes('S256'))throw Error('Authorization metadata changed; review before connecting');
 const client=await json(metadata.registration_endpoint,{client_name:'AstroRekha payment verification (read only)',redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',scope:scopes});
 if(typeof client.client_id!=='string')throw Error('Registration did not return a client');
 const verifier=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
 let finish,reject;const result=new Promise((yes,no)=>{finish=yes;reject=no});let used=false;
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url||'/',redirect),given=Buffer.from(url.searchParams.get('state')||''),expected=Buffer.from(state);
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  if(req.method!=='GET'||url.pathname!=='/callback'||given.length!==expected.length||!timingSafeEqual(given,expected)||used){res.writeHead(400);res.end('Invalid or expired authorization.');return;}
  used=true;
  try{
   const code=url.searchParams.get('code');if(!code||url.searchParams.has('error'))throw Error('Authorization was not completed');
   const tokens=await json(metadata.token_endpoint,{grant_type:'authorization_code',client_id:client.client_id,code,code_verifier:verifier,redirect_uri:redirect,resource},true);
   if(typeof tokens.access_token!=='string'||typeof tokens.refresh_token!=='string'||!Number.isFinite(tokens.expires_in)||tokens.expires_in<=0)throw Error('Incomplete token response');
   if(tokens.scope && scopes.split(' ').some(s=>!tokens.scope.split(' ').includes(s)))throw Error('Required read permissions were not granted');
   const r=await fetch(resource,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+tokens.access_token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_product_context',arguments:{}}})});
   if(!r.ok)throw Error('Unable to verify connected creator');const raw=await r.text();if(raw.length>1000000)throw Error('Unexpected response');
   const rpc=JSON.parse(raw.startsWith('event:')||raw.startsWith('data:')?raw.split('\n').find(l=>l.startsWith('data:')).slice(5):raw);
   if(rpc.error||rpc.result?.isError)throw Error('Creator verification failed');
   const context=rpc.result?.structuredContent||JSON.parse(rpc.result?.content?.find(c=>c.type==='text')?.text||'null');
   const creator=context?.creatorId;if(!/^[a-f0-9]{24}$/.test(creator)||process.env.SUPERPROFILE_CREATOR_ID&&creator!==process.env.SUPERPROFILE_CREATOR_ID)throw Error('Connected creator does not match expected account');
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(secret,'hex'),iv);cipher.setAAD(Buffer.from('astrorekha:superprofile:read-only:v1'));
   const payload={access_token:tokens.access_token,refresh_token:tokens.refresh_token,expires_at:Date.now()+tokens.expires_in*1000};
   const encrypted=Buffer.concat([cipher.update(JSON.stringify(payload)),cipher.final()]);
   const row={creator_id:creator,client_id:client.client_id,encrypted_tokens:[iv,cipher.getAuthTag(),encrypted].map(b=>b.toString('base64url')).join('.'),needs_reconnect:false,revision:0};
   await fs.writeFile(output,JSON.stringify(row)+'\n',{flag:'wx',mode:0o600});
   res.end('AstroRekha read-only connection prepared. You can close this tab. Checkout is still disabled.');finish();
  }catch{res.writeHead(400);res.end('Connection was not saved. Return to the operator for review.');reject(Error('Authorization or creator verification failed; no credential row saved'));}
 });
 await new Promise((yes,no)=>{server.once('error',no);server.listen(3197,'127.0.0.1',yes)});
 const timer=setTimeout(()=>reject(Error('Authorization timed out')),10*60*1000);
 const authorization=new URL(metadata.authorization_endpoint);authorization.search=new URLSearchParams({response_type:'code',client_id:client.client_id,redirect_uri:redirect,scope:scopes,state,code_challenge:challenge,code_challenge_method:'S256',resource}).toString();
 console.log('Open this URL in the AstroRekha account and review the read-only consent:\n'+authorization);
 try{await result;console.log('Encrypted connection prepared. No database, gateway or payment settings were changed.');}finally{clearTimeout(timer);server.closeAllConnections();server.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
