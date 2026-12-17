import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {habitatData,Nature} from '../src/nature.js'
import {loadSprigs} from '../src/sprigs.js'
globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const habitat=await habitatData()
const wood=await loadSprigs({},habitat)
const nature=new Nature(habitat,{})

test('Each shoot is rooted at the midpoint of a Passo branch socket and has a positive local frame',()=>{
  let total=0
  for(const [id,buds] of wood.sockets.entries()){
    const points=habitat[id].attributes.position
    for(const bud of buds){
      const o=new T.Vector3().fromBufferAttribute(points,bud.source)
      const n=new T.Vector3().fromBufferAttribute(points,bud.source+1)
      const start=o.lerp(n,.5)
      assert(start.distanceTo(bud.root)<.00001)
      assert(start.distanceTo(new T.Vector3().applyMatrix4(bud.local))<.00001)
      assert(bud.local.determinant()>.03)
      total++
    }
  }
  assert(total>230)
})
test('Leaf shoots stay within their instance buffers and draw as two batches or fewer',()=>{
  let landed=0
  for(const d of [0,20,121,242,358,812,1211,4109,4232,7980,16798,19443,22340,23998]){
    for(const density of [1,.75]){
      nature.density=density
      nature.populate(d,true,true)
      wood.update(nature,true)
      let count=0
      for(const m of wood.draw){
        assert(m.count<=m.instanceMatrix.count)
        assert(m.layers.mask===128)
        const a=m.instanceMatrix.array
        for(let i=0;i<16*m.count;i++)assert(Number.isFinite(a[i]))
        for(const v of m.geometry.index.array)assert(v<m.geometry.attributes.position.count)
        count+=m.count
      }
      assert(count<=Math.floor(182*density*density))
      landed+=count
    }
  }
  assert(landed>500)
})
