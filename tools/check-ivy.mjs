// Static CPU inspection. No browser, renderer, raster or audio device.
// node tools/check-ivy.mjs          representative stations and cuts
// node tools/check-ivy.mjs --all    also sample every ten metres
// node tools/check-ivy.mjs --roots  only check contacts and eligibility
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {crc32,gunzipSync} from 'node:zlib'
import {Triangle,Vector3 as V} from 'three'
import {habitatData,Nature} from '../src/nature.js'
import {LightRig} from '../src/light.js'
import {LENGTH,roadPoint,heading,grade,terrainHeight} from '../src/route.js'
import {loadIvy} from '../src/ivy.js'
import {cuts} from '../src/scatter.js'

const rootsOnly=process.argv.includes('--roots')
const source=await readFile('public/models/pass.bin')
const file=await readFile('public/models/ivy.bin')
const bytes=gunzipSync(file)
const meta=JSON.parse(bytes.subarray(8,8+bytes.readUInt32LE(4)))
const rig=new LightRig({})
const {u}=rig
let host,ivy
const old=globalThis.fetch
try{
  globalThis.fetch=async path=>{
    assert(path==='./models/ivy.bin'||path==='./models/pass.bin')
    return new Response(path.endsWith('ivy.bin')?file:source)
  }
  host=await habitatData()
  ivy=await loadIvy(u)
}finally{globalThis.fetch=old}

const nature=new Nature(host,u)
const {root}=ivy,mesh=root.children[0]
const g=mesh.geometry,idx=g.index.array
const {position,blade,profile,pigment,anatomy,ivyRig}=g.attributes
const rigs=mesh.material.uniforms.ivyRigs.value
const copies=rigs.length/64
const scale=meta.anchor,size=meta.offset
const points=new Array(meta.vertices)
const fields=new Uint8Array(meta.vertices)
const patchID=new Uint8Array(meta.vertices)
const p=new V(),q=new V(),v=new V(),line=new V(),closest=new V()

function guide(id){
  const geom=host[id]
  const pos=geom.attributes.position,faces=geom.index.array
  const result=[]
  for(let i=0;i<faces.length;i+=3){
    const tri=new Triangle()
    tri.a.fromBufferAttribute(pos,faces[i])
    tri.b.fromBufferAttribute(pos,faces[i+1])
    tri.c.fromBufferAttribute(pos,faces[i+2])
    result.push(tri)
  }
  return result
}

function attachments(){
  assert.equal(root.children.length,1)
  assert.equal(mesh.layers.mask,128)
  assert.equal(position.count,meta.vertices*copies)
  assert.equal(idx.length,3*17000)
  assert.equal(meta.hosts.length,4)
  assert.equal(g.index.array.constructor,Uint32Array)
  let offset=0,patches=0,contacts=0,joints=0,furthest=0,rim=0
  for(let id=0;id<11;id++){
    const start=offset
    const n=source.readUInt32LE(offset),ix=source.readUInt32LE(offset+4)
    offset+=8+n*48+ix*4
    if(id<5||id>8)continue
    const spec=meta.hosts[id-5],tris=guide(id)
    assert.equal(crc32(source.subarray(start,offset)),spec.crc,'The rock changed under its growth')
    assert.equal(spec.id,id)
    for(const part of spec.parts){
      const [base,count]=part.vertices
      p.fromArray(part.root)
      const rock=tris[part.face]
      rock.closestPointToPoint(p,q)
      assert(p.distanceTo(q)<.00001,'Unseated plant')
      if(part.type>=6){
        const others=tris.filter(t=>t!==rock&&t.closestPointToPoint(p,closest).distanceTo(p)<.022)
        assert(others.length>0,'Tuft lost its slot in the limestone')
        joints++
      }
      const roots=new Set()
      for(let j=base;j<base+count;j++){
        fields[j]=id
        patchID[j]=part.type
        const basePoint=new V().fromBufferAttribute(position,j).multiplyScalar(1/scale)
        const branch=new V().fromBufferAttribute(blade,j).multiplyScalar(1/size)
        points[j]=[basePoint,branch]
        const normal=new V().fromBufferAttribute(profile,j)
        assert(Math.abs(normal.length()-127)<1.02&&profile.getW(j)<=5)
        assert(pigment.getW(j)>=0&&pigment.getW(j)<=1)
        assert(Math.abs(anatomy.getX(j))<=100&&Math.abs(anatomy.getY(j))<=100)
        for(let i=0;i<copies;i++)assert.equal(ivyRig.getX(i*meta.vertices+j),(id-5)*copies+i)
        const key=basePoint.toArray().join(',')
        if(roots.has(key))continue
        roots.add(key)
        const anchor=basePoint
        let min=Infinity
        for(const tri of tris){
          tri.closestPointToPoint(anchor,closest)
          min=Math.min(min,anchor.distanceToSquared(closest))
        }
        min=Math.sqrt(min)
        assert(min<.0061,'Detached stem along rock '+id+' patch '+part.type)
        furthest=Math.max(furthest,min)
        contacts++
      }
      if(part.type<6)assert(roots.size>5,'Stem too short')
      patches++
    }
  }
  assert.equal(offset,source.length)
  const indices=8+bytes.readUInt32LE(4)+meta.vertices*22
  assert.equal(bytes.length,indices+meta.indices*2)
  const vv=[new V(),new V(),new V()]
  for(let i=0;i<meta.indices;i+=3){
    const face=[0,1,2].map(j=>bytes.readUInt16LE(indices+2*(i+j)))
    const a=face[0]
    for(const j of face)assert(j<meta.vertices&&fields[j]===fields[a]&&patchID[j]===patchID[a])
    for(const gain of [.45,1.21]){
      for(let k=0;k<3;k++){
        const [base,offset]=points[face[k]]
        vv[k].copy(base).addScaledVector(offset,gain)
      }
      v.subVectors(vv[1],vv[0]).cross(q.subVectors(vv[2],vv[0]))
      assert(v.lengthSq()>1e-18,'Collapsed blade at '+a)
    }
    if(profile.getW(a)===1)rim++
  }
  console.log('Original rock contacts',{patches,joints,contacts,maxOffset:+furthest.toFixed(5),
    lobedLeaves:rim/10,archiveBytes:file.length})
}

const reference=new V()
function relative(x,z,d,root=false){
  for(let i=0;i<5;i++){
    roadPoint(d,0,0,reference)
    const a=heading(d)
    const ds=(x-reference.x)*Math.sin(a)-(z-reference.z)*Math.cos(a)
    d+=ds
    if(Math.abs(ds)<.00075)break
  }
  roadPoint(d,0,0,reference)
  const a=heading(d)
  const l=(x-reference.x)*Math.cos(a)+(z-reference.z)*Math.sin(a)
  return root?[d,l]:l
}

function floorHeight(d,l){
  // The host terrain is triangulated on two-metre stations. Interpolate
  // its vertices, not the underlying continuous height function.
  const s=Math.sign(l),a=Math.abs(l),d0=Math.floor(d*.5)*2
  let i=0
  while(cuts[i+1]<a&&i<cuts.length-2)i++
  const j=s===1?i:i+1,k=j+s
  const v=(a-cuts[j])/(cuts[k]-cuts[j]),w=(d-d0)*.5
  const b=terrainHeight(d0,s*cuts[k]),e=terrainHeight(d0+2,s*cuts[j])
  if(v+w<1)return terrainHeight(d0,s*cuts[j])*(1-v-w)+b*v+e*w
  return terrainHeight(d0+2,s*cuts[k])*(v+w-1)+b*(1-w)+e*(1-v)
}

const checks=new Map()
const touched=new Set()
const hits=new Uint32Array(position.count)
const exposed=new Uint32Array(11)
let narrowest=1e6,vertices=0,live=0,deep=0,snow=0
const normal=[],around=[]
const stamps=[]
let passes=0
function station(d,orbit=false,force=true){
  rig.update(d,d/23)
  const a=heading(d),z=orbit?1.83:5.39
  const eye=roadPoint(d,orbit?-.938:1.38,orbit?3.11:2.067)
  eye.x-=Math.sin(a)*z
  eye.z+=Math.cos(a)*z
  eye.y-=grade(d)*z
  u.eyePos.value.copy(eye)
  nature.populate(d,force,orbit,false,{fov:51,aspect:16/9})
  const begin=performance.now()
  ivy.update(nature,d,orbit)
  stamps.push(performance.now()-begin)
  passes++
  const count=root.visible?g.drawRange.count:0
  assert.equal(g.drawRange.start,0)
  assert(count<=51000&&count%3===0)
  if(d>14960&&d<19860){
    assert.equal(count,0,'Unexpected growth in the high pass')
    snow++
  }
  if(!count)return
  const indexVersion=g.index.version
  ivy.update(nature,d,orbit)
  assert.equal(indexVersion,g.index.version,'Static view rebuilt its buffer')
  ;(orbit?around:normal).push([count/3,d])
  const visited=new Set()
  const bySlot=new Map()
  for(let j=0;j<count;j++){
    const id=idx[j]
    assert(id<position.count)
    if(hits[id]===passes)continue
    hits[id]=passes
    const local=id%meta.vertices,slot=ivyRig.getX(id),at=slot*16
    assert.equal(5+Math.floor(slot/copies),fields[local])
    const patch=patchID[local]
    touched.add((fields[local]-5)*11+patch)
    const rate=rigs[at+3]
    assert(rate>=.449&&rate<=1.211)
    const key=slot*11+patch
    if(!visited.has(key)){
      visited.add(key)
      if(!bySlot.has(slot)){
        const source=nature.sets[fields[local]]
        const rows=source.instanceMatrix.array
        let found=false
        for(let k=0;k<source.total;k++){
          if(rows[k*16+12]!==rigs[at+12]||rows[k*16+14]!==rigs[at+14])continue
          for(let index=0;index<16;index++)if(index%4!==3)
            assert.equal(rows[k*16+index],rigs[at+index],'Host matrix mismatch')
          found=true
          break
        }
        assert(found,'Plant missing its boulder')
        bySlot.set(slot,true)
      }
      const tag=rigs[at+12]+','+rigs[at+14]+','+fields[local]+','+patch
      const fresh=!checks.has(tag)
      if(fresh){
        checks.set(tag,true)
        live++
        exposed[patch]++
        const part=meta.hosts[fields[local]-5].parts[patch]
        const [px,py,pz]=part.root
        const cx=rigs[at+12]+rigs[at]*px+rigs[at+4]*py+rigs[at+8]*pz
        const cy=rigs[at+13]+rigs[at+1]*px+rigs[at+5]*py+rigs[at+9]*pz
        const cz=rigs[at+14]+rigs[at+2]*px+rigs[at+6]*py+rigs[at+10]*pz
        const [s,l]=relative(cx,cz,d,true)
        bySlot.set(key+2000,s)
        if(cy<floorHeight(s,l))deep++
      }
      bySlot.set(key+1000,fresh)
    }
    if(rootsOnly||!bySlot.get(key+1000))continue
    const [base,offset]=points[local]
    p.copy(base).addScaledVector(offset,rate)
    const x=rigs[at+12]+rigs[at]*p.x+rigs[at+4]*p.y+rigs[at+8]*p.z
    const y=rigs[at+13]+rigs[at+1]*p.x+rigs[at+5]*p.y+rigs[at+9]*p.z
    const z=rigs[at+14]+rigs[at+2]*p.x+rigs[at+6]*p.y+rigs[at+10]*p.z
    assert(Number.isFinite(x+y+z))
    assert(!(-z>=14460&&-z<=18890&&y>=291),'Plant in a snow patch')
    const l=relative(x,z,bySlot.get(key+2000))
    assert(Math.abs(l)>4.598,'Road clearance '+Math.abs(l)+' at '+d)
    narrowest=Math.min(narrowest,Math.abs(l))
    vertices++
  }
}

function report(){
  assert(normal.length&&around.length&&snow&&live)
  assert.equal(deep,0)
  for(const [name,rows] of [['Chase',normal],['Orbit',around]]){
    rows.sort((a,b)=>a[0]-b[0])
    const median=rows[Math.floor(rows.length/2)][0],peak=rows.at(-1)
    assert(peak[0]<=17000)
    if(name==='Chase')assert(median>=3000&&median<8100)
    console.log(name,{median,max:peak[0],maxAt:peak[1],active:rows.length})
  }
  stamps.sort((a,b)=>a-b)
  console.log('Survey',{samples:passes,highPass:snow,distinctPatches:touched.size,placed:live,
    byType:[...exposed],buriedRoots:deep,testedVertices:vertices,minLateral:rootsOnly?null:+narrowest.toFixed(3),
    medianUpdateMs:+stamps[Math.floor(.5*stamps.length)].toFixed(3)})
}

attachments()
for(let d=0;d<120;d+=3.28)station(d,false,false)
const step=process.argv.includes('--all')?10:133
for(let d=0;d<=LENGTH;d+=step){
  station(d)
  if(step===133||d%80===0)station(d,true)
}
report()
