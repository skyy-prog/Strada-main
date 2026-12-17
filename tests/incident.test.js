import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {Drive,TICK} from '../src/drive.js'
import {roadPoint,ranges,tunnels,LENGTH} from '../src/route.js'
import {impactRate,timeToRepair,captureImpact,impactView,wreckDuration} from '../src/incident.js'
import {orbitCamera,OrbitGesture} from '../src/orbit.js'

test('Impact dilation preserves 120 Hz physics and gives the correct wall-clock countdown',()=>{
  let t
  for(const enabled of [true,false]){
    const s=new Drive((kind,hit)=>{
      if(kind==='impact'&&hit.critical)s.incident=captureImpact(s,hit,enabled)
    })
    s.trafficEnabled=false
    s.reset(4619)
    s.started=true;s.vel=24;s.impact(19,1)
    assert(s.wrecked)
    let elapsed=0,steps=0
    const time=timeToRepair(s)
    while(s.wreckTime<wreckDuration-1e-8){
      assert(Math.abs(timeToRepair(s)+elapsed-time)<2e-6)
      const rate=impactRate(s)
      assert(rate>=.302&&rate<=1)
      elapsed+=TICK/rate
      s.tick();steps++
    }
    assert.equal(steps,576)
    assert(Math.abs(elapsed-time)<2e-6)
    if(enabled){
      t={d:s.d,l:s.l,vel:s.vel,yaw:s.yaw}
      assert(elapsed>5.47&&elapsed<6.4)
    }else{
      assert.deepEqual({d:s.d,l:s.l,vel:s.vel,yaw:s.yaw},t)
      assert(Math.abs(elapsed-4.8)<1e-8)
    }
    s.recover()
    assert(!s.incident&&!s.wrecked)
    assert.equal(impactRate(s),1)
  }
})
test('Time trials, subcritical contacts and disabled cameras never dilate time',()=>{
  const s=new Drive()
  s.reset(0,'trial')
  s.impact(25,-1)
  assert.equal(captureImpact(s,s.contact,true),null)
  s.incident={};assert.equal(impactView(s),null);assert.equal(impactRate(s),1)
  s.reset(0,'drive');s.impact(8,-1)
  assert.equal(captureImpact(s,s.contact,true),null)
  s.impact(17,-1);assert.equal(captureImpact(s,s.contact,false),null)
})
test('Heavy impact orbit and high photographic angles stay inside road and vault dimensions',()=>{
  const cam=new PerspectiveCamera(35,1.77,.222,6600)
  const focus=new Vector3()
  let high=0,minRange=Infinity
  const stations=[...tunnels.flatMap(([a,b])=>[a-1,a+7,(a+b)*.5,b-3,b+1])]
  for(let d=0;d<=LENGTH;d+=127.67)stations.push(d)
  for(const d of stations)for(const l of [-3.61,-.87,1.28,3.686])for(const side of [-1,1])for(const end of [-2.25,0,2.25]){
    const center=roadPoint(d,l,.009)
    const s={d,l,wrecked:true,racing:false,yaw:side*.39}
    s.incident=captureImpact(s,{point:[side*.913,.534,end],critical:true},true)
    const orbits=[{pitch:1.42,radius:7.78,shift:.193,height:.66,fov:37,garage:true,azimuth:.759}]
    for(const t of [0,.061,.41,1.21,2.15,3.97,4.79]){
      s.wreckTime=t;orbits.push({...impactView(s)})
    }
    for(const o of orbits){
      if(cam.view?.enabled)cam.clearViewOffset()
      const a=o.azimuth*(o.garage&&l<0?-1:1)
      const arc=Math.min(o.radius*Math.cos(o.pitch),(4.023+l*Math.sign(Math.sin(a)))/Math.max(.001,Math.abs(Math.sin(a))))
      const distance=d-arc*Math.cos(a),lateral=l-arc*Math.sin(a)
      s.nearby=[{active:true,d:distance+.02,l:lateral-.02}]
      orbitCamera(cam,s,center,o);cam.updateProjectionMatrix();cam.updateMatrixWorld()
      const offset=cam.position.clone().sub(roadPoint(distance,lateral))
      assert(Math.abs(lateral)<=4.024)
      assert(Math.abs(offset.x)<1e-6&&Math.abs(offset.z)<1e-6)
      assert(offset.y>=2.28)
      if(ranges(distance,tunnels,14))high=Math.max(high,offset.y)
      minRange=Math.min(minRange,center.distanceTo(cam.position))
      assert(Math.abs(cam.fov)<=94&&cam.fov>=17)
      const aim=focus.copy(center);aim.y+=o.height
      const x=aim.clone().project(cam)
      assert(Math.abs(x.y)<1e-7&&x.z<1)
      if(!o.shift)assert(Math.abs(x.x)<1e-7)
    }
  }
  assert(high<=4.691,'height '+high)
  assert(minRange>3.64,'length '+minRange)
})
test('Touch focus preserves orbit and zoom at the one/two-finger handoff',()=>{
  const g=new OrbitGesture()
  const orbit={azimuth:.68,pitch:.16,fov:45}
  assert(g.start(1,36,134))
  assert(g.move(orbit,1,136,135))
  const a=orbit.azimuth
  assert(g.start(2,246,135))
  assert(!g.start(3,366,145))
  g.move(orbit,2,346,135)
  assert(orbit.fov<28)
  const zoom=orbit.fov
  assert(!g.end(2));g.move(orbit,1,136,135)
  assert(Math.abs(orbit.azimuth-a-.3)<1e-7)
  assert.equal(orbit.fov,zoom)
  g.move(orbit,1,140,12300)
  assert.equal(orbit.pitch,1.42)
  assert(g.end(1));assert(!g.move(orbit,1,456,121))
})
