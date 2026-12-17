import {writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {pitch,offsets,hi,lo,total} from '../src/crinale.js'
import {terrainHeight} from '../src/route.js'
const file=new URL('../public/models/crinale.bin',import.meta.url)
const data=new Int16Array(total)
let k=0
for(let d=lo;d<=hi;d+=pitch){
  for(const x of offsets){
    const y=terrainHeight(d,x)
    assert(Number.isFinite(y)&&Math.abs(y)<1000)
    data[k++]=Math.round(32*y)
  }
}
assert.equal(k,total)
if(process.argv.includes('--check'))assert.deepEqual(new Int16Array((await readFile(file)).buffer),data)
else await writeFile(file,data)
console.log('Surveyed',total,'points on',1+(hi-lo)/pitch,'cross sections')
