// Sweep the streaming route, geometry packets and ecology with one CPU.
// No image output, browser process or WebGL context is used.
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {CHUNK,LENGTH,STAGE,roadPoint,altitude,grade,curve,bank} from '../src/route.js'
import {Landscape} from '../src/landscape.js'
import {profiles} from '../src/fidelity.js'
import {argineData} from '../src/argine.js'
import {loadSprigs} from '../src/sprigs.js'
import {Nature,habitatData} from '../src/nature.js'
import {STRIDE} from '../src/scatter.js'
import {pietraData} from '../src/pietra.js'
import {falesiaData} from '../src/falesia.js'
import {loadSottobosco} from '../src/sottobosco.js'
import {markerSite} from '../src/alpine.js'
import {climate} from '../src/climate.js'

globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const habitat=await habitatData()
const world=new Landscape(),nature=new Nature(habitat,{},world,await falesiaData(),await pietraData(),await argineData())
// All six view presets share a single traversal. Size the survey cache to
// hold the union, with the same guard bands as the runtime's largest view.
world.configure(profiles.at(-1))
const understory=await loadSottobosco({})
const sprigs=await loadSprigs({},habitat)
const camera={fov:51,aspect:1.7778}
const metrics={},totals={},stats={time:0}
const counts=nature.sets.map(m=>({name:m.name,capacity:m.instanceMatrix.count,triangles:m.geometry.index.count/3,
  highest:0,typical:0,clipped:0}))
const add=(key,value,d)=>{
  assert(Number.isFinite(value),key+' invalid at '+d)
  const m=metrics[key]??={lo:1e12,hi:-1e12,avg:0,total:0,n:0}
  m.total+=value;m.n++
  if(m.hi<value){m.hi=value;m.maxAt=d}
  if(m.lo>value){m.lo=value;m.minAt=d}
}
const bytes=p=>Object.values(p).reduce((a,v)=>a+(v?.byteLength||0),0)
const start=performance.now()
const active=[{name:'full',profile:5},{name:'auto',profile:0},{name:'eco',profile:1},
  {name:'panorama',profile:5,orbit:true},{name:'cabin',profile:2,driver:true},
  {name:'high',profile:3},{name:'xhigh',profile:4}]
let prev
for(let d=0;d<=LENGTH;d+=CHUNK){
  const c=d/CHUNK
  world.warm(c)
  let t=performance.now()
  const items=world.get('road',c)
  add('RoadMs',performance.now()-t,d)
  let roadway=null
  for(const {name,packet:p} of items){
    const t=totals[name]??={tris:0,packets:0,bytes:0}
    t.packets++
    const n=p.position.length/3
    assert.equal(p.normal.length,n*3)
    assert.equal(p.uv.length,n*2)
    if(p.tone)assert.equal(p.tone.length,n*3)
    assert.equal(p.index.length%3,0)
    for(const a of [p.position,p.normal,p.uv,p.tone])if(a)for(const x of a)if(!Number.isFinite(x))assert.fail(name+' non-finite '+d)
    for(const ix of p.index)if(ix>=n)assert.fail('Index at '+d)
    t.tris+=p.index.length/3;t.bytes+=bytes(p)
    if(name==='road')roadway=p
  }
  assert(roadway)
  if(prev){
    assert.deepEqual(roadway.position.subarray(0,21),prev.position.slice(-21))
    const b=prev.normal.subarray(-21),a=roadway.normal
    for(let i=0;i<21;i+=3)add('SeamAngleDeg',2*Math.asin(Math.min(1,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2])/2))*180/Math.PI,d)
  }
  prev=roadway
  t=performance.now()
  const chunk=world.get('grove',c)
  add('GroveMs',performance.now()-t,d)
  assert(chunk.every(Number.isFinite))
  add('Placed',chunk.length/STRIDE,d)
  assert(chunk.length<3600*STRIDE)
  t=performance.now()
  const soil=world.get('soil',c)
  add('SoilMs',performance.now()-t,d)
  assert(soil.pixels instanceof Uint8Array)
  for(let m=d;m<d+CHUNK;m++){
    const p=roadPoint(m)
    add('Length1m',p.distanceTo(roadPoint(m+1)),m)
    add('Altitude',altitude(m),m);add('Grade',grade(m),m)
    add('Bank',bank(m),m);add('K',Math.abs(curve(m)),m)
    if(markerSite(m))totals.poles=(totals.poles||0)+2
    for(let j=0;j<4;j++){
      const {rain,wetness,cover}=climate({},j,m)
      if(![rain,wetness,cover].every(v=>v>=0&&v<=1))assert.fail('Climate at '+m)
    }
  }
  for(const m of active){
    nature.view=profiles[m.profile]
    nature.density=nature.view.density
    for(let approach=d;approach<d+CHUNK;approach+=10){
      t=performance.now()
      nature.populate(approach,true,m.orbit||false,m.driver||false,camera)
      add('SelectionMs',performance.now()-t,approach)
      t=performance.now()
      sprigs.update(nature,m.orbit||false,true)
      add('SprigMs',performance.now()-t,approach)
      let total=0,budget=0
      for(const tree of sprigs.draw){
        assert(tree.count<=tree.instanceMatrix.count)
        total+=tree.count
        budget+=tree.count*tree.geometry.index.count/3
      }
      add('Twigs:'+m.name,total,approach)
      add('Rami:'+m.name,budget,approach)
      for(let j=0;j<nature.sets.length;j++){
        const o=nature.sets[j],row=counts[j],n=o.count
        if(m.name==='full'||m.orbit){
          row.highest=Math.max(row.highest,n)
          if(!m.orbit)row.typical+=n
          if(n>=row.capacity)row.clipped++
        }
        total+=n
        budget+=row.triangles*n
      }
      understory.update(nature,m.orbit||false,true)
      for(const [name,extra] of [['Relief',nature.falesia.layers],['Exposed',nature.pietra.layers],['Ground',understory.draw],['Bank',nature.banks.layers]]){
        let cost=0
        for(const m of extra){
          assert(m.count<=m.instanceMatrix.count)
          cost+=m.geometry.index.count/3*m.count
          total+=m.count
        }
        budget+=cost
        add(name+':'+m.name,cost,approach)
      }
      add('Instances:'+m.name,total,approach)
      add('Triangles:'+m.name,budget,approach)
      if(m.name==='full')add('Sector'+Math.floor(approach/STAGE),budget,approach)
      nature.selectPass(3)
      assert(!nature.sets[23].visible)
      nature.selectPass(0)
    }
  }
  const memory=[...world.road.values()].flat().reduce((n,r)=>n+bytes(r.packet),0)
    +[...world.soil.values()].reduce((n,r)=>n+r.pixels.byteLength,0)
    +[...world.grove.values()].reduce((n,r)=>n+r.byteLength,0)
  add('BytesCached',memory,d)
  for(const kind of ['grove','road','soil']){
    const map=world[kind]
    const reach=kind==='grove'?world.forest:world.ahead
    const limit=kind==='soil'?3:1+world.rear+reach
    for(const k of map.keys())assert(world.contains(kind,k),kind+' leaked outside the cache at '+d+', station '+k)
    assert(map.size<=limit,kind+' packet count at '+d+' is '+map.size+' of '+limit)
    add('Cached:'+kind,map.size,d)
  }
}
for(const v of Object.values(metrics))v.avg=v.total/v.n
for(const row of counts)row.typical/=metrics['Instances:full'].n
stats.time=(performance.now()-start)/1000
await mkdir('temp',{recursive:true})
const report=JSON.stringify({stats,totals,counts,metrics},null,2)
await writeFile('temp/'+(process.env.NAME||'survey')+'.json',report)
console.log('Complete  /  CPU seconds',stats.time.toFixed(2))
for(const row of counts)if(row.clipped)console.log('Capacity',row)
for(const [key,v] of Object.entries(metrics))console.log(key,+v.lo.toFixed(4),+v.avg.toFixed(4),+v.hi.toFixed(4),'at',v.maxAt)
