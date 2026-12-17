import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {LightRig,snapShadow} from '../src/light.js'
import {Optics} from '../src/optics.js'
import {roadPoint} from '../src/route.js'

const near=(x,y,tol=1e-8)=>assert(Math.abs(x-y)<tol,'Expected '+y+', got '+x)
test('Moving the cached light preserves a common texel grid across the 24 km course',()=>{
  const rig=new LightRig({})
  const camera=new T.OrthographicCamera(-55,55,33,-33,1,238)
  for(const style of ['afternoon','sunset']){
    rig.style=style
    for(let d=0;d<24000;d+=201.311){
      rig.update(d,0)
      const dir=rig.u.sun.value.clone()
      dir.y=style==='afternoon'?.537:.354
      const pt=roadPoint(d+24,-6,9)
      let old
      for(const dt of [0,22.26,-3.69]){
        const center=roadPoint(d+dt+27,0,3.8)
        camera.position.copy(center).addScaledVector(dir,116)
        camera.lookAt(center);camera.updateMatrixWorld()
        const before=camera.position.clone(),q=camera.quaternion.clone()
        snapShadow(camera,2048,1280)
        assert(before.distanceTo(camera.position)<.038)
        assert(q.equals(camera.quaternion))
        const coord=pt.clone().project(camera)
        if(old){
          const dx=1024*(coord.x-old.x),dy=640*(coord.y-old.y)
          near(dx,Math.round(dx),1e-7)
          near(dy,Math.round(dy),1e-7)
        }
        old=coord
      }
    }
  }
})
test('Asymmetric camera reconstruction follows the correct screen ray on every sample',()=>{
  const rig=new LightRig({}),eye=new T.PerspectiveCamera(54,1.76,.222,6600)
  const filter=new Optics({texture:{},depthTexture:{}},rig.u)
  filter.resize(1200,768)
  const body=new T.Group()
  const u=filter.u
  let sum=0
  const values=new Set()
  for(let i=0;i<8;i++){
    eye.setViewOffset(1.76,1,-.369,0,1.76,1)
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    filter.expose(eye,body,8,false,true,false,i)
    const extent=u.viewExtent.value,shift=u.viewShift.value
    for(const [x,y] of [[-.83,-.65],[.21,.1],[.84,.93],[0,0]]){
      const ray=new T.Vector3(x,y,.93).unproject(eye)
      const z=ray.z
      near(ray.x,-z*(x+shift.x)*extent.x)
      near(ray.y,-z*(y+shift.y)*extent.y)
    }
    const phase=rig.u.canopySample.value
    sum+=phase.y
    values.add(phase.x)
    near(u.carry.value,i/(i+1))
  }
  assert.equal(values.size,8);near(sum,0)
  rig.update(18,9)
  near(rig.u.canopySample.value.length(),0)
})
test('A shaft in either shadow map samples the identical point in the world',()=>{
  const {u}=new LightRig({})
  const f=new Optics({texture:{},depthTexture:{}},u)
  f.resize(1280,720)
  const eye=new T.PerspectiveCamera(54,16/9,.222,6600),body=new T.Group()
  const light=new T.OrthographicCamera(-55,55,33,-33,1,238)
  const point=new T.Vector3(-3.2,2.1,-34)
  for(const d of [23.617,4139.38,5148.71,23086.21]){
    eye.position.copy(roadPoint(d,1.71,2))
    eye.lookAt(roadPoint(d+23,0,1.7));eye.updateMatrixWorld()
    for(const [key,offset] of [['shadeVP',28],['shadeLastVP',7.9]]){
      const cent=roadPoint(d+offset,0,3.8)
      light.position.copy(cent).add(new T.Vector3(-88,43,64))
      light.lookAt(cent);light.updateMatrixWorld()
      u[key].value.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse)
    }
    u.shadeHistory.value=.284
    f.expose(eye,body,d,true,false,false)
    const world=point.clone().applyMatrix4(eye.matrixWorld)
    for(const [key,projection] of [['shadeVP','viewToLight'],['shadeLastVP','viewToPreviousLight']]){
      const sample=point.clone().applyMatrix4(f.u[projection].value)
      const exact=world.clone().applyMatrix4(u[key].value)
      assert(sample.distanceTo(exact)<1e-10)
    }
    assert.equal(f.u.shadeHistory,u.shadeHistory)
    assert.equal(f.u.shadeLast,u.shadeLast)
  }
})
test('Temporal history reprojection follows the car independently of the road',()=>{
  const rig=new LightRig({}),eye=new T.PerspectiveCamera(58,1.77,.22,6600)
  const filter=new Optics({texture:{},depthTexture:{}},rig.u)
  filter.resize(1580,889)
  const body=new T.Group()
  const u=filter.u
  const mark=roadPoint(23950,1,1.3),local=new T.Vector3(.97,.42,1.36)
  let a,b
  for(let i=0;i<40;i++){
    body.position.copy(roadPoint(23920+.61*i,1.31))
    body.rotation.y=.27+Math.sin(.21*i)*.14
    body.updateMatrixWorld()
    eye.position.copy(body.position).add(new T.Vector3(-.86,2.4,6))
    eye.lookAt(body.position)
    eye.updateMatrixWorld()
    eye.updateProjectionMatrix()
    filter.expose(eye,body,19+i/60,false,false,true)
    const p=local.clone().applyMatrix4(body.matrixWorld).project(eye)
    const q=mark.clone().project(eye)
    if(i>1){
      assert(p.clone().applyMatrix4(u.bodyFlow.value).distanceTo(a)<1e-8)
      assert(q.clone().applyMatrix4(u.worldFlow.value).distanceTo(b)<1e-8)
      assert(u.carry.value>.5)
    }
    a=p;b=q
  }
  eye.updateProjectionMatrix()
  filter.expose(eye,body,36,true,false,true)
  assert.equal(u.carry.value,0)
  assert.equal(u.shutter.value,0)
})

test('The mountain sky stays on its angular ray while the car accelerates, pitches and steers',()=>{
  const rig=new LightRig({}),eye=new T.PerspectiveCamera(49,16/9,.222,6600)
  const filter=new Optics({texture:{},depthTexture:{}},rig.u)
  filter.resize(1280,720)
  const body=new T.Group()
  const sky=new T.Vector4(-.44,.185,-.83,0)
  let last
  for(let i=0;i<80;i++){
    const d=i>41?23218+i*2.7:i*i*.11
    eye.position.copy(roadPoint(d,1.56,2))
    eye.rotation.set(-.119+.051*Math.sin(.165*i),-.27+.22*Math.cos(i*.2),.052*Math.sin(.41*i),'YXZ')
    eye.fov=49.4+5.6*i/80
    eye.updateProjectionMatrix();eye.updateMatrixWorld()
    filter.expose(eye,body,22+i/60,false,false,true)
    const v=sky.clone().applyMatrix4(eye.matrixWorldInverse).applyMatrix4(eye.projectionMatrix)
    const p=new T.Vector3(v.x/v.w,v.y/v.w,1)
    if(last){
      const old=p.clone().applyMatrix4(filter.u.skyFlow.value)
      near(old.x,last.x,1e-10)
      near(old.y,last.y,1e-10)
    }
    last=p
  }
})

test('The photographic aperture cell shrinks to zero exactly at focus and turns off in live driving',()=>{
  const rig=new LightRig({}),eye=new T.PerspectiveCamera(36,16/9,.038,6600)
  const filter=new Optics({texture:{},depthTexture:{}},rig.u)
  filter.resize(2560,1440)
  const body=new T.Group()
  for(const focus of [.333,.84,3.8,52,88])for(const sample of [0,5,17,23]){
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    const lens={radius:.0127,focus}
    filter.expose(eye,body,23,false,true,false,sample,lens)
    const {x,y,z,w}=filter.u.aperture.value
    near(z*z+w*w,1)
    for(const depth of [.16,.42,focus,129,6600]){
      const raw=new T.Vector3(0,0,-depth).project(eye).z*.5+.5
      const cell=(1-raw)*x+y
      near(cell,.164*lens.radius*1440*eye.projectionMatrix.elements[5]*(1/depth-1/focus),1e-8)
    }
  }
  filter.expose(eye,body,24,false,false,true,0,{radius:.0127,focus:.5})
  assert.equal(filter.u.aperture.value.x,0)
})
