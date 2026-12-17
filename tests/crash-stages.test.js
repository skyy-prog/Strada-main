import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Scene,Vector3,Vector4} from 'three'
import {CrashFX} from '../src/crash-fx.js'
import {Drive} from '../src/drive.js'
import {barrierContact,vehicleContact} from '../src/contact.js'
import {MAX_PARTS} from '../src/crash-trim.js'
import {GlassDamage} from '../src/damage-glass.js'
import {LensDamage,lensFaces} from '../src/damage-lenses.js'
import {LampDamage,lampProbes} from '../src/dent-lamps.js'
import {support} from '../src/debris.js'
import {anchorOnSkin,skinFor,uncrumple} from '../src/crash-skin.js'
import {TrimDamage} from '../src/damage-trim.js'
import {measureParts} from '../src/damage-components.js'
import {connectDamageWorker} from '../src/damage-channel.js'
import {DamageJobs,PanelDamage,contactFrame,impactPrograms} from '../src/damage.js'
import {DentSolver} from '../src/damage-core.js'
import {vehicleData,Motor} from '../src/motor.js'
import {LightRig,common} from '../src/light.js'
import {bank,grade,heading,roadPoint} from '../src/route.js'

// Use the actual indexed STR1 shells and the CPU-side transforms only.
async function bodies(){
  const fetch=globalThis.fetch,models=[]
  globalThis.fetch=async p=>new Response(readFileSync(new URL('../public/'+p,import.meta.url)))
  try{
    for(let i=0;i<6;i++){
      if(i<3)models.push(await vehicleData(i))
      models.push(await vehicleData(i,true))
    }
    return models
  }finally{globalThis.fetch=fetch}
}
const models=await bodies()
const rig=new LightRig({})
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i])
const vehicle=(model=models[0])=>new Motor(model,rig.u,common,0)
const nose={point:[.09,.549,-2.208],normal:[0,0,-1],speed:32,deltaV:21,traffic:true}
const rear={point:[.017,.549,2.218],normal:[0,0,1],speed:-3,deltaV:17}
const door={point:[.958,.549,-.48],normal:[1,0,0],side:1,speed:0,deltaV:13,slipSpeed:-4}
const offsetWreck={point:[-.892,.549,-2.277],normal:[-.76652,0,-.64221],
  speed:58.3,deltaV:28.5585,slipSpeed:45.06,closing:37.22,normalImpulse:39475,energyJ:1349300,critical:true}
const sourceOf=m=>({rest:m.body.attributes.position.array,normal:m.body.attributes.normal.array,
  variant:m.variant,ids:m.body.attributes.finish.array,idx:m.body.index.array,scale:32767,front:m.front,rear:m.rear})

function pose(s,car){
  roadPoint(s.d,s.l,.009,car.position)
  car.rotation.set(Math.atan(grade(s.d)),-heading(s.d),Math.atan(bank(s.d)),'YXZ')
  car.pose((s.d-1342)/car.data.radius,.035,0,0,0,0,0)
  car.updateMatrixWorld()
}
function run(model){
  const scene=new Scene(),fx=new CrashFX(scene,rig.u),player=vehicle(model)
  const s={time:1,d:1342,l:0,vel:0,tyreDamage:[0,0,0,0],engineDamage:0,nearby:[]}
  const tick=(dt,lookup)=>{
    s.time+=dt;s.d+=s.vel*dt
    pose(s,player);fx.update(s,player,lookup)
  }
  tick(0)
  const end=()=>{fx.dispose();player.material.dispose();assert.equal(scene.children.length,0)}
  return {s,fx,player,tick,end}
}

test('Sliding work abrades in the signed slip direction instead of crushing like a head-on impact',()=>{
  const scrape={...door,point:[.949,.549,0],deltaV:2.4,scrape:true,closing:2.5,
    energyJ:37200,normalImpulse:3580,tangentImpulse:906,slipSpeed:39}
  const a=contactFrame(scrape),b=contactFrame({...scrape,slipSpeed:-39,tangentImpulse:-906})
  assert.equal(a.plastic,4475)
  assert.ok(a.grinding>.67&&a.crush<.025)
  assert.equal(a.drag,-b.drag)
  const source=sourceOf(models[1])
  function centroid(frame){
    const solver=new DentSolver(source)
    solver.strike(frame)
    let weight=0,total=0
    for(let i=0;i<solver.crease.length/4;i++){
      const dz=source.rest[3*i+2]
      const w=solver.crease[4*i]
      weight+=w;total+=dz*w
    }
    return total/weight
  }
  assert.ok(centroid(a)<centroid(b)-.196)
  const severe=contactFrame({...nose,normalImpulse:32600,closing:41,energyJ:652000})
  assert.ok(severe.crush>.462&&severe.plastic>620000)
})

test('A transferred component survey neither consumes a queued dent nor detaches a welded mirror',()=>{
  const jobs=new DamageJobs(),messages=[]
  jobs.worker={postMessage(message){messages.push(message)},terminate(){}}
  const car=vehicle({...models[0],body:models[0].body.clone()})
  const panel=new PanelDamage(car,jobs.map,new Vector4(),jobs)
  const {id,source,survey}=messages[0]
  assert.ok(survey&&id===panel.id)
  const parts=measureParts(source)
  const welded=source.idx.slice()
  welded[0]=parts[1].start+3
  welded[1]=0;welded[2]=1
  const locked=measureParts({...source,idx:welded})
  assert.equal(locked[1],null)
  assert.ok(locked[0]&&locked[2])
  const transfer=parts.map(part=>part.triangles.buffer)
  const data=structuredClone({id,components:parts},{transfer})
  assert.ok(transfer.every(buffer=>buffer.byteLength===0))
  panel.strike(nose)
  jobs.receive({...data,id:id+1})
  assert.ok(panel.trim.needsSurvey)
  jobs.receive(data)
  assert.equal(panel.queued.length,1)
  assert.equal(panel.events,0)
  assert.ok(!panel.trim.needsSurvey)
  const frame=panel.strike(door)
  assert.equal(frame.trim[0].part.slot,1)
  assert.ok(frame.trim[0].origin.isVector3)
  assert.equal(panel.queued.length,2)
  panel.repair()
  jobs.receive(data)
  assert.ok(!panel.damaged)
  panel.strike(nose)
  assert.ok(messages.some(m=>m.id===panel.id&&m.source&&!m.survey))
  panel.dispose();jobs.dispose();car.material.dispose();car.data.body.dispose()
})

test('All nine shells retain independent window cracks, folding mirrors and complete breakaway plate assemblies',()=>{
  for(const model of models){
    const source=sourceOf(model)
    const pristine=source.idx.slice()
    const shell=model.body.clone()
    const glass=new GlassDamage(source),trim=new TrimDamage(shell,source)
    assert.ok(glass.table.vertices.every(a=>a.length>=30))
    const light=contactFrame({...door,deltaV:.58,speed:22,scrape:true})
    assert.equal(trim.strike(light),null)
    assert.equal(glass.strike(light,source),null)
    assert.ok(!trim.active&&!glass.active&&same(shell.index.array,pristine))
    for(const side of [-1,1]){
      const hit={...door,point:[side*.958,.549,-.48],normal:[side,0,0],slipSpeed:-4*side}
      const slot=side<0?0:1
      const first=contactFrame({...hit,deltaV:5.7})
      assert.equal(trim.strike(first),null)
      const fold=trim.folds[slot]
      assert.ok(fold.y>fold.x&&Math.abs(fold.w)>.09)
      assert.ok(same(shell.index.array,pristine))
      const hard=contactFrame(hit)
      const [piece]=trim.strike(hard)
      assert.equal(piece.part.slot,slot)
      assert.ok(Math.abs(piece.angle)>.09&&piece.part.triangles.length>=80)
      for(const i of piece.part.triangles){
        assert.equal(shell.index.array[i],shell.index.array[i+1])
        assert.equal(shell.index.array[i],shell.index.array[i+2])
      }
      assert.equal(trim.strike(hard),null)
      const debris=glass.strike(hard,source)
      assert.ok(debris.some(f=>f.slot===slot+2))
      const mark=glass.scars[slot+2]
      assert.ok(mark.w>.74&&mark.x*side>.52&&mark.y>.76)
      assert.equal(glass.scars[3-slot].w,0)
      assert.equal(glass.strike(hard,source),null)
      trim.repair();glass.repair()
      assert.ok(same(shell.index.array,pristine)&&same(source.idx,pristine))
    }
    const back=contactFrame(rear)
    trim.strike(contactFrame({...rear,deltaV:8}))
    assert.equal(trim.detached,0)
    const [piece]=trim.strike(back)
    assert.equal(piece.part.slot,2)
    assert.ok(piece.part.half.x>.25&&piece.part.center.z>2.08)
    for(let i=0;i<source.ids.length;i+=2){
      if(source.ids[i]===12&&source.rest[1.5*i+2]>1.8)assert.ok(i/2>=piece.part.start&&i/2<piece.part.end)
    }
    glass.strike(back,source)
    assert.ok(glass.scars[1].w>.79&&glass.scars[0].w===0)
    const front=contactFrame({...nose,point:[-.397,.549,-2.21]})
    glass.strike(front,source)
    assert.ok(glass.scars[0].w>.7&&glass.scars[0].x<0)
    const first=glass.scars[0].clone()
    glass.strike(contactFrame({...nose,point:[.561,.549,-2.21]}),source)
    assert.ok(glass.scars[4].w>0&&glass.scars[0].equals(first))
    trim.repair();glass.repair()
    assert.ok(same(source.idx,pristine)&&same(shell.index.array,pristine))
    assert.ok(!trim.active&&!glass.active)
    shell.dispose()
  }
})

test('Independent trim failures survive worker fallback and pooled replacement, never late repair replies',()=>{
  const jobs=new DamageJobs()
  jobs.worker={postMessage(){},terminate(){}}
  const car=vehicle(models[1]),next=vehicle(models[1])
  const p=new PanelDamage(car,jobs.map,new Vector4(),jobs)
  assert.equal(car.panelDamage,p)
  const first=p.strike(door)
  assert.equal(first.trim.length,1)
  assert.equal(first.glass.length,1)
  assert.ok(p.damaged&&p.events===0&&p.queued.length===1)
  const stale=p.id,geometry=p.geometry
  const indices=geometry.index.array.slice()
  p.detach()
  assert.equal(car.panelDamage,null)
  assert.equal(car.shell.geometry,car.data.body)
  assert.ok(p.attach(next))
  assert.equal(next.panelDamage,p)
  assert.equal(next.shell.geometry,geometry)
  assert.equal(p.material.uniforms.windowScars.value,p.glass.scars)
  jobs.fallback()
  assert.ok(p.events===1&&p.trim.detached===2&&same(indices,geometry.index.array))
  assert.ok(p.wave.w>0)
  p.advance(0)
  assert.equal(p.axis.z,0)
  p.advance(.024)
  assert.ok(p.axis.z>0&&p.axis.z<1)
  p.advance(.211)
  assert.equal(p.wave.w,0)
  p.repair()
  jobs.receive({id:stale,position:new Float32Array(2)})
  assert.ok(!p.damaged&&!p.glass.active&&!p.trim.active)
  assert.equal(next.panelDamage,p)
  assert.ok(same(geometry.index.array,next.data.body.index.array))
  p.dispose();jobs.dispose();car.material.dispose();next.material.dispose()
  assert.equal(next.panelDamage,null)
})

test('The original separated mirror and plate independently tumble, freeze, settle and clear at repair',()=>{
  const {fx,player,tick,end}=run()
  fx.impact(door);fx.impact({...rear,critical:true});tick(.016)
  assert.equal(fx.fire,null)
  assert.equal(fx.parts.active.length,2)
  assert.ok(fx.parts.active.length<=MAX_PARTS)
  assert.ok(fx.fragments.active.some(p=>p.kind==='glass'))
  const pieces=fx.parts.active.slice(),point=new Vector3()
  for(const p of pieces){
    const {mesh}=p
    assert.ok(p.contour.length>=24&&mesh.geometry.attributes.position.count>240)
    assert.ok(mesh.geometry.index.array.every(k=>k<mesh.geometry.attributes.position.count))
    assert.equal(mesh.parent,fx.root)
    assert.notEqual(mesh.material.uniforms.paintRGB.value,player.params.paintRGB.value)
  }
  const pos=pieces.map(p=>p.p.clone()),angles=pieces.map(p=>p.q.clone())
  tick(0)
  assert.ok(pieces.every((p,i)=>p.p.equals(pos[i])&&p.q.equals(angles[i])))
  fx.sparks.clear();fx.fragments.clear()
  tick(.06)
  assert.ok(pieces.every((p,i)=>p.p.distanceTo(pos[i])>.033&&p.q.angleTo(angles[i])>.126))
  for(let i=0;i<112;i++)tick(.03)
  for(const p of pieces){
    assert.ok(p.settled&&p.v.lengthSq()===0&&p.spin===0)
    const verts=p.mesh.geometry.attributes.position
    let min=Infinity
    for(let j=0;j<verts.count;j++){
      point.fromBufferAttribute(verts,j).applyQuaternion(p.q).add(p.p).sub(p.ground.origin)
      min=Math.min(min,p.ground.up.dot(point))
    }
    assert.ok(min>-.002&&min<.002)
  }
  fx.reset()
  assert.ok(!fx.root.visible&&fx.parts.active.length===0)
  assert.ok(pieces.every(p=>!p.mesh.parent))
  assert.ok(same(player.shell.geometry.index.array,player.data.body.index.array))
  end()
})

test('Low-energy wrecks vent, concentrated catastrophic intrusion ignites once and scorches the local shell',()=>{
  const {fx,tick,end}=run(models[3])
  for(const h of [
    {...nose,critical:true,deltaV:16,normalImpulse:23000,closing:15,energyJ:161000},
    {...door,critical:true,deltaV:24,slipSpeed:47,scrape:true,energyJ:611000,normalImpulse:33000,closing:19}
  ]){
    fx.impact(h);tick(.016)
    assert.ok(fx.wreck&&!fx.fire&&!fx.heat.w&&!fx.player.hotScar.w)
    assert.ok(fx.plumes.active.some(p=>!p.heat))
    fx.reset();tick(0)
  }
  const hard={...nose,critical:true,deltaV:26,normalImpulse:38900,closing:34,energyJ:615000}
  fx.impact(hard);tick(.016)
  const first=fx.fire
  assert.ok(first&&fx.heat.w>2&&fx.player.hotScar.w>.81)
  assert.ok(fx.fragments.active.some(p=>p.temp>.4))
  fx.impact({...hard});tick(.052)
  assert.equal(fx.fire,first)
  for(const pass of fx.passes)assert.ok(pass.data.every(Number.isFinite))
  tick(6.7)
  assert.ok(!fx.fire&&!fx.heat.w&&fx.player.hotScar.w>.81)
  fx.reset()
  assert.equal(fx.player.hotScar.w,0)
  end()
})

test('A moving corner wreck sheds cooling smoke while the sustained flame follows the actual vent',()=>{
  const {s,fx,player,tick,end}=run(models[2])
  s.vel=32
  const sample=()=>{
    const b=fx.draws.clouds
    let remote=0,local=0,fire=0
    for(let i=0;i<b.mesh.geometry.instanceCount*16;i+=16){
      const p=new Vector3().fromArray(b.data,i)
      const dist=p.distanceTo(player.position)
      if(b.data[i+8]<.04)continue
      if(dist>5){
        remote++
        assert.ok(b.data[i+9]<.001,'smoke left on the road must not stay alight')
      }
      if(b.data[i+9]>.53){
        fire++
        if(b.data[i+11]>.5)local++
        assert.ok(p.distanceTo(fx.heat)<3.31)
      }
    }
    return {remote,local,fire}
  }
  fx.impact(offsetWreck)
  tick(0);tick(7/120)
  assert.ok(sample().fire>=2)
  for(let i=0;i<4;i++){tick(14/120);sample()}
  const {remote,local}=sample()
  assert.ok(remote>0&&local>0)
  const {geometry}=fx.player,{anchor}=fx.fire
  const target=new Vector3(),inverse=uncrumple(skinFor(geometry),anchor,new Vector3())
  assert.ok(anchorOnSkin(geometry,anchor,target))
  assert.ok(target.distanceTo(anchor)>.11)
  assert.ok(inverse.add(target).multiplyScalar(.5).distanceTo(anchor)<1e-6)
  assert.ok(target.applyMatrix4(player.shell.matrixWorld).distanceTo(fx.heat)<.0001)
  const frozen=fx.draws.clouds.data.slice()
  tick(0)
  assert.ok(same(frozen,fx.draws.clouds.data))
  // A subsequent blow can move the emitter, including when its geometry
  // commit arrives during a paused view. It must not restart ignition.
  const old=fx.heat.clone(),burn=fx.fire
  fx.impact({...offsetWreck,point:[-.68,.682,-2.16],critical:false,deltaV:8.7})
  tick(0)
  assert.ok(old.equals(fx.heat)&&fx.fire===burn)
  assert.ok(anchorOnSkin(geometry,anchor,target))
  assert.ok(target.applyMatrix4(player.shell.matrixWorld).distanceTo(old)>.018)
  tick(.25)
  assert.ok(anchorOnSkin(geometry,anchor,target))
  assert.ok(target.applyMatrix4(player.shell.matrixWorld).distanceTo(fx.heat)<.0002)
  fx.reset()
  assert.ok(!anchorOnSkin(geometry,anchor,target))
  assert.ok(!fx.fire&&!fx.heat.w&&!fx.draws.clouds.mesh.visible)
  end()
})

test('Paint stripping tracks measured panel strain and remains local after a second hit',()=>{
  const source=sourceOf(models[2])
  const mild=new DentSolver(source)
  mild.strike(contactFrame({...offsetWreck,deltaV:2.5,normalImpulse:3550,closing:2.49,energyJ:5260}))
  assert.ok(mild.crease.every((v,i)=>i%4!==1||v<.711))
  const hard=new DentSolver(source)
  hard.strike(contactFrame(offsetWreck))
  const torn=[],intact=[]
  let crest=0,valley=0
  for(let k=0;k<hard.crease.length;k+=4){
    if(source.ids[k/2]!==0)continue
    const j=3*k/4
    const rise=hard.position[j+1]-source.rest[j+1]
    crest=Math.max(crest,rise);valley=Math.min(valley,rise)
    if(hard.crease[k+1]>.721){
      assert.ok(source.rest[j+2]<-.48)
      torn.push(k)
    }else if(hard.crease[k]>.46)intact.push(k)
  }
  assert.ok(torn.length>90&&intact.length>90)
  assert.ok(crest>.121&&crest<.203&&valley<-.023)
  const prior=hard.crease.slice()
  hard.strike(contactFrame({...nose,point:[-.676,.526,-2.18],deltaV:11}))
  for(const k of torn)assert.ok(hard.crease[k+1]>=prior[k+1])
})

test('A failed circuit can lose its actual lens in two stages without cutting metal or the other side',()=>{
  for(const model of models){
    const source=sourceOf(model),copy=source.idx.slice()
    const shell=model.body.clone()
    const table=lensFaces(source)
    assert.equal(table[8],table.length)
    const lamps=new LampDamage(null),lenses=new LensDamage(shell,source)
    for(const slot of [0,2]){
      const points=lampProbes(source)[slot],j=points[Math.floor(.62*points.length)]
      const point=Array.from(source.rest.subarray(j,j+3))
      const hit={normal:[0,0,Math.sign(point[2])],point}
      const strike=deltaV=>{
        const f=contactFrame({...hit,deltaV})
        lamps.strike(f,source)
        return lenses.strike(f,lamps)
      }
      assert.equal(strike(2.4),null)
      assert.ok(same(shell.index.array,copy))
      for(const deltaV of [8.9,18]){
        const chips=strike(deltaV)
        const piece=chips?.find(p=>p.slot===slot)
        assert.ok(piece?.area>0&&piece.x<0&&Number.isFinite(piece.y))
        assert.equal(lamps.health.getComponent(slot),0)
      }
      assert.equal(strike(26),null)
      assert.ok(lenses.open&(1<<slot))
      assert.ok(lenses.shattered&(1<<slot))
      for(let i=0;i<copy.length;i+=3){
        const a=shell.index.array
        if(a[i+1]===copy[i+1]&&a[i+2]===copy[i+2])continue
        assert.ok(a[i]===a[i+1]&&a[i]===a[i+2])
        assert.ok([1,7,8,9,10].includes(source.ids[2*copy[i]]))
        assert.ok(source.rest[3*copy[i]]<0)
      }
      assert.ok(same(source.idx,copy))
      lamps.repair();lenses.repair()
      assert.ok(same(shell.index.array,copy))
    }
    shell.dispose()
  }
})

test('Glass slivers and twisted metal use their own drawn contours for sloped contact',()=>{
  const {s,fx,tick,end}=run(models[2])
  s.vel=32
  fx.impact(offsetWreck);tick(.016)
  const shards=fx.draws.shards,g=shards.mesh.geometry
  const points=['position','glassPoint','foldedPoint'].map(n=>g.attributes[n])
  const n=new Vector3(.186,.991,-.251).normalize()
  assert.ok(fx.fragments.active.some(p=>p.kind==='lens'))
  assert.ok(fx.fragments.active.some(p=>p.kind==='body'&&p.folded>.476))
  assert.equal(g.instanceCount,fx.fragments.active.length)
  const v=new Vector3(),tmp=new Vector3()
  for(let i=0;i<g.instanceCount;i++){
    const p=fx.fragments.active[i]
    const a=g.attributes.splinter.getX(i),b=g.attributes.splinter.getY(i)
    const w=g.attributes.shard.getW(i),l=g.attributes.scale2.getX(i),bend=g.attributes.scale2.getY(i)
    let min=Infinity
    for(let j=0;j<points[0].count;j++){
      v.fromBufferAttribute(points[0],j).multiplyScalar(1-a-b)
      v.addScaledVector(tmp.fromBufferAttribute(points[1],j),a)
      v.addScaledVector(tmp.fromBufferAttribute(points[2],j),b)
      v.set(v.x*w,v.y*w*bend,v.z*l).applyQuaternion(p.q)
      min=Math.min(min,n.dot(v))
    }
    assert.ok(Math.abs(support(p,n)+min-.0013)<.00001)
  }
  end()
})

test('A moderate puncture follows the live pressure sample, including repeated paused frames',()=>{
  const {s,fx,player,tick,end}=run()
  s.ride={wheels:Array.from({length:4},()=>({load:0,pressure:1}))}
  s.tyreDamage[1]=.728
  const wheel=player.rims[3],patch=player.material.uniforms.tyrePatch.value
  const clean=patch[1]
  fx.impact({...door,point:[.94,.549,-1.34],deltaV:8.51,speed:14})
  tick(.016)
  let prior=0
  for(const pressure of [.96,.87,.68,.49]){
    s.ride.wheels[1].pressure=pressure
    tick(.016)
    const drop=wheel.userData.pressureDrop,footprint=patch[1]
    assert.ok(drop>prior&&footprint>clean)
    assert.ok(Math.abs(drop-.018*(1-pressure))<1e-6)
    tick(0)
    assert.equal(wheel.userData.pressureDrop,drop)
    assert.equal(patch[1],footprint)
    prior=drop
  }
  fx.reset()
  assert.equal(wheel.userData.pressureDrop,0)
  assert.equal(patch[1],clean)
  end()
})

test('Pressure loss, persistent oil smoke and broken tread follow the damaged corner through stops and repair',()=>{
  const {s,fx,player,tick,end}=run()
  const u=player.material.uniforms,wheel=player.rims[3]
  const clean=u.tyrePatch.value.slice()
  s.vel=24;s.engineDamage=.74;s.tyreDamage[1]=.996
  fx.impact({...door,point:[.94,.549,-1.34],deltaV:11.5,speed:31})
  tick(.016)
  assert.ok(wheel.userData.pressureDrop>.014&&wheel.userData.hubShift<0)
  assert.ok(u.tyrePatch.value[1]>clean[1]+.014)
  assert.equal(u.tyrePatch.value[0],clean[0])
  const damaged=u.tyrePatch.value.slice()
  tick(0);tick(0)
  assert.ok(same(damaged,u.tyrePatch.value))
  fx.fragments.clear();fx.sparks.clear()
  for(let i=0;i<65;i++)tick(.03)
  assert.ok(fx.plumes.active.some(p=>p.kind==='oil'))
  assert.ok(fx.plumes.active.some(p=>p.kind==='tyre'))
  assert.ok(fx.fragments.active.some(p=>p.kind==='rubber'))
  assert.ok(fx.sparks.active.length>0)
  s.vel=0
  for(let i=0;i<52;i++)tick(.093)
  assert.ok(fx.plumes.active.some(p=>p.kind==='oil'))
  assert.ok(!fx.fragments.active.length&&!fx.sparks.active.length)
  for(const pass of fx.passes)assert.ok(pass.data.every(Number.isFinite))
  fx.reset()
  assert.ok(!fx.traces.sources.size&&!fx.root.visible)
  assert.ok(same(clean,u.tyrePatch.value))
  assert.equal(wheel.userData.pressureDrop,0)
  assert.equal(wheel.userData.hubShift,0)
  end()
})

test('Race rivals keep damage through player repair and clear at their own mechanical repair, including while culled',()=>{
  const {fx,s,player,tick,end}=run(models[1])
  const rival=vehicle(models[5])
  const t={d:s.d+4.3,l:0,active:true,repairs:0,speed:4,engineDamage:.769,tyreDamage:[0,0,0,0]}
  s.race={};s.competing=true;s.traffic=s.nearby=[t]
  const lookup=state=>state===t?rival:null
  pose(t,rival)
  const hit={...nose,other:t,otherPoint:rear.point,otherNormal:rear.normal,deltaV:12,otherDeltaV:14}
  fx.impact(hit);tick(.01,lookup)
  const geometry=rival.shell.geometry
  assert.notEqual(geometry,rival.data.body)
  fx.reset(s)
  assert.ok(!fx.player.damaged&&fx.traffic.get(t).panels.damaged)
  assert.equal(player.shell.geometry,fx.player.geometry)
  tick(.015,lookup)
  assert.equal(rival.shell.geometry,geometry)
  tick(.015,()=>null)
  assert.equal(fx.parked.size,1)
  assert.equal(rival.shell.geometry,rival.data.body)
  t.repairs++;t.engineDamage=0
  tick(.015,lookup)
  assert.equal(rival.shell.geometry,rival.data.body)
  assert.ok(!fx.traffic.size&&!fx.parked.size&&!fx.traces.sources.size)
  rival.material.dispose()
  end()
})

test('Autonomous race contacts dent actors within a two-car frame budget and skip offscreen simulation',()=>{
  let notified=0
  const s=new Drive(name=>{if(name==='impact')notified++})
  s.reset(0,'race')
  const fx=new CrashFX(new Scene(),rig.u),player=vehicle(models[1])
  const [a,b,c,d]=s.traffic
  s.time=1.98;s.d=611
  s.nearby=[a,b,c,d]
  const cars=new Map()
  for(const t of s.nearby){
    const model=models.find(m=>m.lite&&m.variant===t.id)
    cars.set(t,vehicle(model))
    Object.assign(t,{time:2,speed:14,sideVel:0,yaw:0,l:0,rot:0})
    assert.equal(t.lastImpact,null)
  }
  Object.assign(a,{d:s.d+13,speed:45})
  Object.assign(b,{d:s.d+17.15,speed:12})
  Object.assign(c,{d:s.d+33,l:4.19,speed:17,sideVel:10})
  Object.assign(d,{d:s.d+114,l:4.18,speed:19,sideVel:13})
  const lookup=t=>cars.get(t)
  const tick=dt=>{
    s.time+=dt
    pose(s,player)
    for(const t of s.nearby)pose(t,cars.get(t))
    fx.update(s,player,lookup)
  }
  tick(0)
  vehicleContact(a,b,false)
  barrierContact(c,false)
  barrierContact(d,false)
  assert.equal(notified,0)
  assert.ok(a.lastImpact&&b.lastImpact&&c.lastImpact&&d.lastImpact)
  assert.equal(a.lastImpact.otherGrid,b.grid)
  assert.equal(b.lastImpact.otherGrid,a.grid)
  assert.equal(a.lastImpact.speed,45)
  assert.equal(b.lastImpact.speed,12)
  assert.equal(a.lastImpact.energyJ,b.lastImpact.energyJ)
  assert.ok(a.lastImpact.point[2]<-1.6&&b.lastImpact.point[2]>1.6)
  assert.ok(c.lastImpact.point[0]>.8&&!c.lastImpact.traffic)
  tick(.02)
  assert.equal(fx.traffic.size,2)
  assert.ok(fx.traffic.get(a).panels.damaged&&fx.traffic.get(b).panels.damaged)
  assert.ok(fx.sparks.active.length>0&&fx.sparks.active.length<=40)
  assert.ok(!fx.player.damaged&&!fx.wreck&&!fx.fire)
  tick(0)
  assert.equal(fx.traffic.size,2)
  tick(.034)
  assert.equal(fx.traffic.size,3)
  assert.ok(!fx.traffic.has(d)&&!fx.parked.has(d))
  assert.equal(fx.traffic.get(a).panels.events,1)
  assert.equal(fx.traffic.get(b).panels.events,1)
  d.d=s.d+48;d.time=5.1
  tick(3.1)
  assert.equal(fx.traffic.size,4)
  assert.ok(fx.traffic.get(d).panels.damaged)
  assert.equal(fx.traffic.get(d).panels.wave.w,0)
  assert.equal(fx.sparks.active.length+fx.parts.active.length+fx.fragments.active.length,0)
  assert.ok(!fx.player.damaged&&!fx.wreck&&!fx.fire)
  fx.dispose();player.material.dispose()
  for(const car of cars.values())car.material.dispose()
})

test('Load-time shader variants match live full and traffic bodies while retaining independent uniforms',()=>{
  const cars=[vehicle(models[0]),vehicle(models[3])]
  const wear={},heat=new Vector4()
  const proxies=impactPrograms(cars,{wear,heat})
  assert.equal(proxies.length,cars.length)
  for(let i=0;i<cars.length;i++){
    const car=cars[i],proxy=proxies[i]
    assert.ok(!proxy.visible&&proxy.geometry===car.data.body)
    assert.equal(car.shell.material,car.material)
    const panel=new PanelDamage(car,wear,heat)
    assert.equal(proxy.material.vertexShader,panel.material.vertexShader)
    assert.equal(proxy.material.fragmentShader,panel.material.fragmentShader)
    assert.deepEqual(proxy.material.defines,panel.material.defines)
    assert.equal(proxy.material.side,panel.material.side)
    assert.equal(panel.material.uniforms.paintRGB,car.material.uniforms.paintRGB)
    assert.equal(panel.material.uniforms.heatSpot.value,heat)
    assert.equal(panel.material.uniforms.abrasionMap.value,wear)
    assert.ok(!panel.damaged&&!proxy.material.uniforms.trimFault)
    panel.dispose();proxy.material.dispose();car.material.dispose()
  }
})

test('Sparse buffer updates preserve every changed vertex across adjacent strikes and a pending repair',()=>{
  const rub={point:[.805,.549,-2.212],normal:[.035,0,-.999],speed:28.7,
    deltaV:1.881,traffic:true,normalImpulse:2835,tangentImpulse:184,slipSpeed:-.537,closing:3.78,energyJ:4405}
  for(const model of models.filter(m=>!m.lite)){
    const car=vehicle(model),panel=new PanelDamage(car,null,new Vector4())
    const attrs=panel.geometry.attributes
    // Apply just the ranges on a separate CPU copy, including multiple
    // worker-equivalent commits delivered before one presentation.
    const keys=['position','normal','crease']
    const replica=keys.map(key=>attrs[key].array.slice())
    const consume=()=>{
      let updated=0,total=0
      for(let i=0;i<keys.length;i++){
        const attr=attrs[keys[i]],a=attr.array
        assert.ok(attr.updateRanges.length>0&&attr.updateRanges.length<=8)
        total+=a.byteLength
        for(const {start,count} of attr.updateRanges){
          assert.ok(count>0&&start>=0&&start+count<=a.length)
          replica[i].set(a.subarray(start,start+count),start)
          updated+=count*a.BYTES_PER_ELEMENT
        }
        assert.ok(same(replica[i],a))
        attr.clearUpdateRanges()
      }
      return updated/total
    }
    panel.strike(rub)
    assert.ok(consume()<.42)
    panel.strike(rear);panel.strike(door)
    consume()
    panel.strike(nose);panel.repair();panel.strike(rub)
    assert.equal(consume(),1)
    panel.repair()
    assert.equal(consume(),1)
    assert.equal(panel.damaged,false)
    panel.dispose();car.material.dispose()
  }
})

test('Prepared model transfers are shared, but dents, incident epochs and registration mounts are per actor',async()=>{
  const jobs=new DamageJobs(),toWorker=[],toMain=[]
  let lensesReceived=0
  const port={postMessage(data,transfer=[]){
    if(data.prepared){
      assert.ok(transfer.includes(data.lenses.buffer))
      lensesReceived=data.lenses.length
    }
    toMain.push(structuredClone(data,{transfer}))
  }}
  connectDamageWorker(port)
  jobs.worker={postMessage(data){toWorker.push(structuredClone(data))},terminate(){}}
  const flush=()=>{
    while(toWorker.length)port.onmessage({data:toWorker.shift()})
    while(toMain.length)jobs.receive(toMain.shift())
  }
  const model=models[3],a=vehicle(model),b=vehicle(model)
  const original=model.body.attributes.position.array.slice()
  const pristineIndex=model.body.index.array.slice()
  jobs.prepareBodies([model,model])
  jobs.prepareBodies([model])
  assert.equal(toWorker.length,1)
  assert.equal(jobs.preparing.size,1)
  assert.ok(!jobs.empty()&&toWorker[0].source.rest!==model.body.attributes.position.array)
  const panels=[a,b].map(car=>new PanelDamage(car,jobs.map,new Vector4(),jobs))
  const [first,second]=panels
  assert.equal(toWorker[1].modelKey,toWorker[0].prepare)
  assert.equal(toWorker[2].modelKey,toWorker[0].prepare)
  assert.ok(!toWorker[1].source&&!toWorker[2].source)
  // Sources are registered in port order, so a first impact arriving
  // before the survey comes back must still be valid.
  first.strike(nose);second.strike(door)
  const wait=jobs.idle()
  flush();await wait
  assert.ok(jobs.empty()&&jobs.worker)
  assert.ok(lensesReceived>9)
  assert.equal(first.events,1)
  assert.equal(second.events,1)
  assert.notDeepEqual(first.geometry.attributes.position.array,second.geometry.attributes.position.array)
  assert.equal(first.trim.detached,0)
  assert.equal(second.trim.detached,2)
  const surviving=second.geometry.attributes.position.array.slice()
  first.strike(offsetWreck)
  assert.ok(first.lenses.open&1)
  assert.ok(!second.lenses.open&&!same(first.geometry.index.array,pristineIndex))
  first.strike(rear)
  first.repair()
  assert.ok(!first.lenses.open&&same(first.geometry.index.array,pristineIndex))
  first.strike(door)
  assert.ok(toWorker.some(packet=>packet.modelKey===1&&packet.id===first.id))
  assert.ok(toWorker.every(packet=>!packet.source))
  flush()
  assert.equal(first.events,1)
  assert.deepEqual(first.geometry.attributes.position.array,surviving)
  assert.deepEqual(second.geometry.attributes.position.array,surviving)
  assert.deepEqual(model.body.attributes.position.array,original)
  assert.ok(!first.lenses.open&&same(first.geometry.index.array,second.geometry.index.array))
  assert.ok(same(model.body.index.array,pristineIndex))
  for(const panel of panels)panel.dispose()
  jobs.dispose()
  assert.equal(jobs.models.size,0)
  a.material.dispose();b.material.dispose()
})

test('A missing prepared model falls back exactly once and ignores its stale survey',async()=>{
  const jobs=new DamageJobs()
  let terminations=0
  jobs.worker={postMessage(){},terminate(){terminations++}}
  const model=models[1],car=vehicle(model)
  jobs.prepareBodies([model])
  const panel=new PanelDamage(car,jobs.map,new Vector4(),jobs)
  panel.strike(door)
  const wait=jobs.idle()
  jobs.receive({missing:1})
  await wait
  jobs.receive({prepared:1,skin:null,components:null})
  assert.ok(!jobs.worker&&jobs.empty()&&!jobs.models.size)
  assert.equal(terminations,1)
  assert.equal(panel.events,1)
  assert.equal(panel.trim.detached,2)
  panel.strike(rear)
  assert.equal(panel.events,2)
  panel.dispose();jobs.dispose();car.material.dispose()
})

test('Worker tickets reject an older same-car reply and recover an out-of-order transfer once',async()=>{
  const jobs=new DamageJobs(),entries=[]
  jobs.worker={postMessage(d){if(d.frame)entries.push(d.frame)},terminate(){}}
  const car=vehicle(models[3]),panel=new PanelDamage(car,jobs.map,new Vector4(),jobs)
  const solver=new DentSolver(panel.source)
  panel.strike(nose);panel.strike(door);panel.strike(rear)
  const snapshot=frame=>{
    solver.strike(frame)
    return {id:panel.id,ticket:frame.ticket,position:solver.position.slice(),
      normal:solver.normal.slice(),crease:solver.crease.slice()}
  }
  const [first,second,third]=entries.map(snapshot)
  assert.ok(first.ticket<second.ticket&&second.ticket<third.ticket)
  jobs.receive(first)
  jobs.receive(first)
  assert.equal(panel.events,1)
  assert.equal(panel.queued.length,2)
  // Simulate the missing middle transfer. Replay just the unapplied frames.
  const idle=jobs.idle()
  jobs.receive(third)
  await idle
  assert.ok(!jobs.worker&&panel.events===3)
  jobs.receive(second)
  for(const key of ['position','normal','crease'])assert.ok(same(panel.geometry.attributes[key].array,third[key]))
  assert.ok(panel.trim.detached&&panel.glass.active)
  panel.repair()
  assert.ok(!panel.damaged)
  panel.dispose();jobs.dispose();car.material.dispose()
})

test('A burst with no panel collision folds real rubber, casts tread strips only once and repairs fully',()=>{
  for(const id of [0,1,2]){
    const {s,fx,player,tick,end}=run(models[id*2])
    s.vel=29
    s.tyreDamage[0]=1
    s.ride={wheels:[0,1,2,3].map(i=>({x:i%2?1:-1,z:i>1?1.32:-1.22,load:.25,pressure:i?1:0,burst:!i,fold:i?0:.026,burstAge:.02,burstAngle:.61})),burstMask:1}
    tick(.016)
    const wheel=player.rims[2]
    const patch=player.material.uniforms.tyreFold.value
    assert.ok(Math.abs(patch[0]-.026)<1e-6&&patch.slice(1).every(v=>v===0))
    assert.ok(wheel.userData.pressureDrop>.04&&wheel.userData.pressureDrop<.06)
    const belt=wheel.userData.belt
    assert.ok(belt.visible&&belt.parent===wheel&&belt.material===player.material)
    assert.equal(belt.rotation.x,-.61)
    const {index,attributes}=belt.geometry
    assert.ok(index.count>2000&&index.count<=7800)
    assert.ok(index.array.every(i=>i<attributes.position.count))
    assert.ok(attributes.position.array.every(Number.isFinite))
    assert.ok(attributes.normal.array.every(Number.isFinite))
    assert.ok(player.rims.every(w=>w===wheel||!w.userData.belt?.visible))
    const bits=fx.fragments.active,stripCount=bits.filter(p=>p.kind==='rubber'&&p.width>=.026).length
    assert.equal(stripCount,3)
    assert.ok(fx.plumes.active.some(p=>p.kind==='belt'))
    const count=bits.length
    for(let i=0;i<6;i++)tick(0)
    assert.equal(bits.length,count)
    for(let i=0;i<25;i++)tick(.008)
    assert.ok(fx.fragments.active.every(p=>Number.isFinite(p.p.length()+p.v.length())))
    fx.reset()
    assert.equal(wheel.userData.pressureDrop,0)
    assert.equal(fx.fragments.active.length,0)
    assert.equal(fx.traces.sources.size,0)
    assert.ok(patch.every(x=>x===0))
    assert.equal(belt.visible,false)
    end()
  }
})
