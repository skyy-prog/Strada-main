import test from 'node:test'
import assert from 'node:assert/strict'
import {Drive,TICK} from '../src/drive.js'
import {sampleRide} from '../src/ride.js'
import {setup} from '../src/chassis.js'
import {tyreMessage} from '../src/casing.js'
import {mechanicalDamage,barrierContact} from '../src/contact.js'
import {AcousticCues} from '../src/sonic-cues.js'

function driver(id=0,speed=31){
  const events=[]
  const s=new Drive((name,data)=>{if(name==='blowout')events.push(data)})
  s.trafficEnabled=false
  s.select(id);s.reset(100);s.l=.12;s.vel=speed
  const p=setup[id]
  const sample=(dt=TICK)=>sampleRide(s,p,dt,Math.abs(s.vel),1,0,p.front,9.81)
  const cut=(i,delta=12)=>{
    const w=s.ride.wheels[i]
    mechanicalDamage(s,id,[w.x,0,w.z],delta)
  }
  return {s,events,sample,cut}
}

test('All 12 corners burst independently. No duplicate event, lost casing memory or broken repair',()=>{
  for(let id=0;id<3;id++)for(let i=0;i<4;i++){
    const {s,sample,cut,events}=driver(id)
    cut(i)
    for(let k=0;k<196;k++)sample()
    const wheel=s.ride.wheels[i],other=s.ride.wheels[i^1]
    assert.equal(s.ride.burstMask,1<<i)
    assert.equal(events.length,1)
    assert.equal(events[0].cause,'impact')
    assert.equal(events[0].wheel,i)
    assert.equal(wheel.pressure,0)
    assert.equal(other.pressure,1)
    assert.ok(wheel.grip<other.grip*.44)
    assert.ok(wheel.drag>other.drag+3)
    assert.ok(wheel.fold>.02)
    assert.ok(s.ride.pull*wheel.x>0)
    assert.ok(tyreMessage(s).includes('burst'))
    s.recover()
    assert.equal(s.ride.burstMask,0)
    assert.equal(tyreMessage(s),'')
    for(const w of s.ride.wheels){
      assert.equal(w.pressure,1);assert.equal(w.fold,0);assert.equal(w.treadHeat,0)
    }
    cut(i)
    sample()
    assert.equal(events.length,2)
  }
})
test('A flat loses pressure before rolling fatigue ruptures it. Parking interrupts flex damage.',()=>{
  const {s,sample,cut,events}=driver()
  cut(2,8.7)
  const w=s.ride.wheels[2]
  for(let i=0;i<85;i++)sample()
  assert.equal(tyreMessage(s),'Rear left losing pressure')
  const wear=w.fatigue
  s.vel=0
  for(let i=0;i<1600;i++)sample()
  assert.equal(w.fatigue,wear)
  assert.equal(events.length,0)
  s.vel=35
  for(let i=0;i<2400;i++)sample()
  assert.equal(events.length,1)
  assert.equal(events[0].cause,'puncture')
  assert.ok(events[0].charge<.5)
})
test('Tread heat needs sustained sliding work and cools between slides',()=>{
  const {s,events,sample}=driver(0,51)
  for(let j=0;j<8000;j++)sample()
  assert.equal(events.length,0)
  s.hand=1
  for(let j=0;j<240;j++)sample()
  assert.equal(events.length,0)
  const heat=s.ride.wheels[3].treadHeat
  assert.ok(heat>.3)
  s.hand=0
  for(let j=0;j<240;j++)sample()
  assert.ok(s.ride.wheels[3].treadHeat<heat)
  s.hand=1
  for(let j=0;j<960;j++)sample()
  assert.equal(events.length,2)
  assert.equal(events[0].cause,'lock')
  assert.equal(s.ride.burstMask,12)
  assert.equal(tyreMessage(s),'2 tyres burst')
})
test('One-sided steel abrasion has no effect on the far side or during a slide entirely on asphalt',()=>{
  const {s,sample,events}=driver()
  s.scrape=1;s.grinding=1
  for(let j=0;j<720;j++)sample()
  assert.equal(s.ride.burstMask,0)
  s.l=-3.7
  for(let j=0;j<720;j++)sample()
  assert.equal(s.ride.burstMask,5)
  assert.ok(events.every(e=>e.cause==='rail'))
  assert.ok(s.ride.wheels[1].pressure===1&&s.ride.wheels[3].pressure===1)
})
test('Rapid strikes at a real barrier can rupture a tyre without writing a synthetic damage value',()=>{
  for(let id=0;id<3;id++)for(const side of [-1,1]){
    let pass=false
    for(const angle of [.07,.129,.19,.28,.39]){
      const {s,events}=driver(id,42)
      s.l=side*3.79;s.yaw=side*angle;s.sideVel=side*14
      barrierContact(s)
      for(let j=0;j<24;j++)s.tick()
      assert.ok([s.vel,s.rot,s.yaw,s.sideVel].every(Number.isFinite))
      if(events.some(e=>e.side===side)){pass=true;break}
    }
    assert.ok(pass,'Missing sidewall contact on '+id+'/'+side)
  }
})
test('The pressure pop pans to the right tyre and reduces with remaining pressure',()=>{
  function record(charge,side){
    const tones=[],clips=[]
    const ctx={rng:()=>.31,play:(...a)=>tones.push(a),contact:(...a)=>clips.push(a)}
    AcousticCues.prototype.blowout.call(ctx,{wheel:2,speed:30,charge,side,wet:.2},{packet:new Float32Array(111)})
    return {tones,clips}
  }
  const full=record(1,1),soft=record(.2,-1)
  assert.ok(full.tones[0][3]>soft.tones[0][3]*1.8)
  for(const [side,data]of [[1,full],[-1,soft]]){
    assert.ok(data.tones.length>=7&&data.clips.length===2)
    assert.ok(data.tones.every(a=>a[3]>0&&a[5]*side>0&&a[2]<1))
  }
})
