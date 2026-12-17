import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Feedback} from '../src/feedback.js'
import {Drive,TICK} from '../src/drive.js'
import {Input} from '../src/input.js'

function simulated(){
  const effects=[]
  let stops=0
  const pad={connected:true,mapping:'standard',
    vibrationActuator:{
      playEffect(id,pattern){
        assert.equal(id,'dual-rumble')
        effects.push(pattern)
        return Promise.resolve('complete')
      },
      reset(){stops++}
    },
    buttons:Array.from({length:16},()=>({value:0})),axes:[0,0,0,0]}
  return {effects,pad,get stops(){return stops}}
}
test('Wheel impulses survive a short bridge crossing and leave quiet asphalt quiet',()=>{
  const f=new Feedback(),p=simulated(),s=new Drive()
  f.attach(p.pad)
  s.vel=29
  for(let i=0;i<120;i++){f.sample(s,TICK);f.flush(i*.001)}
  assert.equal(p.effects.length,0)
  s.ride.wheels[1].joint=.969
  f.sample(s,TICK)
  s.ride.wheels[1].joint=0
  f.sample(s,TICK);f.flush(100)
  assert(p.effects[0].weakMagnitude>.37&&p.effects[0].strongMagnitude>.15)
  for(let i=0;i<120;i++){f.sample(s,TICK);f.flush(110+i*1000*TICK)}
  assert(p.effects.length<8)
  const before=p.effects.length
  f.impact({deltaV:52});f.sample(s,TICK);f.flush(1110)
  assert(p.effects[before].strongMagnitude>.75)
  for(const {duration,strongMagnitude,weakMagnitude} of p.effects){
    assert(duration>0&&duration<100)
    assert(strongMagnitude>=0&&strongMagnitude<1)
    assert(weakMagnitude>=0&&weakMagnitude<1)
  }
  f.stop()
  assert.equal(p.stops,1)
  f.flush(1180)
  assert.equal(p.effects.length,before+1)
})
test('Detaching, permission failure and changing to a controller with no actuator are safe',async()=>{
  const f=new Feedback(),p=simulated(),s=new Drive()
  let calls=0
  p.pad.vibrationActuator.playEffect=()=>{calls++;return Promise.reject(Error('not supported'))}
  f.attach(p.pad)
  f.impact({deltaV:19});f.sample(s,TICK);f.flush(2)
  await Promise.resolve()
  f.flush(70)
  assert.equal(calls,1)
  f.attach(null)
  assert(!f.driver)
  f.attach({connected:true})
  f.impact({deltaV:4});f.sample(s,TICK);f.flush(170)
  const p2=simulated()
  f.attach(p2.pad)
  f.impact({deltaV:12});f.sample(s,TICK);f.flush(250)
  assert.equal(p2.effects.length,1)
  f.attach(null)
  assert.equal(p2.stops,1)
})
test('Controller feedback is opt-in. Keyboard, touch and menus can all take over.',()=>{
  const mock=simulated(),events={}
  const app={ready:true,menu:{page:''},prefs:{vibration:false},audio:{ac:{},start(){}}}
  const keys=(type,code)=>events[type]({code,preventDefault(){}})
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'addEventListener')
  const old=Object.getOwnPropertyDescriptor(navigator,'getGamepads')
  try{
    globalThis.addEventListener=(code,fn)=>{events[code]=fn}
    navigator.getGamepads=()=>[mock.pad]
    const input=new Input(app)
    mock.pad.buttons[7].value=.37
    mock.pad.axes[2]=-.76
    const a=input.read()
    assert(a.throttle>0&&a.look<-.5&&!a.back)
    assert(!input.feedback.driver)
    app.prefs.vibration=true
    input.read()
    assert(input.feedback.driver)
    mock.pad.axes[2]=0
    mock.pad.buttons[7].value=0
    keys('keydown','KeyB')
    assert(input.read().back)
    assert(!input.feedback.driver)
    keys('keyup','KeyB')
    keys('keydown','KeyE')
    assert.equal(input.read().look,1)
    input.clear()
    assert.equal(input.read().look,0)
    mock.pad.buttons[5].value=1
    assert(input.read().back)
    app.menu.page='pause'
    assert(!input.read().back)
    assert(!input.feedback.driver)
    app.menu.page=''
    navigator.getGamepads=()=>{throw Error('denied')}
    keys('keydown','ArrowRight')
    assert.equal(input.read().turn,1)
    assert(!input.readPads)
  }finally{
    if(descriptor)Object.defineProperty(globalThis,'addEventListener',descriptor)
    else delete globalThis.addEventListener
    if(old)Object.defineProperty(navigator,'getGamepads',old)
    else delete navigator.getGamepads
  }
})
