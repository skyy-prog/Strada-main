import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {LightRig} from '../src/light.js'
import {Crinale,total,pitch,offsets,hi,lo} from '../src/crinale.js'
import {LENGTH,terrainHeight} from '../src/route.js'
import {profiles} from '../src/fidelity.js'

const raw=readFileSync(new URL('../public/models/crinale.bin',import.meta.url))
const survey=new Int16Array(raw.buffer,raw.byteOffset,raw.length/2)
const u=new LightRig({}).u
const mountain=new Crinale(u,survey)
const g=mountain.geometry
test('The mountain relief keeps the detailed survey heights within 16 mm',()=>{
  assert.equal(survey.length,total)
  assert.equal(g.attributes.position.count,total)
  assert(total<65536&&hi>LENGTH+1500&&lo< -1500)
  assert(g.index.array instanceof Uint16Array)
  for(const i of g.index.array)assert(i<total)
  for(let i=0;i<total;i+=17){
    assert(Math.abs(g.attributes.position.getY(i)-terrainHeight(g.attributes.survey.getX(i),offsets[i%offsets.length]))<.016)
    assert(Number.isFinite(g.attributes.normal.getY(i)))
  }
})
test('Approaching and receding terrain stretch past the full dissolve at every setting',()=>{
  for(const view of profiles)for(let d=0;d<=LENGTH;d+=50){
    for(const surround of [false,true]){
      mountain.update(d,view,surround)
      const {start,count}=g.drawRange,sd=g.attributes.survey
      assert(view.ahead===u.terrainReach.value.x&&view.back===u.terrainReach.value.y)
      assert(start>=0&&count>0&&count%6===0&&count+start<=g.index.count)
      const from=sd.getX(g.index.getX(start)),to=sd.getX(g.index.getX(start+count-2))
      assert(from<d+view.ahead*.683)
      assert(to>=Math.min(d+3700,hi)-pitch)
      if(surround)assert(from<=Math.max(lo,d-3700)+pitch)
      if(!surround)assert(count<16000*3)
    }
  }
})
