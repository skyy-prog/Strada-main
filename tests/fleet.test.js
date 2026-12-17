import {test} from 'node:test'
import assert from 'node:assert/strict'
import {localTint,variantAt,fetchFleet,fleetKey} from '../src/fleet.js'
import {resetTraffic} from '../src/traffic.js'

test('Touring cars, crossovers and light vans keep the collision footprint and appear in both streams',()=>{
  const count=[0,0,0,0,0,0]
  for(let d=0;d<23100;d+=43){
    const a={},b={}
    resetTraffic(a,d);resetTraffic(b,d)
    assert.deepEqual(a.traffic,b.traffic)
    for(const t of a.traffic){
      assert.equal(t.variant%3,t.id)
      assert.equal(fleetKey(t),variantAt(t.id,t.d,t.sign))
      assert(t.tint>=0&&t.tint<=7)
      count[t.variant]++
    }
  }
  assert(count.every(n=>n>90),count.join(' '))
  for(let i=0;i<3;i++){
    const ratio=count[i+3]/(count[i]+count[i+3])
    assert(ratio>.61&&ratio<.79)
    assert.equal(fleetKey({id:i}),i)
    for(let n=0;n<8;n++)assert.equal(localTint(i,i,n),n)
  }
})
test('Traffic caching is indexed by the body shell and independent of the physics class',async()=>{
  const models=await fetchFleet((id,lite)=>({id,lite}))
  assert.equal(models.length,6)
  assert(models.every((v,i)=>v.id===i&&v.lite))
  const a={id:0,variant:3},b={id:0,variant:0}
  assert.notEqual(models[fleetKey(a)],models[fleetKey(b)])
})
