import test from 'node:test'
import assert from 'node:assert/strict'
import {profiles,qualityNames,pixelBudget,screenScale} from '../src/fidelity.js'
import {Landscape} from '../src/landscape.js'
import {CHUNK,LENGTH,terrainHeight} from '../src/route.js'
import {cuts} from '../src/verge-ground.js'
import {SunCache} from '../src/sun-cache.js'

test('Manual quality advances optical and geometric distance independently of the automatic pixel budget',()=>{
  assert.deepEqual(qualityNames,['Auto','Low','Medium','High','X-High','Ultra'])
  for(const key of ['ahead','limbs','crown','forest','stone','verge','density','probe','mirror','air','pixels','shadow','scale']){
    for(let i=2;i<profiles.length;i++)assert.ok(profiles[i][key]>profiles[i-1][key],key)
  }
  const high=pixelBudget(3,.74,false)
  assert(high.scale>=1&&high.view.pixels>=4020000&&high.view.density>=1&&high.mirrorScale>=.634)
  const dynamic=pixelBudget(0,.575,false),still=pixelBudget(0,1,true)
  assert(still.scale>dynamic.scale&&still.mirrorScale>dynamic.mirrorScale)
  assert.equal(still.view,dynamic.view)
  for(const q of profiles){
    const c=new SunCache()
    c.resolution=q.shadow
    const plan=c.begin(0,0,q.scale||1,0,true,true)
    assert.equal(plan.target.width,q.shadow||2048)
    assert.equal(plan.target.height%2,0)
    assert(q.forest+14<q.ahead&&q.stone+28<q.forest)
    assert(q.limbs+2<q.crown*.59-3.7)
    for(const t of c.maps)t.dispose()
  }
})
test('Adaptive resolution remains responsive on a pixel-capped Retina display',()=>{
  const area=1920*1200
  let last=0
  for(const s of [.56,.74,.91,1]){
    const factor=screenScale(1920,1200,2,s,profiles[0].pixels)
    assert(factor>last)
    assert(Math.abs(factor*factor*area/(s*s)-profiles[0].pixels)<1)
    last=factor
  }
  assert.equal(screenScale(1920,1080,1,1.17,profiles[5].pixels),1.17)
  assert.equal(screenScale(1280,720,1,.74,profiles[1].pixels),.74)
})
test('Worker retains the visible corridor plus at least one full chunk in both directions',()=>{
  const stream=new Landscape()
  for(const i of [0,5,1,2,4,0,3])for(const index of [0,77,136,300]){
    const q=profiles[i]
    stream.configure(q)
    stream.warm(index)
    const keys=new Set(stream.next.map(r=>r.kind+':'+r.index))
    const limits={road:q.road,grove:Math.ceil((q.forest+14)/CHUNK)}
    for(const kind of ['road','grove']){
      for(let j=-q.rear-1;j<=limits[kind]+1;j++){
        assert.ok(stream.contains(kind,index+j))
        assert.ok(keys.has(kind+':'+(index+j)),q.label+' '+kind+' '+j)
      }
    }
    assert.ok(stream.next.length<68)
    assert.ok((stream.ahead+1)*CHUNK<=1600)
  }
})
test('The outer bank reaches the water before the last survey edge, including forest and tunnel approaches',()=>{
  assert.equal(cuts[13],32)
  assert(cuts.length<64)
  for(let d=-320;d<LENGTH+1408;d+=8){
    const inland=terrainHeight(d,-32),offshore=terrainHeight(d,-32.001)
    if(inland>.3)assert.ok(Math.abs(inland-offshore)<.07,d+' discontinuity')
    assert(terrainHeight(d,-182)<0)
    assert(terrainHeight(d,-167)<3)
    for(let j=14;j<cuts.length;j++)assert(Number.isFinite(terrainHeight(d,-cuts[j])))
  }
})
