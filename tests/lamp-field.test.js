import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector4} from 'three'
import {LightRig} from '../src/light.js'
import {collectLamps,lampField} from '../src/lamp-field.js'

test('Headlamp, tail and puddle brightness follow a change of pooled vehicle ownership',()=>{
  const rig=new LightRig({})
  const out=rig.u.lampOutput.value
  const p={lampHealth:new Vector4(.7,.82,.26,0)},a={lampHealth:new Vector4(.55,0,.4,.7)},b={}
  const reflected=new Vector4(),mirror={params:{mirrorLamps:{value:reflected}}}
  assert.equal(out.length,rig.u.cars.value.length+1)
  collectLamps(out,p,[a,b],mirror)
  assert.deepEqual(out[0].toArray(),[.7,.82,.26,0])
  assert.deepEqual(out[1].toArray(),[.55,0,.4,.7])
  assert.deepEqual(out[2].toArray(),[1,1,1,1])
  assert(reflected.equals(p.lampHealth))
  p.lampHealth.set(1,1,1,1)
  assert(!reflected.equals(p.lampHealth))
  collectLamps(out,p,[b,a],mirror)
  assert(out[2].equals(a.lampHealth))
  assert(out[0].equals(reflected)&&out[1].equals(reflected))
  collectLamps(out,p,[],mirror)
  assert.deepEqual(out,lampField())
})
