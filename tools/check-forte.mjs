// Static checks for Rocca dell'Airone. No renderer or browser is opened.
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {Box3,Camera,Ray,Texture,TextureLoader,Vector3 as V} from 'three'
import {loadForte} from '../src/forte.js'
import {roadData} from '../src/road.js'
import {CHUNK,LENGTH,roadPoint} from '../src/route.js'

const raw=await readFile('public/models/forte.bin')
const blob=gunzipSync(raw)
assert.equal(blob.subarray(0,4).toString(),'FOR1')
const meta=JSON.parse(blob.subarray(8,8+blob.readUInt32LE(4)))
const webp=await readFile('public/surface/forte.webp')
assert.equal(webp.subarray(8,16).toString(),'WEBPVP8X')
assert.equal(webp.readUIntLE(24,3)+1,1536)
assert.equal(webp.readUIntLE(27,3)+1,1536)
assert(webp[20]&16)
const uniforms={dusk:{value:0}}

// Isolate the importer in this Node process, supplying bytes from the
// local export and a texture placeholder for WebGL-independent checks.
async function open(){
  const original=globalThis.fetch,method=TextureLoader.prototype.loadAsync
  globalThis.fetch=async url=>{
    assert.equal(url,'./models/forte.bin')
    return new Response(raw)
  }
  TextureLoader.prototype.loadAsync=async url=>{
    assert.equal(url,'./surface/forte.webp')
    return new Texture()
  }
  try{return await loadForte(uniforms)}
  finally{
    globalThis.fetch=original
    TextureLoader.prototype.loadAsync=method
  }
}

const fort=await open(),root=fort.root
root.updateMatrixWorld(true)
assert.equal(root.children.length,1)
const mesh=root.children[0],g=mesh.geometry
const {position,profile,course,finish,tier}=g.attributes
const idx=g.index.array
const world=i=>new V().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
const local=i=>new V().fromBufferAttribute(position,i)
const cover=mesh.material.uniforms.coverage.value
const extent=new Box3()
const surfaceWorld=[]
function source(i){
  return Object.entries(meta.groups).find(([, [a,n]])=>i>=a&&i<a+n)?.[0]
}

function geometry(){
  const n=position.count
  assert(n===meta.count&&n<65536)
  assert(profile.count===n&&course.count===n&&finish.count===n&&tier.count===n)
  assert(idx.length===meta.indexCounts[2]&&idx.length%3===0&&idx.length<75000)
  const used=new Uint8Array(n)
  let direct=0,shadow=0,dusk=0,exposed=0,day=0
  for(let i=0;i<n;i++){
    const p=world(i),normal=new V().fromBufferAttribute(profile,i)
    assert(Number.isFinite(p.lengthSq())&&Math.abs(normal.length()-127)<1.001)
    if(p.y>0)extent.expandByPoint(p)
    const bits=finish.getW(i),id=profile.getW(i)
    assert(id>=0&&id<96)
    if((id%32)>=8&&(id%32)<=15){
      const x=course.getX(i),y=course.getY(i)
      assert(x>=0&&x<=meta.uvUnits&&y>=0&&y<=meta.uvUnits,source(i))
    }
    if(id===0||id===1||id===2||id===5){
      if(bits&64)day++
      if(bits&128)dusk++
      if((bits&63)<=24)shadow++
      if((bits&63)>=55)exposed++
      if((bits&192)===192)direct++
    }
  }
  assert(day>dusk&&direct>500&&shadow>50&&exposed>500)
  for(let j=0;j<idx.length;j+=3){
    const i=idx[j],s=idx[j+1],t=idx[j+2]
    used[i]=used[s]=used[t]=1
    assert(i<n&&s<n&&t<n)
    const a=local(i),b=local(s),c=local(t)
    const normal=new V().fromBufferAttribute(profile,i)
    const face=b.sub(a).cross(c.sub(a))
    assert(face.lengthSq()>1e-14,'Degenerate triangle in '+source(i))
    assert(face.dot(normal)>0,'Reversed normal in '+source(i)+' at '+i+' '+s+' '+t)
    const code=profile.getW(i)
    assert(code===profile.getW(s)&&code===profile.getW(t))
    const band=j<meta.indexCounts[0]?0:j<meta.indexCounts[1]?1:2
    assert([i,s,t].every(k=>tier.getX(k)===band))
    if([0,1,2,3,4,5,7].includes(code))surfaceWorld.push([world(i),world(s),world(t)])
  }
  assert(!used.includes(0))
  console.log('Geometry',{parts:Object.keys(meta.groups).length,vertices:n,triangles:meta.indexCounts.map(x=>x/3),
    day,dusk,shadow,exposed,files:raw.length+webp.length})
}

function roots(){
  const specimens=[]
  const hit=new V(),ray=new Ray(new V(),new V(0,-1,0))
  for(let i=0;i<position.count;i++){
    if(profile.getW(i)!==13)continue
    for(let j=0;j<12;j++)assert.equal(profile.getW(i+j),13)
    const base=world(i).lerp(world(i+1),.5)
    const top=world(i+2).lerp(world(i+3),.5)
    base.lerp(top,.071/1.071)
    assert(top.y>base.y+3.)
    specimens.push([source(i),base,top])
    i+=11
  }
  for(const [name,base,top] of specimens){
    ray.origin.copy(base)
    ray.origin.y=101.
    let nearest=Infinity,highest=-Infinity
    for(const [a,b,c] of surfaceWorld){
      if(ray.intersectTriangle(a,b,c,false,hit)){
        nearest=Math.min(nearest,Math.abs(hit.y-base.y))
        highest=Math.max(highest,hit.y)
      }
    }
    assert(nearest<.165,'Unrooted cypress in '+name+' at '+base.toArray()+' gap '+nearest)
    assert(highest<top.y,'Buried cypress in '+name+' at '+base.toArray())
  }
  console.log('Planted cypresses',specimens.length)
}

function layers(){
  assert(mesh.layers.isEnabled(1)&&mesh.layers.isEnabled(5)&&mesh.layers.isEnabled(6))
  assert(!mesh.layers.isEnabled(0)&&!mesh.layers.isEnabled(3))
  const cam=new Camera(),base=meta.indexCounts[0]
  const seen=new Set()
  let draws=0
  for(let d=0;d<=LENGTH;d+=4){
    uniforms.dusk.value=(d%159)/159
    fort.update(d,d/23.)
    if(!root.visible)continue
    cam.position.copy(roadPoint(d,1.38,2.067))
    cam.updateMatrixWorld(true)
    // Only the range/visibility callback is evaluated, without a renderer.
    for(const k of [1,5,6,7]){
      cam.layers.set(k)
      mesh.onBeforeRender(null,null,cam)
      const n=g.drawRange.count
      assert(meta.indexCounts.includes(n))
      if(k!==7)assert.equal(n,base)
      else{
        seen.add(n)
        if(cover.x>0)draws++
        if(d>2960&&d<3130)assert.equal(n,meta.indexCounts[2])
      }
      assert(cover.toArray().every(v=>v>=0&&v<=1))
    }
    const p=mesh.material.uniforms.hands.value
    assert(Math.abs(Math.hypot(p.x,p.y)-1)<1e-6&&Math.abs(Math.hypot(p.z,p.w)-1)<1e-6)
  }
  assert(seen.size===3)
  console.log('Passes',{mainCalls:1,reflectionTriangles:base/3,activeMetres:draws*4})
}

const terrain=[]
function channel(){
  // Compute an east/west separation bound for visible terrain, including
  // intersections of the actual road-side triangles with the water plane.
  let edge=Infinity
  const roadBand=extent.clone()
  roadBand.expandByScalar(1.)
  for(let start=35*CHUNK;start<47*CHUNK;start+=CHUNK){
    for(const {name,packet} of roadData(start)){
      if(name!=='hill'&&name!=='road')continue
      const {position:p,index}=packet
      for(let j=0;j<index.length;j+=3){
        const [a,b,c]=[0,1,2].map(i=>new V().fromArray(p,index[j+i]*3))
        if(Math.max(a.y,b.y,c.y)<0)continue
        terrain.push([a,b,c])
        if(Math.max(a.z,b.z,c.z)<roadBand.min.z||Math.min(a.z,b.z,c.z)>roadBand.max.z)continue
        for(const [v,w] of [[a,b],[b,c],[c,a]]){
          if(v.y>=0)edge=Math.min(edge,v.x)
          if(v.y*w.y<0)edge=Math.min(edge,v.x+(w.x-v.x)*v.y/(v.y-w.y))
        }
      }
    }
  }
  let east=-Infinity
  for(let i=0;i<position.count;i++)east=Math.max(east,world(i).x)
  assert(Number.isFinite(edge)&&edge-east>10,'Shore too close '+(edge-east))
  console.log('Minimum clear water to mainland',(edge-east).toFixed(2)+' m')
}

async function neighbours(){
  let bytes=await readFile('public/models/lago.bin')
  if(bytes[0]===31)bytes=gunzipSync(bytes)
  let k=0
  function uint(){k+=4;return bytes.readUInt32LE(k-4)}
  assert.equal(uint(),0x4f47414c)
  const count=uint()
  let margin=Infinity
  const p=new V(),box=extent.clone().expandByScalar(5.)
  for(let i=0;i<count;i++){
    const pole=uint()|0,m=uint()
    for(let j=0;j<m;j++){
      const n=uint(),l=uint()
      if(Math.abs(pole-3172)<5000){
        for(let v=0;v<n;v++){
          const a=k+v*6
          const y=.125*bytes.readInt16LE(a+2)
          if(y<0)continue
          p.set(.125*bytes.readInt16LE(a)-2048,y,.125*bytes.readInt16LE(a+4)-pole)
          margin=Math.min(margin,box.distanceToPoint(p))
        }
      }
      k+=n*13+l*2
    }
  }
  assert.equal(k,bytes.length)
  assert(margin>10)
  console.log('Nearest existing lake asset',(margin+5).toFixed(2)+' m')
}

function sightlines(){
  const ray=new Ray(),hit=new V()
  let clear=0,rays=0
  for(let d=2960;d<=3128;d+=12){
    ray.origin.copy(roadPoint(d,1.38,2.067))
    for(const p of [new V(-5.84,55.632,.65),new V(-26.43,58.4,7.81),new V(29,43,10),new V(15,35,27.)]){
      p.applyMatrix4(mesh.matrixWorld)
      ray.direction.copy(p).sub(ray.origin).normalize()
      const length=ray.origin.distanceTo(p)
      rays++
      const blocked=terrain.some(([a,b,c])=>ray.intersectTriangle(a,b,c,false,hit)&&ray.origin.distanceTo(hit)<length)
      if(!blocked)clear++
    }
  }
  assert(clear/rays>.88)
  console.log('Terrain-clear sight lines from viaduct',clear+'/'+rays)
}

geometry()
roots()
layers()
channel()
await neighbours()
sightlines()
