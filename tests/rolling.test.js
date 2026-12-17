import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3,Vector4} from 'three'
import {Motor,vehicleData} from '../src/motor.js'
import {PanelDamage} from '../src/damage.js'
import {Drive} from '../src/drive.js'
import {LENGTH} from '../src/route.js'

const original=globalThis.fetch
const fleet=[],full=[]
try{
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  for(let id=0;id<6;id++)fleet.push(await vehicleData(id,true))
  for(let id=0;id<3;id++)full.push(await vehicleData(id))
}finally{globalThis.fetch=original}

const create=(data,eye=new Vector3())=>new Motor(data,{eyePos:{value:eye}},'',0)
const eps=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
const road={travel:43.7,speed:19.2,brake:.6}

test('Grid liveries follow their entrants, then reset when pooled for ordinary traffic',()=>{
  const drive=new Drive()
  drive.reset(0,'race')
  const cars=fleet.slice(0,3).map(data=>create(data))
  const designs=new Set(),styles=cars.map(()=>new Set())
  for(const t of drive.traffic){
    const car=cars[t.id]
    const {coachFinish,paintRGB}=car.params
    car.setPaint(t.tint)
    const before=paintRGB.value.clone()
    car.poseTraffic(t,.5,true)
    const shape=coachFinish.value.toArray()
    assert.ok(shape[0]>0&&!styles[t.id].has(shape[0]))
    styles[t.id].add(shape[0])
    designs.add(shape.slice(0,3).join())
    assert.equal(shape[3],t.id)
    assert.ok(paintRGB.value.equals(before))
    // Actual measured wheel phase, axle travel and lamps override the
    // distance-driven pose used on kinematic traffic.
    t.frontWheel=.12;t.rearWheel=.45;t.steer=.21
    t.brakeLight=.86;t.brake=.28;t.heave=-.014
    const values=[.13,.19,.54,.29]
    t.ride.wheels.forEach((v,i)=>{v.travel=.003*i;v.rotorGlow=values[i]})
    car.poseTraffic(t,.8,true)
    eps(car.shell.position.y,t.heave)
    eps(car.params.brake.value,t.brakeLight)
    assert.deepEqual(car.params.rotorGlow.value.toArray(),values)
    assert.deepEqual(car.params.coachFinish.value.toArray(),shape)
    for(let i=0;i<4;i++){
      const w=car.rims[i]
      eps(w.rotation.x,i<2?-.45:-.12)
      eps(w.position.y,w.userData.radius+t.ride.wheels[(i+2)%4].travel)
    }
    assert.ok(car.rims[3].rotation.y<car.rims[2].rotation.y)
    t.finished=true;t.d=LENGTH+3
    car.poseTraffic(t,.8,true)
    eps(car.rims[0].rotation.x,-.45-3/car.data.radius)
    eps(car.rims[2].rotation.x,-.12-3/car.data.frontRadius)
  }
  assert.equal(designs.size,5)
  for(const car of cars){
    car.poseTraffic(road,.1,true)
    assert.deepEqual(car.params.coachFinish.value.toArray(),[0,0,0,car.data.id])
    assert.deepEqual(car.params.rotorGlow.value.toArray(),[0,0,0,0])
    eps(car.params.brake.value,road.brake)
    eps(car.shell.position.y,0)
    for(const rim of car.rims){
      eps(rim.position.y,rim.userData.radius)
      eps(rim.rotation.x,-road.travel/rim.userData.radius)
    }
    car.material.dispose()
  }
})

test('Exposure is bounded, speed-based, symmetric in reverse and honours the handbrake and motion switch',()=>{
  for(const data of [...full,...fleet]){
    const car=create(data),motion=car.params.wheelMotion.value
    car.setDesign([2,1,3])
    function roll(vel,hand=0){
      car.pose(2.31,.1,.041,-.052,.008,0,1,0,1.35,null,{vel,hand})
    }
    let previous=0
    for(let speed=0;speed<120;speed++){
      roll(speed)
      assert.ok(motion.x>=motion.y&&motion.y>=previous&&motion.x<=.93)
      previous=motion.y
      roll(-speed)
      eps(motion.y,previous)
    }
    roll(31,1)
    assert.ok(motion.x>.32)
    eps(motion.y,0)
    car.pose(2.31,.1,.041,-.052,.008,0,1,0,1.35)
    assert.deepEqual(motion.toArray(),[0,0])
    assert.deepEqual(car.params.coachFinish.value.toArray(),[2,1,3,data.id])
    eps(car.rims[0].rotation.x,-2.31)
    eps(car.rims[2].rotation.x,-1.35)
    car.material.dispose()
  }
})

test('Wheel frames distinguish four moving hubs from the stationary shell and calipers on either carriageway',()=>{
  for(const data of [...fleet,...full]){
    const car=create(data)
    car.position.set(-586.3,207.5,-21923.6)
    for(const yaw of [-3.1,-.8,0,.91,2.88]){
      car.rotation.set(.111,yaw,-.084,'YXZ')
      car.pose(.63,.24,.051,.07,-.023,1,0)
      car.updateMatrixWorld()
      const {x,z,y,w}=car.params.wheelAlignment.value
      for(const draw of car.children){
        const M=draw.matrixWorld.elements
        const u=M[12]-x,v=M[14]-y,side=-w*u+z*v
        const i=car.rims.indexOf(draw)
        if(i<0){assert.ok(Math.abs(side)<.51);continue}
        assert.ok(Math.abs(side)>.51)
        assert.equal((u*z+v*w>0?0:2)+(side>0?1:0),(i+2)%4)
      }
    }
    car.material.dispose()
  }
})

function sagitta(g,radius){
  const pos=g.attributes.position
  const angles=[]
  for(let i=0;i<pos.count;i++){
    const y=pos.getY(i),z=pos.getZ(i)
    if(pos.getX(i)>0&&Math.abs(Math.hypot(y,z)-radius)<.00015)angles.push(Math.atan2(y,z))
  }
  angles.sort((a,b)=>a-b)
  angles.push(angles[0]+Math.PI*2)
  let max=0
  for(let i=1;i<angles.length;i++)max=Math.max(max,angles[i]-angles[i-1])
  return radius*(1-Math.cos(max*.5))
}

test('Close rim refinement halves the angular step while keeping the Blender normals, spokes and tags',()=>{
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3()
  for(const data of fleet){
    const eye=new Vector3(3,1,4),car=create(data,eye),other=create(data,eye)
    car.poseTraffic(road,0,true)
    const g=car.rims[0].geometry,source=data.wheel
    if(data.variant>=3){
      assert.ok(g===source)
      car.material.dispose();other.material.dispose()
      continue
    }
    assert.ok(g!==source&&other.rims.every(w=>w.geometry===source))
    assert.equal(g.index.count-source.index.count,316*3)
    assert.ok(sagitta(g,data.radius)<.26*sagitta(source,data.radius))
    assert.ok(car.rims.every(w=>w.material===car.material&&w.geometry===g))
    other.poseTraffic(road,.7,true)
    assert.ok(other.rims.every(w=>w.geometry===g))
    const {position,normal,finish}=g.attributes,idx=g.index.array
    assert.ok(idx.every(i=>i<position.count))
    assert.equal(new Set(idx).size,position.count)
    for(let i=0;i<position.count;i++)
      eps(n.fromBufferAttribute(normal,i).length(),32000/32767,.00012)
    for(let i=0;i<idx.length;i+=3){
      const x=idx[i],y=idx[i+1],z=idx[i+2]
      assert.equal(finish.getX(x),finish.getX(y))
      assert.equal(finish.getX(x),finish.getX(z))
      a.fromBufferAttribute(position,x)
      b.fromBufferAttribute(position,y).sub(a)
      c.fromBufferAttribute(position,z).sub(a)
      const face=b.cross(c).normalize()
      n.fromBufferAttribute(normal,x).add(a.fromBufferAttribute(normal,y)).add(c.fromBufferAttribute(normal,z))
      assert.ok(face.dot(n.normalize())>.84)
    }
    for(let i=948;i<source.index.count;i++)assert.equal(idx[i+948],source.index.array[i])
    for(const [d,expected] of [[15,g],[18,source],[15,source],[12,g]]){
      eye.set(0,0,d)
      car.poseTraffic(road,0)
      assert.ok(car.rims.every(w=>w.geometry===expected))
    }
    car.material.dispose();other.material.dispose()
  }
})

test('An opponent keeps its bent upright and shared uniforms through a close pass, then repairs',()=>{
  const s=new Drive()
  s.reset(0,'race')
  const t=s.traffic[0],eye=new Vector3(0,0,26),car=create(fleet[t.id],eye)
  const panel=new PanelDamage(car,null,new Vector4()),rim=car.rims[3]
  car.poseTraffic(t,.5,true)
  panel.strike({point:[.83,.56,-2.12],normal:[.56,0,-.83],speed:36,deltaV:27,traffic:true})
  const shift=rim.userData.hubShift,camber=rim.rotation.z
  assert.ok(shift>.002&&camber>.07)
  t.ride.wheels[1].travel=-.008
  for(const d of [4,27,6]){
    eye.z=d
    car.poseTraffic(t,.74,true)
    for(const uniform of ['rotorGlow','wheelMotion','wheelAlignment','wheelFinish','mirrorLamps','coachFinish'])
      assert.ok(car.params[uniform]&&panel.material.uniforms[uniform]===car.params[uniform])
    eps(rim.position.y,rim.userData.radius-.008+shift)
    eps(rim.rotation.z,camber)
    assert.ok(car.shell.geometry===panel.geometry)
  }
  panel.repair()
  car.poseTraffic(t,.1,false)
  eps(rim.position.y,rim.userData.radius-.008)
  eps(rim.rotation.z,0)
  assert.deepEqual(car.params.wheelMotion.value.toArray(),[0,0])
  panel.dispose();car.material.dispose()
})

test('Fine rims heat only the steel rotor and share the lifetime of the unmodified source wheel',()=>{
  for(const src of fleet.slice(0,3)){
    const data={...src,wheel:src.wheel.clone()},car=create(data)
    car.poseTraffic(road,1,true)
    const g=car.rims[0].geometry
    let freed=0
    g.addEventListener('dispose',()=>freed++)
    for(const [wheel,expected] of [[data.wheel,28],[g,56]]){
      const {position:p,finish:f}=wheel.attributes
      let eligible=0
      for(let i=0;i<p.count;i++){
        if(f.getX(i)!==17||p.getX(i)<=.0468||p.getX(i)>=.0502)continue
        const r=Math.hypot(p.getY(i),p.getZ(i))
        assert.ok(r<.014||Math.abs(r-car.params.wheelFinish.value.x*.782)<.00015)
        eligible++
      }
      assert.equal(eligible,expected)
    }
    car.material.dispose()
    assert.equal(freed,0)
    data.wheel.dispose()
    assert.equal(freed,1)
    // Unknown topologies and non-rotational strips are never refined.
    data.wheel.attributes.position.setX(0,-.097)
    const fallback=create(data)
    fallback.poseTraffic(road,0)
    assert.ok(fallback.rims.every(w=>w.geometry===data.wheel))
    fallback.material.dispose()
  }
})
