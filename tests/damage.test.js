import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {CrashFX} from '../src/crash-fx.js'
import {PanelDamage,DamageJobs,contactFrame} from '../src/damage.js'
import {DentSolver} from '../src/damage-core.js'
import {MotionField} from '../src/crash-bodies.js'
import {skinFor} from '../src/crash-skin.js'
import {release} from '../src/debris.js'
import {limits} from '../src/crash-shaders.js'
import {Motor,lineup,vehicleData} from '../src/motor.js'
import {LightRig,common} from '../src/light.js'
import {Drive} from '../src/drive.js'
import {vehicleContact} from '../src/contact.js'
import {heading,roadPoint,random} from '../src/route.js'

// Feed the production model decoder local Blender exports, without a Vite
// server or GPU. Keep the global fetch hook scoped to the file reads.
async function bodies(){
  const original=globalThis.fetch
  globalThis.fetch=async path=>new Response(await readFile(new URL('../public/'+path,import.meta.url)))
  try{
    const list=[]
    for(let id=0;id<lineup.length;id++)list.push([await vehicleData(id),await vehicleData(id,true)])
    return list
  }finally{globalThis.fetch=original}
}
const data=await bodies()
const rig=new LightRig({})
const vehicle=d=>new Motor(d,rig.u,common,0)
const nose={point:[.17,.549,-2.208],normal:[0,0,-1],speed:36,deltaV:21,traffic:true}
const rear={point:[.49,.549,2.214],normal:[0,0,1],speed:-6,deltaV:8.4}
const scrape={point:[.961,.517,.1],normal:[1,0,0],side:1,speed:32,deltaV:1.6,scrape:true}

test('Contact frames scale with impulse, stay finite and extend along a sliding rail',()=>{
  const chip=contactFrame({...nose,deltaV:1})
  const severe=contactFrame(nose)
  const graze=contactFrame(scrape)
  const stationary=contactFrame({...scrape,scrape:false,speed:0})
  assert.ok(chip.crush<severe.crush)
  assert.ok(graze.w>stationary.w&&graze.crush<stationary.crush)
  const fallback=contactFrame({force:.5,side:-1,normal:[0,0,0]})
  assert.equal(fallback.nx,-1)
  assert.ok(Object.values(fallback).every(Number.isFinite))
})

test('All shell variants deform locally, preserve shared buffers and repair byte-for-byte',()=>{
  const wear=new T.DataTexture(new Uint8Array(4),1,1)
  for(const model of data.flat()){
    const car=vehicle(model),other=vehicle(model)
    const panel=new PanelDamage(car,wear,new T.Vector4())
    const original=model.body.attributes
    const untouched=original.position.array.slice()
    const {position,normal,crease}=car.shell.geometry.attributes
    assert.notEqual(car.shell.geometry,other.shell.geometry)
    assert.equal(car.shell.material.uniforms.paintRGB,car.params.paintRGB)
    panel.strike(nose)
    assert.equal(panel.events,1)
    let moved=0,peak=0,back=0
    for(let j=0;j<position.array.length;j+=3){
      const dz=position.array[j+2]-untouched[j+2]
      if(dz!==0)moved++
      if(untouched[j+2]>.5&&dz!==0)back++
      peak=Math.max(peak,dz)
    }
    assert.ok(peak>.25&&peak<.58&&moved>100)
    assert.equal(back,0)
    assert.ok(crease.array.some(v=>v>0))
    assert.deepEqual(other.shell.geometry.attributes.position.array,untouched)
    const before=position.array.slice()
    panel.strike(rear)
    assert.equal(panel.events,2)
    assert.notDeepEqual(position.array,before)
    assert.ok(position.array.every(Number.isFinite))
    assert.ok(crease.array.every(Number.isFinite))
    assert.notDeepEqual(normal.array,original.normal.array)
    panel.repair()
    assert.deepEqual(position.array,untouched)
    assert.deepEqual(normal.array,original.normal.array)
    assert.ok(crease.array.every(v=>v===0))
    assert.equal(panel.events,0)
    panel.dispose()
    assert.equal(car.shell.geometry,model.body)
    assert.equal(car.shell.material,car.material)
    car.material.dispose()
    other.material.dispose()
  }
  wear.dispose()
})

test('A direct strike crushes the ends without unbounded drift after repeated contacts',()=>{
  const source=data[0][0]
  const car=vehicle(source)
  const wear=new T.DataTexture(new Uint8Array(4),1,1)
  const panel=new PanelDamage(car,wear,new T.Vector4())
  for(let i=0;i<4;i++)panel.strike({...nose,point:[.72,.526,-2.18],normal:[.53,0,-.85],deltaV:48})
  const a=source.body.attributes.position.array,b=car.shell.geometry.attributes.position.array
  let dx=0,dy=0,dz=0
  for(let i=0;i<a.length;i+=3){
    dx=Math.max(dx,Math.abs(a[i]-b[i]))
    dy=Math.max(dy,Math.abs(a[i+1]-b[i+1]))
    dz=Math.max(dz,Math.abs(a[i+2]-b[i+2]))
  }
  assert.ok(dx<.34&&dy<.21&&dz<.58)
  assert.ok(dx>.2&&dz>.4)
  panel.dispose();car.material.dispose();wear.dispose()
})

test('A damaged front corner keeps its camber during steering and realigns after repair',()=>{
  const car=vehicle(data[0][0])
  const wear=new T.DataTexture(new Uint8Array(4),1,1)
  const panel=new PanelDamage(car,wear,new T.Vector4())
  const rims=car.rims.map(w=>w.position.clone())
  const wheel=car.rims[3],order=wheel.rotation.order
  panel.strike({...nose,point:[.83,.56,-2.12],normal:[.56,0,-.83],deltaV:27})
  const camber=wheel.rotation.z
  assert.ok(camber>.07&&wheel.position.z>rims[3].z+.03)
  assert.ok(car.rims.slice(0,3).every((w,i)=>w.position.equals(rims[i])))
  car.pose(3.51,.21,0,0,0,0,0)
  assert.equal(wheel.rotation.x,-3.51)
  assert.equal(wheel.rotation.y,-.21)
  assert.equal(wheel.rotation.z,camber)
  panel.repair()
  assert.equal(wheel.rotation.order,order)
  assert.equal(wheel.rotation.z,0)
  assert.ok(wheel.position.equals(rims[3]))
  panel.dispose();car.material.dispose();wear.dispose()
})

test('A real two-body impact drives both meshes, pauses, sheds debris, and clears on recovery',async()=>{
  const scene=new T.Scene(),fx=new CrashFX(scene,rig.u)
  const player=vehicle(data[0][0])
  let impulse=null
  const s=new Drive((name,event)=>{
    if(name==='impact'){impulse=event;fx.impact(event)}
    if(name==='recover')fx.reset()
  })
  s.reset(17315)
  s.l=.942;s.vel=53
  const t=s.traffic[0],other=vehicle(data[t.id][1])
  Object.assign(t,{active:true,sign:1,speed:14,sideVel:0,yaw:0,d:s.d+4.16,l:s.l,rot:0})
  const lookup=state=>state===t?other:null
  roadPoint(s.d,s.l,.01,player.position)
  player.rotation.y=-heading(s.d)
  fx.update(s,player,lookup)
  assert.equal(fx.root.visible,false)
  vehicleContact(s,t)
  assert.ok(impulse?.critical&&impulse.other===t)
  fx.update(s,player,lookup)
  await fx.jobs.idle()
  assert.equal(fx.player.events,1)
  assert.equal(fx.traffic.get(t).panels.events,1)
  assert.ok(player.lampHealth.x<1||player.lampHealth.y<1)
  assert.equal(player.lampHealth.z+player.lampHealth.w,2)
  assert.ok(other.lampHealth.z<1||other.lampHealth.w<1)
  assert.equal(other.lampHealth.x+other.lampHealth.y,2)
  const otherLights=other.lampHealth.clone()
  assert.notEqual(other.shell.geometry,other.data.body)
  assert.ok(fx.heat.w>0&&fx.root.visible)
  assert.ok(fx.sparks.active.length>10)
  assert.ok(fx.fragments.active.length>5)
  s.time=.146
  fx.update(s,player,lookup)
  assert.ok(fx.draws.clouds.mesh.visible)
  const frozen=fx.draws.streaks.data.slice()
  fx.update(s,player,lookup)
  assert.deepEqual(fx.draws.streaks.data,frozen)
  for(let i=0;i<120;i++){
    s.time+=1/60
    fx.update(s,player,lookup)
  }
  assert.ok(fx.fragments.active.some(p=>p.settled))
  for(const [key,limit] of Object.entries(limits)){
    const batch=fx.draws[key]
    assert.ok(batch.mesh.geometry.instanceCount<=limit)
    assert.ok(batch.data.every(Number.isFinite))
  }
  // Release the instance before its traffic pool can reuse it for another car.
  fx.update(s,player,()=>null)
  assert.equal(fx.traffic.size,0)
  assert.equal(other.shell.geometry,other.data.body)
  assert.deepEqual(other.lampHealth.toArray(),[1,1,1,1])
  s.time+=8
  fx.update(s,player,lookup)
  assert.ok(otherLights.equals(other.lampHealth))
  assert.equal(fx.heat.w,0)
  assert.equal(fx.root.visible,false)
  assert.notDeepEqual(player.shell.geometry.attributes.position.array,player.data.body.attributes.position.array)
  // Even a duplicate high-impulse event cannot re-ignite the same wreck.
  fx.impact({...scrape,critical:true})
  fx.impact({...nose,critical:true})
  fx.update(s,player,lookup)
  assert.equal(fx.fire,null)
  assert.equal(fx.heat.w,0)
  s.recover()
  assert.equal(fx.player.events,0)
  assert.deepEqual(player.lampHealth.toArray(),[1,1,1,1])
  assert.deepEqual(other.lampHealth.toArray(),[1,1,1,1])
  assert.deepEqual(player.shell.geometry.attributes.position.array,player.data.body.attributes.position.array)
  s.scrape=.89;s.contact=scrape;s.vel=32
  fx.impact(scrape)
  for(let i=0;i<15;i++){s.time+=1/60;fx.update(s,player,lookup)}
  assert.ok(fx.sparks.active.length>5)
  assert.equal(fx.fire,null)
  fx.impact({...nose,critical:true})
  fx.update(s,player,lookup)
  assert.ok(fx.fire&&fx.heat.w>0)
  fx.reset()
  assert.ok(fx.passes.every(p=>!p.mesh.visible&&p.mesh.geometry.instanceCount===0))
  fx.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(player.shell.geometry,player.data.body)
  player.material.dispose();other.material.dispose()
})

// Enqueue the exact snapshots a worker would transfer, but deliberately
// hold delivery across a recovery, a pool assignment and an error. This is
// deterministic and does not create worker threads, WebGL or a browser.
function delayedJobs(){
  const jobs=new DamageJobs(),models=new Map(),outputs=[]
  jobs.worker={
    postMessage({id,source,frame}){
      if(source){models.set(id,new DentSolver(source));return}
      if(!frame){models.delete(id);return}
      const solver=models.get(id)
      if(!solver.strike(frame)){outputs.push({id});return}
      outputs.push({id,position:solver.position.slice(),normal:solver.normal.slice(),crease:solver.crease.slice()})
    },
    terminate(){models.clear()}
  }
  return {jobs,models,outputs}
}

test('A repair invalidates late worker replies, and fallback resumes the last committed deformation',async()=>{
  const {jobs,models,outputs}=delayedJobs()
  const car=vehicle(data[1][1])
  const panel=new PanelDamage(car,jobs.map,new T.Vector4(),jobs)
  const attrs=car.shell.geometry.attributes
  const initial=panel.id
  panel.strike(nose)
  const waiting=jobs.idle()
  panel.repair()
  await waiting
  assert.ok(!models.has(initial)&&jobs.empty())
  panel.strike(rear)
  assert.ok(panel.id>initial)
  jobs.receive(outputs.shift())
  assert.equal(panel.events,0)
  assert.equal(panel.queued.length,1)
  assert.deepEqual(attrs.position.array,car.data.body.attributes.position.array)
  const first=outputs.shift()
  jobs.receive(first)
  jobs.receive(first)
  assert.equal(panel.events,1)
  panel.strike(nose)
  panel.strike(scrape)
  const correct=outputs.at(-1)
  const idle=jobs.idle()
  jobs.fallback()
  await idle
  assert.equal(models.size,0)
  assert.equal(panel.events,3)
  for(const key of ['position','normal','crease'])assert.deepEqual(attrs[key].array,correct[key])
  // A queued message from the terminated worker cannot overwrite the fallback.
  jobs.receive(outputs.shift())
  assert.equal(panel.events,3)
  assert.deepEqual(attrs.position.array,correct.position)
  panel.dispose()
  panel.dispose()
  jobs.dispose()
  car.material.dispose()
})

test('Damage and bent hubs survive a traffic pool swap, including a snapshot delivered while detached',()=>{
  const {jobs,outputs}=delayedJobs()
  const car=vehicle(data[0][1]),replacement=vehicle(data[0][1])
  replacement.setPaint(4)
  const panel=new PanelDamage(car,jobs.map,new T.Vector4(),jobs)
  const other=new PanelDamage(replacement,jobs.map,new T.Vector4(),jobs)
  const hit={...nose,point:[.87,.55,-2.14],normal:[.54,0,-.84],deltaV:24}
  panel.strike(hit)
  const bend=car.rims[3].position.clone(),camber=car.rims[3].rotation.z
  const old=panel.id
  panel.detach()
  assert.equal(car.rims[3].rotation.z,0)
  assert.equal(car.shell.geometry,car.data.body)
  other.detach()
  assert.ok(other.attach(car))
  jobs.receive(outputs.shift())
  assert.deepEqual(car.shell.geometry.attributes.position.array,car.data.body.attributes.position.array)
  assert.ok(panel.attach(replacement))
  assert.equal(replacement.shell.material.uniforms.paintRGB,replacement.params.paintRGB)
  assert.equal(replacement.rims[3].rotation.z,camber)
  assert.ok(replacement.rims[3].position.equals(bend))
  assert.notDeepEqual(replacement.shell.geometry.attributes.position.array,car.data.body.attributes.position.array)
  panel.strike(rear)
  panel.dispose()
  jobs.receive(outputs.shift())
  assert.ok(!jobs.panels.has(old))
  assert.equal(replacement.shell.geometry,car.data.body)
  assert.equal(replacement.rims[3].rotation.z,0)
  assert.equal(other.events,0)
  other.dispose();jobs.dispose()
  car.material.dispose();replacement.material.dispose()
})

test('Camera culling restores the same damaged actor and permanently releases expired traffic',()=>{
  const fx=new CrashFX(new T.Scene(),rig.u)
  const player=vehicle(data[0][0]),first=vehicle(data[1][1]),next=vehicle(data[1][1])
  const t={d:434,l:1.75,active:true,id:1,speed:14,rot:0}
  const s={time:1,d:430,l:1.75,vel:23,traffic:[t],nearby:[t]}
  for(const [state,car] of [[s,player],[t,first],[t,next]]){
    roadPoint(state.d,state.l,.01,car.position)
    car.rotation.y=-heading(state.d)
  }
  let visible=first
  const lookup=state=>state===t?visible:null
  fx.impact({...nose,deltaV:9.5,other:t,otherNormal:[0,0,1],otherPoint:[.43,.55,2.24],otherDeltaV:10.1})
  fx.update(s,player,lookup)
  const saved=first.shell.geometry
  const expected=saved.attributes.position.array.slice()
  visible=null
  s.time+=7
  fx.update(s,player,lookup)
  assert.ok(!fx.root.visible)
  assert.equal(first.shell.geometry,first.data.body)
  assert.equal(fx.parked.size,1)
  visible=next
  fx.update(s,player,lookup)
  assert.equal(next.shell.geometry,saved)
  assert.deepEqual(next.shell.geometry.attributes.position.array,expected)
  t.active=false
  fx.update(s,player,lookup)
  assert.equal(next.shell.geometry,next.data.body)
  assert.equal(fx.parked.size+fx.traffic.size,0)
  fx.dispose()
  for(const car of [player,first,next])car.material.dispose()
})

test('Repeated strikes distinguish contact locations and reset on route jumps or rewind',()=>{
  const fx=new CrashFX(new T.Scene(),rig.u)
  const car=vehicle(data[2][1])
  const s={time:1,d:93,vel:31}
  roadPoint(s.d,0,0,car.position)
  car.rotation.y=-heading(s.d)
  const hit={...scrape,deltaV:1.1,point:[.928,.53,-1.47]}
  fx.impact(hit)
  fx.impact(hit)
  fx.impact({...hit,point:[.921,.55,-1.43]})
  fx.impact({...hit,point:[.912,.55,1.66]})
  fx.update(s,car)
  assert.equal(fx.player.events,2)
  const forward=new T.Vector3(0,0,-1).applyQuaternion(car.quaternion)
  const mean=()=>fx.sparks.active.reduce((sum,p)=>sum+forward.dot(p.v),0)/fx.sparks.active.length
  assert.ok(mean()>6)
  fx.reset()
  fx.impact({...scrape,speed:-27})
  fx.update(s,car)
  assert.ok(mean()< -6)
  fx.impact(nose)
  s.time+=1/60;s.d+=2800
  roadPoint(s.d,0,0,car.position)
  fx.update(s,car)
  assert.equal(fx.player.events,0)
  assert.equal(fx.heat.w,0)
  assert.equal(fx.motion.count,0)
  assert.ok(!fx.root.visible)
  fx.impact(nose)
  fx.update(s,car)
  assert.ok(fx.fire)
  s.time=0
  fx.update(s,car)
  assert.equal(fx.player.events,0)
  assert.equal(fx.fire,null)
  assert.ok(!fx.root.visible)
  fx.dispose();car.material.dispose()
})

test('Fragment contact follows a crushed bumper on each Blender shell and restores on repair',()=>{
  const wear=new T.DataTexture(new Uint8Array(4),1,1)
  for(const entry of data.flat()){
    const car=vehicle(entry)
    const panel=new PanelDamage(car,wear,new T.Vector4())
    const field=new MotionField(),state={d:0,vel:0}
    const velocity=z=>{
      field.sample(car,state,null,.03)
      const end=new T.Vector3(.17,.44,z)
      const start=new T.Vector3(.17,.44,-2.62)
      const p={p:end,v:new T.Vector3(0,0,(z+2.62)/.03),radiusHit:.01}
      field.touch(p,start,0,1,.03)
      return p.v.z
    }
    assert.ok(velocity(-2.01)<0)
    panel.strike({...nose,deltaV:27})
    assert.equal(skinFor(car.data.body),undefined)
    assert.ok(velocity(-2.01)>0)
    assert.ok(velocity(-1.41)<0)
    panel.repair()
    assert.equal(skinFor(panel.geometry),undefined)
    assert.ok(velocity(-2.01)<0)
    panel.dispose();car.material.dispose()
  }
  wear.dispose()
})

test('A metal strike produces directional secondary sparks without retriggering fire',()=>{
  const fx=new CrashFX(new T.Scene(),rig.u)
  const car=vehicle(data[1][1])
  const s={time:1,d:121,vel:0,rain:0}
  roadPoint(s.d,0,0,car.position)
  car.rotation.y=-heading(s.d)
  const hit={...scrape,scrape:false,deltaV:13,speed:14}
  fx.rng=random(411)
  fx.impact(hit)
  fx.update(s,car)
  const dry=fx.fragments.active[0].friction
  fx.reset()
  s.rain=1;s.ride={water:1}
  fx.rng=random(411)
  fx.impact(hit)
  fx.update(s,car)
  assert.ok(fx.fragments.active[0].friction<dry)
  fx.sparks.clear()
  const p=fx.fragments.active.find(fragment=>fragment.chip.left===2)
  assert.ok(p)
  p.age=.12
  p.q.identity()
  p.spin=0
  roadPoint(s.d,2.4,.052,p.p)
  p.v.set(1,-8,-5)
  release(p,s.d)
  s.time+=1/60
  fx.update(s,car)
  assert.equal(p.chip.left,1)
  assert.ok(fx.sparks.active.length>0&&fx.sparks.active.length<=11)
  assert.ok(fx.sparks.active.every(spark=>spark.ground.up.dot(spark.v)>0&&spark.ground.h>.004))
  assert.equal(fx.fire,null)
  assert.equal(fx.heat.w,0)
  const count=fx.sparks.active.length
  fx.update(s,car)
  assert.equal(fx.sparks.active.length,count)
  fx.reset()
  const first={...nose,deltaV:16,critical:true}
  fx.impact(first)
  for(let i=0;i<16;i++)fx.impact({...nose,deltaV:28+i,critical:false})
  assert.equal(fx.queue.length,8)
  assert.ok(fx.queue.includes(first))
  fx.dispose();car.material.dispose()
})
