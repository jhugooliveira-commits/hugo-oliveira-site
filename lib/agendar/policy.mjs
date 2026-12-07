export const ZONE='America/Belem';
export const MODES=['presencial','online'];
export const RULES={
  presencial:{1:['14:00','15:00'],2:['14:00','15:00'],4:['14:00','15:00'],5:['15:00']},
  online:{1:['15:00','18:00'],2:['15:00','18:00'],3:['14:00','15:00','18:00'],4:['15:00','18:00'],5:['15:00','18:00']}
};
export const minutes=50;
const format=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
export const overlaps=(a,b)=>a.start<b.end&&b.start<a.end;
export function slots(mode,now=Date.now()){
  if(!MODES.includes(mode))return [];
  const base=Date.parse(format.format(new Date(now))+'T00:00:00Z');
  const out=[];
  for(let day=0;day<14;day++){
    const d=new Date(base+day*864e5);
    const date=d.toISOString().slice(0,10);
    for(const hhmm of RULES[mode][d.getUTCDay()]??[]){
      // Castanhal (America/Belem) uses UTC−03:00 for this booking horizon.
      const start=Date.parse(date+'T'+hhmm+':00-03:00');
      if(start>=now+4*36e5)out.push({start,end:start+minutes*60000});
    }
  }
  return out;
}
export function contact(body){
  if(!body||typeof body!=='object')return null;
  const name=typeof body.name==='string'?body.name.trim():'';
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
  if(name.length<2||name.length>100||/[\x00-\x1f\x7f]/.test(name)||email.length>160||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return null;
  return {name,email};
}
