// Check streaming edges on straight roads, tight bends and reverse views.
// A roadside tree can be hundreds of metres nearer in Euclidean distance
// than in station space. Include movement in between two packets.
import assert from 'node:assert/strict'
import {scatter,STRIDE} from '../src/scatter.js'
import {roadPoint,CHUNK,LENGTH} from '../src/route.js'
import {profiles} from '../src/fidelity.js'
const clamp=x=>Math.min(1,Math.max(0,x))
function cover(start,reach,x){
  const u=clamp((reach-x)/((1-start)*reach))
  return u*u*(3-2*u)
}
const stats=profiles.map(({label})=>({label,checks:0,radiusOnly:0,newPops:0,brightest:0,minFade:Infinity}))
let n=0
for(let k=0;k*CHUNK<LENGTH;k++){
  const rows=scatter(k)
  const trees=[]
  for(let i=0;i<rows.length;i+=STRIDE)if(rows[i+19]===17){
    assert(rows[i]>0&&rows[i+5]>0&&Number.isFinite(rows[i+15]))
    trees.push(i)
  }
  n+=trees.length
  for(const [which,view] of profiles.entries()){
    const s=stats[which]
    const entry=(k-Math.ceil((view.forest+14)/CHUNK))*CHUNK+6.7
    const leave=(k+1+view.rear)*CHUNK-6.7
    for(const d of [entry,leave]){
      if(d<0||d>LENGTH)continue
      const eye=roadPoint(d,1.71)
      for(const i of trees){
        const ahead=rows[i+15]-d,extent=ahead<0?view.back-10:view.forest
        const range=Math.hypot(rows[i+12]-eye.x,rows[i+14]-eye.z)
        const radial=cover(.824,view.forest,range)
        const boundary=cover(.866,extent,Math.abs(ahead))
        const visible=Math.min(radial,boundary)
        s.checks++
        if(radial>.005)s.radiusOnly++
        if(visible>.00001)s.newPops++
        s.brightest=Math.max(s.brightest,visible)
        s.minFade=Math.min(s.minFade,Math.abs(ahead)-extent)
      }
    }
  }
}
console.table(stats)
console.log(n,'tree sites across',LENGTH/CHUNK,'sectors')
for(const s of stats){
  assert(s.checks>=n,'Sparse coverage for '+s.label)
  assert.equal(s.newPops,0,s.label+' visible crowns at packet boundary')
}
