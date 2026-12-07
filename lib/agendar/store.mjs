// A single Redis script makes overlap check + reservation indivisible across instances.
const script = `
local op,id,lo,hi,now,expiry=ARGV[1],ARGV[2],tonumber(ARGV[3]),tonumber(ARGV[4]),tonumber(ARGV[5]),tonumber(ARGV[6])
if op=='cancel' or op=='release' or op=='confirm' then
  local raw=redis.call('HGET',KEYS[1],id)
  if not raw then return 0 end
  local v=cjson.decode(raw)
  if op=='cancel' and (v.state~='demo' or v.untilMs<=now) then return 0 end
  if op=='confirm' then v.state='google';redis.call('HSET',KEYS[1],id,cjson.encode(v));return 1 end
  redis.call('HDEL',KEYS[1],id)
  return 1
end
local rows=redis.call('HGETALL',KEYS[1])
local busy={}
for i=1,#rows,2 do
  local v=cjson.decode(rows[i+1])
  if v.untilMs<=now then redis.call('HDEL',KEYS[1],rows[i])
  elseif v.startMs<hi and lo<v.endMs then
    if op=='reserve' or op=='demo' then return 0 end
    busy[#busy+1]={v.startMs,v.endMs}
  end
end
if op=='list' then return cjson.encode(busy) end
if #rows>=12000 then return -1 end
redis.call('HSET',KEYS[1],id,cjson.encode({startMs=lo,endMs=hi,untilMs=expiry,state=op}))
redis.call('PEXPIRE',KEYS[1],16*24*60*60*1000)
return 1
`;
export function store({url,token,key},request=fetch){
  const base=new URL(url);
  if(base.protocol!=='https:'||base.username||base.password||!base.hostname.endsWith('.upstash.io'))throw Error('Invalid booking store.');
  async function run(op,id,lo,hi,now,expiry){
    const r=await request(base.origin,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(['EVAL',script,'1',key,op,id,String(lo),String(hi),String(now),String(expiry)]),signal:AbortSignal.timeout(6000)});
    if(!r.ok)throw Error('Booking store unavailable.');
    const v=await r.json();
    if(v.error||v.result===-1)throw Error('Booking store unavailable.');
    return v.result;
  }
  return {
    async busy(a,b,now){const x=JSON.parse(await run('list','',a,b,now,0));return Array.isArray(x)?x.map(([start,end])=>({start,end})):[]},
    async reserve({id,start,end,now,demo}){return (await run(demo?'demo':'reserve',id,start,end,now,end))===1},
    async release(id,now){await run('release',id,0,0,now,0)},
    async confirm(id,now){if((await run('confirm',id,0,0,now,0))!==1)throw Error('Booking lock unavailable.')},
    async cancel(id,now){return (await run('cancel',id,0,0,now,0))===1}
  };
}

