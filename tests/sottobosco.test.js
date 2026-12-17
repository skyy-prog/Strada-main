import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadSottobosco} from '../src/sottobosco.js'
import {crowns,tips} from '../src/underplant.js'
import {CHUNK,roadPoint,heading,grade,creekHead} from '../src/route.js'
import {cascadeClearing} from '../src/falls-site.js'
import {scatter,STRIDE} from '../src/scatter.js'

async function readPlants(){
  const original=globalThis.fetch
  const playerPos={value:new T.Vector3()}
  try{
    globalThis.fetch=async url=>{
      assert.equal(url,'./models/sottobosco.bin')
      return new Response(await readFile(new URL('../public/models/sottobosco.bin',import.meta.url)))
    }
    const plants=await loadSottobosco({playerPos})
    return {...plants,playerPos:playerPos.value}
  }finally{globalThis.fetch=original}
}
const world=()=>{
  const cache=new Map()
  return {get(key,index){
    assert.equal(key,'grove')
    if(!cache.has(index))cache.set(index,scatter(index))
    return cache.get(index)
  }}
}
const triangles=draw=>draw.reduce((n,m)=>n+m.count*m.geometry.index.count/3,0)

test('Blender specimens fit their terrain footprints with real folded blades and one shared opaque shader',async()=>{
  const {draw}=await readPlants()
  assert.equal(draw.length,3)
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  for(const [id,m] of draw.entries()){
    assert.equal(m.material,draw[0].material)
    assert.equal(m.material.transparent,false)
    assert.equal(m.layers.mask,1<<7)
    const {index,attributes:{position:p,normal:n,rib,tissue}}=m.geometry
    assert(index.count>720&&index.count<1200)
    const cell=new Set()
    let roots=0
    for(let i=0;i<p.count;i++){
      a.fromBufferAttribute(p,i)
      b.fromBufferAttribute(n,i)
      assert(Math.abs(b.length()-1)<.01)
      assert(a.y<tips[id]&&Math.hypot(a.x,a.z)<crowns[id])
      if(a.y<-.04)roots++
      assert(rib.getX(i)>=-1&&rib.getX(i)<=1)
      cell.add(Math.round(255*tissue.getW(i)))
    }
    assert(roots>10)
    assert(cell.has(id+2))
    if(id===2)assert(cell.has(5)&&cell.has(6))
    for(let j=0;j<index.count;j+=3){
      a.fromBufferAttribute(p,index.getX(j))
      b.fromBufferAttribute(p,index.getX(j+1))
      c.fromBufferAttribute(p,index.getX(j+2))
      assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-16)
    }
  }
})

test('Creek thickets stay loaded through a survey interval, scale with quality and clear the bridge deck',async()=>{
  const {update,draw,playerPos}=await readPlants()
  const nature={last:5230,density:1,landscape:world()}
  roadPoint(nature.last,1.38,0,playerPos)
  update(nature)
  const full=triangles(draw)
  assert(full>25000&&full<45000)
  const visible=new Set()
  for(const m of draw){
    assert(m.visible&&m.count<m.instanceMatrix.count)
    const buf=m.instanceMatrix.array
    for(let j=0;j<m.count*16;j+=16)visible.add(buf[j+12]+','+buf[j+14])
  }
  const snapshots=draw.map(m=>m.instanceMatrix.version)
  roadPoint(nature.last+2.6,1.41,0,playerPos)
  update(nature)
  assert.deepEqual(draw.map(m=>m.instanceMatrix.version),snapshots)
  const chunk=Math.floor(nature.last/CHUNK)
  for(const index of [chunk-1,chunk,chunk+1]){
    const data=nature.landscape.get('grove',index)
    for(let i=0;i<data.length;i+=STRIDE){
      if(data[i+19]<24||data[i+19]>26)continue
      const x=data[i+12],z=data[i+14]
      if(Math.hypot(x-playerPos.x,z-playerPos.z)<14)assert(visible.has(x+','+z))
    }
  }
  roadPoint(nature.last+4.5,1.4,0,playerPos)
  update(nature)
  assert(draw.every((m,i)=>m.instanceMatrix.version>snapshots[i]))
  nature.density=.68
  update(nature)
  assert(triangles(draw)>0&&triangles(draw)<full*.76)
  nature.density=1
  update(nature,true)
  assert(triangles(draw)>full)
  nature.last=9090
  roadPoint(nature.last,1.38,0,playerPos)
  update(nature,true)
  assert.equal(triangles(draw),0)
  assert(draw.every(m=>!m.visible))
  nature.last=5230
  roadPoint(nature.last,1.38,0,playerPos)
  update(nature)
  assert.equal(triangles(draw),full)
})

test('Camera culling preserves every visible blade through turns, view cuts and changes in aspect',async()=>{
  const {update,draw,playerPos}=await readPlants()
  const nature={last:5230,density:1,landscape:world()}
  const camera=new T.PerspectiveCamera(54,16/9,.222,6600)
  const frustum=new T.Frustum(),matrix=new T.Matrix4(),point=new T.Vector3()
  const key=(a,k)=>a[k+12]+','+a[k+14]
  roadPoint(5230,1.38,0,playerPos)
  update(nature,true)
  const full=triangles(draw)
  const packet=draw.map(m=>m.instanceMatrix.array.slice(0,m.count*16))

  function inspect(d,yaw,aspect,fov,z,h){
    roadPoint(d,1.38,0,playerPos)
    const a=heading(d)+yaw
    camera.aspect=aspect
    camera.fov=fov
    camera.position.copy(playerPos)
    camera.position.x-=z*Math.sin(a)
    camera.position.z+=z*Math.cos(a)
    camera.position.y+=h-z*grade(d)
    camera.rotation.set(Math.atan(grade(d))-.147,-a,0,'YXZ')
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    update(nature,false,false,camera)
    for(const [id,m] of draw.entries()){
      const source=packet[id],active=new Set(),p=m.geometry.attributes.position
      for(let k=0;k<m.count*16;k+=16)active.add(key(m.instanceMatrix.array,k))
      for(let k=0;k<source.length;k+=16){
        if(active.has(key(source,k)))continue
        const distance=Math.hypot(source[k+12]-playerPos.x,source[k+14]-playerPos.z)
        const end=source[k+3],t=T.MathUtils.smoothstep(distance,.626*end,end)
        if(t===1)continue
        matrix.fromArray(source,k)
        matrix.elements[3]=matrix.elements[7]=matrix.elements[11]=0
        matrix.elements[15]=1
        for(let i=0;i<p.count;i++){
          point.fromBufferAttribute(p,i).multiplyScalar(1-t).applyMatrix4(matrix)
          assert(!frustum.containsPoint(point),m.name+' missing at '+d)
        }
      }
    }
    return triangles(draw)
  }
  const chase=inspect(5230,0,16/9,54,7.8,3.34)
  assert(chase>0&&chase<.73*full)
  const versions=draw.map(m=>m.instanceMatrix.version)
  inspect(5230.4,.007,16/9,54.1,7.8,3.34)
  assert.deepEqual(draw.map(m=>m.instanceMatrix.version),versions)
  inspect(5232.7,.1,16/9,56,7.8,3.34)
  const cockpit=inspect(5232.7,.03,16/9,64,.18,1.1)
  assert(cockpit>0&&cockpit<chase)
  inspect(5232.7,-.04,.625,58,5.39,2.1)
  inspect(5232.7,1.47,2.4,64,.18,1.1)
  inspect(5232.7,Math.PI,16/9,54,5.39,2.1)
  inspect(5231.4,0,16/9,54,7.8,3.34)
  roadPoint(5230,1.38,0,playerPos)
  update(nature,true,false,camera)
  assert.equal(triangles(draw),full)
})

test('Fern and willowherb colonies follow the opposite waterline and leave the waterfall clear',async()=>{
  const {update,draw,playerPos}=await readPlants()
  const nature={last:0,density:1,landscape:world()}
  const base=new T.Vector3()
  for(const d of [4090,5238]){
    nature.last=d
    roadPoint(d,1.38,0,playerPos)
    update(nature)
    const species=new Set()
    let shoreline=0
    for(const [id,m] of draw.entries()){
      const data=m.instanceMatrix.array
      for(let k=0;k<m.count*16;k+=16){
        const x=data[k+12],y=data[k+13],z=data[k+14]
        let station=d
        for(let i=0;i<4;i++){
          const a=heading(station)
          roadPoint(station,0,0,base)
          station+=(x-base.x)*Math.sin(a)-(z-base.z)*Math.cos(a)
        }
        roadPoint(station,0,0,base)
        const lateral=(x-base.x)*Math.cos(heading(station))+(z-base.z)*Math.sin(heading(station))
        assert(!cascadeClearing(station,lateral))
        if(lateral<7.7||station<d||station>d+14||id===1)continue
        const rise=y-creekHead(station)
        if(rise<-.115||rise>.57)continue
        species.add(id)
        shoreline++
      }
    }
    assert(shoreline>=3)
    assert(species.has(0)&&species.has(2))
  }
})

