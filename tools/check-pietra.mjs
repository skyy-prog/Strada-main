// Check individual relief stones in the same coordinates used by the road
// shader and the terrain worker. No browser, canvas or GPU required.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3,Matrix4} from 'three'
import {roadPoint,CHUNK,heading,LENGTH,RAIL} from '../src/route.js'
import {scatter,STRIDE} from '../src/scatter.js'
import {parsePietra,Pietra} from '../src/pietra.js'
import {closest,lateral,measure,soil} from './terrain-query.mjs'
const {min,max,abs,sin,cos,floor}=Math
const slice=await readFile(new URL('../public/models/pietra.bin',import.meta.url))
const geos=parsePietra(slice.buffer.slice(slice.byteOffset,slice.byteOffset+slice.byteLength))
const pietra=new Pietra(geos,{})
const vertices=geos.map(g=>{
  const dict=new Map()
  for(let n=0;n<g.attributes.position.count;n++){
    const v=new Vector3().fromBufferAttribute(g.attributes.position,n)
    assert(v.toArray().every(f=>abs(f)<=1.00001))
    dict.set(v.toArray().join(','),v)
  }
  return [...dict.values()]
})
const peaks=geos.map(()=>0),types=geos.map(()=>0)
let peakRecords=0,tested=0,minRoad=Infinity,atRoad,above=-Infinity,tallest,submerged=0
let lowOrigin=-Infinity,atOrigin,range=0
const missed=[],bad=[]
const cache=new Map()
const p=new Vector3(),q=new Vector3(),mat=new Matrix4()
function get(_,i){
  if(cache.has(i))return cache.get(i)
  for(const key of cache.keys())if(key<i-3)cache.delete(key)
  const data=scatter(i)
  cache.set(i,data)
  soil.clear()
  peakRecords=max(peakRecords,data.length/STRIDE)
  for(let j=0;j<data.length;j+=STRIDE){
    const type=data[j+19]-27
    if(type<0||type>3)continue
    types[type]++
    mat.fromArray(data,j)
    const a=mat.elements
    a[3]=a[7]=a[11]=0
    q.setFromMatrixPosition(mat)
    const d=closest(q,(i+.5)*CHUNK)
    const y=measure(q,d)
    if(y>lowOrigin){lowOrigin=y;atOrigin=[type,d]}
    let lowest=Infinity,highest=-Infinity
    for(const v of vertices[type]){
      p.copy(v).applyMatrix4(mat)
      const station=closest(p,d)
      const l=abs(lateral(p,station))
      if(l<minRoad){minRoad=l;atRoad=[type,station]}
      if(l<=RAIL&&bad.length<7)bad.push([station,l])
      const offset=measure(p,station)
      lowest=min(lowest,offset);highest=max(highest,offset)
      tested++
    }
    if(lowest>above){above=lowest;tallest=[type,d]}
    if(lowest>.002&&missed.length<7)missed.push([type,d,lowest])
    if(highest<=0)submerged++
  }
  return data
}
const quick=process.argv.includes('quick')
const chunks=quick?[0,5,51,65,66,300]:Array.from({length:1+floor(LENGTH/CHUNK)},(_,i)=>i)
for(const index of chunks){
  const first=index*CHUNK
  for(let d=first;d<first+CHUNK;d+=2){
    const a=heading(d)
    pietra.populate({last:d,density:1,landscape:{get}},roadPoint(d),sin(a),-cos(a),2.73,true)
    let tris=0
    for(const [i,m] of pietra.layers.entries()){
      peaks[i]=max(peaks[i],m.count)
      tris+=m.count*m.geometry.index.count/3
    }
    range=max(tris,range)
  }
}
console.log({types,tested,peaks,peakRecords,minRoad,atRoad,lowOrigin,atOrigin,above,tallest,submerged,missed,bad,range})
assert(minRoad>RAIL)
assert(lowOrigin<.002)
assert(above<=.002)
assert(peakRecords<3600)
assert(tested>30000&&types.every(t=>t>0))
for(const [i,m] of pietra.layers.entries())assert(peaks[i]<m.instanceMatrix.count,'A layer is saturated '+i)
