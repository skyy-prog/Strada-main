import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three'
import {ContactTrails} from '../src/contact-trails.js'

function ribbon(hz,lamps=0){
  const scene=new Scene()
  const traces=new ContactTrails(scene,{damp:{value:1},rain:{value:.83}})
  const car={data:{offset:.813,front:-1.323,rear:1.393}}
  const state={time:0,d:14245,carId:0,vel:24,sideVel:1,hand:1,frontSlip:.3,rearSlip:.3,steer:.12,
    l:0,yaw:0,wetness:1,scrape:0,lamps}
  traces.update(state,car,[])
  for(let i=0;i<=hz;i++){
    state.time=(i+1)/hz
    state.d=14245+state.time*24
    traces.update(state,car,[])
  }
  return traces
}
test('Wheel marks have the same endpoints from 30 Hz through high frame rates and slow motion',()=>{
  for(const hz of [30,60,144,960,1920]){
    const traces=ribbon(hz)
    assert(traces.tracks.mesh.renderOrder<110)
    const {attributes:[a,b],cursor}=traces.tracks
    assert(cursor>=4*(hz<100?hz-1:60)&&cursor<=448)
    // Inner wheels on the bend reach the sampling threshold later.
    // Follow exact edge endpoints instead of assuming submission order.
    const trails=new Map()
    const pt=(att,j)=>[att.getX(j),att.getY(j),att.getZ(j)]
    for(let i=0;i<cursor;i++){
      const origin=pt(a,i),end=pt(b,i)
      const length=(trails.get(origin.join())||0)+Math.hypot(...origin.map((v,n)=>v-end[n]))
      trails.delete(origin.join())
      trails.set(end.join(),length)
    }
    assert.equal(trails.size,4)
    for(const length of trails.values())assert(Math.abs(length-24)<.6,hz+' Hz left '+length+' m')
    assert(traces.spray.cursor>0)
  }
})
test('Switching on headlights cannot dry the road underneath a car',()=>{
  const dry=ribbon(144,0)
  const lit=ribbon(144,1)
  assert.deepEqual(dry.tracks.attributes[3].array,lit.tracks.attributes[3].array)
  assert.deepEqual(dry.spray.attributes[2].array,lit.spray.attributes[2].array)
})
