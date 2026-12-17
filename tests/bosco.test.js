import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {RepeatWrapping,LinearMipmapLinearFilter} from 'three'
import {parseBosco} from '../src/bosco.js'
import {roadData} from '../src/road.js'
import {CHUNK} from '../src/route.js'
import {cuts} from '../src/verge-ground.js'

test('Soil samples are bounded slopes with separate plant and mineral strata',async()=>{
  const data=await readFile(new URL('../public/surface/bosco.bin',import.meta.url))
  const buf=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  assert.throws(()=>parseBosco(buf.slice(0,-4)))
  const map=parseBosco(buf)
  assert(map.isDataArrayTexture&&map.generateMipmaps)
  assert.equal(map.wrapS,RepeatWrapping)
  assert.equal(map.wrapT,RepeatWrapping)
  assert.equal(map.minFilter,LinearMipmapLinearFilter)
  const {width:w,height:h,data:p}=map.image
  assert.equal(p.length,w*h*4*2)
  let fresh=0,old=0
  for(let i=0;i<p.length;i+=4){
    const x=(p[i]-127.5)/127.5,y=(p[i+1]-127.5)/127.5
    assert(x*x+y*y<1.014)
    if(i<4*w*h){
      if(p[i+3]<38)fresh++
      if(p[i+3]>192)old++
    }
  }
  assert(fresh>8000&&old>28000)
  map.dispose()
})
test('Left and right banks have continuous positions and shading normals on chunk joins',()=>{
  const row=3*cuts.length
  const side=row*(CHUNK/2+1)
  const banks=d=>roadData(d).find(t=>t.name==='hill').packet
  for(const d of [0,320,720,1600,4160,5200,11920,17280,18240,24000]){
    const a=banks(d-CHUNK),b=banks(d)
    for(const k of ['position','normal'])for(const i of [0,side]){
      const x=a[k].slice(i+side-row,i+side)
      const y=b[k].slice(i,i+row)
      assert.deepEqual(x,y)
      assert(x.every(Number.isFinite))
      if(k==='normal')for(let j=0;j<x.length;j+=3)assert(Math.hypot(x[j],x[j+1],x[j+2])>.998)
    }
  }
})
