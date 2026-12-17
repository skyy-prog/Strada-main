import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {RepeatWrapping,LinearMipmapLinearFilter} from 'three'
import {parseOnda} from '../src/onda.js'
import {reflectionBudget} from '../src/basin.js'
import {profiles} from '../src/fidelity.js'
import {bridges} from '../src/route.js'

test('Lake ripples are centred with bounded, independent slope pairs',()=>{
  const packet=readFileSync(new URL('../public/surface/onda.bin',import.meta.url))
  const raw=packet.buffer.slice(packet.byteOffset,packet.byteOffset+packet.byteLength)
  assert.throws(()=>parseOnda(raw.slice(0,7)))
  assert.throws(()=>parseOnda(raw.slice(0,-1)))
  const map=parseOnda(raw)
  assert.equal(map.wrapS,RepeatWrapping)
  assert.equal(map.wrapT,RepeatWrapping)
  assert.equal(map.minFilter,LinearMipmapLinearFilter)
  const {data,width,height}=map.image
  assert.equal(width*height,512**2)
  let cross=0
  for(let n=0;n<4;n++){
    let first=0,second=0
    for(let i=n;i<data.length;i+=4){
      const x=(data[i]-127.5)/42.5
      first+=x;second+=x*x
      if(n<2)cross+=x*(data[i+2]-127.5)/42.5
    }
    const rms=Math.sqrt(second/(width*height))
    assert(Math.abs(first/(width*height))<.001)
    assert(rms>.4&&rms<.9)
  }
  assert(Math.abs(cross/(width*height))<.05)
  map.dispose()
})
test('Each bridge enters the reflection atlas before its first pier and remains through departure',()=>{
  for(const [a,b] of bridges){
    let width=0
    for(const view of profiles.slice(1)){
      const start=reflectionBudget(a-505,view,false)
      const close=reflectionBudget(a+3,view,false)
      const orbit=reflectionBudget(b-9,view,true)
      const end=reflectionBudget(b+488,view,false)
      assert(start.crossings&&close.crossings&&orbit.crossings&&end.crossings)
      assert(close.width>width&&close.width<=1100)
      width=close.width
      assert(orbit.threshold<close.threshold&&close.threshold<start.threshold)
    }
  }
  assert.equal(reflectionBudget(0,profiles[5],false).crossings,false)
})
