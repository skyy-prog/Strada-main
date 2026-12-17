import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Quaternion,Vector3} from 'three'
import {Ground} from '../src/crash-road.js'
import {MotionField,pointVelocity} from '../src/crash-bodies.js'
import {advance,ballistic,chipVertices,integrate,release,support} from '../src/debris.js'
import {bank,curve,grade,heading,roadPoint} from '../src/route.js'

const V=Vector3
function close(value,goal,eps=1e-6){
  assert.ok(Math.abs(value-goal)<eps,`${value} should be within ${eps} of ${goal}`)
}
function spark(d,l,y,lateralSpeed){
  const p=Object.assign(ballistic(),{radius:.011,luminance:1,gravity:0,drag:0,age:0,life:2})
  roadPoint(d,l,y,p.p)
  p.v.set(Math.cos(heading(d)),0,Math.sin(heading(d))).multiplyScalar(lateralSpeed)
  release(p,d)
  return p
}
function chip(d=0,l=0,y=1){
  const p=Object.assign(ballistic(),{
    gravity:9.81,drag:.414,elastic:.374,friction:.46,age:0,life:8,width:.128,length:.163,bend:1.47,
    q:new Quaternion(),axis:new V(.43,.213,-.61).normalize(),spin:19
  })
  p.q.setFromAxisAngle(p.axis,1.19)
  roadPoint(d,l,y,p.p)
  release(p,d)
  return p
}
function body(){
  const car=new Group()
  car.data={id:0}
  car.shell=new Group()
  car.add(car.shell)
  car.rims=[]
  for(const z of [1.338,-1.202])for(const x of [-.842,.842]){
    const hub=new Group()
    hub.position.set(x,.352,z)
    hub.userData.radius=.352
    car.rims.push(hub)
    car.add(hub)
  }
  return car
}

test('Arc projection is independent of flight height on steep, banked and curved roads',()=>{
  let steep=0,bent=0,banked=0
  for(let i=1;i<24000;i+=5){
    if(Math.abs(grade(i))>Math.abs(grade(steep)))steep=i
    if(Math.abs(curve(i))>Math.abs(curve(bent)))bent=i
    if(Math.abs(bank(i))>Math.abs(bank(banked)))banked=i
  }
  const g=new Ground()
  for(const d of [steep+.33,bent+.713,banked+.168,19404.56,23991.2])for(const l of [-3.88,.8,3.966]){
    const p=roadPoint(d,l,-.00117*l*l)
    close(g.locate(p,d-3.1),0,.0001)
    close(g.d,d,.0005)
    close(g.l,l,.0001)
    close(g.up.length(),1)
    close(g.up.dot(g.north),0)
    close(g.up.dot(g.east),0)
    close(g.north.dot(g.east),0)
    p.y+=6.6
    close(g.locate(p,d+2.17),6.6*g.up.y,.0001)
    close(g.d,d,.0005)
    const p0=roadPoint(d-.5,l),p1=roadPoint(d+.5,l)
    close(g.up.dot(p1.sub(p0).normalize()),0,.0013)
  }
})

test('Drag and gravity compose over arbitrary substeps, including buoyancy and zero drag',()=>{
  for(const gravity of [-3.8,0,9.81])for(const drag of [0,.37,2.1]){
    const make=()=>({drag,gravity,p:new V(5,2,-1),v:new V(.08,-2,31)})
    const a=make(),b=make()
    integrate(a,.2)
    for(let i=0;i<24;i++)integrate(b,1/120)
    close(a.p.distanceTo(b.p),0,1e-9)
    close(a.v.distanceTo(b.v),0,1e-9)
  }
})

test('Steel and timber rails allow high and low trajectories and block the actual posts',()=>{
  const shoot=(d,y,side=-1)=>{
    const p=spark(d,4.423*side,y,side*24)
    advance(p,1/60)
    return side*p.v.dot(p.ground.wall)
  }
  assert.ok(shoot(83.23,.596)<-6)
  assert.ok(shoot(83.23,.28)>19)
  assert.ok(shoot(83.23,1.012)>19)
  assert.ok(shoot(84,.28)<-6)
  assert.ok(shoot(4381,.47,1)<-3)
  assert.ok(shoot(4381,.681,1)>19)
  // Nothing on the bare uphill verge at this height.
  assert.ok(shoot(83.23,.596,1)>19)
  // A new emitter spanning the rail starts on the traffic side.
  const inside=spark(83.23,-4.75,.61,-21)
  assert.ok(inside.ground.l> -4.67)
  assert.ok(inside.v.dot(inside.ground.wall)>0)
  assert.equal(inside.trail,0)
  // An inbound chip can cross the entire shoulder in one update. The
  // outboard face must still be detected when it ends inside a lane.
  roadPoint(83.23,-5.16,.61,inside.p)
  inside.v.copy(inside.ground.wall).multiplyScalar(81)
  release(inside,83.23,false)
  advance(inside,1/60)
  assert.ok(inside.ground.l< -4.67&&inside.v.dot(inside.ground.wall)<0)
})

test('Kerbs, viaduct edges, tunnel walls and arched vaults follow the road survey',()=>{
  for(const [d,side] of [[43,1],[831,-1],[1510,-1]]){
    const p=spark(d,side*4.221,.079,side*17)
    advance(p,1/60)
    assert.ok(side*p.v.dot(p.ground.wall)<0)
    assert.ok(Math.abs(p.ground.l)<4.35)
  }
  const walk=spark(1510,5.04,.63,0)
  assert.ok(!walk.ground.road)
  assert.ok(walk.ground.h<.39)
  const wall=spark(1510,5.374,1.147,22)
  advance(wall,1/60)
  assert.ok(wall.ground.l<5.52&&wall.v.dot(wall.ground.wall)<0)
  const arch=spark(1510,0,7.53,0)
  arch.v.y=21
  advance(arch,1/60)
  assert.ok(arch.v.y<0&&arch.ground.y<7.60)
  const fall=spark(831,8.36,.1,1)
  fall.v.y=-12
  advance(fall,.07)
  assert.ok(fall.ground.drop&&fall.age>=fall.life)
})

test('A tumbling fragment comes to rest on its lowest corner along the local incline',()=>{
  const v=new V()
  for(const [d,l] of [[4302,0],[16350,-1.9],[19323,1.82],[22207,-.4]])for(const hz of [30,60,120]){
    const p=chip(d,l,.94)
    p.v.copy(p.ground.north).multiplyScalar(2.94).addScaledVector(p.ground.east,.21)
    for(let i=0;i<4*hz&&!p.settled;i++)advance(p,1/hz)
    assert.ok(p.settled,`d=${d} hz=${hz} speed=${p.v.length()} spin=${p.spin}`)
    assert.equal(p.spin,0)
    assert.equal(p.v.lengthSq(),0)
    close(p.q.length(),1)
    const g=p.ground
    g.locate(p.p,g.d)
    close(g.h,support(p,g.up),.00042)
    let gap=Infinity
    for(let i=0;i<chipVertices.length;i+=3){
      v.set(chipVertices[i]*p.width,chipVertices[i+1]*p.width*p.bend,chipVertices[i+2]*p.length)
      gap=Math.min(gap,v.applyQuaternion(p.q).dot(g.up)+g.h)
    }
    assert.ok(gap>=.0005&&gap<.0022)
    const rest=p.p.clone()
    advance(p,.17)
    assert.ok(rest.equals(p.p))
  }
})

test('Swept moving body deflects chips by relative speed and handles end-to-end tunnelling',()=>{
  const field=new MotionField(),car=body()
  const state={vel:0,sideVel:25,d:0}
  car.position.x=-.5
  field.sample(car,state,null,0)
  car.position.x=.5
  field.sample(car,state,null,.04)
  const p=chip()
  p.p.set(1.17,.48,0)
  field.touch(p,p.p.clone(),0,1,.04)
  assert.ok(p.p.x>1.51&&p.v.x>25&&p.v.x<38)
  assert.equal(p.trail,0)
  field.clear()
  state.sideVel=0
  car.position.x=0
  car.rotation.y=-Math.PI*.5
  field.sample(car,state,null,0)
  p.p.set(0,.47,1.68);p.v.set(0,0,70)
  field.touch(p,new V(0,.47,-1.68),0,1,.048)
  assert.ok(p.p.z< -1&&p.v.z<0)
  assert.ok(p.v.length()<70)
  // Jump across the entire scene without sweeping it.
  car.position.z=21
  field.sample(car,state,null,.016)
  p.p.set(0,.47,7);p.v.set(0,0,0)
  field.touch(p,p.p.clone(),0,1,.016)
  assert.equal(p.v.lengthSq(),0)
  assert.equal(p.p.z,7)
})

test('Rolling tyre kicks settled chips while fragments under the clear centre pass untouched',()=>{
  const car=body(),field=new MotionField(),state={vel:16.25,d:0}
  car.position.z=1.5
  field.sample(car,state,null,0)
  car.position.z=.85
  for(const wheel of car.rims)wheel.rotation.x=-.65/.352
  field.sample(car,state,null,.04)
  for(const x of [-.89,0,.89]){
    const p=chip()
    p.settled=true
    p.p.set(x,.015,0)
    field.touch(p,p.p.clone(),0,1,.04)
    if(!x){
      assert.ok(p.settled&&p.v.lengthSq()===0)
    }else{
      assert.ok(!p.settled&&p.v.y>1&&p.v.x*x>0&&p.v.z<0)
      assert.ok(p.wakeDelay>0)
    }
  }
})

test('The velocity of the contact patch includes yaw and signed reverse motion',()=>{
  const car=body()
  const state={vel:-12,sideVel:.95,rot:1.71}
  const atTail=pointVelocity(car,state,.74,2.1)
  const atNose=pointVelocity(car,state,-.74,-2.1)
  close(atTail.x,.95-1.71*2.1)
  close(atNose.x,.95+1.71*2.1)
  close(atNose.z,12-.74*1.71)
  assert.ok(atTail.z>atNose.z)
  const rocking=pointVelocity(car,{...state,rollRate:1.28,pitchRate:.62,heaveRate:.38},-.74,-2.1)
  close(rocking.y,.38-1.28*.74+.62*2.1)
  close(rocking.x,atNose.x-1.28*.549)
})

test('A rotating rear quarter strikes an otherwise stationary chip',()=>{
  const field=new MotionField(),car=body()
  const state={d:0,vel:0,rot:-2}
  field.sample(car,state,null,0)
  car.rotation.y=.08
  field.sample(car,state,null,.04)
  const p=chip()
  p.p.set(1.087,.54,1.67)
  field.touch(p,p.p.clone(),0,1,.04)
  assert.ok(p.v.x>3&&p.v.length()<7)
  assert.ok(p.p.x>1.113)
})

test('Metal settles against the roof surface and drops free when the vehicle moves away',()=>{
  const field=new MotionField(),car=body()
  const state={d:823,vel:0}
  roadPoint(state.d,0,0,car.position)
  field.sample(car,state,null,0)
  const p=chip(state.d,0,1.85)
  for(let i=0;i<145;i++)advance(p,1/60,field)
  const gap=p.p.y-car.position.y-1.313
  close(gap,support(p,new V(0,1,0)),.005)
  assert.ok(Math.abs(p.spin)<.1)
  assert.ok(!p.settled)
  // Leaving the local patch must not drag a stuck chip along for the ride.
  car.position.z+=19
  field.sample(car,state,null,1/60)
  for(let i=0;i<180;i++)advance(p,1/60,field)
  assert.ok(p.settled&&p.ground.h<.06)
})

test('Estate, crossover and van use their taller roof and bonnet instead of the donor cap',()=>{
  const state={d:0,vel:0}
  const field=new MotionField()
  for(const [id,roof,lip] of [[3,1.473,.76],[4,1.647,.891],[5,1.742,.873]]){
    const car=body()
    for(const config of [{variant:id,id:id%3},{id}]){
      car.data=config
      field.sample(car,state,null,.016)
      const p={p:new V(0,roof-.18,.436),v:new V(0,-29,0),radiusHit:.01}
      field.touch(p,new V(0,roof+.24,.436),0,1,.016)
      assert.ok(p.v.y>0&&p.p.y>roof)
      p.p.set(0,lip-.07,-2.014)
      p.v.set(0,0,29)
      field.touch(p,new V(0,lip-.07,-2.63),0,1,.022)
      assert.ok(p.v.z<0)
    }
  }
})
