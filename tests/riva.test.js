import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import {Riva} from '../src/riva.js'
import {SITE,shoreline} from '../src/riva-sites.js'
import {habitatData} from '../src/nature.js'
import {roadPoint,groundPoint,grade,bank,heading,bridges,tunnels,towns,ranges} from '../src/route.js'
import {cuts} from '../src/verge-ground.js'
import {roadSigns,signPocket} from '../src/sign-sites.js'
import {kits} from '../src/sign-kits.js'
import {profiles} from '../src/fidelity.js'
import {orbitCamera} from '../src/orbit.js'
import {scatter,STRIDE} from '../src/scatter.js'

const playerPos={value:new T.Vector3()}
let riva
test.before(async()=>{
  const saved=globalThis.fetch
  try{
    globalThis.fetch=async p=>{
      assert.equal(p,'./models/pass.bin')
      return new Response(await readFile(new URL('../public/models/pass.bin',import.meta.url)))
    }
    riva=new Riva(await habitatData(),{playerPos})
  }finally{globalThis.fetch=saved}
})

// Intersect the actual XZ point with the mesh. Beyond 32 metres a local
// road projection alone cannot recover the cell containing the anchor.
const stations=new Map()
const vertex=(s,i,side)=>{
  const key=(s*2+(side>0?1:0))*cuts.length+i
  if(!stations.has(key))stations.set(key,groundPoint(s,side*cuts[i]))
  return stations.get(key)
}
function lateralOffset(p,d){
  const at=roadPoint(d)
  return (p.x-at.x)*Math.cos(heading(d))+(p.z-at.z)*Math.sin(heading(d))
}
function beneath(p,d){
  const s=Math.floor(d*.5)*2,side=Math.sign(lateralOffset(p,d))
  const ray=new T.Ray(new T.Vector3(p.x,500,p.z),new T.Vector3(0,-1,0)),hit=new T.Vector3()
  for(let i=1;i<cuts.length;i++){
    const x=vertex(s,i,side),y=vertex(s,i-1,side)
    const a=x.x<y.x?x:y,b=x.x<y.x?y:x
    const c=vertex(s+2,x.x<y.x?i-1:i,side),e=vertex(s+2,x.x<y.x?i:i-1,side)
    if(ray.intersectTriangle(a,b,e,false,hit)||ray.intersectTriangle(b,c,e,false,hit))return hit.y
  }
  return -Infinity
}

test('Lakeside habitat stays planted on the near verge and the extended headland cuts',()=>{
  const p=new T.Vector3(),n=new T.Vector3()
  for(const side of [-1,1]){
    const sample=shoreline(side)
    for(const d of [4.67,23.61,309.55,422.33,517.1,682.85,1090.34,1284.2]){
      for(const a of [6.472,12.67,26.86,31.353,32.847,56.5,124.91,164.14]){
        sample(d,a,p,n)
        assert(n.y>0)
        assert(Math.abs(p.y-beneath(p,d))<.00001)
      }
    }
  }
  let count=0
  for(const rows of riva.sites){
    for(let i=0;i<rows.length;i+=SITE){
      p.fromArray(rows,i+12)
      const d=rows[i+17]
      assert(!ranges(d,bridges,24)&&!ranges(d,tunnels,18)&&!ranges(d,towns,28))
      const ground=beneath(p,d)
      assert(Number.isFinite(ground)&&ground>.32&&ground>p.y,'exposed base at '+d)
      assert(rows[i+16]>0)
      count++
    }
  }
  assert(count>700)
  stations.clear()
})

test('Lakeside shoots, stone and crowns leave the route boards and arrows unobstructed',()=>{
  const b=new T.Box3(),m=new T.Matrix4(),ray=new T.Ray(),hit=new T.Vector3()
  let rays=0
  const boxes=[]
  for(const [id,rows] of riva.sites.entries()){
    // Include the complete masked foliage rectangle and a wind margin.
    // The tips of the fern fan reach beyond the upright meadow grasses.
    for(let j=0;j<rows.length;j+=SITE){
      const frond=Math.floor(rows[j+7])===6
      const extent=id===0?1:id===1?(frond?.786:.715):.501
      b.min.set(-extent,id===0?-1:0,-extent)
      b.max.set(extent,1,extent)
      m.fromArray(rows,j)
      m.elements[3]=m.elements[7]=m.elements[11]=0
      m.elements[15]=1
      boxes.push({d:rows[j+17],bounds:b.clone().applyMatrix4(m).expandByScalar(.062)})
    }
  }
  for(const site of roadSigns){
    if(site.d>1470)break
    const objects=boxes.filter(o=>o.d>site.d-70&&o.d<site.d+20)
    for(const span of [18,30,46]){
      const eye=roadPoint(site.d-span,1.48,1.154)
      for(const board of site.boards){
        const {w,h}=kits[board.kind]
        for(const [x,y] of [[0,0],[-.475,-.463],[.475,-.463],[-.475,.463],[.475,.463]]){
          const target=roadPoint(site.d,site.x,board.h+y*h)
          target.x+=x*w*Math.cos(site.yaw)
          target.z+=x*w*Math.sin(site.yaw)
          const gap=eye.distanceToSquared(target)
          ray.set(eye,target.sub(eye).normalize())
          for(const o of objects){
            if(ray.intersectBox(o.bounds,hit))assert(eye.distanceToSquared(hit)>gap,'sign hidden at '+site.d)
          }
          rays++
        }
      }
    }
  }
  assert(rays>100)
})

function inspect(d,l,wide){
  const view=new T.PerspectiveCamera(wide?54:49.4,1.6,.222,6600)
  const a=heading(d),g=grade(d),z=wide?7.8:5.39
  roadPoint(d,l,-.00117*l*l+.009,playerPos.value)
  view.position.copy(playerPos.value)
  view.position.x-=z*Math.sin(a)
  view.position.z+=z*Math.cos(a)
  view.position.y+=(wide?3.34:2.067)-g*z
  view.rotation.set(Math.atan(g)-(wide?.204:.147),-a-.196*(heading(d+12)-a),bank(d)*.48,'YXZ')
  view.updateMatrixWorld()
  riva.update({last:d,density:1},false,true,view)
  return view
}

test('The gap between the first two birches frames multiple depths of planted shore',()=>{
  const view=inspect(23.61,1.763,true)
  assert.equal(riva.meshes.length,3)
  const bins=[0,0,0]
  for(const [id,m] of riva.meshes.entries()){
    assert(m.visible&&m.layers.mask===1<<7)
    const rows=m.instanceMatrix.array
    const p=new T.Vector3()
    for(let j=0;j<m.count*16;j+=16){
      p.fromArray(rows,j+12)
      const dist=p.distanceTo(playerPos.value)
      p.project(view)
      const x=(p.x+1)*960,y=(1-p.y)*600
      if(x<0||x>681||y<368||y>808||p.z>1)continue
      if(id===1&&dist<55)bins[0]++
      if(id===0&&dist>150)bins[1]++
      if(id===2&&dist>170&&y<592)bins[2]++
    }
  }
  assert(bins.every(n=>n>1),JSON.stringify(bins))
  const versions=riva.meshes.map(m=>m.instanceMatrix.version)
  riva.update({last:23.61,density:1},false,false,view)
  assert.deepEqual(riva.meshes.map(m=>m.instanceMatrix.version),versions)
  inspect(0,1.38,false)
  assert(riva.meshes.every(m=>m.visible))
  // The bridge exit sees the lower planting. Inland, the raised ground
  // can cover this entire band while the upper crowns are still visible.
  inspect(1030,1.38,true)
  assert(riva.meshes.every(m=>m.visible))
  inspect(1130,1.38,true)
  assert(riva.meshes[2].visible)
  inspect(3270,1.38,false)
  assert.equal(riva.root.visible,false)
})

test('The planted horizon follows forward and rear shoulder cuts on a stationary camera',()=>{
  const unpack=v=>(v-Math.floor(v)-.125)*4096
  for(const rows of riva.sites){
    for(let i=0;i<rows.length;i+=SITE){
      assert(Math.abs(unpack(rows[i+7])-rows[i+17])<.005)
    }
  }
  const limits=(d,ahead,back)=>{
    let min=Infinity,max=-Infinity
    for(const mesh of riva.meshes){
      for(let j=7;j<mesh.count*16;j+=16){
        const dist=unpack(mesh.instanceMatrix.array[j])-d
        assert(dist>-back&&dist<ahead)
        min=Math.min(min,dist)
        max=Math.max(max,dist)
      }
    }
    return [min,max]
  }
  inspect(23.61,1.763,true)
  const habitat={last:23.61,density:1,view:{ahead:774}}
  riva.update(habitat,false,false)
  const low=limits(23.61,774,74)
  habitat.view.ahead=1410
  riva.update(habitat,false,false)
  const high=limits(23.61,1410,74)
  assert(high[1]>low[1]+160)
  inspect(517,1.763,true)
  habitat.last=517
  habitat.view.back=467
  riva.update(habitat,true,false)
  const wide=limits(517,1410,467)
  habitat.view.back=298
  riva.update(habitat,true,false)
  const cropped=limits(517,1410,298)
  assert(wide[0]<cropped[0]-80)
  riva.update(habitat,false,false)
  limits(517,1410,74)
})


test('The dry cut and open grove retain small rooted clumps within the same three terrain and canopy draws',()=>{
  const counts=[[0,0],[0,0]],p=new T.Vector3()
  for(let id=0;id<2;id++){
    const rows=riva.sites[id]
    for(let i=0;i<rows.length;i+=SITE){
      const d=rows[i+17]
      p.fromArray(rows,i+12)
      const lateral=lateralOffset(p,d)
      if(d>3&&d<11&&lateral>5.4&&lateral<6.6)counts[0][id]++
      if(d>394&&d<403&&lateral>11&&lateral<20)counts[1][id]++
    }
  }
  for(const [stone,brush] of counts){
    assert(stone>=3&&stone<60)
    assert(brush>=5&&brush<85)
  }
  const view=inspect(0,1.38,false)
  for(const ahead of [774,1410]){
    riva.update({last:0,density:1,view:{ahead}},false,true,view)
    const faces=riva.meshes.reduce((sum,m)=>sum+m.geometry.index.count*m.count/3,0)
    assert.equal(riva.meshes.filter(m=>m.visible).length,3)
    assert(faces<36000)
  }
})


test('The moss and exposed roots register with the actual grove and its protected shoulder',()=>{
  const packet=scatter(7),empty=new Float32Array(0)
  const landscape={get:(kind,i)=>{
    assert.equal(kind,'grove')
    return i===7?packet:empty
  }}
  const d=590,l=1.38,view=profiles[3]
  const camera=new T.PerspectiveCamera(47,1440/810,.222,6600)
  roadPoint(d,l,0,playerPos.value)
  orbitCamera(camera,{d,l},playerPos.value,{azimuth:-.86,pitch:.168,height:1.66,fov:47,radius:5.7})
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  const nature={last:d,density:view.density,view,landscape}
  riva.update(nature,true,true,camera)
  const roots=riva.roots.draw
  assert(roots.visible&&roots.count>=5&&roots.count<roots.instanceMatrix.count)
  const geometry=roots.geometry
  const p=new T.Vector3(),v=new T.Vector3(),m=new T.Matrix4()
  const pos=geometry.attributes.position
  assert(geometry.index.count/3<400)
  let reach=0
  for(let i=0;i<pos.count;i++){
    v.fromBufferAttribute(pos,i)
    const extent=Math.hypot(v.x,v.z)*1.117+.038
    reach=Math.max(reach,extent)
  }
  assert(reach<1.69)
  const trees=new Set()
  for(let i=0;i<packet.length;i+=STRIDE){
    if(packet[i+19]<=4||packet[i+19]===17)trees.add(packet[i+12]+'/'+packet[i+14])
  }
  const bank=[]
  for(let i=0;i<roots.count;i++){
    roots.getMatrixAt(i,m)
    const e=m.elements
    p.fromArray(e,12)
    assert(trees.has(p.x+'/'+p.z))
    const r=reach*Math.max(Math.hypot(e[0],e[2]),Math.hypot(e[8],e[10]))
    // Solve against the centreline independently of the placement cache.
    let at=d
    for(let j=0;j<12;j++){
      roadPoint(at,0,0,v)
      at+=(p.x-v.x)*Math.sin(heading(at))-(p.z-v.z)*Math.cos(heading(at))
    }
    const l=lateralOffset(p,at)
    const edge=Math.abs(l)-r
    assert(edge>5.04&&Math.abs(l)+r<31.4)
    assert.equal(signPocket(at,l,2.52,r),0)
    assert(e[3]+r<27.4)
    if(l<0&&p.distanceTo(playerPos.value)<e[3])bank.push(at)
  }
  assert(bank.some(at=>Math.abs(at-592.53)<.18))
  const version=roots.instanceMatrix.version
  riva.update(nature,true,false,camera)
  assert.equal(roots.instanceMatrix.version,version)
  assert.equal(riva.root.children.length,4)
  // Neither bank of the bridge itself receives detached tree bases.
  roadPoint(829,l,0,playerPos.value)
  riva.update({...nature,last:829},true,true,camera)
  assert(!roots.visible)
})


test('The far canopy fades fully within all six forward and rear terrain budgets',()=>{
  const d=23.61
  roadPoint(d,1.763,0,playerPos.value)
  for(const view of profiles){
    const nature={last:d,density:view.density,view}
    riva.update(nature,true,true)
    const {x,y}=riva.depth.value
    // The vegetation batch advances at 5.5 m, the driver moves up to
    // 4.25 m between radial tests. Both margins must fit inside the cuts.
    assert(x<view.ahead-5.5&&y<view.back-5.5)
    const m=riva.meshes[2]
    let canopies=0
    for(let i=0;i<m.count*16;i+=16){
      const rows=m.instanceMatrix.array
      const span=rows[i+3]
      if(span<400)continue
      assert(span>view.forest*.962&&span<view.forest*1.016)
      // Worst-case smoothstep gradient at a simulated 252 km/h and
      // 60 Hz. Even the shortest orbit transition loses <2% a frame.
      const width=(1-.762)*Math.min(span,x,y)
      assert(1.5*(70/60)/width<.02)
      canopies++
    }
    assert(canopies>20)
  }
})

