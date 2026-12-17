import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector4} from 'three'
import {LampDamage,lightSlot} from '../src/dent-lamps.js'
import {DamageJobs,PanelDamage,contactFrame} from '../src/damage.js'
import {Motor,vehicleData} from '../src/motor.js'
import {common,LightRig} from '../src/light.js'
import {collectLamps,lampField} from '../src/lamp-field.js'

// Decode the original STR1 geometry locally. No renderer or worker thread
// is needed to test electrical circuits and mesh snapshot ownership.
async function bodies(){
  const original=globalThis.fetch,models=[]
  globalThis.fetch=async file=>new Response(await readFile(new URL('../public/'+file,import.meta.url)))
  try{
    for(let id=0;id<6;id++){
      if(id<3)models.push(await vehicleData(id))
      models.push(await vehicleData(id,true))
    }
    return models
  }finally{globalThis.fetch=original}
}
const models=await bodies()
const sourceOf=({body})=>({rest:body.attributes.position.array,ids:body.attributes.finish.array})
const hit=(sx,sz,deltaV)=>({point:[sx*.72,.549,sz*2.206],normal:[0,0,sz],speed:26,deltaV,traffic:true})
const intact=[1,1,1,1]
const near=(x,y)=>Math.abs(x-y)<1e-6

test('Each main lamp is a local, accumulating failure on all nine Blender shells',()=>{
  for(const model of models){
    const source=sourceOf(model)
    const lights=new LampDamage()
    for(const z of [-1,1])for(const x of [-1,1]){
      const slot=(z<0?0:2)+(x<0?0:1)
      const strike=impulse=>lights.strike(contactFrame(hit(x,z,impulse)),source)
      assert.equal(strike(.9),false)
      assert.equal(lights.active,false)
      assert.deepEqual(lights.health.toArray(),intact)
      strike(6.6)
      const partial=lights.health.getComponent(slot)
      assert.ok(partial>0&&partial<1)
      const scar=lights.scars[slot]
      assert.equal(lightSlot(scar.x,scar.y,scar.z),slot)
      assert.ok(scar.x*x>.265&&scar.z*z>1.55)
      // The centre of the mark must be physically on a driven light.
      let found=false
      for(let j=0,i=0;j<source.rest.length;j+=3,i+=2){
        if(!near(source.rest[j],scar.x)||!near(source.rest[j+1],scar.y)||!near(source.rest[j+2],scar.z))continue
        if(source.ids[i]>=8&&source.ids[i]<=10){found=true;break}
      }
      assert.ok(found)
      strike(5.4)
      assert.ok(lights.health.getComponent(slot)<partial)
      strike(13)
      const expected=intact.slice()
      expected[slot]=0
      assert.deepEqual(lights.health.toArray(),expected)
      lights.repair()
      assert.deepEqual(lights.health.toArray(),intact)
      assert.ok(lights.scars.every(s=>s.lengthSq()===0))
    }
  }
})

test('Centre, high stop and low running lights retain their own damage zones',()=>{
  const lights=new LampDamage()
  const source=sourceOf(models[0])
  const strike=(x,y,z,deltaV,normal=[0,0,Math.sign(z)])=>
    lights.strike(contactFrame({point:[x,y,z],normal,speed:14,deltaV}),source)
  // Door and sill impacts must never damage an unrelated light.
  assert.equal(strike(.95,.48,.12,31,[1,0,0]),false)
  strike(.59,.841,-1.82,4.4)
  assert.ok(lights.scars[1].w>.2)
  assert.equal(lights.scars[7].w,0)
  strike(.61,.38,-2.14,4.4)
  assert.ok(lights.scars[7].w>.2&&lights.scars[7].y<.53)
  lights.repair()
  strike(0,.917,2.18,6.1)
  assert.ok(lights.scars[4].w>.37&&lights.scars[4].y<.867)
  assert.ok(lights.scars[5].w>.37&&lights.scars[5].y>.867)
  assert.ok(lights.health.toArray().every(h=>h>.98))
  lights.repair()
  strike(.98,.54,2.03,14,[1,0,0])
  assert.deepEqual(lights.health.toArray(),[1,1,1,0])
})

test('A weaker follow-up blow worsens the fault without making the crack jump',()=>{
  const lights=new LampDamage(),source=sourceOf(models[0])
  lights.strike(contactFrame(hit(1,1,6.1)),source)
  const prior=lights.scars[3].clone()
  lights.strike(contactFrame({...hit(1,1,4.3),point:[.56,.694,2.18]}),source)
  const current=lights.scars[3]
  assert.deepEqual(current.toArray().slice(0,3),prior.toArray().slice(0,3))
  assert.ok(current.w>prior.w)
})

test('Late snapshots, worker fallback and a pooled Motor cannot resurrect a dead cluster',async()=>{
  const rig=new LightRig({})
  const model=models.find(m=>m.variant===4)
  const a=new Motor(model,rig.u,common,0),b=new Motor(model,rig.u,common,4)
  const jobs=new DamageJobs()
  jobs.worker={postMessage(){},terminate(){}}
  const panel=new PanelDamage(a,jobs.map,new Vector4(),jobs)
  const health=a.lampHealth
  assert.equal(panel.geometry.attributes.restPoint.array,panel.source.rest)
  assert.equal(panel.material.uniforms.lampScars.value,panel.lamps.scars)
  panel.strike(hit(1,-1,13))
  const stale=panel.id
  assert.equal(a.lampHealth,health)
  assert.deepEqual(health.toArray(),[1,0,1,1])
  assert.equal(panel.events,0)
  assert.equal(panel.material.uniforms.lampFault.value,1)
  panel.repair()
  assert.equal(panel.material.uniforms.lampFault.value,0)
  assert.deepEqual(health.toArray(),intact)
  panel.strike(hit(-1,1,6.6))
  const after=a.lampHealth.toArray()
  assert.ok(after[2]>0&&after[2]<1)
  assert.notEqual(stale,panel.id)
  jobs.receive({id:stale})
  assert.equal(panel.queued.length,1)
  panel.detach()
  assert.deepEqual(health.toArray(),intact)
  assert.equal(a.sampleLamps,null)
  // Reassignment must update the new material and keep the old car clean.
  assert.ok(panel.attach(b))
  assert.equal(panel.material.uniforms.paintRGB,b.params.paintRGB)
  assert.equal(panel.material.uniforms.lampScars.value,panel.lamps.scars)
  assert.deepEqual(b.lampHealth.toArray(),after)
  assert.equal(b.sampleLamps(),panel.material.uniforms.lampSupply.value[0])
  jobs.fallback()
  await jobs.idle()
  assert.equal(panel.events,1)
  assert.deepEqual(b.lampHealth.toArray(),after)
  assert.deepEqual(a.lampHealth.toArray(),intact)
  panel.strike(hit(-1,1,13))
  assert.deepEqual(b.lampHealth.toArray(),[1,1,0,1])
  panel.dispose()
  assert.deepEqual(b.lampHealth.toArray(),intact)
  assert.equal(b.sampleLamps,null)
  jobs.dispose();a.material.dispose();b.material.dispose()
})

test('Intermittent losses agree across body, road and mirror, freeze on pause and respect reduced motion',()=>{
  const clock={value:0},preference={matches:false},car={params:{clock}}
  const reflected=new Vector4(),mirror={params:{mirrorLamps:{value:reflected}}}
  const out=lampField()
  const lights=new LampDamage(preference),source=sourceOf(models[0])
  lights.strike(contactFrame(hit(1,-1,5.6)),source)
  lights.sync(car)
  const base=car.lampHealth.clone()
  assert.ok(base.y>0&&base.y<1)
  let lowest=base.y,when=0
  for(let i=0;i<180;i++){
    clock.value=i/30
    collectLamps(out,car,[car],mirror)
    assert.ok(out[0].equals(reflected)&&out[1].equals(reflected))
    assert.ok(out[0].equals(lights.uniforms.lampSupply.value[0]))
    assert.ok(out[0].x===1&&out[0].z===1&&out[0].w===1)
    if(out[0].y<lowest){lowest=out[0].y;when=clock.value}
  }
  assert.ok(lowest<base.y*.87&&lowest>base.y*.6)
  assert.ok(car.lampHealth.equals(base))
  clock.value=when
  for(let i=0;i<4;i++){
    assert.equal(car.sampleLamps().y,lowest)
    assert.equal(lights.uniforms.lampSupply.value[0].y,lowest)
  }
  preference.matches=true
  collectLamps(out,car,[car],mirror)
  assert.ok(out[0].equals(base)&&out[1].equals(base)&&reflected.equals(base))
  assert.ok(lights.uniforms.lampSupply.value[0].equals(base))
  preference.matches=false
  assert.equal(car.sampleLamps().y,lowest)
  lights.strike(contactFrame(hit(1,-1,13)),source)
  lights.sync(car)
  for(const time of [0,when,when+1,205.6]){
    clock.value=time
    collectLamps(out,car,[car],mirror)
    assert.equal(out[0].y,0)
    assert.equal(lights.uniforms.lampSupply.value[0].y,0)
  }
  lights.repair()
  lights.sync(car)
  assert.equal(car.sampleLamps,null)
  assert.deepEqual(lights.uniforms.lampSupply.value[0].toArray(),intact)
})
