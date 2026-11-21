// P0-F4 — carrera: el MISMO commandId con blob llega dos veces en paralelo (reintento agresivo del cliente).
import { createHash } from 'node:crypto'
const BASE='http://127.0.0.1:8799', AUTH={authorization:'Bearer p0-lab-token'}
const project='race-'+Date.now().toString(36)
const bytes=Buffer.from('race-'+Date.now()); const sha=createHash('sha256').update(bytes).digest('hex')
await fetch(`${BASE}/blob/${sha}`,{method:'PUT',headers:AUTH,body:bytes})
const c={commandId:'same-id',actorId:'ana',expectedVersion:0,entityId:'e',field:'f',value:1,blobSha256:sha}
const send=()=>fetch(`${BASE}/p/${project}/submit`,{method:'POST',headers:{...AUTH,'content-type':'application/json'},body:JSON.stringify(c)}).then(async r=>({http:r.status,body:(await r.text()).slice(0,120)}))
const rs=await Promise.all(Array.from({length:60},send))
const ev=await (await fetch(`${BASE}/p/${project}/events`,{headers:AUTH})).json()
console.log(JSON.stringify({statuses:Object.entries(rs.reduce((a,r)=>{const k=r.http+" "+(JSON.parse(r.body.length<120?r.body:"{}").status??r.body.slice(0,30));a[k]=(a[k]||0)+1;return a},{})),sample:rs.find(r=>r.http!==200)??null,eventsStored:ev.length},null,2))
