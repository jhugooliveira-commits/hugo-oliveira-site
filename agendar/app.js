'use strict';
const $=id=>document.getElementById(id);
const fmtDay=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Belem',weekday:'short',day:'2-digit',month:'long'});
const fmtHour=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Belem',hour:'2-digit',minute:'2-digit'});
const fmtKey=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'});
const label={online:'On-line',presencial:'Presencial em Castanhal'};
let mode=null, start=null, groups=new Map(), ref=null, demo=true, version=0, sending=false;
let offline=document.documentElement.dataset.offline==='yes';
const example='paciente@example.test';
const fakeName='Pessoa Teste';
function say(message=''){ $('message').textContent=message; }
function show(k){for(let i=0;i<4;i++)$('step'+i).hidden=i!==k;document.querySelectorAll('.steps li').forEach((el,i)=>{el.removeAttribute('aria-current');if(i===k)el.setAttribute('aria-current','step')});if(k!==0)$('step'+k).querySelector('h2').focus();}
function desc(type,ts){return label[type]+' · '+fmtDay.format(ts)+' · '+fmtHour.format(ts);}
const offlineBooked=new Map();
const todayLocal=new Date(Date.now()-3*3600000).toISOString().slice(0,10);
function offlineSlots(type){
  const out=[];const hours=type==='online'?['15:00','18:00']:['14:00','15:00'];
  for(let i=1;i<=4;i++){const day=new Date(Date.parse(todayLocal+'T00:00:00Z')+i*86400000).toISOString().slice(0,10);
    for(const h of hours){const start=Date.parse(day+'T'+h+':00-03:00');if(!offlineBooked.has(start))out.push({start,end:start+50*60000});}
  }
  return out;
}
async function api(path,body){
  if(offline){
    if(path==='/api/config')return {mode:'demo'};
    if(path.startsWith('/api/horarios?'))return {horarios:offlineSlots(mode)};
    if(path==='/api/reservar'){if(!body.email.toLowerCase().endsWith('.test'))throw {status:400,message:'Use apenas um e-mail fictício de teste.'};if(!offlineSlots(body.mode).some(s=>s.start===body.start))throw {status:409,message:'Este horário acabou de ser reservado. Escolha outro.'};const ref=String(body.start);offlineBooked.set(body.start,ref);return {ok:true,...{mode:body.mode,start:body.start,ref}};}
    if(path==='/api/cancelar-teste'){offlineBooked.delete(Number(body.ref));return {ok:true};}
  }
  let r;try{r=await fetch(path.replace(/^\/api\//,'/api/agendar/'),body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});}catch{throw {message:'Não consegui conectar. Tente novamente.'};}
  let x;try{x=await r.json()}catch{throw {message:'Agenda indisponível. Tente mais tarde.'};}
  if(!r.ok)throw {status:r.status,message:x.erro||'Agenda indisponível.'};
  return x;
}
function renderTimes(){
  start=null;$('next').disabled=true;
  $('slots').replaceChildren();
  for(const s of groups.get($('day').value)??[]){
    const el=document.createElement('label');el.className='slot';
    const r=document.createElement('input');r.type='radio';r.name='slot';r.value=s.start;
    r.addEventListener('change',()=>{start=s.start;$('next').disabled=false;});
    const t=document.createElement('span');t.textContent=fmtHour.format(s.start);el.append(r,t);$('slots').append(el);
  }
}
async function choose(type){
  const v=++version;
  mode=type;start=null;groups=new Map();say('Buscando horários…');$('chosen').textContent=label[type]+' · sessão de 50 minutos';show(1);
  $('day').replaceChildren();$('slots').replaceChildren();$('next').disabled=true;$('day').disabled=true;
  try{
    const result=await api('/api/horarios?modalidade='+type);if(v!==version)return;
    for(const s of result.horarios){const day=fmtKey.format(s.start);if(!groups.has(day))groups.set(day,[]);groups.get(day).push(s);}
    for(const [k,list] of groups){const o=document.createElement('option');o.value=k;o.textContent=fmtDay.format(list[0].start);$('day').append(o);}
    if(!groups.size){say('Não há horários para esta modalidade nos próximos dias.');return;}
    $('day').disabled=false;renderTimes();say();
  }catch(e){if(v===version)say(e.message);}
}
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.mode)));
$('day').addEventListener('change',renderTimes);
$('back0').onclick=()=>{version++;say();show(0)};
$('back1').onclick=()=>{if(!sending){say();show(1);}};
$('next').onclick=()=>{if(start!==null){$('summary').textContent=desc(mode,start);show(2);}};
$('fill').onclick=()=>{$('name').value=fakeName;$('email').value=example;};
$('booking').addEventListener('submit',async e=>{
  e.preventDefault();if(sending||start===null)return;
  sending=true;$('submit').disabled=true;$('back1').disabled=true;say('Confirmando…');
  try{
    const x=await api('/api/reservar',{mode,start,name:$('name').value,email:$('email').value});
    ref=x.ref??null;$('last').hidden=!ref;$('booking').reset();$('done').textContent=desc(x.mode,x.start);
    $('done-note').textContent=demo?'Simulação: nenhum e-mail foi enviado.':'Convite de teste solicitado ao Google Agenda.';
    $('cancel').hidden=!ref;say();show(3);
  }catch(err){if(err.status===409){await choose(mode);say('Este horário ficou indisponível. Escolha outro.');}else say(err.message);}
  finally{sending=false;$('submit').disabled=false;$('back1').disabled=false;}
});
$('last').onclick=()=>{if(ref){say();show(3);}};
$('new').onclick=()=>{say();show(0);};
$('cancel').onclick=async()=>{if(!ref)return;const old=ref;$('cancel').disabled=true;try{await api('/api/cancelar-teste',{ref:old});ref=null;$('last').hidden=true;show(0);say('Reserva cancelada. Horário liberado.');}catch(e){say(e.message)}finally{$('cancel').disabled=false}};
api('/api/config').then(x=>{if(x.mode==='closed'){say('A agenda ainda não está aberta para reservas.');return;} offline||=x.mode==='local-demo';demo=x.mode==='demo'||offline;document.querySelectorAll('[data-mode]').forEach(b=>b.disabled=false);$('fill').hidden=!demo;if(!demo){document.querySelector('.caption').textContent='Ensaio privado com calendário de teste · Horário de Castanhal';document.querySelector('.privacy p').textContent='Ensaio restrito ao e-mail autorizado. Ao confirmar, o Google recebe esse e-mail para enviar o convite de teste.';}}).catch(()=>say('Agenda indisponível agora.'));
