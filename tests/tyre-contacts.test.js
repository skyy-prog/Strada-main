import test from 'node:test'
import assert from 'node:assert/strict'
import {Drive,TICK} from '../src/drive.js'
import {setup,stepChassis} from '../src/chassis.js'
import {mechanicalDamage,vehicleContact,barrierContact,roadWidth} from '../src/contact.js'
import {sampleRide} from '../src/ride.js'
import {heading} from '../src/route.js'

const {abs,cos,exp,hypot,max,min,sin}=Math
function car(id=0,speed=0,offset=1.38,wetness=1){
  const s=new Drive()
  s.trafficEnabled=false
  s.assist='sport'
  s.wetness=wetness
  s.select(id)
  s.reset(98)
  s.l=offset
  s.vel=speed
  s.rpm=max(955,s.setRatio(true))
  return s
}
function near(a,b,tolerance=1e-8){
  assert.ok(abs(a-b)<=tolerance,a+' and '+b+' differ by more than '+tolerance)
}
function sample(s,dt=TICK){
  const cfg=setup[s.carId]
  return sampleRide(s,cfg,dt,abs(s.vel),1,0,cfg.front,9.81)
}

test('A parked chassis pushed broadside slides on the tyres before the parking assist engages',()=>{
  function slide(id,wetness,side){
    const s=car(id,0,-1.4*side,wetness)
    const start=s.l
    s.sideVel=7*side
    s.tick()
    const decel=(7-side*s.sideVel)/TICK
    assert.ok(decel>7&&decel<15)
    for(let i=0;i<120;i++)s.tick()
    assert.ok(!s.contact&&abs(s.sideVel)<.01)
    return (s.l-start)*side
  }
  for(let id=0;id<3;id++){
    const dry=slide(id,0,1),wet=slide(id,1,1)
    assert.ok(dry>1.8&&dry<2.5&&wet>dry*1.14&&wet<3.1)
    near(slide(id,1,-1),wet,.07)
  }
})

test('Yaw rotates the velocity frame without injecting energy into a high-rate spin',()=>{
  for(const sign of [-1,1]){
    const s=car(0,39,0)
    s.rot=sign*2.88
    s.sideVel=-sign*5.7
    const u=s.vel,v=s.sideVel,r=s.rot
    const h=heading(s.d)
    stepChassis(s,{},TICK)
    const theta=s.yaw+heading(s.d)-h
    near(theta,.5*(s.rot+r)*TICK)
    // Undo the independent 13/s fore-aft and 11/s lateral load filters.
    const forward=u+TICK*s.ax/(1-exp(-13*TICK))
    const lateral=v+TICK*s.ay/(1-exp(-11*TICK))
    near(s.vel*cos(theta)-s.sideVel*sin(theta),forward)
    near(s.vel*sin(theta)+s.sideVel*cos(theta),lateral)
    near(hypot(s.vel,s.sideVel),hypot(forward,lateral))
  }
})

test('Each tyre stays within its own grip limit under simultaneous steering, power and braking',()=>{
  for(let id=0;id<3;id++){
    const s=car(id,43)
    s.sampleWater=l=>Number(l>1.38)
    let combined=false,maxUse=0,minReserve=1
    for(let i=0;i<97;i++){
      const torque=i<32?1:0
      stepChassis(s,{throttle:torque,brake:1-torque,turn:i<57 ? .91:-.84},TICK)
      for(const w of s.ride.wheels){
        assert.ok(w.capacity>0)
        near(w.contactUse,hypot(w.fx,w.fy)/w.capacity)
        assert.ok(w.contactUse<=1+1e-10)
        if(abs(w.fy)>.6&&abs(w.fx)>.8)combined=true
        minReserve=min(minReserve,w.capacity-abs(w.fy))
        maxUse=max(maxUse,w.contactUse)
      }
    }
    assert.ok(combined&&maxUse>.94&&minReserve>=-1e-10)
  }
})

// Fixed alignment and grade let the controlled surface be the only
// difference. The real engine, four tyres, aero and ABS remain in the loop.
function brakeRig(id,mask){
  const s=car(id,200/3.6)
  s.sampleWater=mask
  let distance=0,skim=0,turn=0,leftHeat,rightHeat
  for(let i=0;i<480&&s.vel>100/3.6;i++){
    s.d=98
    s.l=1.38
    s.rot=s.sideVel=s.yaw=s.ay=s.angle=s.steer=0
    distance+=s.vel*TICK
    stepChassis(s,{brake:1},TICK)
    const [l,r]=s.ride.wheels
    if(i===46){leftHeat=l.brakeJ;rightHeat=r.brakeJ}
    skim=max(skim,l.skim,r.skim)
    turn+=s.rot
  }
  assert.ok(s.vel<=100/3.6)
  return {distance,skim,turn,leftHeat,rightHeat}
}
test('At high speed deep water lengthens braking, with symmetric pull toward the firmer tyre',()=>{
  for(let id=0;id<3;id++){
    const damp=brakeRig(id,null),deep=brakeRig(id,()=>1)
    assert.equal(damp.skim,0)
    assert.ok(deep.skim>.7)
    assert.ok(deep.distance>damp.distance*1.075&&deep.distance<damp.distance*1.17)
    const right=brakeRig(id,l=>Number(l>1.38)),left=brakeRig(id,l=>Number(l<1.38))
    near(right.distance,left.distance,.1)
    assert.ok(right.distance>damp.distance&&right.distance<deep.distance)
    assert.ok(right.turn<damp.turn&&left.turn>damp.turn)
    assert.ok(right.leftHeat>right.rightHeat*1.15&&left.leftHeat<left.rightHeat*.87)
  }
})

test('A moderate puncture loses pressure over time, a ruptured casing fails immediately',()=>{
  function puncture(id,dv,substeps){
    const s=car(id,22),w=s.ride.wheels[1]
    mechanicalDamage(s,id,[s.car.edge,.56,w.z],dv)
    const sampled=[]
    for(let j=0;j<120*substeps;j++){
      sample(s,TICK/substeps)
      if((j+1)%(30*substeps)===0)sampled.push(w.pressure)
    }
    for(const i of [0,2,3]){
      assert.equal(s.tyreDamage[i],0)
      assert.equal(s.ride.wheels[i].pressure,1)
    }
    s.recover()
    assert.ok(s.ride.wheels.every(t=>t.pressure===1&&t.leak===0))
    return sampled
  }
  for(let id=0;id<3;id++){
    const a=puncture(id,8,1),b=puncture(id,8,4)
    for(let i=0;i<a.length;i++)near(a[i],b[i])
    assert.ok(a[0]>.82&&a[3]<.73&&a[3]>.56)
    assert.ok(puncture(id,12,1).every(p=>p===0))
    assert.ok(puncture(id,4,1).every(p=>p===1))
  }
})

test('Front impact compresses the struck axle and unloads the same axle of the car ahead',()=>{
  const s=car(0)
  s.reset(0,'race')
  const t=s.traffic[0]
  Object.assign(s,{d:98,vel:23,l:0})
  Object.assign(t,{d:102.27,speed:7,l:.54,yaw:heading(98)-heading(102.27)})
  vehicleContact(s,t)
  const front=(a)=>a.ride.wheels[0].load+a.ride.wheels[1].load
  for(let i=0;i<6;i++){sample(s);sample(t)}
  assert.ok(s.ride.frontShock>.05&&t.ride.frontShock<-.045)
  assert.ok(front(s)>setup[0].front+.05&&front(t)<setup[1].front-.04)
  for(const a of [s,t]){
    near(a.ride.wheels.reduce((sum,w)=>sum+w.load,0),1)
    for(let i=0;i<119;i++)sample(a)
    near(a.ride.frontShock,0,1e-6)
    near(a.ride.leftShock,0,1e-6)
  }
})

test('Wheel-arch strikes kick the rack away from the rail and decay independently of collision substeps',()=>{
  function kick(id,side,substeps){
    const s=car(id,17)
    s.yaw=side*.16
    s.l=side*(roadWidth(s.d,side)-s.car.edge-.2)
    s.sideVel=side*3.1
    barrierContact(s)
    assert.ok(s.contact&&s.contact.point[2]<-1.6)
    const trace=[]
    for(let i=0;i<72*substeps;i++){
      sample(s,TICK/substeps)
      if((i+1)%(6*substeps)===0)trace.push(s.ride.rack*side)
    }
    assert.ok(trace[0]<-.005&&trace[0]>-.03)
    assert.ok(abs(trace.at(-1))<1e-5)
    s.select((id+1)%3)
    assert.equal(s.ride.rack,0)
    assert.equal(s.ride.frontShock,0)
    return trace
  }
  for(let id=0;id<3;id++)for(const side of [-1,1]){
    const a=kick(id,side,1),b=kick(id,side,6)
    for(let i=0;i<a.length;i++)near(a[i],b[i])
  }
})
