import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Group,Vector3} from 'three'
import {PhotoLens,stillSamples} from '../src/lens.js'

test('Aperture samples keep an off-axis focus plane registered at near and far route coordinates',()=>{
  let count=0,maxError=0
  for(const z of [0,-11630,-23731])for(const aspect of [.68,1.43,2.1])for(const a of [-2.387,-.34,0,.957])for(const f of [19,37,64])for(const focus of [0,1])for(const aperture of [1,2]){
    const cam=new PerspectiveCamera(f,aspect,.137,5342)
    const car=new Group()
    car.position.set(-80.41,171.55,z)
    car.rotation.set(-.04,.13,.024,'YXZ')
    cam.position.copy(car.position).add(new Vector3(6*Math.sin(a),1.6,6*Math.cos(a)))
    cam.lookAt(car.position.clone().add(new Vector3(0,.72,0)))
    if(z<0)cam.setViewOffset(aspect,1,.081,0,aspect,1)
    cam.updateMatrixWorld()
    const l=new PhotoLens()
    l.set(cam,car,{focus,aperture})
    assert(l.radius<.033&&l.radius>0)
    assert(focus?l.focus===88:l.focus>3.74&&l.focus<6.2)
    const target=new Vector3(.38,-.297,-l.focus).applyMatrix4(cam.matrixWorld)
    const reference=target.clone().project(cam)
    const defocused=new Vector3(0,0,-2*l.focus).applyMatrix4(cam.matrixWorld)
    const centre=defocused.clone().project(cam)
    const shift=new Vector3()
    for(let i=0;i<24;i++){
      l.sample(cam,i)
      const error=reference.distanceTo(target.clone().project(cam))
      maxError=Math.max(error,maxError);count++
      const radius=cam.position.distanceTo(l.origin)
      assert(radius<=l.radius+1e-10)
      if(i)assert(centre.distanceTo(defocused.clone().project(cam))>.0000001)
      shift.add(cam.position.clone().sub(l.origin))
      if(i===7||i===15||i===23)assert(shift.length()<1e-8)
    }
    l.sample(cam,0)
    assert(cam.position.equals(l.origin))
  }
  assert(maxError<1e-9,'NDC focus error '+maxError+' in '+count+' samples')
})
test('Deep focus stays at eight subpixel taps, with no lens offset or geometry cost during driving',()=>{
  const cam=new PerspectiveCamera(35,1.7,.1,6543)
  const car=new Group(),l=new PhotoLens()
  cam.position.set(-.325,2.14,6.886)
  const p=cam.position.clone()
  for(const orbit of [null,{}, {aperture:0}]){
    l.set(cam,car,orbit)
    for(let i=0;i<8;i++){l.sample(cam,i);assert(cam.position.equals(p))}
    assert.equal(stillSamples(orbit),8)
    assert.equal(stillSamples(orbit,true),8)
  }
  assert.equal(stillSamples({aperture:2}),16)
  assert.equal(stillSamples({aperture:2},true),24)
})
