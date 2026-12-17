// Count every visible pool across the route, including the worst case
// rear-view lens at the largest preset. No graphics context required.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PerspectiveCamera,Vector3} from 'three'
import {profiles} from '../src/fidelity.js'
import {Riva} from '../src/riva.js'
import {readRiva} from '../src/riva-records.js'
import {Landscape} from '../src/landscape.js'
import {Nature,habitatData} from '../src/nature.js'
import {falesiaData} from '../src/falesia.js'
import {pietraData} from '../src/pietra.js'
import {argineData} from '../src/argine.js'
import {roadPoint,CHUNK,heading,grade,LENGTH} from '../src/route.js'
const online=globalThis.fetch
const cached=new Map()
globalThis.fetch=async asset=>{
  assert(asset.startsWith('./models/'))
  if(!cached.has(asset))cached.set(asset,await readFile(new URL('../public/'+asset.slice(2),import.meta.url)))
  return new Response(cached.get(asset))
}
const u={playerPos:{value:new Vector3()}},land=new Landscape()
const palette=await habitatData()
const grove=new Nature(palette,u,land,await falesiaData(),await pietraData(),await argineData())
const riva=new Riva(palette,u,await readRiva())
globalThis.fetch=online
const camera=new PerspectiveCamera(50,1.77,.222,6600)
const peaks=new Map(),moving=new Map(),means=new Float64Array(6),samples=new Uint16Array(6)
const pp=u.playerPos.value
const stats=Object.create(null)
const step=process.argv.includes('long')?11:53
let t=0,rear=0
for(let d=0;d<=LENGTH;d+=step){
  roadPoint(d,1.72,.01,pp)
  roadPoint(d-8,1.72,3.54,camera.position)
  camera.rotation.set(Math.atan(grade(d))-.147,-heading(d+5),0,'YXZ')
  camera.updateMatrixWorld()
  const views=step===11?[profiles[5]]:[profiles[5],profiles[3],profiles[0]]
  for(const view of views){
    grove.view=view
    grove.density=view.density
    const index=profiles.indexOf(view)
    // Keep the disk-backed set large enough to avoid redoing the survey.
    land.configure(profiles[5])
    for(const all of view===profiles[5]?[true,false]:[false]){
      grove.populate(d,true,all,false,camera)
      grove.selectPass(0)
      let total=0
      const peak=all?peaks:moving
      riva.update(grove,all,true,camera)
      for(const root of [grove.root,riva.root])root.traverse(m=>{
        if(!m.isInstancedMesh||!m.visible)return
        const n=m.count,budget=m.instanceMatrix.count
        assert(n<=budget)
        const key=m.name
        const stat=peak.get(key)
        if(!stat||stat.count<n)peak.set(key,{count:n,budget,d})
        const tris=n*m.geometry.index.count/3
        total+=tris
        if(!all&&index===0)stats[key]=(stats[key]||0)+tris
      })
      if(all)rear++
      else{means[index]+=total;samples[index]++}
      t++
    }
  }
}
for(const [id,p] of profiles.entries())if(samples[id])console.log(p.label,'mean submitted triangles',Math.round(means[id]/samples[id]))
console.log('Slots',Array.from(peaks.entries()).map(([k,v])=>[k,v.count,v.budget,v.d,moving.get(k)?.count]))
console.log('Auto cost',Object.entries(stats).map(([k,t])=>[k,Math.round(t/(samples[0]||1))]).sort((a,b)=>b[1]-a[1]))
console.log('Views',t,'rear',rear,'chunk size',CHUNK,'saturated species',grove.overflow)
assert.equal(grove.overflow,undefined)
for(const set of [peaks,moving])for(const [name,{count,budget,d}] of set){
  assert(count<budget,name+' pool exhausted at '+d+' m ('+count+'/'+budget+')')
}
