// Optional CPU survey of the extra plant layer. Check the exported,
// quantised geometry against the same road triangles and actual sign sites.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadSottobosco} from '../src/sottobosco.js'
import {roadPoint,CHUNK,heading,grade,LENGTH} from '../src/route.js'
import {base,v,closest,measure,soil} from './terrain-query.mjs'
import {STRIDE,scatter} from '../src/scatter.js'
import {roadSigns} from '../src/sign-sites.js'
import {kits} from '../src/sign-kits.js'

globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const playerPos={value:new T.Vector3()}
const plants=await loadSottobosco({playerPos})
const {abs,cos,sin,min,max,floor}=Math

const solid=new T.MeshBasicMaterial({side:T.DoubleSide})
const entries=plants.draw.map(m=>{
  const g=m.geometry
  const feet=[]
  for(let k=0;k<g.attributes.position.count;k++){
    v.fromBufferAttribute(g.attributes.position,k)
    if(v.y<-.04)feet.push(v.clone())
  }
  assert(feet.length>10)
  return {feet,g}
})
const chunks=new Map(),placed=new Map()
const stats={roots:0,feet:0,rays:0,blocked:0,worstGap:-Infinity,clearance:Infinity,peakRecords:0}
const top=[]
function survey(i){
  if(chunks.has(i))return chunks.get(i)
  for(const j of chunks.keys())if(j<i-3){chunks.delete(j);placed.delete(j)}
  const data=scatter(i),list=[]
  stats.peakRecords=max(stats.peakRecords,data.length/STRIDE)
  chunks.set(i,data)
  placed.set(i,list)
  soil.clear()
  for(let k=0;k<data.length;k+=STRIDE){
    const type=data[k+19]-24
    if(type<0||type>=3)continue
    const {feet,g}=entries[type]
    stats.roots++
    const m=new T.Mesh(g,solid)
    m.matrixWorld.fromArray(data,k)
    const e=m.matrixWorld.elements
    e[3]=e[7]=e[11]=0;e[15]=1
    v.setFromMatrixPosition(m.matrixWorld)
    const d=closest(v,(i+.5)*CHUNK)
    list.push({m,d})
    let peak=-Infinity
    for(const foot of feet){
      v.copy(foot).applyMatrix4(m.matrixWorld)
      peak=max(peak,measure(v,d))
      stats.feet++
    }
    if(peak>stats.worstGap){
      stats.worstGap=peak;stats.worstAt=d
    }
    if(peak>.002&&top.length<12)top.push([g.name,d,peak])
    // Exact world-space bounds of all vertices at rest. Reserve enough
    // clearance for wind displacement and the small bend of the kerb.
    const a=heading(d),cx=cos(a),cz=sin(a)
    roadPoint(d,0,0,base)
    for(let n=0;n<g.attributes.position.count;n++){
      v.fromBufferAttribute(g.attributes.position,n).applyMatrix4(m.matrixWorld)
      const l=abs((v.x-base.x)*cx+(v.z-base.z)*cz)
      if(l<stats.clearance){stats.clearance=l;stats.edgeAt=d}
    }
  }
  return data
}

const landscape={get:(_,i)=>survey(i)}
const ray=new T.Raycaster()
const camera=new T.PerspectiveCamera(54,16/9,.222,6600)
const chase={name:'chase',z:5.39,y:2.067,tilt:.147,fov:49.4}
const cabin={name:'cabin',z:.18,y:1.105,tilt:.054,fov:64}
function positionCamera(d,view){
  if(!view)return null
  const {z,y,tilt,fov}=view
  const a=heading(d),g=grade(d)
  camera.position.copy(playerPos.value)
  camera.position.x-=z*sin(a)
  camera.position.z+=z*cos(a)
  camera.position.y+=y-g*z
  camera.rotation.set(Math.atan(g)-tilt,-a,0,'YXZ')
  camera.fov=fov
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return camera
}
const modes=[
  {density:1},{density:1,view:chase},{density:1,view:cabin},
  {density:.88,view:chase},{density:.68,view:chase},{density:1,orbit:true}
].map(m=>({...m,count:0,visible:0,total:0,peak:0}))
const rows=process.argv.includes('quick')?[0,5,51,65,66,300]:Array.from({length:1+floor(LENGTH/CHUNK)},(_,i)=>i)
for(const index of rows){
  for(const i of [index-1,index,index+1])survey(i)
  const start=index*CHUNK
  for(let d=start;d<min(start+CHUNK,LENGTH+1);d+=5){
    roadPoint(d,1.38,0,playerPos.value)
    for(const mode of modes){
      plants.update({last:d,density:mode.density,landscape},!!mode.orbit,true,positionCamera(d,mode.view))
      const count=plants.draw.reduce((n,m)=>n+m.geometry.index.count*m.count/3,0)
      for(const m of plants.draw)assert(m.count<m.instanceMatrix.count)
      mode.total+=count
      mode.count++
      if(count)mode.visible++
      mode.peak=max(mode.peak,count)
    }
  }
  for(const site of roadSigns){
    if(floor(site.d/CHUNK)!==index)continue
    const candidates=[...placed.get(index-1),...placed.get(index),...placed.get(index+1)]
      .filter(o=>o.d>site.d-48&&o.d<site.d+4).map(o=>o.m)
    for(const eyeAt of [18,30,44]){
      const eye=roadPoint(site.d-eyeAt,1.48,1.154)
      for(const board of site.boards){
        const {w,h}=kits[board.kind]
        for(const [x,y] of [[0,0],[0,.237],[0,-.254],[.233,-.23],[-.233,-.23]]){
          const p=roadPoint(site.d,site.x,board.h+y*h)
          p.x+=x*w*cos(site.yaw)
          p.z+=x*w*sin(site.yaw)
          ray.far=eye.distanceTo(p)-.025
          ray.set(eye,p.sub(eye).normalize())
          stats.rays++
          if(ray.intersectObjects(candidates,false).length)stats.blocked++
        }
      }
    }
  }
}
console.log({...stats,worst:top})
for(const m of modes){
  console.log(m.density,m.orbit?'orbit':m.view?.name||'drive',m.count,'stations',Math.round(m.total/m.visible),'mean when present',m.peak,'highest')
  if(m.view)assert(m.total/m.visible<40000)
}
assert(stats.roots&&stats.feet&&stats.rays)
assert(stats.peakRecords<3600)
assert(stats.worstGap<=.002)
assert(stats.clearance>4.6)
assert.equal(stats.blocked,0)

