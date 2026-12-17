import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Drive} from '../src/drive.js'
import {setup} from '../src/chassis.js'
const open={throttle:1}
test('The first four gears reach the requested speed ceilings',()=>{
  for(let id=0;id<3;id++){
    assert.deepEqual(setup[id].gears.slice(0,4),[250,350,450,550])
  }
})
function car(i=0){
  const events=[]
  const s=new Drive((kind,value)=>events.push([kind,value]))
  s.trafficEnabled=false
  s.select(i);s.reset()
  s.manual=true
  return {s,events}
}
for(let id=0;id<3;id++){
  test('Paddles hold the chosen ratio, cut torque at redline and rev match on car '+id,()=>{
    const {s,events}=car(id)
    assert(!s.paddle(1))
    const {gears,redline}=setup[id]
    for(let i=0;i<630;i++){
      s.tick(open)
      assert(s.rpm<=redline&&s.kmh<gears[0]*1.055)
      assert.equal(s.gear,1)
    }
    assert(s.kmh>100)
    assert(s.paddle(1))
    assert(!s.paddle(1))
    s.tick(open)
    assert(s.gear===1||s.gear===2)
    assert(s.shift>0&&!s.downshift)
    s.tick(open,.46)
    assert(s.rpm<redline*.9&&s.kmh>100)
    assert(s.paddle(-1))
    s.tick(open)
    assert(s.gear===1||s.gear===2)
    assert.equal(events.at(-1)[0],'shift')
    s.tick({brake:.8},.664)
    assert(s.paddle(-1))
    s.tick({},.093)
    assert.equal(s.gear,1)
    assert(s.gear===1||s.gear===2)
    assert.deepEqual(events.filter(([name])=>name==='shift').map(e=>e[1]),[1,-1])
  })
}
test('A shift request only advances one gear and cruising takes over the transmission',()=>{
  const {s}=car()
  s.vel=18;s.started=true;s.brake=0
  s.paddle(1);s.tick(open)
  assert.equal(s.gear,2)
  assert(s.shift>0)
  assert(s.paddle(1))
  assert(!s.paddle(-1))
  s.tick(open,.05)
  assert.equal(s.gear,2)
  s.tick(open,.14)
  assert.equal(s.gear,3)
  s.tick(open,.34)
  assert.equal(s.gear,3)
  s.toggleCruise()
  s.tick({},.644)
  assert(s.autopilot&&s.manual)
  assert(s.paddle(1))
  assert(!s.autopilot)
  s.reset()
  assert(!s.request&&!s.shift&&s.manual)
})
test('Auto-clutch returns to first, permits reverse and rejects requests during recovery',()=>{
  const {s}=car()
  s.gear=3;s.started=true;s.vel=4
  s.tick({brake:1},.52)
  assert.equal(s.gear,1)
  s.d=20
  s.tick({brake:1},.777)
  assert.equal(s.gear,-1)
  assert(!s.paddle(-1))
  s.tick(open,1.56)
  assert.equal(s.gear,1)
  s.impact(21,1)
  assert(!s.paddle(1))
  s.recover()
  assert.equal(s.gear,1)
  assert(!s.request)
})
