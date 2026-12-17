import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {unpackCockpits,cabinDepthGeometry} from '../src/cockpit.js'
import {corridor} from '../src/road.js'
import {RoadBands} from '../src/road-bands.js'
import {CHUNK} from '../src/route.js'

const material=new T.MeshBasicMaterial()
function piece(i){
  const g=corridor(i*CHUNK,{road:material,hill:material,hard:material,sign:material,stream:material})
  const u=g.userData
  if(u.panel)u.panel.setDrawRange(0,u.farCount)
  if(u.works)u.works.setDrawRange(u.contour?u.worksFull:0,u.contour||u.worksCount)
  return g
}
function fullCamera(){
  const camera=new T.OrthographicCamera(-28000,28000,28000,-28000,.01,64000)
  camera.position.z=12000
  camera.updateMatrixWorld(true)
  return camera
}
test('Joined road keeps every vertex, normal, UV, tint and metal attribute in source draw order',()=>{
  let compact=0,signs=0
  for(const i of [0,45,65,115,175,215,295]){
    const stage=new T.Group(),b=new RoadBands(stage),chunks=new Map()
    for(let k=i;k<i+5;k++)chunks.set(k,piece(k))
    b.sync(chunks,i,4)
    assert.equal(b.blocks.size,1)
    b.begin(fullCamera())
    for(const {strip,pieces} of b.blocks.get(i).bands){
      const g=strip.geometry
      assert.equal(strip.visible,true)
      assert.equal(g.drawRange.start,0)
      assert.equal(g.drawRange.count,g.index.count)
      assert(g.boundingSphere.radius>0)
      assert.equal(strip.layers.mask,1<<9)
      if(strip.name==='sign')signs++
      let start=0,raw=0
      for(const src of pieces){
        const h=src.mesh.geometry
        assert.equal(src.mesh.visible,false)
        raw+=h.attributes.position.count
        assert.equal(src.offset,start)
        for(const [name,a] of Object.entries(h.attributes)){
          const joined=g.attributes[name]
          assert.equal(joined.normalized,a.normalized)
          assert.equal(joined.itemSize,a.itemSize)
          for(let j=0;j<src.size;j++){
            const to=g.index.array[start+j]*joined.itemSize
            const from=h.index.array[j+src.start]*a.itemSize
            for(let k=0;k<a.itemSize;k++)if(joined.array[to+k]!==a.array[from+k])assert.fail(strip.name+' changed '+name)
          }
        }
        start+=src.size
      }
      assert.equal(start,g.index.count)
      if(raw>g.attributes.position.count)compact++
    }
    b.end()
    for(const group of chunks.values())assert(group.children.every(m=>m.visible))
    assert(!b.root.visible)
  }
  assert(compact>4&&signs>0)
})
test('Changed rails, near detail and invisible sections keep their original draw ranges',()=>{
  const stage=new T.Group(),b=new RoadBands(stage),chunks=new Map()
  for(let i=0;i<5;i++)chunks.set(i,piece(i))
  b.sync(chunks,0,4)
  const rows=Array.from(chunks.values())
  const dent=rows[1].getObjectByName('hard'),near=rows[0].getObjectByName('hard')
  dent.geometry.attributes.position.needsUpdate=true
  near.geometry.setDrawRange(0,rows[0].userData.worksFull)
  rows[4].visible=false
  const camera=fullCamera()
  b.begin(camera)
  assert(near.visible&&dent.visible)
  assert(!rows[2].getObjectByName('hard').visible&&!rows[3].getObjectByName('hard').visible)
  assert(rows[4].getObjectByName('hard').visible)
  b.end()
  assert.equal(near.geometry.drawRange.count,rows[0].userData.worksFull)
  assert(!rows[4].visible)
  assert.equal(b.hidden.length,0)
  const block=b.blocks.get(0)
  let disposed=0
  for(const {strip} of block.bands)strip.geometry.addEventListener('dispose',()=>disposed++)
  chunks.delete(0)
  b.sync(chunks,1,4)
  assert.equal(disposed,block.bands.length)
  assert.equal(b.root.children.length,0)
})
test('Depth submissions use the actual steering rig and leave transparent legend tiles open',()=>{
  const raw=gunzipSync(readFileSync(new URL('../public/models/cockpit.bin',import.meta.url)))
  const cars=unpackCockpits(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
  for(const car of cars){
    let skipped=0
    for(const part of [car.cabin,car.wheel,car.gloves]){
      const z=cabinDepthGeometry(part)
      for(const [name,attr] of Object.entries(part.attributes))assert.equal(z.attributes[name],attr)
      let n=0
      for(const i of part.index.array){
        const id=part.attributes.finish.getX(i)
        if(id===22||id===53){skipped++;continue}
        if(z.index.array[n++]!==i)assert.fail('Incorrect depth face')
      }
      assert.equal(z.index.count,n)
    }
    assert(skipped>0)
  }
})
