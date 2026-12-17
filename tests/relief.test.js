import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {Vector3,Triangle} from 'three'
import {parseFalesia} from '../src/falesia.js'
import {Nature,habitatData} from '../src/nature.js'
import {Landscape} from '../src/landscape.js'
import {SOIL_SIZE,SOIL_RES} from '../src/soil.js'
import {SoilView} from '../src/soil-view.js'
import {CHUNK,roadPoint} from '../src/route.js'

const relief=parseFalesia((await readFile(new URL('../public/models/falesia.bin',import.meta.url))).buffer)
const vector=(g,key,i)=>new Vector3().fromBufferAttribute(g.attributes[key],i)

test('Relief beds are closed and their two endpoints have matching orientation',()=>{
  assert.equal(relief.length,6)
  let changed=0,triangles=0
  for(const g of relief){
    const edges=new Map()
    const old=[],now=[]
    for(let i=0;i<g.attributes.position.count;i++){
      const p=vector(g,'position',i),q=vector(g,'erosion',i).add(p)
      if(p.distanceTo(q)>.003)changed++
      old.push(p)
      now.push(q)
      assert(q.toArray().every(c=>Math.abs(c)<1.00001))
    }
    const aa=new Triangle(),bb=new Triangle(),a=new Vector3(),b=new Vector3()
    for(let i=0;i<g.index.count;i+=3){
      const ids=g.index.array.slice(i,i+3)
      for(let j=0;j<3;j++){
        const p=ids[j],q=ids[(j+1)%3]
        const key=Math.min(p,q)*65536+Math.max(p,q)
        edges.set(key,(edges.get(key)??0)+(p<q?1:-1))
      }
      aa.set(old[ids[0]],old[ids[1]],old[ids[2]])
      bb.set(now[ids[0]],now[ids[1]],now[ids[2]])
      aa.getNormal(a)
      bb.getNormal(b)
      assert(a.dot(b)>0)
      triangles++
    }
    assert.equal([...edges.values()].filter(v=>v!==0).length,0)
  }
  assert(changed>2310&&triangles>7900&&triangles<12000)
})
test('Erosion never separates an ivy root from its original guide',async()=>{
  let src=await readFile(new URL('../public/models/ivy.bin',import.meta.url))
  if(src[0]===31)src=gunzipSync(src)
  const size=src.readUInt32LE(4),meta=JSON.parse(src.subarray(8,size+8))
  const triangle=new Triangle(),feet=new Vector3(),probe=new Vector3()
  let roots=0
  for(const host of meta.hosts){
    const g=relief[host.id-5]
    const fixed=[],rest=[]
    for(let i=0;i<g.index.count;i+=3){
      const ids=g.index.array.slice(i,i+3)
      rest.push(Array.from(ids,k=>vector(g,'position',k)))
      if(ids.every(k=>vector(g,'erosion',k).length()<1e-6)){
        fixed.push(Array.from(ids,k=>vector(g,'position',k)))
      }
    }
    const unique=new Set()
    for(let j=0;j<host.count;j++){
      const pos=8+size+6*(j+host.first)
      const key=src.readUIntLE(pos,6)
      if(unique.has(key))continue
      unique.add(key)
      feet.set(src.readInt16LE(pos),src.readInt16LE(pos+2),src.readInt16LE(pos+4)).divideScalar(meta.anchor)
      let error=Infinity
      for(const row of fixed){
        triangle.set(...row).closestPointToPoint(feet,probe)
        error=Math.min(error,probe.distanceTo(feet))
        if(error<1e-7)break
      }
      // A shoot is intentionally buried by up to .0048 in art/ivy.py.
      // Compare the distance to the frozen faces with the exact nearest
      // point on the unmodified bed, including all unfrozen triangles.
      let original=Infinity
      for(const row of rest){
        triangle.set(...row).closestPointToPoint(feet,probe)
        original=Math.min(original,probe.distanceTo(feet))
      }
      assert(original<.0061&&Math.abs(original-error)<1e-6,'attachment drift '+Math.abs(error-original))
      roots++
    }
  }
  assert(roots>=600)
})
test('A replacement uses its exact original matrix and is absent from secondary passes',async()=>{
  const current=globalThis.fetch
  let base
  try{
    globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
    base=await habitatData()
  }finally{globalThis.fetch=current}
  const nature=new Nature(base,{},new Landscape(),relief)
  for(const d of [0,391,900,4090,5230,5238,5240,17119,21088]){
    nature.populate(d,true,false,false,{aspect:16/9,fov:56})
    for(const [id,m] of nature.falesia.layers.entries()){
      const host=nature.sets[id+5],src=host.instanceMatrix.array
      let k=0
      for(let j=0;j<host.total;j++){
        if(src[j*16+7]<1)continue
        for(let l=0;l<16;l++)if(l!==7)assert.equal(m.instanceMatrix.array[k*16+l],src[j*16+l])
        k++
      }
      assert.equal(k,m.count)
    }
    for(const pass of [0,1,2,3,0]){
      nature.selectPass(pass)
      assert.equal(nature.falesia.root.visible,pass===0)
    }
  }
})
test('The soil field is continuous across chunk seams and streamed with a bounded lifetime',()=>{
  const soil=new SoilView({}),world=new Landscape()
  for(const k of [1,6,47,51,65,66,182,214,287]){
    world.warm(k)
    const a=world.get('soil',k-1),b=world.get('soil',k)
    const expected=SOIL_SIZE**2*4
    assert(a.pixels.length===expected&&b.pixels.length===expected)
    const p0=roadPoint(k*CHUNK)
    let nonzero=0
    for(let i=-54;i<=54;i++)for(let j=-54;j<=54;j++){
      const x=Math.round(p0.x*SOIL_RES)+i,z=Math.round(p0.z*SOIL_RES)+j
      const old=4*((z-a.z)*SOIL_SIZE+x-a.x),now=4*((z-b.z)*SOIL_SIZE+x-b.x)
      if(a.pixels[old]||a.pixels[old+1])nonzero++
      for(let t=0;t<4;t++)assert.equal(a.pixels[old+t],b.pixels[now+t],'seam '+k+'/'+t)
    }
    assert(nonzero>7000)
    soil.update(world,k*CHUNK)
    const frame=soil.texture.version
    soil.update(world,k*CHUNK+.5)
    assert.equal(soil.texture.version,frame)
    assert.equal(soil.texture.image.data,b.pixels)
    assert(world.soil.size<=3)
  }
})
