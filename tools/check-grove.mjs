// Compare the runtime tree meshes directly with their Blender archives.
// CPU only. No browser, image output or graphics driver required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3 as V,Line3,Ray,Triangle} from 'three'
import {habitatData} from '../src/nature.js'
import {crownMesh,spraySize} from '../src/nature-lod.js'
import {loadSprigs} from '../src/sprigs.js'

const bin=name=>readFileSync(new URL('../public/models/'+name+'.bin',import.meta.url))
const source=bin('pass'),rami=bin('rami'),oldFetch=globalThis.fetch
let host,sprigs
try{
  globalThis.fetch=async path=>{
    assert(path==='./models/pass.bin'||path==='./models/rami.bin')
    return new Response(path.endsWith('rami.bin')?rami:source)
  }
  host=await habitatData()
  sprigs=await loadSprigs({},host)
}finally{globalThis.fetch=oldFetch}

const point=(p,i)=>new V().fromBufferAttribute(p,i)
const middle=(p,i)=>point(p,i).lerp(point(p,i+1),.5)
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]

// Audit in full 3D. A socket at the correct height can still lie well
// outside a leaning trunk. Split the Blender rings at their UV seam.
function checkWood(g,id,crown) {
  const {position,info,uv}=g.attributes
  const branches=[]
  for(let i=0;i<position.count;){
    if(info.getX(i)>1.5){
      i+=spraySize(info,i)
      continue
    }
    const start=i,rings=[]
    let sides=1
    while(uv.getX(i+sides)<1)sides++
    assert(sides>=4&&sides<=18)
    do{
      const rim=Array.from({length:sides},(_,k)=>point(position,i+k))
      const axis=rim.reduce((c,v)=>c.add(v),new V()).multiplyScalar(1/sides)
      const radius=rim.reduce((n,v)=>n+axis.distanceTo(v),0)/sides
      assert(radius>.0001&&point(position,i+sides).distanceTo(rim[0])<.000003)
      rings.push({axis,radius,rim})
      i+=sides+1
    }while(i<position.count&&info.getX(i)<1.5&&info.getZ(i)===info.getZ(start))
    branches.push({start,end:i,rings,sides,triangles:[],medium:[]})
  }

  // Reuse the exported triangle split on every non-planar ring segment.
  // Temporary end fans only close the volume for odd-even point queries.
  const owner=[]
  for(const b of branches){
    for(let i=b.start;i<b.end;i++)owner[i]=b
    for(const {axis,rim} of [b.rings[0],b.rings.at(-1)]){
      for(let j=0;j<b.sides;j++)b.triangles.push([axis,rim[j],rim[(j+1)%b.sides]])
    }
  }
  const face=g.index.array
  for(let i=0;i<face.length;i+=3){
    const b=owner[face[i]]
    if(b)b.triangles.push([point(position,face[i]),point(position,face[i+1]),point(position,face[i+2])])
  }
  const mid=crown.index.array
  for(let i=0;i<mid.length;i+=3){
    const b=owner[mid[i]]
    if(b)b.medium.push([point(position,mid[i]),point(position,mid[i+1]),point(position,mid[i+2])])
  }
  for(const b of branches){
    if(!b.medium.length||b.sides<6)continue
    // Low laterals sit on either the closed proximal shell or the narrow
    // extension. Only the proximal end of that extension has a full ring.
    const stations=b.sides===6&&b.rings.length===6?[b.rings[1]]:[b.rings[0],b.rings.at(-1)]
    const cuts=b.sides===6?3:6
    for(const {axis,rim} of stations){
      for(let j=0;j<cuts;j++)b.medium.push([axis,rim[Math.round(j*b.sides/cuts)],rim[Math.round((j+1)*b.sides/cuts)%b.sides]])
    }
  }
  function inside(v,triangles){
    const ray=new Ray(v,new V(.67923,.01427,.9587).normalize())
    let hits=0
    const out=new V()
    for(const [a,c,d] of triangles)if(ray.intersectTriangle(a,c,d,false,out))hits++
    return hits%2
  }
  const trunk=branches.find(b=>b.sides>=10),parents=[]
  let roots=0,limbs=0,midJoints=0
  for(const b of [trunk,...branches.filter(x=>x!==trunk)]){
    if(b!==trunk){
      const root=b.rings[0].axis.y<0
      const {axis,rim,radius}=root?b.rings.at(-1):b.rings[0]
      let parent=trunk
      if(root){
        roots++
      }else{
        limbs++
        // Compare to the girth of the parent at the exact insertion point.
        let gap=Infinity
        const pt=new V()
        for(const entry of parents){
          const t=entry.line.closestPointToPointParameter(axis,true)
          const r=entry.r*(1-t)+entry.R*t
          // Sibling twigs can share a knot. Prefer the larger collar there.
          const d=(entry.line.at(t,pt).distanceTo(axis)+radius*.12)/r
          if(d<gap){gap=d;parent=entry.b}
        }
      }
      const label='Tree '+id+' • socket '+b.start+' → '+parent.start
      assert(inside(axis,parent.triangles),label+' centre outside wood')
      assert(rim.every(v=>inside(v,parent.triangles)),label+' open rim')
      if(b.medium.length){
        const out=new V()
        const onBlade=parent!==trunk&&parent.rings.length===6
        const linked=onBlade?parent.medium.some(t=>new Triangle(...t).closestPointToPoint(axis,out).distanceTo(axis)<.004):inside(axis,parent.medium)
        assert(linked,label+' separated at medium distance')
        midJoints++
      }
    }
    for(let j=1;j<b.rings.length;j++){
      const a=b.rings[j-1],z=b.rings[j]
      parents.push({line:new Line3(a.axis,z.axis),b,r:a.radius,R:z.radius})
    }
  }
  assert.equal(roots,id<3?8:6)
  assert.equal(limbs,id<3?132:id===3?144:0)
  assert.equal(midJoints,[57,62,46,36,0][id])
  return {roots,limbs,midJoints}
}

const oldHero=[5708,5708,5708,5124,1316],oldMiddle=[1148,1148,1148,1184,432]
const forkAngles=[],audit=[]
let offset=0,rocks=0,buds=0,maxDrift=0
for(const [id,g] of host.entries()){
  const {position,normal,info,uv}=g.attributes
  const n=source.readUInt32LE(offset),count=source.readUInt32LE(offset+4)
  offset+=8
  const floats=new Float32Array(source.buffer,source.byteOffset+offset,n*12)
  offset+=n*48
  const indices=new Uint32Array(source.buffer,source.byteOffset+offset,count)
  offset+=count*4
  // All positions, attributes and triangle ordering must match the guides.
  assert.deepEqual(position.data.array,floats)
  assert.deepEqual(new Uint32Array(g.index.array),indices)
  if(id>=5){
    rocks+=count/3
    continue
  }
  assert(g.index.array instanceof Uint16Array)
  const crown=crownMesh(g)
  const mid=new Set(crown.index.array)
  assert.equal(crown.attributes.position,position)
  assert.equal(crown.attributes.info,info)
  assert.equal(crown.attributes.normal,normal)
  assert.equal(crown.attributes.uv,uv)
  assert(count/3<=oldHero[id])
  assert(crown.index.count/3<=1.15*oldMiddle[id])
  assert([...mid].every(i=>i<n))

  let origin,plane,leaders=0,secondaries=0
  for(let i=0;i<n;i++){
    if(info.getX(i)!==2)continue
    assert.equal(spraySize(info,i),4)
    assert.equal(info.getW(i),0)
    assert.equal(info.getW(i+1),0)
    const cell=Math.floor(uv.getX(i)*4)+4*(3-Math.floor(uv.getY(i)*4))
    assert(cell>=(id>=3?4:0)&&cell<=(id>=3?5:3))
    for(let k=i;k<i+4;k++){
      assert(Math.abs(point(normal,k).length()-1)<.001)
      assert.equal(cell,Math.floor(uv.getX(k)*4)+4*(3-Math.floor(uv.getY(k)*4)))
    }
    const root=middle(position,i),tip=middle(position,i+2)
    const side=point(position,i+1).sub(point(position,i))
    const axis=tip.clone().sub(root)
    const surface=side.cross(axis).normalize()
    assert(surface.length()>.99&&axis.length()>.18)
    if(info.getW(i+2)>.9){
      origin=root;plane=surface
      leaders++
      for(let k=i;k<i+4;k++)assert(mid.has(k),'Primary silhouette missing at medium distance')
    }else{
      const drift=origin.distanceTo(root)
      maxDrift=Math.max(maxDrift,drift)
      assert(drift<.000003,'Floating secondary fork')
      forkAngles.push(Math.acos(Math.min(1,Math.abs(plane.dot(surface))))*180/Math.PI)
      secondaries++
    }
    i+=3
  }
  const sockets=sprigs.sockets[id]
  assert.equal(sockets.length,[57,57,57,71,33][id])
  for(const s of sockets){
    assert(info.getW(s.source+2)>.9)
    assert(s.root.distanceTo(middle(position,s.source))<1e-6,'Detached branchlet')
    buds++
  }
  audit.push({id,...checkWood(g,id,crown),leaders,secondaries,hero:count/3,middle:crown.index.count/3})
}
assert.equal(offset,source.length)
assert.equal(rocks,1896)
assert(forkAngles.length>800&&median(forkAngles)>43)

let pos=4,needles=0
const lengths=[]
for(const [id,draw] of sprigs.draw.entries()){
  const {position,normal,vein}=draw.geometry.attributes
  const n=rami.readUInt16LE(pos),triangles=rami.readUInt16LE(pos+2)
  pos+=4
  assert.equal(n,position.count)
  const old=i=>new V(...[0,2,4].map(t=>rami.readInt16LE(pos+i*16+t)/16000))
  for(let i=0;i<n;i++){
    assert(Math.abs(point(normal,i).length()-1)<.01)
    assert(id?vein.getY(i)<=0:vein.getY(i)>=0)
    assert(point(position,i).distanceTo(old(i))<1e-6)
    if(vein.getY(i)===1)lengths.push(point(position,i).distanceTo(point(position,i-5)))
    if(vein.getY(i)===-1)needles++
  }
  const idx=draw.geometry.index.array
  assert.equal(idx.length,triangles*3)
  for(let i=0;i<idx.length;i+=3){
    const a=point(position,idx[i]),b=point(position,idx[i+1]),c=point(position,idx[i+2])
    assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-14,'Collapsed twig triangle')
  }
  pos+=n*16+triangles*6
}
assert.equal(pos,rami.length)
assert.equal(lengths.length,21)
assert.equal(needles,120)
assert(median(lengths)<.15)
console.log('Passo',audit)
console.log('Forks',{count:forkAngles.length,medianAngle:median(forkAngles),maxDrift,rockTriangles:rocks})
console.log('Rami',{buds,leaves:lengths.length,medianBladeMetres:median(lengths),needles})
