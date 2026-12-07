import {randomBytes} from 'node:crypto';
import {contact,slots,MODES,overlaps} from './policy.mjs';
import {googleCalendar,GoogleError} from './google.mjs';
import {store} from './store.mjs';

const envKeys=['UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','BOOKING_NAMESPACE'];
const googleKeys=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REFRESH_TOKEN','GOOGLE_TEST_CALENDAR_ID','GOOGLE_TEST_EMAIL','TEST_PRESENCIAL_LOCATION','BOOKING_PREVIEW_HOST'];
export function configuration(e){
  if(e.VERCEL_ENV!=='preview')return {mode:'closed'};
  const shared=envKeys.every(k=>e[k])&&/^[A-Za-z0-9_-]{8,64}$/.test(e.BOOKING_NAMESPACE);
  if(e.BOOKING_MODE==='google-sandbox'){
    if(!shared||!googleKeys.every(k=>e[k])||!e.GOOGLE_TEST_CALENDAR_ID.endsWith('@group.calendar.google.com'))return {mode:'closed'};
    return {mode:'google-sandbox'};
  }
  return {mode:shared?'demo':'local-demo'};
}
export function makeHandler({settings=process.env,now=Date.now,request=fetch}={}){
  let locks,calendar;
  return async function handle(action,req,res){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    res.setHeader('Referrer-Policy','no-referrer');
    const out=(status,body)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(body));};
    const error=(status,erro)=>out(status,{erro});
    try {
      const {mode}=configuration(settings);
      const real=mode==='google-sandbox';
      if(action==='config'&&req.method==='GET')return out(200,{mode});
      if(mode==='closed'||mode==='local-demo')return error(404,'Nenhuma agenda de teste conectada.');
      if(real&&req.headers.host!==settings.BOOKING_PREVIEW_HOST)return error(404,'Agenda de teste não disponível neste endereço.');
      locks??=store({url:settings.UPSTASH_REDIS_REST_URL,token:settings.UPSTASH_REDIS_REST_TOKEN,key:'agendar:'+settings.BOOKING_NAMESPACE+':'+mode},request);
      if(real)calendar??=googleCalendar({id:settings.GOOGLE_TEST_CALENDAR_ID,clientId:settings.GOOGLE_CLIENT_ID,clientSecret:settings.GOOGLE_CLIENT_SECRET,refreshToken:settings.GOOGLE_REFRESH_TOKEN,location:settings.TEST_PRESENCIAL_LOCATION},request);
      const moment=now();
      if(action==='horarios'&&req.method==='GET'){
        const which=new URL(req.url,'http://localhost').searchParams.get('modalidade');
        if(!MODES.includes(which))return error(400,'Modalidade inválida.');
        const list=slots(which,moment);
        if(!list.length)return out(200,{horarios:[]});
        const bounds=[list[0].start,list.at(-1).end];
        const busy=(await Promise.all([locks.busy(...bounds,moment),real?calendar.busy(...bounds):[]])).flat();
        return out(200,{horarios:list.filter(s=>!busy.some(b=>overlaps(s,b)))});
      }
      if(req.method!=='POST'||!['reservar','cancelar-teste'].includes(action))return error(405,'Método não permitido.');
      if(req.headers.origin!=='https://'+req.headers.host||req.headers['sec-fetch-site']==='cross-site')return error(403,'Abra a página de agendamento para continuar.');
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return error(415,'Formato inválido.');
      let data=req.body;
      if(data===undefined){const chunks=[];let len=0;for await(const c of req){len+=c.length;if(len>4096)return error(413,'Solicitação muito longa.');chunks.push(c)}data=Buffer.concat(chunks).toString('utf8');}
      if(typeof data==='string'){if(data.length>4096)return error(413,'Solicitação muito longa.');try{data=JSON.parse(data)}catch{return error(400,'Solicitação inválida.');}}
      if(!data||typeof data!=='object'||JSON.stringify(data).length>4096)return error(400,'Solicitação inválida.');
      if(action==='cancelar-teste'){
        if(real||typeof data.ref!=='string'||!/^[a-f0-9]{32}$/.test(data.ref)||!await locks.cancel(data.ref,moment))return error(404,'Reserva de teste não encontrada.');
        return out(200,{ok:true});
      }
      const info=contact(data);
      if(!info||!MODES.includes(data.mode)||!Number.isSafeInteger(data.start))return error(400,'Confira o nome, o e-mail e o horário.');
      if(real&&info.email!==settings.GOOGLE_TEST_EMAIL.toLowerCase())return error(403,'Use apenas o e-mail autorizado para o ensaio.');
      if(!real&&!info.email.endsWith('.test'))return error(400,'Use apenas um e-mail fictício de teste.');
      const chosen=slots(data.mode,moment).find(s=>s.start===data.start);
      const conflict=()=>error(409,'Este horário não está mais disponível.');
      if(!chosen)return conflict();
      const id=randomBytes(16).toString('hex');
      if(!await locks.reserve({...chosen,id,now:moment,demo:!real}))return conflict();
      if(real){
        let busy;
        try{busy=await calendar.busy(chosen.start,chosen.end);}catch(e){await locks.release(id,moment);throw e}
        if(busy.some(b=>overlaps(chosen,b))){await locks.release(id,moment);return conflict();}
        try{
          await calendar.insert({...chosen,mode:data.mode,email:info.email,eventId:id});
        }catch(e){
          if(e instanceof GoogleError&&[400,401,403,404,429].includes(e.status))await locks.release(id,moment);
          return error(503,'Não foi possível confirmar. Verifique seu e-mail antes de tentar novamente.');
        }
        // A calendar write that already succeeded is not retried on a bookkeeping failure.
        await locks.confirm(id,moment).catch(()=>{});
      }
      return out(201,{ok:true,mode:data.mode,...chosen,...(!real?{ref:id}:{})});
    }catch{return error(503,'A agenda está indisponível agora. Tente novamente mais tarde.');}
  };
}
export const handle=makeHandler();

