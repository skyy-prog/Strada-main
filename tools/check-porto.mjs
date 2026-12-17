// CPU-only survey. No canvas, renderer or browser is created.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferGeometry,BufferAttribute,DoubleSide,Euler,Mesh,MeshBasicMaterial,Quaternion,Raycaster,Vector3} from 'three'
import {loadPorto} from '../src/porto.js'
import {roadData} from '../src/road.js'
import {roadPoint,heading,grade,bank,CHUNK} from '../src/route.js'
import {scatter,STRIDE} from '../src/scatter.js'

const data=readFileSync(new URL('../public/models/porto.bin',import.meta.url))
const original=globalThis.fetch
let port
try {
  globalThis.fetch=async p=>{
    assert.equal(p,'./models/porto.bin')
    return new Response(data)
  }
  port=await loadPorto({})
}finally{globalThis.fetch=original}

const {root,update}=port
assert.equal(root.children.length,1)
const mesh=root.children[0]
const {geometry,material}=mesh
const {position,normal,finish,rig}=geometry.attributes
const faces=geometry.index.array
assert.equal(mesh.layers.mask,1<<6)
assert.equal(geometry.groups.length,0)
assert.equal(data.length,28+20*position.count+2*faces.length)
assert.ok(faces.length%3===0&&faces.length<=45000)
assert.ok(position.count<65536)
assert.equal(position.count,normal.count)
assert.equal(position.count,rig.count)
assert.equal(position.count,finish.count)
assert.equal(root.visible,false)
update(8720,1.56)
assert.ok(root.visible)
const motions=material.uniforms.moorings.value
assert.equal(motions.length,9)
assert.equal(motions[0].length(),0)
const heights=motions.map(q=>q.x)
update(0,20)
assert.ok(!root.visible)
assert.deepEqual(motions.map(q=>q.x),heights)
update(24000,30)
assert.ok(!root.visible)
for(let t=0;t<45;t+=.25){
  update(8720,t)
  for(const [id,q] of motions.entries()){
    if(id===0)assert.equal(q.length(),0)
    else assert.ok(Math.abs(q.x)<.133&&Math.abs(q.y)<.015&&Math.abs(q.z)<.021)
  }
}
assert.equal(new Set(motions.map(q=>q.x)).size,9)
const count=new Uint32Array(9)
const fixed=new Uint32Array(9)
const keel=Array.from({length:9},()=>({x:NaN,z:NaN,low:Infinity,high:-Infinity}))
const surfaces=new Set()
const a=new Vector3(),b=new Vector3(),c=new Vector3()
for(let i=0;i<position.count;i++){
  const id=rig.getZ(i),w=rig.getW(i),kind=Math.round(finish.getW(i)*255)
  assert.ok(a.fromBufferAttribute(position,i).length()<112)
  assert.ok(Math.abs(a.fromBufferAttribute(normal,i).length()-1)<.01)
  assert.ok(id>=0&&id<9&&w>=0&&w<=255)
  assert.ok(kind>=0&&kind<=11)
  count[id]++
  surfaces.add(kind)
  if(id>0&&kind===11&&w===0)fixed[id]++
  // Hull vertices must move around one shared centre. The waterline must
  // continue to cut the hull at both extremes of the wave envelope.
  if(id>=1&&id<=6&&kind===5){
    const x=position.getX(i)-rig.getX(i)/256,z=position.getZ(i)-rig.getY(i)/256
    const q=keel[id]
    if(!Number.isFinite(q.x)){q.x=x;q.z=z}
    assert.ok(Math.abs(x-q.x)<.005&&Math.abs(z-q.z)<.005)
    const rise=.133+(.015*Math.abs(rig.getX(i))+.021*Math.abs(rig.getY(i)))/256
    q.low=Math.min(q.low,position.getY(i)+rise)
    q.high=Math.max(q.high,position.getY(i)-rise)
  }
  if(kind!==10&&kind!==11)assert.equal(w,id?255:0)
}
assert.equal(surfaces.size,12)
for(let i=1;i<=8;i++){
  assert.ok(count[i]>120)
  if(i<=6){
    assert.equal(fixed[i],12) // 2 three-sided line ends, 6 vertices each
    assert.ok(keel[i].low<0&&keel[i].high>.34)
  }
}
for(let i=0;i<faces.length;i+=3){
  a.fromBufferAttribute(position,faces[i])
  b.fromBufferAttribute(position,faces[i+1]).sub(a)
  c.fromBufferAttribute(position,faces[i+2]).sub(a)
  assert.ok(b.cross(c).lengthSq()>1e-14)
  assert.equal(rig.getZ(faces[i]),rig.getZ(faces[i+1]))
  assert.equal(rig.getZ(faces[i]),rig.getZ(faces[i+2]))
}

const mat=new MeshBasicMaterial({side:DoubleSide})
const hills=[],objects=[mesh],canopy=[]
for(let index=Math.floor(8590/CHUNK);index*CHUNK<8960;index++){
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

// The landing starts in the water and meets dry land along its entire width.
const floor=(x,z)=>new Raycaster(new Vector3(x,120,z),new Vector3(0,-1,0)).intersectObjects(hills)[0].point.y
const approach=new Vector3(23.42,0,-3.911).applyMatrix4(mesh.matrixWorld)
const end=new Vector3(193.964,0,-8490.036)
const along=end.clone().sub(approach).normalize()
// Check the Blender export as well as the new shore survey. The centre
// and both margins of the last planks must reach the dry bank.
for(const offset of [-1.25,0,1.25]){
  const axis=new Vector3(-along.z,0,along.x)
  const tip=end.clone().addScaledVector(axis,offset).addScaledVector(along,-.16)
  const probe=new Raycaster(new Vector3(tip.x,3,tip.z),new Vector3(0,-1,0))
  probe.layers.set(6)
  const deck=probe.intersectObject(mesh).find(hit=>Math.abs(hit.point.y-1.248)<.005)
  assert.ok(deck,'Missing timber at landing offset '+offset)
  assert.ok(floor(tip.x,tip.z)>deck.point.y,'Floating pier at '+offset)
}
for(const side of [-2.094,0,2.094]){
  const edge=end.clone().addScaledVector(new Vector3(-along.z,0,along.x),side)
  assert.ok(floor(edge.x,edge.z)>1.415)
  edge.addScaledVector(along,-4.61)
  assert.ok(floor(edge.x,edge.z)<0)
}
for(const v of [[86,-8508],[97,-8501],[109,-8519],[126,-8524],[141,-8521],[160,-8502],[179,-8498]]){
  assert.ok(floor(...v)<-2)
}

// Probe the six cabins or cockpits and the two facade profiles. Test the
// actual indexed decks against terrain, railings and the other boats.
const targets=[
  [1,-6.065,-13.106,.067,.884,.617],
  [2,4.438,-13.854,-.132,.924,.625],
  [3,-23,-14.52,.092,1.3,1.94],
  [4,-16.58,-2.984,-.116,1.2,1.83],
  [5,16.178,-3.66,-.418,-.1,1.68],
  [6,-31.35,-1.573,1.178,.31,.454],
  [0,3.581,3.911,0,0,6.171],
  [0,13.612,2.52,0,0,5.441],
].map(([id,x,v,yaw,offset,h])=>({
  id,p:new Vector3(x+offset*Math.cos(yaw),h,-v-offset*Math.sin(yaw)).applyMatrix4(mesh.matrixWorld)
}))
function sample(d,high=false,speed=0,l=1.42){
  const angle=heading(d),g=grade(d),da=angle+.196*(heading(d+12+speed*8)-angle)
  const z=(high?7.8:5.39)+speed*.28,tip=high?.204:.147
  const half=Math.tan(((high?54.:49.4)+speed*6)*Math.PI/360)
  const eye=roadPoint(d,l,.009-.00117*l*l+(high?3.34:2.067)-g*z)
  eye.x-=Math.sin(angle)*z;eye.z+=Math.cos(angle)*z
  const orientation=new Euler(Math.atan(g)-tip,-da,bank(d)*.48,'YXZ')
  const rot=new Quaternion().setFromEuler(orientation).invert()
  const ray=new Raycaster()
  ray.layers.enable(6)
  return targets.map(({id,p})=>{
    const v=p.clone().sub(eye)
    const view=v.clone().applyQuaternion(rot)
    const W=.5-view.x/(2*view.z*half*16/9),H=.5+view.y/(2*view.z*half)
    if(W<.02||W>.42||H<.17||H>.65||view.z>0)return false
    const dist=Math.hypot(v.x,v.z)
    for(const tree of canopy){
      const x=tree.x-eye.x,z=tree.z-eye.z
      const t=(x*v.x+z*v.z)/(dist*dist)
      const off=Math.abs(x*v.z-z*v.x)/dist
      const h=eye.y+t*v.y-tree.y
      if(t<0||t>1||h<0||h>tree.h)continue
      if(off<tree.radius*Math.min(1,.28+h*1.1/tree.h))return false
    }
    ray.set(eye,v.clone().normalize())
    ray.far=v.length()+4.14
    const hit=ray.intersectObjects(objects)[0]
    return hit?.object===mesh&&rig.getZ(hit.face.a)===id
  })
}
console.log(position.count,'vertices,',faces.length/3,'triangles,',data.length,'bytes')
for(const high of [false,true]){
  const clear=[],all=[]
  for(let d=8660;d<=8840;d+=10){
    const visible=sample(d,high,high?.2:0)
    if(visible[6]&&visible[7]&&visible.slice(0,6).filter(Boolean).length>=4)clear.push(d)
    if(visible.every(Boolean))all.push(d)
  }
  console.log(high?'High chase':'Chase','clear intervals (m)',clear.join(', '),'all boats',all.join(', '))
  assert.ok(clear.length>=(high?14:7)&&all.length>=1)
}
