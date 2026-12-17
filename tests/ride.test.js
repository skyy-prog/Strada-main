import test from 'node:test'
import assert from 'node:assert/strict'
import {Drive,TICK} from '../src/drive.js'
import {setup,suspension} from '../src/chassis.js'
import {sampleRide} from '../src/ride.js'
import {bridges,noise,smooth,tunnelShade} from '../src/route.js'

const {abs,cos,max,min,sin}=Math

function fixture(car=0,vel=0,d=98,l=1.38){
  const s=new Drive()
  s.trafficEnabled=false
  s.assist='sport'
  s.select(car)
  s.reset(d)
  s.l=l
  s.vel=vel
  s.rpm=max(955,s.setRatio(true))
  return s
}
function near(a,b,tolerance=1e-8){
  assert.ok(abs(a-b)<=tolerance,a+' differs from '+b+' by more than '+tolerance)
}
// A tyre rig with controlled speed and no body acceleration. Move it by
// distance, bypassing engine and steering to isolate the suspension.
function sample(s,dt=TICK){
  s.lamps=tunnelShade(s.d)
  const cfg=setup[s.carId]
  return sampleRide(s,cfg,dt,abs(s.vel),cos(s.yaw),sin(s.yaw),cfg.front,9.81)
}

test('The four water queries follow the tread offsets at yaw on every chassis',()=>{
  const models=[[.842,-1.202,1.338],[.885,-1.317,1.453],[.823,-1.177,1.313]]
  for(let car=0;car<3;car++)for(const yaw of [-.361,.243]){
    const s=fixture(car,24,935,.528)
    const points=[]
    s.yaw=yaw
    s.sampleWater=(l,d)=>{
      points.push([l,d])
      return points.length*.25
    }
    s.tick()
    assert.equal(points.length,4)
    for(let i=0;i<4;i++){
      const [x0,f,r]=models[car]
      const x=(Math.fround(x0)+.034)*(i%2?1:-1)
      const z=Math.fround(i<2?f:r)
      near(points[i][0],.528+x*cos(yaw)-z*sin(yaw))
      near(points[i][1],935-z*cos(yaw)-x*sin(yaw))
      const wheel=s.ride.wheels[i]
      near(wheel.l,points[i][0])
      near(wheel.d,points[i][1])
      near(wheel.puddle,(i+1)*.25)
    }
  }
})

test('Surface data survives reset, recovery and body replacement, tyre memory does not',()=>{
  const s=fixture(0,27)
  const water=()=>1
  s.sampleWater=water
  for(const action of [()=>s.reset(300),()=>s.recover(),()=>s.select(2)]){
    s.tick()
    assert.ok(s.ride.water>0)
    action()
    assert.equal(s.sampleWater,water)
    for(const w of s.ride.wheels){
      near(w.film,0)
      near(w.travel,0)
    }
    near(s.ride.vibration,0)
  }
  s.tick()
  near(s.ride.track,2*(Math.fround(.823)+.034))
})

test('Dry roads, missing surface data and tunnel cover limit standing water',()=>{
  const s=fixture(0,22)
  for(const unavailable of [null,()=>null,()=>NaN,()=>Infinity,()=>-1]){
    s.sampleWater=unavailable
    near(sample(s).water,0)
    assert.ok(Number.isFinite(s.ride.front+s.ride.rear))
  }
  s.sampleWater=()=>1.5
  s.d=1549
  sample(s)
  assert.ok(s.lamps>.99)
  near(s.ride.wheels[0].puddle,1-.64*s.lamps)
  s.wetness=0
  s.sampleWater=()=>assert.fail('Dry road sampled a water map')
  near(sample(s).water,0)
  for(const w of s.ride.wheels)near(w.puddle,0)
})

test('Longitudinal and lateral load transfer preserve total vertical force',()=>{
  for(let car=0;car<3;car++){
    const cfg=setup[car]
    for(const ax of [-8,0,7])for(const ay of [-8,0,8]){
      const s=fixture(car)
      s.ax=ax
      s.ay=ay
      s.tick()
      const [fl,fr,rl,rr]=s.ride.wheels
      const front=fl.load+fr.load,left=fl.load+rl.load
      near(front+rl.load+rr.load,1)
      near(front,cfg.front-ax*cfg.height/(cfg.wb*9.81))
      near(left,.5+ay*cfg.height/(9.81*s.ride.track))
      assert.ok(min(fl.load,fr.load,rl.load,rr.load)>0)
      near(s.ride.frontSplit,0)
      near(s.ride.rearSplit,0)
    }
  }
})

test('Pooled water reduces braking grip and split surfaces tug in the expected directions',()=>{
  for(let car=0;car<3;car++){
    function stop(sampler){
      const s=fixture(car,100/3.6)
      s.sampleWater=sampler
      let absPeak=0
      while(s.vel>.01&&s.time<5){
        s.tick({brake:1})
        absPeak=max(absPeak,s.abs)
      }
      assert.ok(s.vel<.02&&absPeak>.3&&abs(s.yaw)<.2&&!s.contact)
      return s.d-98
    }
    const damp=stop(null),flooded=stop(()=>1)
    assert.ok(flooded>damp+.36&&flooded<damp*1.1)
    function split(side,brake){
      const s=fixture(car,30)
      s.sampleWater=l=>Number((l-1.38)*side>0)
      for(let i=0;i<34;i++)s.tick({brake})
      assert.ok(abs(s.l-1.38)<.2)
      return s.yaw
    }
    // Coasting follows the drag of the wet track. Braking favours
    // the higher-friction side, and the steering assist limits both.
    assert.ok(split(1,0)>split(-1,0))
    assert.ok(split(1,1)<split(-1,1))
  }
})

test('Contact film collects and sheds over physical time at any substep size',()=>{
  function stepResponse(dt){
    const s=fixture(0,33)
    const trace=[]
    let deep=1
    s.sampleWater=()=>deep
    for(let i=0;i<8;i++){
      if(i===3)deep=0
      for(let j=0;j<Math.round(TICK/dt);j++)sample(s,dt)
      trace.push(s.ride.water)
    }
    return trace
  }
  const main=stepResponse(TICK),fine=stepResponse(TICK/8)
  for(let i=0;i<main.length;i++)near(main[i],fine[i])
  assert.ok(main[0]>.25&&main[0]<.8&&main[2]>.87)
  assert.ok(main[3]<main[2]&&main[3]>.3&&main[7]<.1)
})

test('Crossing a bridge recess excites each axle in order, even between 120 Hz samples',()=>{
  function crossing(line,speed,dt){
    const dir=Math.sign(speed)
    const s=fixture(1,speed,line-4.321*dir)
    const distance=[0,0,0,0],hit=[-1,-1,-1,-1]
    sample(s)
    for(let i=0;dir*(s.d-line)<4.4;i++){
      s.d+=speed*dt
      const ride=sample(s,dt)
      for(let k=0;k<4;k++){
        const w=ride.wheels[k]
        distance[k]+=abs(speed)*dt*w.joint
        if(hit[k]<0&&w.joint>0)hit[k]=i
      }
    }
    assert.ok(hit.every(i=>i>=0))
    assert.ok(dir*(hit[2]-hit[0])>0)
    for(const area of distance)near(area,.215,1e-7)
  }
  for(const [a] of bridges)crossing(a+18,94,TICK)
  for(const speed of [-9,12,32,89]){
    crossing(730,speed,TICK)
    crossing(762,speed,TICK/4)
  }
})

test('A white dash, gutter and gravel only affect the tyres actually touching them',()=>{
  const s=fixture(0,29)
  const x=s.ride.track*.5
  const z=s.ride.wheels[0].z
  s.d=98.5+z
  s.l=x
  const [fl,fr,rl,rr]=sample(s).wheels
  near(fl.paint,1)
  near(rl.paint,0)
  near(fr.paint+rr.paint,0)
  assert.ok(fl.grip<fr.grip)
  s.l=3.937-x
  sample(s)
  near(fr.paint,1)
  near(rr.paint,1)
  for(const side of [-1,1]){
    s.l=side*3.54
    const ride=sample(s)
    assert.ok(ride.shoulder>.97&&s.curb>.97)
    assert.ok(ride.drag>.6&&side*ride.pull>.3)
    for(const w of ride.wheels)assert.equal(w.shoulder>.9,side*w.x>0)
  }
})

test('Suspension adds non-repeating road detail, keeps the camera quiet and settles at rest',()=>{
  function sweep(car,speed,l){
    const s=fixture(car,speed,591,l)
    let square=0,peak=0,jitter=0,travel=0
    for(let i=0;i<1000;i++){
      const prior=s.shake
      s.d+=speed*TICK
      const ride=sample(s)
      suspension(s,TICK)
      let total=0
      for(const wheel of ride.wheels)total+=wheel.load
      near(total,1)
      square+=s.shake*s.shake
      peak=max(peak,abs(s.shake))
      jitter=max(jitter,abs(s.shake-prior))
      travel=max(travel,abs(ride.wheels[1].travel))
      assert.ok(abs(s.heave)<.024&&abs(s.pitch)<.009&&abs(s.roll)<.009)
    }
    assert.ok(square>.00002&&peak<.006&&jitter<.003)
    s.vel=0
    for(let i=0;i<240;i++){sample(s);suspension(s,TICK)}
    for(const key of ['pitch','roll','heave','shake'])near(s[key],0)
    return travel
  }
  for(let car=0;car<3;car++){
    const centre=sweep(car,30,1.38),edge=sweep(car,30,3.54)
    assert.ok(edge>centre*1.45)
    sweep(car,91,1.38)
  }
})

test('Suspension response to the same impulse is independent of contact subdivisions',()=>{
  function step(car,n){
    const s=fixture(car,33)
    Object.assign(s,{rollRate:.78,pitchRate:-.39,heaveRate:.32,ax:-4,ay:6})
    for(let i=0;i<17*n;i++)suspension(s,TICK/n)
    return s
  }
  for(let car=0;car<3;car++){
    const a=step(car,1),b=step(car,8)
    for(const key of ['pitch','roll','heave','pitchRate','rollRate','heaveRate'])near(a[key],b[key])
    assert.ok(a.pitch<0&&a.roll>0&&a.heave>0)
  }
})

test('Downforce progressively compresses the suspension and travel stops absorb hard impacts',()=>{
  for(let car=0;car<3;car++){
    const s=fixture(car,26)
    for(let i=0;i<195;i++)suspension(s,TICK)
    assert.ok(s.heave<0&&s.heave>-.003)
    s.vel=71
    for(let i=0;i<195;i++)suspension(s,TICK)
    assert.ok(s.heave<-.006&&s.heave>=-.0141)
    Object.assign(s,{heave:.043,heaveRate:.7,pitch:-.074,pitchRate:-1.3,roll:.125,rollRate:1.9})
    suspension(s,TICK)
    near(s.heave,.044)
    near(s.pitch,-.075)
    near(s.roll,.126)
    near(s.heaveRate,0)
    near(s.pitchRate,0)
    near(s.rollRate,0)
    suspension(s,TICK)
    assert.ok(s.heave<.044&&s.pitch>-.075&&s.roll<.126)
  }
})

test('The ride remains deterministic with a changing water mask and grouped frames',()=>{
  const a=fixture(0,21,702),b=fixture(0,21,702)
  const water=(l,d)=>smooth(-.2,.3,noise(l*1.3,d*.37))
  a.sampleWater=b.sampleWater=water
  a.toggleCruise()
  b.toggleCruise()
  for(let j=0;j<459;j++){
    for(let k=0;k<4;k++)a.tick()
    b.tick(undefined,1/30)
  }
  assert.ok(a.d>1032&&!a.contact)
  for(const key of ['d','l','vel','sideVel','yaw','rot','heave','pitch','roll','shake'])near(a[key],b[key])
  assert.deepEqual(a.ride,b.ride)
})
