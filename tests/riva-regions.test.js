import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {capacity,decodeRiva,lowerSite,period,version} from '../src/riva-records.js'
import {SITE,shoreEnd} from '../src/riva-sites.js'
import {profiles} from '../src/fidelity.js'
import {LENGTH} from '../src/route.js'

const file=await readFile(new URL('../public/models/riva.bin',import.meta.url))
const data=file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength)
const sites=decodeRiva(data)
const delta=(station,d)=>station-d-period*Math.floor((station-d+period*.5)/period)
const groups=['scree','gorse','woodland']

test('The shore file is self-describing, packed exactly and safe to share with the renderer',()=>{
  assert.equal(new DataView(data).getUint32(0,true),version)
  assert.equal(sites.length,3)
  assert.throws(()=>decodeRiva(data.slice(0,-SITE*4)),/Incorrect coastal survey/)
  const corrupt=data.slice(0)
  new Uint32Array(corrupt)[0]^=1
  assert.throws(()=>decodeRiva(corrupt),/Incorrect coastal survey/)
  for(const rows of sites){
    assert.equal(rows.buffer,data)
    assert(rows.every(Number.isFinite))
    assert.equal(rows.length%SITE,0)
    assert(rows[17]<100&&rows.at(-1)>LENGTH-1000)
  }
})

test('All profiles and both directions decode packed shore stations continuously at every wrap',()=>{
  for(const q of profiles){
    assert(q.ahead+6<period*.5)
    assert(q.back+6<period*.5)
    assert(q.ahead+q.back+12<2200)
  }
  const far=profiles.at(-1)
  for(const [id,rows] of sites.entries()){
    let last=-Infinity,checked=0
    const bands=new Set()
    for(let i=0;i<rows.length;i+=SITE){
      const s=rows[i+17],code=rows[i+7]
      assert(s>=last&&s<=LENGTH)
      last=s
      const station=(code-Math.floor(code)-.125)*4096
      assert.equal(Math.floor(code)<[32,16,20][id],true)
      for(const d of [s-far.ahead-6,s+.01,s+far.back+6]){
        assert(Math.abs(delta(station,d)-(s-d))<.006,groups[id]+' at '+s)
      }
      assert(rows[i+16]>0&&rows[i+3]>0)
      if(s>shoreEnd){
        bands.add(Math.floor(s/period))
        checked++
      }
    }
    assert.equal(bands.size,Math.ceil(LENGTH/period))
    assert(checked>500)
  }
})

test('Window search includes every visible anchor and fits the preallocated GPU instances',()=>{
  for(const rows of sites){
    const limit=capacity(rows,2200)
    assert(limit<rows.length/SITE)
    const stop=lowerSite(rows,LENGTH+1)
    assert.equal(stop,rows.length)
    assert.equal(lowerSite(rows,-Infinity),0)
    for(let i=0;i<rows.length;i+=SITE){
      const d=rows[i+17]
      const a=lowerSite(rows,d)
      assert(a<=i&&rows[a+17]===d&&(a===0||rows[a-SITE+17]<d))
      const b=lowerSite(rows,d+2200)
      assert((b-a)/SITE<=limit)
      assert(rows[b-SITE+17]<d+2200&&(b===stop||rows[b+17]>=d+2200))
    }
    for(const q of profiles){
      for(let d=0;d<=LENGTH;d+=23.71){
        const lo=d-q.back+7,hi=d+q.ahead-12
        const first=lowerSite(rows,lo),last=lowerSite(rows,hi+.001)
        assert(first%SITE===0&&last%SITE===0&&(last-first)/SITE<=limit)
        assert(first===0||rows[first-SITE+17]<lo)
        assert(last===stop||rows[last+17]>hi)
      }
    }
  }
})
