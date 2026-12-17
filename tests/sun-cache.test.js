import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {LightRig} from '../src/light.js'
import {SunCache,sizeForLight} from '../src/sun-cache.js'

test('Shadow coverage is continuous across the refresh and only complete maps enter lighting',()=>{
  const rig=new LightRig({}),u=rig.u
  let completed=0,partial=0,skipped=0,last=-Infinity,lastTime=-1
  const cache=new SunCache(),written=new Map()
  for(let i=0;i<2400;i++){
    const d=i*1.04,scale=[.59,.78,.9,1][Math.floor(i/600)]
    const force=i===0||!(i%600)
    const matrix=u.shadeVP.value.clone(),texture=u.shadeDepth.value
    const plan=cache.begin(d,last,scale,i/60,force,false)
    if(!plan){
      skipped++
      assert(Math.abs(d-last)<=19.65)
      continue
    }
    const t=plan.target,w=t.width,h=t.height
    assert.notEqual(t.depthTexture,texture)
    assert.equal(w,sizeForLight(scale))
    assert.equal(h*1.6,w)
    assert.equal(t.depthTexture.compareFunction,T.LessEqualCompare)
    const [x,y,a,b]=t.scissor.toArray()
    assert.equal(y,0);assert.equal(b,h)
    if(plan.first){
      assert.equal(x,0)
      written.set(t,a)
      plan.vp.makeTranslation(d,2,d-20)
      lastTime=i/60
    }else{
      assert.equal(x,written.get(t))
      written.set(t,x+a)
      assert.equal(plan.phase,lastTime)
    }
    if(!cache.complete(u)){
      partial++
      assert.equal(t.scissorTest,true)
      assert.deepEqual(u.shadeVP.value,matrix)
      assert.equal(u.shadeDepth.value,texture)
      assert.equal(written.get(t),w/2)
    }else{
      completed++
      assert.equal(written.get(t),w)
      assert.equal(u.shadePixel.value,1/w)
      assert.equal(u.shadeDepth.value,t.depthTexture)
      assert.deepEqual(u.shadeVP.value,cache.vp)
      last=plan.anchor
    }
  }
  assert(partial>107&&completed>110&&skipped>2000)
})

test('Jumps, direction changes, export and quality resets cannot publish a stale half map',()=>{
  const rig=new LightRig({}),u=rig.u
  for(const [d,scale,force] of [[16995,1,false],[28,.82,false],[20,.76,true],[14,1,false],[20,1,true]]){
    const c=new SunCache()
    const first=c.begin(20,0,1,1,false,false)
    assert.equal(first.complete(u),false)
    const cut=c.begin(d,0,scale,2,force,true)
    assert(cut.first)
    assert(!cut.target.scissorTest)
    assert.equal(cut.phase,2)
    assert.equal(cut.anchor,d)
    assert.equal(cut.target.width,sizeForLight(scale))
    assert.equal(cut.complete(u),true)
  }
})

test('The previous shadow fades smoothly, including across clock wrap, and never aliases a new render target',()=>{
  const rig=new LightRig({}),u=rig.u
  const c=new SunCache()
  let mark=-Infinity
  function frame(d,time,reset=false,scale=1){
    const plan=c.begin(d,mark,scale,time,reset,false)
    c.advance(u,d,time,!!plan)
    if(plan){
      assert.notEqual(u.shadeLast.value,plan.target.depthTexture)
      if(plan.first)plan.vp.makeTranslation(d,2,d-20)
      if(c.complete(u))mark=plan.anchor
    }
    return u.shadeHistory.value
  }
  assert.equal(frame(0,2047.4,true),0)
  const first=u.shadeDepth.value,matrix=u.shadeVP.value.clone()
  assert.equal(frame(20,2047.9),0)
  assert.equal(frame(21,2047.93),1)
  assert.equal(u.shadeLast.value,first)
  assert.deepEqual(u.shadeLastVP.value,matrix)
  assert.notEqual(u.shadeDepth.value,first)
  const a=frame(22,2047.974),b=frame(23,.032),c1=frame(24,.075)
  assert(a<1&&a>b&&b>c1&&c1>0)
  assert(Math.abs(b-.5)<.013)
  assert.equal(frame(25,.14),0)
  assert.equal(u.shadeLast.value,u.shadeDepth.value)
  frame(41,.6)
  assert.equal(frame(42,.62),1)
  assert.equal(frame(200,.621,true),0)
  assert.equal(u.shadeLast.value,u.shadeDepth.value)
  frame(220,.7,false,.755)
  assert.equal(frame(221,.72,false,.755),0)
  frame(241,.75)
  assert.equal(frame(242,.78),0)
  for(const map of c.maps)map.dispose()
})
