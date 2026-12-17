// Check the detached patches against both the actual triangular landscape
// and the packed vertex-shader height lattice, over the complete drive.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3,Matrix4} from 'three'
import {roadPoint,CHUNK,heading,LENGTH,RAIL} from '../src/route.js'
import {scatter,STRIDE} from '../src/scatter.js'
import {parseArgine,Argine} from '../src/argine.js'
import {SOIL_SIZE,SOIL_RES,soilTile} from '../src/soil.js'
import {closest,lateral,measure,soil} from './terrain-query.mjs'
const {min,max,abs,sin,cos,floor}=Math
const slice=await readFile(new URL('../public/models/argine.bin',import.meta.url))
const geos=parseArgine(slice.buffer.slice(slice.byteOffset,slice.byteOffset+slice.byteLength))
const banks=new Argine(geos,{})
const verts=geos.map(g=>{
  const flat=new Map()
  for(let n=0;n<g.attributes.position.count;n++){
    const v=new Vector3().fromBufferAttribute(g.attributes.position,n)
    const uv=g.attributes.uv
    const base=new Vector3(uv.getX(n),0,uv.getY(n))
    assert(v.toArray().every(f=>abs(f)<=1.00001))
    flat.set(v.toArray().join(','),{v,base})
  }
  return [...flat.values()]
})
const peaks=[0,0,0],types=[0,0,0]
let peakRecords=0,tested=0,minRoad=Infinity,atRoad,above=-Infinity,tallest,submerged=0
let lowOrigin=-Infinity,atOrigin,range=0
const missed=[],bad=[]
const cache=new Map()
const p=new Vector3(),q=new Vector3(),r=new Vector3(),mat=new Matrix4()
const empty=new Float32Array()
function get(_,i){
  if(cache.has(i))return cache.get(i)
  for(const key of cache.keys())if(key<i-3)cache.delete(key)
  const data=scatter(i)
  cache.set(i,data)
  soil.clear()
  const t=soilTile(i,()=>empty)
  const height=n=>((t.pixels[n*4]<<8)+t.pixels[n*4+1])/128-64
  peakRecords=max(peakRecords,data.length/STRIDE)
  for(let j=0;j<data.length;j+=STRIDE){
    const type=data[j+19]-31
    if(type<0||type>2)continue
    types[type]++
    mat.fromArray(data,j)
    const a=mat.elements
    a[3]=a[7]=a[11]=0
    q.setFromMatrixPosition(mat)
    const d=closest(q,(i+.5)*CHUNK)
    const origin=measure(q,d)
    if(origin>lowOrigin){lowOrigin=origin;atOrigin=[type,d]}
    let lowest=Infinity,highest=-Infinity
    for(const {v,base} of verts[type]){
      p.copy(v).applyMatrix4(mat)
      r.copy(base).applyMatrix4(mat)
      const x=r.x*SOIL_RES-t.x,z=r.z*SOIL_RES-t.z
      const u=x-floor(x),w=z-floor(z),n=floor(z)*SOIL_SIZE+floor(x)
      const a=height(n),b=height(n+1),c=height(n+SOIL_SIZE),f=height(n+SOIL_SIZE+1)
      const bed=(1.-w)*((1.-u)*a+u*b)+w*((1.-u)*c+u*f)
      p.y+=min(.23,max(-.23,bed-.046-r.y))*.87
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
    banks.populate({last:d,density:1,landscape:{get}},roadPoint(d),sin(a),-cos(a),2.73,true)
    let tris=0
    for(const [i,m] of banks.layers.entries()){
      peaks[i]=max(peaks[i],m.count)
      tris+=m.count*m.geometry.index.count/3
    }
    range=max(tris,range)
  }
}
console.log({types,tested,peaks,peakRecords,minRoad,atRoad,lowOrigin,atOrigin,above,tallest,submerged,missed,bad,range})
assert(minRoad>RAIL+.03)
assert(lowOrigin<.002)
assert(above<=.002)
assert(peakRecords<3600)
assert(tested>30000&&types.every(t=>t>0))
for(const [i,m] of banks.layers.entries())assert(peaks[i]<m.instanceMatrix.count,'A layer is saturated '+i)
