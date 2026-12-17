// Silent mechanical tests used by check-audio.mjs. No browser, graphics
// context, output device or downloaded samples are involved.
import assert from 'node:assert/strict'
import {Drive} from '../src/drive.js'
import {setup} from '../src/chassis.js'
import {MotorSynth} from '../src/engine.js'
import {SonicState,railAt} from '../src/sonic-state.js'
import {AcousticCues} from '../src/sonic-cues.js'
import {AudioDirector} from '../src/audio.js'
import {shoulderContact} from '../src/road-detail.js'
import {captureImpact} from '../src/incident.js'

// Mono kernels, equal-power pans and linearly interpolated playback
// rates are mixed in memory, without connecting to a sound device.
// Delay and filter nodes expose graph parameters, not rendered audio.
function cueFixture(){
  const sr=48000,channel=()=>({value:0,setValueAtTime(v){this.value=v},
    linearRampToValueAtTime(v){this.end=v},setTargetAtTime(v){this.value=v},
    cancelScheduledValues(){}})
  const node=props=>({...props,connect(dest){this.to=dest},disconnect(){this.to=null}})
  const ac={currentTime:0,sampleRate:sr,
    createBuffer(ch,n,rate){
      const samples=new Float32Array(n)
      return {duration:n/rate,sampleRate:rate,getChannelData:()=>samples}
    },
    destination:{},
    createGain:()=>node({gain:channel()}),
    createBiquadFilter:()=>node({frequency:channel(),Q:channel(),gain:channel()}),
    createDelay:()=>node({delayTime:channel()}),
    createWaveShaper:()=>node({}),
    createStereoPanner:()=>node({pan:channel()}),
    createBufferSource:()=>node({
      playbackRate:channel(),start(t){this.begin=t},stop(t){this.end=t}
    })
  }
  const cues=new AcousticCues(ac,{},{}),s=new Drive(),sonic=new SonicState()
  function render(duration){
    const L=new Float32Array(Math.round(duration*sr)),R=L.slice()
    const sources=[]
    for(const {src,gain} of [...cues.ids]){
      const {begin,end,buffer,playbackRate}=src
      const step=playbackRate.value*buffer.sampleRate/sr
      const pan=gain.to.pan,y=buffer.getChannelData(0)
      const amp=gain.gain.value
      assert(end>begin&&begin>=ac.currentTime&&step>0&&Number.isFinite(amp))
      const first=Math.round((begin-ac.currentTime)*sr)
      for(let j=first;j<L.length;j++){
        const d=(j-first)*step,ix=d|0
        if(ix>=y.length-1)break
        const a=amp*(y[ix]+(y[ix+1]-y[ix])*(d-ix))
        const x=pan.value+((pan.end??pan.value)-pan.value)*d/y.length
        const theta=Math.PI*(x+1)*.25
        L[j]+=Math.cos(theta)*a;R[j]+=Math.sin(theta)*a
      }
      sources.push({buffer,begin:begin-ac.currentTime,amp,rate:playbackRate.value})
      src.onended()
      assert(!src.to&&!gain.to&&!src.onended,'Contact graph not released')
    }
    ac.currentTime+=duration+2
    assert(!cues.ids.size)
    return {L,R,sources}
  }
  function shift(id,dir=1,camera=0){
    s.select(id)
    Object.assign(s,{rpm:6600,vel:30,throttle:1,driveLoad:1})
    cues.shift(dir,sonic.sample(s,camera))
    return render(.501)
  }
  function hit(data,d=28){
    sonic.d=d
    cues.impact(data,sonic)
    return render(data.critical?2.45:.763)
  }
  return {ac,cues,sonic,shift,hit,render}
}

function checkField(scene,stats){
  const {ac,cues,sonic,render}=scene
  const s=new Drive()
  s.reset(0,'race')
  const t=s.nearby[0],other=s.nearby[1]
  const hit={deltaV:8,point:[0,.54,0],time:1,speed:30,traffic:true}
  Object.assign(t,{active:true,time:1,d:s.d+7,l:s.l-2,yaw:0,sideVel:0,lastImpact:hit})
  Object.assign(other,{active:true,time:1,d:s.d+11,l:s.l+3,lastImpact:{...hit}})
  sonic.sample(s)
  cues.rivals(s,sonic)
  const impact=render(.71)
  assert.equal(impact.sources.length,3,'Duplicate collision from two opponents')
  const source=impact.sources[0]
  assert(Math.abs(source.begin-Math.hypot(2,7,1.93)/343)<.00001)
  assert(source.rate<.956&&stats(impact.L).rms>stats(impact.R).rms,'Moving left-hand contact')
  cues.rivals(s,sonic)
  assert(!cues.ids.size,'Replayed an old collision')
  t.lastImpact={...hit,time:0}
  cues.rivals(s,sonic)
  assert(!cues.ids.size,'Late collision after a race reset')
  // The collision was recorded halfway through a frame. Propagation
  // includes that delay and the far contact loses high frequencies.
  t.lastImpact={...hit,time:.988}
  t.d=s.d+44
  cues.rivals(s,sonic)
  const first=cues.ids.values().next().value
  assert(first.src.to.frequency.value<2100&&first.src.to.to===first.gain)
  const far=render(.71)
  assert(Math.abs(far.sources[0].begin-(Math.hypot(2,44,1.93)/343-.012))<.00001)
  assert(stats(impact.L,impact.R).rms>stats(far.L,far.R).rms+12)
  s.reset(0,'drive')
  s.vel=25
  const wheels=s.ride.wheels
  cues.shoulder(s,null)
  for(const [d,idx,l] of [[10,0,-4.056],[22,1,4.187]]){
    const w=wheels[idx]
    s.d=d-1
    w.d=d+.07
    shoulderContact(d-.141,w.d,l,w)
    cues.shoulder(s,s.d-.4)
    cues.shoulder(s,s.d-.2)
    const take=render(.49)
    assert.equal(take.sources.length,idx+1,'Shoulder studs or slotted drain')
    assert.equal(take.sources[0].buffer,cues.contacts.joint)
    if(idx)assert.equal(take.sources[1].buffer,cues.contacts.post)
    assert((stats(take.L).rms-stats(take.R).rms)*(1-2*idx)>4,'Wheel pan')
  }
  // The front corner passes the rail support before the centre.
  Object.assign(s,{d:26.3,scrape:.91,contact:{side:-1,point:[-.93,.56,-1.98]}})
  cues.rail(s,25.9)
  cues.rail(s,25.9)
  const support=render(.51)
  assert.equal(support.sources.length,2,'Duplicate or missing rail knock')
  assert.equal(support.sources[0].buffer,cues.contacts.post)
  assert.equal(support.sources[1].buffer,cues.contacts.joint)
  assert(stats(support.L).rms>stats(support.R).rms+6)
  const a=new AudioDirector({camera:4,sfx:1})
  a.initGraph(ac)
  const room=a.room,[left,right]=room.paths
  function move(d,l,camera=0){
    s.d=d;s.l=l
    sonic.sample(s,camera)
    room.update(sonic,ac.currentTime)
    return room.late.gain.value
  }
  const bridge=move(887,0),hall=move(1530,-3.1)
  assert(hall>bridge*5&&left.short>right.short*2)
  move(1530,3.1)
  assert(right.short>left.short*2)
  assert(move(1530,3.1,4)<hall*.5,'Cabin leaked open-air reverb')
  let different=0
  for(let d=0;d<700;d+=12){
    move(d,0)
    if(Math.abs(left.far-right.far)>.017)different++
  }
  assert(different>1,'Rock cut has no direction')

  // Match main's critical-hit ordering. The cue arrives just before
  // the visual system selects the free-drive exterior tracking shot.
  s.reset(81)
  ac.state='running'
  a.motorActive=true
  a.update(s)
  assert(a.sonic.packet[14]&&a.body.gain.value>2&&a.glass.gain.value< -8)
  s.wrecked=true;s.wreckTime=0
  const severe={critical:true,deltaV:24,side:-1,point:[-.86,.5,-2.14]}
  a.cue('impact',severe)
  const voices=[...a.cues.ids],attack=voices[0]
  const onset=attack.src.playbackRate.value
  const tails=voices.filter(v=>v.nominal)
  assert(tails.length>2)
  s.incident=captureImpact(s,severe,true)
  a.update(s)
  assert(!a.sonic.packet[14]&&!a.body.gain.value&&!a.glass.gain.value)
  assert.equal(attack.src.playbackRate.value,onset)
  for(const {src,nominal} of tails){
    const slow=src.playbackRate.value
    assert(slow>.799*nominal&&slow<.81*nominal)
    assert(src.end-src.begin>src.buffer.duration/slow,'Truncated debris tail')
  }
  s.wreckTime=.55
  a.update(s)
  assert(a.cues.stretch>.9&&a.cues.stretch<1)
  s.incident=null
  a.update(s)
  assert(a.sonic.packet[14]&&a.glass.gain.value< -8)
  for(const v of tails)assert.equal(v.src.playbackRate.value,v.nominal)
  a.cues.clear(true)
  for(const {src} of voices)src.onended()
  assert(!a.cues.ids.size)
}

function checkContacts(stats,rows,clips){
  const scene=cueFixture(),{cues}=scene
  checkField(scene,stats)
  for(const id of [0,1,2]){
    const up=scene.shift(id),down=scene.shift(id,-1)
    const cabin=scene.shift(id,1,4),bumper=scene.shift(id,1,3)
    const byName=(take,name)=>take.sources.find(item=>item.buffer===cues.contacts[name])
    assert(byName(up,'lever')&&byName(up,'actuator'))
    const engage=byName(up,'engage')
    assert(Math.abs(engage.begin-[.151,.092,.243][id]*.617)<.001,'Torque pick-up timing')
    assert(Math.abs(byName(down,'engage').begin-.126*.617)<.001,'Downshift timing')
    assert(!byName(down,'thud')&&byName(up,'thud'))
    assert(byName(cabin,'lever').amp>5*byName(bumper,'lever').amp)
    assert(byName(cabin,'engage').amp>byName(up,'engage').amp)
    const level=stats(up.L,up.R)
    assert(level.peak> -22&&level.peak< -8&&level.dc< -61)
    rows['shift'+id]=level
  }
  const tests={
    brush:{side:-1,deltaV:.8,scrape:true,normalImpulse:1200,tangentImpulse:366,slipSpeed:-23},
    rail:{side:-1,deltaV:8},stone:{side:1,deltaV:8},
    bumper:{side:-1,point:[0,.55,-2.16],normal:[0,0,-1],deltaV:7,traffic:true},
    crush:{side:1,deltaV:14,traffic:true},
    critical:{side:-1,deltaV:27,traffic:true,critical:true}
  }
  for(const [name,data] of Object.entries(tests)){
    const {L,R,sources}=scene.hit(data)
    const level=stats(L,R)
    const pan=stats(L).rms-stats(R).rms
    assert(level.dc< -60&&level.step< -9&&level.peak<-.3,name)
    const has=key=>sources.some(x=>x.buffer===cues.contacts[key])
    assert.equal(has('flare'),name==='critical')
    if(name==='rail')assert(pan>4&&has('rail'))
    if(name==='stone')assert(pan< -4&&has('stone'))
    if(name==='bumper')assert(Math.abs(pan)<.5&&!has('rail')&&!has('stone'))
    if(name==='brush')assert(pan>6&&has('scuff')&&!has('fold'))
    if(name==='crush')assert(has('fold')&&has('glazing'))
    if(name==='critical')clips.push({name:'contact',L,R})
    rows[name]=level
  }
  assert(rows.brush.rms+6<rows.rail.rms&&rows.bumper.rms<rows.crush.rms)
  cues.impact(tests.critical,scene.sonic)
  const count=cues.ids.size
  cues.impact(tests.critical,scene.sonic)
  assert.equal(count,cues.ids.size,'Duplicated a sustained contact')
  for(let n=0;n<75;n++)cues.contact('chips',.01)
  assert.equal(cues.ids.size,72)
  cues.clear(true)
  for(const {src,gain} of [...cues.ids]){
    assert(src.end<=scene.ac.currentTime+.018&&!gain.gain.value)
    src.onended()
  }
  assert.equal(cues.ids.size,0)
}

function checkRelease(bank){
  const s=new Drive(),sonic=new SonicState(),rate=48000
  const charge=[],spill=[],level=[]
  for(const id of [0,1,2]){
    s.select(id)
    Object.assign(s,{rpm:setup[id].redline*.86,vel:0,gear:3,driveLoad:1,throttle:1,wetness:0})
    const v=new MotorSynth(rate,bank),l=new Float32Array(128),r=l.slice()
    for(let i=0;i<264;i++){
      if(i===144)s.throttle=s.driveLoad=0
      if(i===0||i===144)v.set(sonic.sample(s))
      v.process(l,r)
      if(i===47)charge[id]=v.power.charge
      if(i===166)spill[id]=v.power.gate
      if(i===263)level[id]=v.power.gate
    }
  }
  assert(!charge[1]&&!spill[1],'Naturally aspirated engine spooled a turbine')
  assert(charge[0]>charge[2]+.16&&charge[2]>.29,'Compressor inertia')
  for(const id of [0,2])assert(spill[id]>.37&&level[id]<.41*spill[id],'Bypass release')
}

function checkShaft(bank){
  const s=new Drive(),sonic=new SonicState(),voice=new MotorSynth(48000,bank)
  const l=new Float32Array(128),r=l.slice()
  function mesh(id,gear,rpm,speed){
    if(s.carId!==id)s.select(id)
    Object.assign(s,{gear,rpm,vel:speed})
    voice.set(sonic.sample(s))
    // Let both the road-speed filter and the gear-mesh follower settle.
    for(let i=0;i<72;i++)voice.process(l,r)
    assert(l.every(Number.isFinite)&&r.every(Number.isFinite))
    return voice.power.gearHz
  }
  const low=mesh(0,2,4200,27),high=mesh(0,4,4200,27)
  assert(Math.abs(low-1190)<2&&Math.abs(high-1680)<2,'Selected pinion')
  assert(Math.abs(mesh(1,2,4200,27)-1120)<2&&Math.abs(mesh(2,2,4200,27)-1260)<2)
  const reverse=mesh(2,-1,2900,-9)
  assert(reverse>710&&reverse<722&&Math.abs(mesh(2,-1,4100,-4.5)*2-reverse)<2,'Reverse idler')
}

// Hold shaft and wheel speed fixed through a throttle step. A motor
// whose loudness only follows RPM will drone over the road on cruise.
function checkCruise(bank,stats){
  const s=new Drive(),sonic=new SonicState(),n=128*96
  const l=new Float32Array(n*3),r=l.slice()
  s.nearby=[]
  for(const id of [0,1,2]){
    s.select(id)
    const cfg=setup[id],voice=new MotorSynth(48000,bank)
    Object.assign(s,{d:239,vel:33,gear:5,rpm:118.8*cfg.redline/cfg.gears[4],wetness:0})
    for(let i=0;i<3;i++){
      s.throttle=s.driveLoad=[.26,1,0][i]
      voice.set(sonic.sample(s))
      for(let j=i*n;j<(i+1)*n;j+=128)voice.process(l.subarray(j,j+128),r.subarray(j,j+128))
    }
    const [cruise,pull,release]=[0,1,2].map(i=>stats(l,r,i*n+4096,(i+1)*n).rms)
    assert(cruise< -20&&pull>cruise+3&&pull>release+2,'Cruise or throttle-lift contrast')
  }
}

function checkPatches(bank,stats,rows){
  const s=new Drive(),sonic=new SonicState()
  s.nearby=[]
  Object.assign(s,{d:341,vel:31,wetness:0,rpm:4200,gear:3})
  const base=sonic.sample(s).slice()
  function isolate(p,source='surface'){
    const l=new Float32Array(12288),r=l.slice(),zero=base.slice().fill(0)
    const v=new MotorSynth(48000,bank)[source]
    for(let j=0;j<l.length;j+=128)v.add(l.subarray(j,j+128),r.subarray(j,j+128),p,zero,p)
    const level=stats(l,r)
    return {...level,pan:+(stats(l).rms-stats(r).rms).toFixed(2)}
  }
  const tire=fields=>isolate(Object.assign(base.slice(),fields))
  const dry=tire({}),lost=tire({103:1}),flat=tire({106:1})
  const skid=tire({88:1,86:1,4:1}),hot=tire({85:.97,95:1,12:1})
  assert(lost.pan>5&&flat.pan< -5&&lost.rms>dry.rms+2,'Tire damage placement')
  assert(skid.rms>dry.rms+4&&hot.detail>dry.detail+4,'Tire scrub or ABS inaudible')
  assert(tire({89:1}).pan>3&&tire({92:1}).pan< -1.5,'Shoulder and paint')
  assert(tire({3:1.04,96:1,97:1}).rms>tire({3:1.04}).rms+1,'Airbrake')
  Object.assign(rows,{dry,skid,flat})
  // Give it an intentionally wrong fallback sampler. The actual four
  // tyre footprints must always take precedence after a physics tick.
  s.sampleWater=()=>1;sonic.water=()=>0;s.wetness=1;s.engineDamage=.835
  s.tyreDamage=[.97,0,0,0]
  for(const [i,w] of s.ride.wheels.entries()){
    Object.assign(w,{load:.25,film:i%2,paint:i===1?1:0,shoulder:i===0?1:0,rotorC:740})
  }
  const p=sonic.sample(s).slice()
  assert(p[30]>.39&&p[92]>.51&&p[89]>.51&&p[95]>.991&&p[102]>.81&&p[103]>.99)
  const wet=isolate(p)
  assert(wet.detail>dry.detail+8,'Physics water mask')
  const near={active:true,sign:1,d:341,l:-1.85,id:0,throttle:1,speed:32}
  s.nearby=[near]
  const car=()=>isolate(sonic.sample(s).slice(),'traffic')
  const close=car()
  near.variant=5
  const local=car()
  near.variant=0;near.d=388
  const far=car()
  assert(close.pan>6&&close.rms>far.rms+18&&close.rms>local.rms+5,'Moving source identity or falloff')
  rows.rival=close
}

// Use the real six-car grid, driver torque cuts and tyre telemetry.
// Keep the run short. A further isolated block covers the simultaneous
// signals possible in a wet guardrail accident.
function checkGrid(bank,stats,rows,clips){
  const sr=48000,s=new Drive(),sonic=new SonicState(),mix=new MotorSynth(sr,bank)
  s.reset(0,'race')
  const k=[21,25,50,54,58],p=sonic.sample(s).slice()
  assert.equal(sonic.voices.filter(Boolean).length,5)
  assert.equal(p[110],1)
  s.nearby.reverse()
  const changed=sonic.sample(s)
  for(const [i,t] of sonic.voices.entries()){
    const q=62+4*i,car=t.carId
    assert.equal(p[q+3],changed[q+3])
    assert.equal(p[q],car)
    assert(Math.abs(p[k[i]+1]-t.rpm*(car===1?10:6)/120)<.01)
  }
  s.nearby.reverse()
  const L=new Float32Array(sr*3),R=L.slice()
  let tick=0,maxCut=0
  for(let i=0;i<L.length;i+=128){
    if(i/sr>=tick/60){
      s.tick({throttle:tick>12?1:0,turn:0,brake:0,hand:0},1/60)
      const packet=sonic.sample(s)
      assert(packet.every(Number.isFinite),'Non-finite grid signal')
      maxCut=Math.max(packet[9],maxCut)
      mix.set(packet)
      tick++
    }
    mix.process(L.subarray(i,i+128),R.subarray(i,i+128))
  }
  const grid=stats(L,R)
  assert(maxCut>.5&&s.gear>1,'Missing first upshift')
  assert(grid.peak<-.3&&grid.rms> -24&&grid.rms< -10&&grid.dc< -51)
  assert(grid.stereo> -29&&grid.step< -10,'Grid stereo or transient')
  clips.push({name:'grid',L:L.slice(),R:R.slice()})
  rows.grid=grid

  Object.assign(s,{d:28,l:-3.3,vel:67,rpm:7222,engineDamage:.8,damage:.9,bodyWear:.9,
    wetness:1,rain:1,driveLoad:1,throttle:1,tyreDamage:[.98,.83,.94,.86],slip:1,
    abs:.7,frontSlip:.42,rearSlip:.34,scrape:1,grinding:.92,curb:.69,sideVel:7})
  for(const [i,t] of s.nearby.entries()){
    Object.assign(t,{speed:44+i*4,rpm:6241+i*263,driveLoad:1,throttle:1,slip:.81,l:1.55,d:30+(i-2)*5})
  }
  sonic.water=()=>1
  mix.set(sonic.sample(s))
  const l=L.subarray(0,16384),r=R.subarray(0,16384)
  for(let i=0;i<l.length;i+=128)mix.process(l.subarray(i,i+128),r.subarray(i,i+128))
  const stress=stats(l,r)
  assert(stress.rms< -8&&stress.peak<-.3&&stress.dc< -44,'Overloaded accident mix')
  rows.stress=stress
  mix.set(0)
  const a=l.subarray(0,128),b=r.subarray(0,128)
  for(let i=0;i<96;i++)mix.process(a,b)
  assert(!mix.envelope&&!a.some(Boolean)&&!b.some(Boolean))
  assert(!mix.power.gate&&!mix.power.charge&&!mix.power.right.some(Boolean))
  assert(!mix.earL.some(Boolean)&&!mix.earR.some(Boolean))
  for(const rival of mix.traffic.voices)assert(!rival.serial&&!rival.ring.some(Boolean))
  s.reset(0,'drive');s.select(1);s.rain=s.wetness=0
  mix.set(sonic.sample(s));mix.set(1)
  mix.process(a,b)
  assert(mix.id===1&&a.some(Boolean)&&!mix.power.gate,'Stale car on resume')
}

// Optional 6.4-second comparison takes. Drive supplies the shaft speed,
// load, tyre forces, shifts and impacts. These are dry stereo stems
// before the browser's master, music and wall or glass filters.
function checkTake(bank,stats,name,id,camera,turn=false){
  const rate=48000,voice=new MotorSynth(rate,bank)
  const {ac,cues,sonic,render}=cueFixture()
  const L=new Float32Array(rate*6.4),R=L.slice()
  let shifts=0,contacts=0,tick=0,prev
  const s=new Drive((kind,data)=>{
    if(kind==='shift')shifts++
    else if(kind==='impact'){
      if(!contacts&&turn)assert(railAt(s.d,data.side),'Expected a left rail contact')
      contacts++
    }
    else if(kind!=='start')return
    cues.action(kind,data,sonic,0)
  })
  s.trafficEnabled=false
  s.select(id)
  s.reset()
  s.wetness=turn?.19:0
  for(let i=0;i<L.length;i+=128){
    if(i>=tick*800){
      const t=tick++/60
      ac.currentTime=i/rate
      const throttle=t<.25?0:t<3.96?1:t<4.417?0:t<4.86?.53:0
      const brake=t>4.96&&t<6.24?.9:0
      s.tick({throttle,brake,hand:0,turn:turn&&t>3.1?-1:0},1/60)
      voice.set(sonic.sample(s,camera))
      cues.shoulder(s,prev)
      if(s.scrape>.39)cues.rail(s,prev)
      prev=s.d
    }
    voice.process(L.subarray(i,i+128),R.subarray(i,i+128))
  }
  ac.currentTime=0
  const fx=render(L.length/rate)
  for(let i=0;i<L.length;i++){
    L[i]=(.81*L[i]+fx.L[i])*.81
    R[i]=(.81*R[i]+fx.R[i])*.81
  }
  const level=stats(L,R)
  assert(shifts>0&&!!contacts===turn,'Drive take must contain the intended events')
  assert(level.dc< -55&&level.peak<-.3&&level.rms> -30&&level.rms< -13,name)
  return {name,L,R,level}
}

export function checkMotion(bank,stats,demo=false){
  const rows={},clips=[]
  checkContacts(stats,rows,clips)
  checkRelease(bank)
  checkShaft(bank)
  checkCruise(bank,stats)
  checkPatches(bank,stats,rows)
  checkGrid(bank,stats,rows,clips)
  if(demo){
    for(const args of [['corsa-6s',0,0],['falco-r',1,4],['strale-82',2,0],['guardrail',0,0,true]]){
      const take=checkTake(bank,stats,...args)
      clips.push(take)
      rows[take.name]=take.level
    }
  }
  return {rows,clips}
}
