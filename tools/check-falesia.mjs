// CPU-only checks for the entire morph and its contacts. No graphics setup.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Vector3,Triangle} from 'three'
import {parseFalesia} from '../src/falesia.js'

const read=file=>readFileSync(new URL('../public/models/'+file,import.meta.url))
const archive=read('falesia.bin')
const geos=parseFalesia(archive.buffer.slice(archive.byteOffset,archive.byteOffset+archive.byteLength))
const ivy=read('ivy.bin')
const bytes=ivy[0]===31?gunzipSync(ivy):ivy
const start=8+bytes.readUInt32LE(4)
const meta=JSON.parse(bytes.subarray(8,start))
const point=(p,i)=>new Vector3().fromBufferAttribute(p,i)
const vec=(a,b)=>a.clone().sub(b)
const cross=(a,b)=>a.clone().cross(b)
const round=x=>Number(x.toFixed(5))

// All original cage records include position, normal, contact and pigment.
// Only the extra edge samples are free to extend these six fixed prefixes.
const rest=[
  [984,'cbc170ca9476b934','8f75a5ea418a0324'],[1084,'25ba8d74b6f5025d','6cc443f8a3b6e96d'],
  [858,'e59fe26538f955b9','15bf51f05c2af3db'],[979,'e46dad46adf0f756','1a8599e0f46d6a0e'],
  [154,'55d0946d1b07d684','fb9f6eb455985105'],[215,'121fd04db73ee692','b4395778f75d80f7']
]
function anchors(id){
  if(id>=meta.hosts.length)return []
  const {first,count}=meta.hosts[id]
  const set=new Map()
  for(let i=first;i<first+count;i++){
    const p=start+6*i,key=bytes.subarray(p,p+6).toString('hex')
    if(!set.has(key))set.set(key,new Vector3(...[0,2,4].map(t=>bytes.readInt16LE(p+t)/meta.anchor)))
  }
  return [...set.values()]
}
let total=0,sockets=0
const rows=[]
for(const [id,g] of geos.entries()){
  const {position,normal,erosion,reliefNormal,quartz}=g.attributes
  const faces=g.index.array
  const n=position.count,area=[],points=[],delta=[],ns=[]
  const prefix=createHash('sha256'),pins=createHash('sha256')
  const raw=position.data.array
  assert(raw.every(Number.isFinite))
  let max=0,offset=0,minDot=1,locked=0
  for(let i=0;i<n;i++){
    if(i<rest[id][0])prefix.update(raw.subarray(i*16,i*16+8))
    const a=point(position,i),d=point(erosion,i),b=a.clone().add(d)
    const normalEnd=point(reliefNormal,i)
    assert(Math.abs(normalEnd.length()-1)<.00001)
    const align=point(normal,i).normalize().dot(normalEnd)
    minDot=Math.min(minDot,align)
    assert([...a,...b].every(v=>Math.abs(v)<1.000002))
    assert(quartz.getX(i)>.07&&quartz.getX(i)<=1&&quartz.getY(i)>0)
    if(d.lengthSq()===0){
      locked++
      if(i<rest[id][0])pins.update(raw.subarray(i*16,i*16+3))
    }
    max=Math.max(max,d.length())
    offset+=d.length()
    points.push(a);delta.push(d);ns.push(normalEnd)
  }
  assert.equal(prefix.digest('hex').slice(0,16),rest[id][1])
  assert.equal(pins.digest('hex').slice(0,16),rest[id][2])
  const edges=new Map()
  let minArea=1,minAngle=1,bent=0,minFace=1
  for(let f=0;f<faces.length;f+=3){
    const a=faces[f],b=faces[f+1],c=faces[f+2]
    for(const [x,y] of [[a,b],[b,c],[c,a]]){
      const key=Math.min(x,y)*n+Math.max(x,y)
      edges.set(key,(edges.get(key)??0)+(x<y?1:100))
    }
    const x=vec(points[b],points[a]),y=vec(points[c],points[a])
    const u=vec(delta[b],delta[a]),v=vec(delta[c],delta[a])
    const restNormal=cross(x,y),size=restNormal.lengthSq()
    assert(size>1e-16)
    const finish=cross(x.clone().add(u),y.clone().add(v))
    // Signed projected area A(t)=1+B*t+C*t². Evaluate interior extrema
    // analytically so no narrow interval of inverted winding is missed.
    const C=restNormal.dot(cross(u,v))/size
    const B=restNormal.dot(cross(x,v).add(cross(u,y)))/size
    const t=C>0?Math.max(0,Math.min(1,-B/(2*C))):0
    minArea=Math.min(minArea,1+B+C,1+t*(B+t*C))
    const cosine=restNormal.normalize().dot(finish.normalize())
    minAngle=Math.min(minAngle,cosine)
    if(cosine<Math.cos(Math.PI/12))bent++
    minFace=Math.min(minFace,...[a,b,c].map(k=>ns[k].dot(finish)))
    area.push({tri:new Triangle(points[a],points[b],points[c]),pinned:[a,b,c].every(k=>delta[k].lengthSq()===0)})
  }
  for(const uses of edges.values())assert.equal(uses,101,'Open or mismatched edge')
  const roots=anchors(id),out=new Vector3()
  for(const p of roots){
    let nearest=Infinity,movable=Infinity
    for(const {tri,pinned} of area){
      const d=tri.closestPointToPoint(p,out).distanceTo(p)
      nearest=Math.min(nearest,d)
      if(!pinned)movable=Math.min(movable,d)
    }
    assert(movable+1e-6>=Math.max(.009,nearest+.002),'Ivy neighbourhood moved')
  }
  sockets+=roots.length
  total+=area.length
  rows.push({id,tris:area.length,locked,roots:roots.length,mean:round(offset/n),peak:round(max),
    minArea:round(minArea),minAngleCos:round(minAngle),minMorphCos:round(minDot),minFaceCos:round(minFace),
    facetsOver15:round(bent/area.length)})
}
console.table(rows)
console.log({total,sockets})
assert(total<=12000)
assert.equal(sockets,614)
for(const r of rows){
  assert(r.mean>.028&&r.mean<.038&&r.peak<=.107)
  assert(r.minArea>.37&&r.minAngleCos>.36&&r.minMorphCos>.09&&r.minFaceCos>0)
}
