import test from 'node:test'
import assert from 'node:assert/strict'
import {FramePacer,resolutionDelta} from '../src/pacing.js'
test('The limiter retains the native frame cadence on slow screens and corrects drift at high refresh',()=>{
  const p=new FramePacer()
  for(const limit of [60,0,30])for(const frequency of [21,29,30,45,59.94,60,75,90,120,144,165,240]){
    p.reset()
    let count=0,last=0,slow=0
    for(let i=0;i<Math.round(frequency*18);i++){
      const now=i*1000/frequency+Math.sin(i*1.168)*.543
      if(!p.present(now,limit))continue
      if(i)slow=Math.max(slow,now-last)
      count++
      last=now
    }
    const delivered=count/18,wanted=Math.min(limit||Infinity,frequency)
    assert(Math.abs(delivered-wanted)<.133,frequency+' to '+limit+' produced '+delivered)
    assert(slow<1000/wanted+1000/frequency+1.23)
  }
})
test('Pausing, reopening the page and cutting cameras invalidate the pacing history immediately',()=>{
  const p=new FramePacer()
  assert(p.present(10,30));assert(!p.present(20,30))
  assert(p.present(21,30,true));assert(!p.present(31,30))
  assert(p.present(10240,30));assert(!p.present(10248,30))
  assert(p.present(10255,60));p.reset()
  assert(p.present(10256,60))
})
test('Auto resolution recovers quality when a 30 Hz cap is being met',()=>{
  assert(resolutionDelta({steady:30,seconds:1,lag:30,fast:0},60)<0)
  assert(resolutionDelta({steady:30,seconds:1,lag:0,fast:30},30)>0)
  assert(resolutionDelta({steady:60,seconds:1,lag:0,fast:60},60)>0)
  assert(resolutionDelta({steady:24,seconds:1,lag:20,fast:8},30)<0)
  assert.equal(resolutionDelta({steady:8,seconds:.51,lag:8,fast:0},60),0)
})
