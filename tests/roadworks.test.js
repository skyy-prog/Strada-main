import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshBasicMaterial,Vector3} from 'three'
import {roadHardware,metalTones,beamProfile} from '../src/road-hardware.js'
import {roadData,corridor} from '../src/road.js'
import {RailHistory,railKind} from '../src/rails.js'
import {BarrierMeshes} from '../src/rail-repair.js'
import {buttonLane,drainLane,drainAt,studAt,shoulderContact} from '../src/road-detail.js'
import {sampleRide} from '../src/ride.js'
import {Drive,TICK} from '../src/drive.js'
import {setup} from '../src/chassis.js'
import {AcousticCues} from '../src/sonic-cues.js'

test('All fittings retain the Blender profile and indexed near and far geometry',()=>{
  const keys=['bollard','cat','terminal','brace','timber','drain','button']
  assert.deepEqual(Object.keys(roadHardware),keys)
  for(const key of keys){
    const {v,i,d}=roadHardware[key]
    assert.equal(v.length%4,0)
    assert(v.every(Number.isFinite))
    for(let k=3;k<v.length;k+=4)assert(metalTones[v[k]])
    for(const set of [i,d]){
      assert(set.length>0&&set.length%3===0)
      for(let k=0;k<set.length;k+=3){
        const [u,p,q]=set.slice(k,k+3)
        assert([u,p,q].every(n=>n>=0&&n<v.length/4))
        assert(u!==p&&p!==q&&q!==u)
      }
    }
  }
  const {v}=roadHardware.terminal
  for(const [x,h] of beamProfile){
    let matches=0
    for(let i=0;i<v.length;i+=4){
      if(v[i]===Math.round(x*1e4)&&v[i+1]===0&&v[i+2]===Math.round(h*1e4))matches++
    }
    assert(matches>0)
  }
  const hard=roadData(160).find(row=>row.name==='hard').packet
  assert(hard.far>0&&hard.far<hard.index.length)
  assert.equal(hard.rails.length,4*hard.endNodes.length)
  assert(hard.position.every(Number.isFinite)&&hard.normal.every(Number.isFinite))
})

test('Closing curls remain attached after a bend on either end of a valley rail',()=>{
  assert.equal(railKind(176,1),1)
  assert.equal(railKind(178,1),1)
  const mat=new MeshBasicMaterial()
  const materials=Object.fromEntries(['hill','road','hard','stream','sign'].map(k=>[k,mat]))
  for(const [start,at,last] of [[160,174,false],[560,606,true],[1440,1468,true]]){
    const group=corridor(start,materials)
    const {rails,endNodes}=group.userData,side=at===1468?-1:1
    let row=-1
    for(let j=0;j<rails.length;j+=4){
      if(rails[j]===at-(last?2:0)&&rails[j+1]===side)row=j
    }
    assert(row>=0)
    const sheet=rails[row+2],end=rails[row+3]
    const seam=Array.from({length:12},(_,i)=>[sheet+4*i+(last?3:0),sheet+4*i+(last?2:1)]).flat()
    const before=group.getObjectByName('hard').geometry.attributes.position
    const base=before.array
    const first=last?endNodes[row/4]:sheet+48
    const same=(array,k,j)=>new Vector3().fromArray(array,k*3).distanceToSquared(new Vector3().fromArray(array,j*3))<1e-10
    const pairs=[]
    for(const k of seam){
      for(let j=first;j<end;j++){
        if(same(base,k,j)){pairs.push([k,j]);break}
      }
    }
    assert.equal(pairs.length,seam.length)
    const history=new RailHistory()
    history.strike(at+(last?-.11:.11),side,15,42,false,[.1,.4,.7])
    const wear=new BarrierMeshes()
    wear.apply(history,new Map([[start/80,group]]),0)
    assert.notEqual(before.array,base)
    for(const [k,j] of pairs)assert(same(before.array,k,j))
  }
})

test('No drain overlaps a stud, and bridges, towns and tunnels have their own surface',()=>{
  let drains=0,studs=0
  for(let d=0;d<24000;d+=2){
    assert(!(drainAt(d)&&studAt(d)))
    if(drainAt(d))drains++
    if(studAt(d))studs++
    if(d>=712&&d<=1032||d>=1472&&d<=1648||d>=2096&&d<=2392){
      assert(!drainAt(d)&&!studAt(d))
    }
  }
  assert(drains>275&&studs>840)
  assert.equal(shoulderContact(21.86,22.17,-drainLane),0)
  assert.equal(shoulderContact(21.86,22.17,1.93),0)
  assert(shoulderContact(21.86,22.17,drainLane)>.6)
  assert(shoulderContact(9.8,10.38,-buttonLane)>.7)
})

test('A shoulder fitting announces each axle once at speed and in reverse, never in the lane',()=>{
  for(const [start,speed,l,steel] of [[7,64,3.19,false],[13,-11,-3.19,false],[19,54,3.32,true],[7,62,1.69,false]]){
    const s=new Drive()
    s.trafficEnabled=false
    s.reset(start)
    s.l=l;s.vel=speed
    const cfg=setup[s.carId]
    const cues=Object.create(AcousticCues.prototype),out=[]
    cues.rng=()=>.37
    cues.contact=(...args)=>out.push(args)
    const sample=()=>sampleRide(s,cfg,TICK,Math.abs(speed),1,0,cfg.front,9.81)
    let peak=0
    sample()
    cues.shoulder(s,start)
    for(let i=0;i<Math.ceil(5.1/(Math.abs(speed)*TICK));i++){
      const before=s.d
      s.d+=speed*TICK
      sample()
      for(const wheel of s.ride.wheels)peak=Math.max(peak,wheel.stud)
      cues.shoulder(s,before)
      cues.shoulder(s,before)
    }
    const taps=out.filter(([kind])=>kind==='joint')
    assert.equal(taps.length,l===1.69?0:2)
    assert.equal(out.length,steel?4:taps.length)
    assert.equal(peak>0,l!==1.69)
    for(const [,gain,delay,pan] of out){
      assert(gain>0&&gain<.19)
      assert(delay>=0&&delay<.14)
      assert.equal(Math.sign(pan),Math.sign(l))
    }
  }
})
