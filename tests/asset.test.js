import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gzipSync} from 'node:zlib'
import {packedModels} from '../src/asset.js'

const index={files:{'models/a.bin':[0,0,3],'models/b.bin':[0,3,7]},groups:[['./models/set-sample.bin',10,2]]}
test('parallel requests share a load, then release the inflated model package',async()=>{
  let reads=0
  const get=packedModels(index,async name=>{
    assert.equal(name,index.groups[0][0])
    reads++
    return new Response(gzipSync('ABCDEFGHIJ'))
  })
  const inputs=['./models/b.bin','models/b.bin','./models/a.bin']
  const result=await Promise.all(inputs.map(n=>get(n).then(r=>r.text())))
  assert.deepEqual(result,['DEFGHIJ','DEFGHIJ','ABC'])
  assert.equal(reads,1)
  assert.equal(await (await get(inputs[0])).text(),'DEFGHIJ')
  assert.equal(reads,2)
})
test('failures are not cached, corrupt lengths are rejected, raw data passes through',async()=>{
  let n=0
  const get=packedModels(index,async name=>{
    if(name.includes('other'))return new Response('normal')
    n++
    if(n===1)return new Response('gone',{status:404})
    return new Response(gzipSync(n===2?'tiny':'0123456789'))
  })
  await assert.rejects(get('models/a.bin'),/404/)
  await assert.rejects(get('models/a.bin'),/Incomplete/)
  assert.equal(await (await get('models/a.bin')).text(),'012')
  assert.equal(await (await get('./models/other.bin')).text(),'normal')
  assert.equal(n,3)
})
