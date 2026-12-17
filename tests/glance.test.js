import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Glance} from '../src/glance.js'
import {roadPoint,heading,grade,bank,LENGTH} from '../src/route.js'

test('Momentary looks smooth into the car, snap to rear and return from every view',()=>{
  const glance=new Glance()
  assert(!glance.enabled)
  assert(!glance.update({},.017))
  for(let i=0;i<60;i++)glance.update({look:-1},1/60)
  assert.equal(glance.angle,-1.235)
  glance.update({back:1},.017)
  assert(glance.rear&&glance.cut)
  assert.equal(glance.angle,-Math.PI)
  glance.update({back:1},.017)
  assert(!glance.cut)
  glance.update({},.017)
  assert(glance.cut&&!glance.enabled)
  glance.update({look:1},1/120,false,true)
  assert.equal(glance.angle,1.235)
  assert(glance.enabled)
  glance.update({look:1},.025,true)
  assert(!glance.enabled)
  for(const dt of [.008,.016,.081,.19]){
    glance.update({look:1},dt)
    assert(glance.angle>0&&glance.angle<1.235)
    for(let i=0;i<100;i++)glance.update({},dt)
    assert(!glance.enabled)
  }
})
test('Side and rear camera positions respect both guardrails and stay below the tunnel vault',()=>{
  const v=new T.PerspectiveCamera(54,16/9,.222,6600)
  const look=new Glance(),p=new T.Vector3(),to=new T.Vector3()
  let high=0,minRange=Infinity,minAim=1
  for(let d=0;d<LENGTH;d+=29.54){
    for(const l of [-3.685,1.38,3.695]){
      const center=roadPoint(d,l,.009)
      const s={d,l,vel:57,camYaw:.11*Math.cos(d*.068),pitch:.03,camRoll:-.031}
      for(const control of [{look:1},{look:-1},{back:true},{back:true,look:-.69},{back:true,look:.743}]){
        look.update(control,.016,false,true)
        for(const [id,aspect] of [[0,16/9],[1,1.36],[4,.66]]){
          v.aspect=aspect
          look.position(v,s,center,id)
          v.updateProjectionMatrix();v.updateMatrixWorld()
          const f=v.getWorldDirection(to)
          minAim=Math.min(minAim,f.dot(p.copy(center).sub(v.position).normalize()))
          const offset=p.copy(v.position).sub(center)
          minRange=Math.min(minRange,offset.length())
          const a=heading(d),side=Math.cos(a)*offset.x+Math.sin(a)*offset.z
          const forward=Math.sin(a)*offset.x-Math.cos(a)*offset.z
          high=Math.max(high,offset.y-grade(d)*forward-bank(d)*side)
          assert(Math.abs(l+side)<4.03)
          assert(Number.isFinite(v.fov)&&v.fov<90)
          assert(Math.abs(f.length()-1)<1e-8)
        }
      }
    }
  }
  assert(minAim>.91,'aim '+minAim)
  assert(minRange>3.74,'distance '+minRange)
  assert(high<4.8,'height '+high)
})
