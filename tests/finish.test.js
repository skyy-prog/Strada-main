import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {Drive} from '../src/drive.js'
import {stepCoat,freshCoat,setCoat} from '../src/patina.js'
import {Motor,vehicleData} from '../src/motor.js'
import {PanelDamage} from '../src/damage.js'

const saved=globalThis.fetch
globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const bodies=await Promise.all([0,1,2].map(n=>vehicleData(n)))
globalThis.fetch=saved
const run=(s,t,h=.01)=>{for(let i=0;i<Math.round(t/h);i++)stepCoat(s,h)}
function dirt(){
  const s=new Drive()
  s.vel=33
  s.l=3.46
  s.scrape=.5
  s.ride.wheels[1].shoulder=.901
  s.ride.wheels[3].shoulder=.992
  return s
}
test('Independent deposits reflect the affected tyres, dry out in cover and clear under the next rain front',()=>{
  const s=dirt()
  run(s,3)
  const p=s.ride.coat
  assert(p.right>.63&&p.left<.05)
  assert(p.gritRight>.25&&p.gritLeft<.03)
  const old=p.water
  s.scrape=0
  for(const w of s.ride.wheels)w.shoulder=0
  s.rain=0;s.wetness=0
  run(s,30)
  const dry=p.water,res=p.right,edge=p.gritRight
  assert(dry<.64*old)
  assert(res>.6)
  s.rain=1;s.wetness=1
  run(s,20)
  assert(p.water>.93)
  assert(p.right<.09)
  assert(p.gritRight>.35*edge)
  assert(p.gritRight>p.right)
  s.recover()
  assert(!s.ride.coat)
  assert.deepEqual(freshCoat(s).left,freshCoat(s).right)
})
test('Stationary moisture, exposed paint, grit and dust are bounded and stable at different step sizes',()=>{
  for(const h of [1/24,1/120,.25]){
    const s=dirt(),t=dirt()
    run(s,10,h);run(t,10,.005)
    for(const k of Object.keys(s.ride.coat)){
      const a=s.ride.coat[k]
      assert(a>=0&&a<=1)
      assert(Math.abs(a-t.ride.coat[k])<1e-8,k+' '+a)
    }
    s.wetness=0;s.rain=0;s.vel=0;s.scrape=0
    run(s,180,h)
    assert(s.ride.coat.water<.06)
  }
})
test('All four drilled brake surfaces, and no unrelated steel parts, are eligible for incandescence',()=>{
  for(const data of bodies){
    const g=data.wheel,f=g.attributes.finish,p=g.attributes.position
    const radius=[.262,.273,.221][data.id]*.782
    let friction=0
    for(let i=0;i<p.count;i++){
      if(f.getX(i)!==17||p.getX(i)<=.0429||p.getX(i)>=.0436)continue
      const r=Math.hypot(p.getY(i),p.getZ(i))
      assert(r>radius*.49&&r<radius)
      friction++
    }
    assert.equal(friction,48*4)
    const car=new Motor(data,{},'',0),s=dirt()
    s.select(data.id)
    const values=[.19,.26,.54,.27]
    s.ride.wheels.forEach((v,i)=>v.rotorGlow=values[i])
    car.pose(2,.38,.01,.03,-.01,1,1,0,2,s.ride)
    assert.deepEqual(car.params.rotorGlow.value.toArray(),values)
    for(const a of [-.84,0,.53]){
      car.rotation.set(.103,-a,.073,'YXZ')
      car.position.set(-177,4,-18500)
      car.updateMatrixWorld()
      for(const [i,w] of car.rims.entries()){
        const center=new T.Vector3().setFromMatrixPosition(w.matrixWorld).sub(car.position)
        const isFront=center.dot(new T.Vector3(Math.sin(a),0,-Math.cos(a)))>0
        const side=center.dot(new T.Vector3(Math.cos(a),0,Math.sin(a)))
        assert(Math.abs(side)>.55)
        assert.equal((isFront?0:2)+(side>0?1:0),(i+2)%4)
      }
    }
    const strike=new PanelDamage(car,null,new T.Vector4())
    run(s,3)
    setCoat(car.params,s)
    assert.equal(car.shell.material.uniforms.coatState.value.x,s.ride.coat.water)
    assert.equal(car.shell.material.uniforms.sillState.value.y,s.ride.coat.gritRight)
    car.pose(0,0,0,0,0,0,0)
    assert.deepEqual(car.params.rotorGlow.value.toArray(),[0,0,0,0])
    strike.dispose();car.material.dispose()
  }
})
test('Rear linkage damage communicates the mechanical stop back to the aero integrator',()=>{
  const car=new Motor(bodies[0],{},'',0)
  const s=dirt(),r=s.ride
  r.wingStroke=.83;r.wingBrake=.376
  car.updateAero(s)
  assert.equal(r.wingTravel,1)
  const a=car.params.wingPose.value.slice()
  assert(a[1]>.11)
  const damage=new PanelDamage(car,null,new T.Vector4())
  damage.strike({point:[.39,.92,2.1],normal:[0,0,1],speed:-18,deltaV:31,traffic:true})
  car.updateAero(s)
  assert.equal(r.wingTravel,0)
  assert.equal(car.params.wingPose.value[1],0)
  damage.repair();car.updateAero(s)
  assert.equal(r.wingTravel,1)
  assert.deepEqual(car.params.wingPose.value,a)
  damage.dispose();car.material.dispose()
})
