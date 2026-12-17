import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {Drive} from '../src/drive.js'
import {roadPoint,LENGTH} from '../src/route.js'
import {GhostLine,Recorder,Trial} from '../src/trial.js'
import {Rival} from '../src/rival.js'
import {vehicleData} from '../src/motor.js'

const data=await readFile(new URL('../public/models/pace.bin',import.meta.url))
const line=new GhostLine(data)
test('The original reference run crosses every sector in the correct direction',()=>{
  let t=-1
  for(let i=0;i<=LENGTH;i+=.75){
    const sample=line.split(i)
    assert(sample>t,'strictly increasing split at '+i)
    t=sample
    const pose=line.sample(t)
    assert(Math.abs(pose.d-i)<.15,'inverse time and distance at '+i)
    assert(Math.abs(pose.l)<3.35)
    assert(Math.abs(pose.yaw)<.45)
    assert(!pose.cut)
  }
  assert(Math.abs(t-line.duration)<.001)
  assert.equal(line.sample(-1).d,0)
  assert.equal(line.sample(10000).d,LENGTH)
  assert.equal(line.sample(10000).ended,true)
})
test('The ghost retains the first split on reversing, excludes repairs and never collides',()=>{
  const s=new Drive();s.reset(0,'trial')
  const recorder=new Recorder(s)
  s.started=true
  s.l=1.28;s.yaw=.04401;s.steer=.1884
  function pose(clock,d,penalty=0){
    Object.assign(s,{d,runTime:clock,penalty})
    recorder.tick(s)
  }
  pose(1,18)
  pose(2,36)
  pose(2.2,17,3)
  pose(6,42,3)
  pose(1000,LENGTH,3)
  const ghost=new GhostLine(recorder.bytes(2))
  assert.equal(ghost.id,2)
  assert.equal(ghost.duration,1003)
  assert.equal(ghost.split(36),2)
  assert.equal(ghost.sample(2.05).cut,true)
  const held=ghost.sample(3)
  assert(Math.abs(held.l-1.28)<.001)
  assert(Math.abs(held.yaw-.04401)<.0001)
  assert(Math.abs(held.steer-.1884)<.003)
  assert.equal(held.d,17)
  const trial=new Trial()
  trial.pace=line
  trial.show(s,0)
  assert.equal(s.rival.label,'Pace')
  assert.equal(s.nearby.length,0)
  trial.show(s,2)
  assert.equal(s.rival,null)
  s.mode='drive';trial.show(s,0)
  assert.equal(s.rival,null)
})
test('Corrupt, truncated and incompatible recordings stay out of playback',()=>{
  for(const testData of [data.subarray(0,164),data.subarray(0,7),null,new Uint8Array(0)])assert.throws(()=>new GhostLine(testData))
  const damaged=Uint8Array.from(data)
  damaged[421]^=1
  assert.throws(()=>new GhostLine(damaged))
  const s=new Drive(),r=new Recorder(s)
  s.started=true;s.d=280;s.runTime=14
  r.tick(s)
  assert.throws(()=>new GhostLine(r.bytes(0)))
})
test('Personal ghosts survive a session, reject stale times and handle unavailable storage',async()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const fetch=globalThis.fetch
  let value
  const store={setItem(k,v){value=v},getItem(){return value}}
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:store})
  globalThis.fetch=async()=>new Response(data)
  try{
    const s=new Drive(),trial=new Trial()
    s.reset(0,'trial');trial.start(s);s.started=true
    for(let i=0;i<101;i++){
      s.d=LENGTH*i/100;s.runTime=i*9
      s.finished=i===100
      trial.tick(s)
    }
    trial.finish(s,true,true)
    assert.equal(trial.best.duration,900)
    assert(value.length>100)
    const loaded=new Trial();await loaded.prepare(900)
    assert.equal(loaded.target(0).duration,900)
    assert.equal(loaded.target(1).duration,line.duration)
    assert.equal(loaded.target(2),null)
    const stale=new Trial();await stale.prepare(870)
    assert.equal(stale.target(0).duration,line.duration)
    store.getItem=()=>{throw new Error('Blocked')}
    const noStore=new Trial();await noStore.prepare(900)
    assert.equal(noStore.target(0).duration,line.duration)
  }finally{
    globalThis.fetch=fetch
    if(previous)Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage
  }
})
test('Long runs compact and remain playable within the storage budget',()=>{
  const s=new Drive(),r=new Recorder(s)
  s.started=true
  for(let i=1;i<=200000;i++){
    s.d=LENGTH*i/200000
    s.runTime=i/10
    s.finished=i===200000
    r.tick(s)
  }
  const bytes=r.bytes(2)
  assert(bytes.length<525000)
  const replay=new GhostLine(bytes)
  assert(Math.abs(replay.split(12000)-10000)<.01)
  assert.equal(replay.duration,20000)
})
test('Rival uses lightweight geometry on the main view only and fades before any overtake',async()=>{
  const original=globalThis.fetch
  globalThis.fetch=async path=>new Response(await readFile(new URL('../public/'+path,import.meta.url)))
  try{
    const scene=new T.Scene()
    const rival=new Rival(scene,await Promise.all([0,1,2].map(i=>vehicleData(i,true))))
    const s=new Drive();s.reset(0,'trial')
    s.rival=line.sample(100)
    s.d=s.rival.d-10
    for(let id=0;id<3;id++){
      s.rival.id=id
      rival.update(s,false)
      assert.equal(scene.children.length,1)
      const car=rival.car
      assert(car.visible&&car.data.lite)
      assert.equal(car.data.id,id)
      assert(car.position.distanceTo(roadPoint(s.rival.d,s.rival.l))<.013)
      car.traverse(o=>assert.equal(o.layers.mask,128))
      assert.equal(rival.uniforms.power.value,1)
      rival.update(s,true)
      assert(!car.visible)
    }
    s.d=s.rival.d-2
    rival.update(s,false)
    assert(!rival.car.visible)
    assert.equal(s.nearby.length,0)
  }finally{globalThis.fetch=original}
})
