// Intersect the actual exported meshes at discrete approach stations. No
// graphics context is used. Triangles under water are allowed to be hidden.
import * as T from 'three'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {loadCascata} from '../src/cascata.js'
import {FALL,IMPACT} from '../src/falls-site.js'
import {roadPoint,creekHead,heading,CHUNK} from '../src/route.js'
import {corridor} from '../src/road.js'
import {scatter,STRIDE} from '../src/scatter.js'
import {habitatData} from '../src/nature.js'
import {Roadside} from '../src/sonic-sites.js'

globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const V=T.Vector3
const falls=await loadCascata({})
assert.equal(falls.root.position.y,creekHead(FALL))
assert.equal(falls.root.position.x,roadPoint(FALL,IMPACT).x)
const mat=new T.MeshBasicMaterial({side:T.DoubleSide})
const surfaces=Object.fromEntries(['hill','road','hard','stream','sign'].map(k=>[k,mat]))
const blockers=[falls.rockFace],habitat=await habitatData()
for(let i=Math.floor(FALL/CHUNK)-1;i<=Math.floor(FALL/CHUNK)+1;i++){
  const group=corridor(i*CHUNK,surfaces)
  for(const g of group.children)if(g.name!=='stream')blockers.push(g)
  const instances=scatter(i)
  for(let k=0;k<instances.length;k+=STRIDE){
    const id=instances[k+19]
    if(id>10||id<5)continue
    const m=new T.Mesh(habitat[id],mat)
    m.matrixWorld.fromArray(instances,k)
    const p=m.matrixWorld.elements
    p[3]=p[7]=p[11]=0;p[15]=1
    if(Math.hypot(p[12]-falls.root.position.x,p[14]-falls.root.position.z)<78)blockers.push(m)
  }
}
const {geometry:g}=falls.veils
const {flow,position}=g.attributes
const toWorld=new V(),a=heading(FALL)
const center=roadPoint(FALL)
let clearance=Infinity,veils=0,triangles=0
for(const m of [falls.veils,falls.rockFace]){
  const attr=m.geometry.attributes.position
  triangles+=m.geometry.index.count/3
  for(let i=0;i<attr.count;i++){
    toWorld.fromBufferAttribute(attr,i).applyMatrix4(falls.root.matrixWorld).sub(center)
    const x=toWorld.x*Math.cos(a)+toWorld.z*Math.sin(a)
    clearance=Math.min(clearance,x)
  }
}
assert(clearance>5.7)
assert(triangles<22000)
const destinations=[]
for(let j=0;j<position.count;j++){
  const q=flow.getX(j),t=flow.getY(j)
  if(flow.getW(j)!==1||t<0||Math.abs(q-.5)>.081)continue
  const p=new V().fromBufferAttribute(position,j)
  if(p.y<.45||p.y>15.45)continue
  if(veils++%11===0)destinations.push({high:p.y>8,point:p.applyMatrix4(falls.root.matrixWorld)})
}
assert(destinations.length>20)
const before=flow.array.filter((x,k)=>k%10===7&&x<-.672)
assert(before.length>400)
const ray=new T.Raycaster()
ray.layers.enableAll()
const sample=gap=>{
  let high=0,low=0,obstructed={}
  const origin=roadPoint(FALL-gap,1.43,2.1)
  for(const {point,high:upper} of destinations){
    const distance=point.distanceTo(origin)
    ray.set(origin,point.clone().sub(origin).normalize())
    ray.far=distance-.047
    const hit=ray.intersectObjects(blockers,false)[0]
    if(hit){
      const what=hit.object.name||'scenery'
      obstructed[what]=(obstructed[what]||0)+1
    }else if(upper)high++
    else low++
  }
  return {gap,high,low,visible:(high+low)/destinations.length,obstructed}
}
const result=[65,45,33,22,10,5].map(sample)
console.log({clearance,triangles,targets:destinations.length})
console.table(result.map(s=>({...s,obstructed:JSON.stringify(s.obstructed)})))
assert(result.filter(s=>s.visible>.51).length>=3)
assert(result.some(s=>s.high>=5&&s.low>=5))
for(let j=0;j<falls.veil.geometry.instanceCount;j++){
  const v=falls.veil.geometry.attributes.launch
  const o=falls.veil.geometry.attributes.origin
  const t=o.getW(j)
  if(t>1)continue
  assert(Math.abs(v.getY(j)*t-4.905*t*t)<.00001)
}
const speaker=new Roadside()
const levels=[-95,-43,-15,0,15,43,95].map(delta=>{
  const packet=new Float32Array(50)
  speaker.sample({d:FALL+delta,l:1.55,vel:15,lat:0},packet,
    {tunnel:0,speed:15,forest:1,bridge:0,village:0},0)
  return [packet[41],packet[42],packet[43],packet[44]]
})
assert(levels[3][0]>levels[0][0]*1.45&&levels[3][0]>levels[6][0]*1.45)
assert(levels[3][2]>0)
console.log('Stream gain',levels.map(v=>+v[0].toFixed(3)))
