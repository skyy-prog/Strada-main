// Static CPU-only checks. No browser, canvas or renderer is required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {BufferAttribute,BufferGeometry,DoubleSide,Euler,Mesh,MeshBasicMaterial,Quaternion,Raycaster,Vector3} from 'three'
import {loadObservatory} from '../src/osservatorio.js'
import {roadData} from '../src/road.js'
import {readSurvey} from '../src/bridges.js'
import {bank,CHUNK,grade,heading,roadPoint} from '../src/route.js'
import {scatter,STRIDE} from '../src/scatter.js'

const data=readFileSync(new URL('../public/models/osservatorio.bin',import.meta.url))
const original=globalThis.fetch
async function openSite(){
  globalThis.fetch=async p=>{
    assert.equal(p,'./models/osservatorio.bin')
    return new Response(data)
  }
  try{return await loadObservatory({})}finally{globalThis.fetch=original}
}
const {root,update}=await openSite()
assert.equal(root.children.length,1)
const mesh=root.children[0]
const {geometry,material}=mesh
const {position,normal,finish}=geometry.attributes
const {obsRest,obsLens,obsDrive,obsShutter}=material.uniforms
const idx=geometry.index.array
const code=i=>Math.round(finish.getW(i)*255)
const phase=i=>Math.floor(code(i)/16)
const kind=i=>code(i)%16
assert.equal(mesh.layers.mask,1)
assert.equal(geometry.groups.length,0)
assert.equal(idx.length%3,0)
assert.ok(idx.length<=45000)
assert.equal(data.length,44+14*position.count+idx.length*2)
assert.equal(position.count,normal.count)
assert.equal(position.count,finish.count)
assert.ok(!root.visible)
update(18122,6)
assert.ok(root.visible)
const drive=obsDrive.value.clone()
update(24000,7)
assert.ok(!root.visible&&obsDrive.value.equals(drive))
update(0,7)
assert.ok(!root.visible)
update(18234,0)

function turn(p,a,b,c,s){
  const x=p[a],z=p[b]
  p[a]=x*c+z*s
  p[b]=-x*s+z*c
}
function unbind(p){
  const rest=obsRest.value
  turn(p,'x','z',rest.x,-rest.y)
  p.y-=rest.z
  return p
}
function posed(p,id){
  const drive=obsDrive.value
  if(id===2)turn(p,'y','z',drive.z,drive.w)
  if(id===3)p.x+=obsShutter.value
  if(id===4)p.x-=obsShutter.value
  turn(p,'x','z',drive.x,drive.y)
  p.y+=obsRest.value.z
  return p
}
function clearance(p){
  let d=18234
  const centre=new Vector3()
  for(let i=0;i<6;i++){
    roadPoint(d,0,0,centre)
    d+=(p.x-centre.x)*Math.sin(heading(d))-(p.z-centre.z)*Math.cos(heading(d))
  }
  roadPoint(d,0,0,centre)
  return (centre.x-p.x)*Math.cos(heading(d))+(centre.z-p.z)*Math.sin(heading(d))
}

const a=new Vector3(),b=new Vector3(),c=new Vector3(),moving=[]
let near=Infinity
for(let i=0;i<position.count;i++){
  const joint=phase(i)
  assert.ok(joint<=4&&kind(i)<=11)
  assert.ok(Math.abs(a.fromBufferAttribute(normal,i).length()-1)<.01)
  assert.ok(a.fromBufferAttribute(position,i).length()<60)
  if(joint){
    const unposed=unbind(a.clone())
    assert.ok(posed(unposed.clone(),joint).distanceTo(a)<1e-6)
    moving.push([i,joint,unposed])
  }else near=Math.min(near,clearance(a.applyMatrix4(mesh.matrixWorld)))
}
assert.ok(near>5.45)
for(let i=0;i<idx.length;i+=3){
  a.fromBufferAttribute(position,idx[i])
  b.fromBufferAttribute(position,idx[i+1]).sub(a)
  c.fromBufferAttribute(position,idx[i+2]).sub(a)
  assert.ok(b.cross(c).lengthSq()>1e-12)
  assert.equal(code(idx[i]),code(idx[i+1]))
  assert.equal(code(idx[i]),code(idx[i+2]))
}

// Measure the full drive cycle including the shortest slit width and the
// altitude extremes. Clearances are local to the azimuth bearing.
let widest=0,lowest=Infinity,narrowest=Infinity,shellClearance=Infinity
for(let t=0;t<=30;t+=.25){
  update(18234,t)
  const d=obsDrive.value
  assert.ok(Math.abs(Math.atan2(d.y,d.x)-(.31+.292*Math.sin(t*Math.PI/15)))<1e-5)
  assert.ok(Math.abs(Math.atan2(d.w,d.z)-.174*Math.sin(t*Math.PI/7.5))<1e-5)
  assert.ok(Math.abs(obsShutter.value-.176*(1-Math.cos(t*Math.PI/7.5)))<1e-5)
  for(const [,id,original] of moving){
    if(id===1)continue
    const p=posed(a.copy(original),id)
    p.y-=obsRest.value.z
    turn(p,'x','z',d.x,-d.y)
    const r=p.length()
    if(id===2&&r>6.04){
      widest=Math.max(widest,Math.abs(p.x))
      lowest=Math.min(lowest,p.y)
    }
    if(id===3||id===4){
      assert.ok(id===3?p.x<0:p.x>0)
      narrowest=Math.min(narrowest,Math.abs(p.x))
      shellClearance=Math.min(shellClearance,r-6.68)
    }
  }
}
assert.ok(narrowest-widest>.34&&lowest>.78&&shellClearance>.05)

// Use the actual road packets, viaduct geometry and estimated tree crowns.
const mat=new MeshBasicMaterial({side:DoubleSide})
const hills=[],objects=[mesh],canopy=[]
for(let index=Math.floor(17970/CHUNK);index*CHUNK<18360;index++){
  for(const {name,packet:p} of roadData(index*CHUNK)){
    const g=new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(p.position,3))
    g.setIndex(new BufferAttribute(p.index,1))
    g.computeBoundingBox()
    const m=new Mesh(g,mat)
    objects.push(m)
    if(name==='hill')hills.push(m)
  }
  const plants=scatter(index)
  for(let i=0;i<plants.length;i+=STRIDE){
    const type=plants[i+19]
    if(type>4&&(type!==17||!plants[i+11]))continue
    canopy.push({
      x:plants[i+12],y:plants[i+13],z:plants[i+14],
      radius:type===17?plants[i]*.32:Math.hypot(plants[i],plants[i+2])*[5.4,5.8,4.7,3.8,1.31][type],
      h:type===17?plants[i+5]:plants[i+5]*[17.37,17.39,20.26,20.5,14.92][type],
    })
  }
}
const raw=readFileSync(new URL('../public/models/bridges.bin',import.meta.url))
const bin=raw[0]===31?gunzipSync(raw):raw
const decks=readSurvey(bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength),mat)
decks.update(18070)
decks.root.updateMatrixWorld(true)
const viaduct=decks.root.children.find(row=>row.name==='Viaduct 17832')
assert.ok(viaduct)
objects.push(...viaduct.children)

// Every wall reaches below the bank and the landing meets the verge.
function floor(x,y){
  const p=new Vector3(x,60,-y).applyMatrix4(mesh.matrixWorld)
  const ray=new Raycaster(p,new Vector3(0,-1,0),0,455)
  return ray.intersectObjects(hills)[0].point.y-root.position.y
}
for(const [x,y] of [[-4.463,-11.634],[6.379,-11.634],[12.391,-7.545],[12.391,8.589],
                    [8.468,10.946],[-5.347,10.946],[-9.827,5.772],[-9.827,-6.228]]){
  const h=floor(x,y)
  assert.ok(h<0&&h>(x< -7?-44:x<1?-26:-14))
}
for(const y of [-1.934,-4.126,-6.311]){
  assert.ok(floor(14.812,y)>.11)
  assert.ok(floor(12.391,y)<0)
}

function camera(d,mode=0,speed=0,l=1.42){
  const [offset,height,tip,fov,lead]=[
    [5.39,2.067,.147,49.4,.196],
    [7.8,3.34,.204,54,.196],
    [.18,1.105,.054,64,.04],
  ][mode]
  const angle=heading(d),g=grade(d),da=angle+lead*(heading(d+12+speed*8)-angle)
  const z=offset+(mode===2?0:speed*.28)
  const half=Math.tan((fov+speed*6)*Math.PI/360)
  const eye=roadPoint(d,l,.009-.00117*l*l+height-g*z)
  eye.x-=Math.sin(angle)*z
  eye.z+=Math.cos(angle)*z
  const orientation=new Euler(Math.atan(g)-tip,-da,bank(d)*.48,'YXZ')
  const rot=new Quaternion().setFromEuler(orientation).invert()
  const ray=new Raycaster()
  return target=>{
    const v=target.clone().applyMatrix4(mesh.matrixWorld).sub(eye)
    const view=v.clone().applyQuaternion(rot)
    const W=.5-view.x/(2*view.z*half*16/9),H=.5+view.y/(2*view.z*half)
    if(W<.02||W>.98||H<.03||H>.65||view.z>0)return -1
    const dist=Math.hypot(v.x,v.z)
    for(const tree of canopy){
      const x=tree.x-eye.x,z=tree.z-eye.z
      const t=(x*v.x+z*v.z)/(dist*dist)
      const off=Math.abs(x*v.z-z*v.x)/dist
      const h=eye.y+t*v.y-tree.y
      if(t<0||t>1||h<0||h>tree.h)continue
      if(off<tree.radius*Math.min(1,.28+h*1.1/tree.h))return -1
    }
    ray.set(eye,v.clone().normalize())
    ray.far=v.length()+.597
    const first=ray.intersectObjects(objects)[0]
    return first?.object===mesh?kind(first.face.a):-1
  }
}

// Reproduce the vertex transform in memory for the line-of-sight queries.
const polar=(r,a,h)=>new Vector3(r*Math.sin(a),h,r*Math.cos(a))
const samples=[18074,18090,18106,18122,18138,18154,18170,18186]
for(const time of [0,3.75,7.5,18.75,22.5]){
  update(18112,time)
  for(const [i,id,original] of moving){
    const v=posed(a.copy(original),id)
    position.setXYZ(i,v.x,v.y,v.z)
  }
  const objective=new Vector3(0,0,9.224)
  turn(objective,'y','z',obsLens.value.x,-obsLens.value.y)
  posed(objective,2)
  for(const d of samples){
    const probe=camera(d)
    assert.equal(probe(objective),6,'Obscured objective at '+d+' m, '+time+' s')
    if(time===0){
      assert.equal(probe(polar(6.949,Math.PI/8,5.59)),7,'Obscured compass')
      assert.equal(probe(new Vector3(8.037,5.223,3.911)),10,'Obscured wing')
      for(let j=0;j<12;j++){
        const plate=probe(polar(7.563,Math.PI/8+(j-5.5)*.084,8.35))
        assert.ok(plate===0||plate===3,'Obscured letter '+j)
      }
    }
    assert.equal(camera(d,1,.31)(objective),6,'Obscured high chase view')
    assert.equal(camera(d,2,.31)(objective),6,'Obscured from the driver eye position')
  }
}
console.log(position.count,'vertices,',idx.length/3,'triangles,',data.length,'bytes')
console.log('Closest centreline offset',near.toFixed(3),'m, moving slit clearance',(narrowest-widest).toFixed(3),'m')
console.log('Clear lens rays at both chase and driver eye positions across all five tested poses at',samples.join(', '),'m')
