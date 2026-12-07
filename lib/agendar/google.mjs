import {ZONE} from './policy.mjs';
const BASE='https://www.googleapis.com/calendar/v3';
export class GoogleError extends Error {constructor(status){super('Google Calendar unavailable');this.status=status}}
export function googleCalendar({id,busyIds=[],clientId,clientSecret,refreshToken,location},request=fetch){
  if(![id,clientId,clientSecret,refreshToken,location].every(Boolean)||!id.endsWith('@group.calendar.google.com'))throw Error('A sandbox calendar and server OAuth configuration are required');
  const ids=[...new Set([id,...busyIds])];
  let cached=null; let refresh;
  const calendar='/calendars/'+encodeURIComponent(id)+'/events';
  async function token(){
    if(cached&&Date.now()<cached.until)return cached.value;
    if(!refresh)refresh=(async()=>{
      const r=await request('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken}),signal:AbortSignal.timeout(7000)});
      if(!r.ok)throw new GoogleError(r.status);
      const x=await r.json();
      if(!x.access_token)throw new GoogleError(502);
      cached={value:x.access_token,until:Date.now()+((x.expires_in||3600)-60)*1000};
      return cached.value;
    })().finally(()=>{refresh=null});
    return refresh;
  }
  async function call(path,method='GET',body){
    const r=await request(BASE+path,{method,headers:{authorization:'Bearer '+await token(),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
    if(!r.ok){if(r.status===401)cached=null;throw new GoogleError(r.status);}
    return r.status===204?null:r.json();
  }
  return {
    async busy(start,end){
      const r=await call('/freeBusy','POST',{timeMin:new Date(start).toISOString(),timeMax:new Date(end).toISOString(),timeZone:ZONE,items:ids.map(id=>({id}))});
      return ids.flatMap(k=>{
        const x=r.calendars?.[k];
        if(!Array.isArray(x?.busy)||x.errors?.length)throw new GoogleError(502);
        return x.busy.map(b=>{
          const start=Date.parse(b.start),end=Date.parse(b.end);
          if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new GoogleError(502);
          return {start,end};
        });
      });
    },
    async insert({start,end,mode,email,eventId}){
      const x={id:eventId,summary:'Atendimento',visibility:'private',transparency:'opaque',start:{dateTime:new Date(start).toISOString(),timeZone:ZONE},end:{dateTime:new Date(end).toISOString(),timeZone:ZONE},attendees:[{email}],guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,guestsCanModify:false};
      if(mode==='online')x.conferenceData={createRequest:{requestId:eventId,conferenceSolutionKey:{type:'hangoutsMeet'}}};
      else x.location=location;
      return call(calendar+'?conferenceDataVersion=1&sendUpdates=all','POST',x);
    }
  };
}
