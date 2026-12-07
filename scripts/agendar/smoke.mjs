import assert from 'node:assert/strict';
import {makeHandler,configuration} from '../../lib/agendar/service.mjs';
import {slots,overlaps} from '../../lib/agendar/policy.mjs';
const now=()=>Date.parse('2026-12-07T10:00:00Z');
const s=slots('online',now()).find(s=>slots('presencial',now()).some(x=>x.start===s.start));
const state=new Map(), calls=[];
let googleWrites=[],busy=[];
const id='test@group.calendar.google.com';
async function request(url,opt){
  if(url.includes('upstash.io')){
    const [cmd,lua,n,key,op,id,a,b,t,end]=JSON.parse(opt.body);
    assert.equal(cmd,'EVAL');assert.match(lua,/HGETALL/);assert.match(lua,/HSET/);assert.equal(n,'1');assert.doesNotMatch(opt.body,/nome fake|fake@example/);
    calls.push(op); const ns=state.get(key)||new Map();state.set(key,ns);
    const matching=[...ns.values()].filter(v=>v.until>+t&&overlaps(v,{start:+a,end:+b}));
    if(op==='list')return Response.json({result:JSON.stringify(matching.map(v=>[v.start,v.end]))});
    if(op==='cancel'||op==='release'){return Response.json({result:ns.delete(id)?1:0});}
    if(op==='confirm')return Response.json({result:ns.has(id)?1:0});
    if(matching.length)return Response.json({result:0});
    ns.set(id,{start:+a,end:+b,until:+end});return Response.json({result:1});
  }
  if(url.startsWith('https://oauth2.')) return Response.json({access_token:'fake',expires_in:3600});
  if(url.endsWith('/freeBusy'))return Response.json({calendars:{[id]:{busy}}});
  googleWrites.push([url,JSON.parse(opt.body)]);return Response.json({id:'fakeid'});
}
const base={VERCEL_ENV:'preview',UPSTASH_REDIS_REST_URL:'https://fixture.upstash.io',UPSTASH_REDIS_REST_TOKEN:'demo',BOOKING_NAMESPACE:'test-world'};
assert.deepEqual(configuration({VERCEL_ENV:'production',...Object.fromEntries(Object.entries(base).filter(([k])=>k!=='VERCEL_ENV'))}),{mode:'closed'});
assert.deepEqual(configuration({VERCEL_ENV:'preview'}),{mode:'local-demo'});
const demoA=makeHandler({settings:base,now,request}), demoB=makeHandler({settings:base,now,request});
const realSettings={...base,BOOKING_MODE:'google-sandbox',GOOGLE_CLIENT_ID:'fake',GOOGLE_CLIENT_SECRET:'fake',GOOGLE_REFRESH_TOKEN:'fake',GOOGLE_TEST_CALENDAR_ID:id,GOOGLE_TEST_EMAIL:'fake@example.test',TEST_PRESENCIAL_LOCATION:'Endereço fictício',BOOKING_PREVIEW_HOST:'test.vercel.app'};
async function call(handler,action,body,query='',origin='https://test.vercel.app'){
  let data;const res={setHeader(){},end(raw){data=JSON.parse(raw)}};
  await handler(action,{method:body?'POST':'GET',url:'/api/agendar/'+action+query,headers:{host:'test.vercel.app',origin,'content-type':'application/json'},body},res);
  return {status:res.statusCode,data};
}
const book=(handler,mode,other={})=>call(handler,'reservar',{name:'nome fake',email:'fake@example.test',start:s.start,mode,...other});
const one=await Promise.all([book(demoA,'online'),book(demoB,'presencial')]);
assert.deepEqual(one.map(x=>x.status).sort(),[201,409]);
for(const mode of ['online','presencial'])assert(!(await call(demoB,'horarios',null,'?modalidade='+mode)).data.horarios.some(x=>x.start===s.start));
assert.equal((await call(demoB,'cancelar-teste',{ref:one.find(x=>x.status===201).data.ref})).status,200);
for(const mode of ['online','presencial'])assert((await call(demoA,'horarios',null,'?modalidade='+mode)).data.horarios.some(x=>x.start===s.start));
assert.equal((await book(demoB,'online',{email:'real@example.com'})).status,400);
assert.equal((await call(demoB,'reservar',{},'','https://other.test')).status,403);
const real=makeHandler({settings:realSettings,now,request});
assert.equal((await book(real,'online',{email:'other@example.test'})).status,403);
busy=[{start:new Date(s.start).toISOString(),end:new Date(s.end).toISOString()}];
assert.equal((await book(real,'online')).status,409);assert.equal(googleWrites.length,0);
busy=[];assert.equal((await book(real,'online')).status,201);
assert.equal(googleWrites.length,1);
assert.match(googleWrites[0][0],/conferenceDataVersion=1&sendUpdates=all/);
const evt=googleWrites[0][1];assert.equal(evt.summary,'Atendimento');assert.equal(evt.visibility,'private');assert.equal(evt.attendees[0].email,'fake@example.test');assert.equal(evt.conferenceData.createRequest.conferenceSolutionKey.type,'hangoutsMeet');assert.doesNotMatch(JSON.stringify(evt),/nome fake/);
console.log('OK: endpoints, concorrência entre dois handlers (Redis simulado), bloqueio cruzado, cancelamento, horários livres, produção fechada, privacidade, Google e Meet simulados.');


