import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Triangle,Vector3} from 'three'
import {ranges,tunnels,towns,bridges,roadPoint,setRouteMode} from '../src/route.js'
import {roadData} from '../src/road.js'
import {drainAt,studAt} from '../src/road-detail.js'
import {Leaves} from '../src/leaves.js'
import {LeafStream,fillLitter,litterPool} from '../src/leaf-drift.js'

const scene=new Scene(),leaves=new Leaves(scene,{})
const mesh=leaves.mesh,pigment=mesh.geometry.attributes.pigment,cam=new Vector3()
function view(s){
  leaves.update(s,roadPoint(s.d-7.8,s.l,3.34,cam))
}
function snapshot(){
  return {
    pose:mesh.instanceMatrix.array.slice(0,mesh.count*16),
    pigment:pigment.array.slice(0,mesh.count*4)
  }
}
function drive(hz,wetness,rain,wrecked=false){
  leaves.reset()
  const s={time:11,d:5200,l:1.38,vel:32,wetness,rain,wrecked}
  for(let n=0;n<=hz;n++){
    s.time=11+n/hz
    s.d=5200+n*32/hz
    view(s)
  }
  let moved=0,inFlight=0
  for(const list of leaves.litter)for(let i=0;i<list.count;i++){
    const q=list.items[i]
    if(q.start===Infinity)continue
    moved++
    if(s.time-q.start<q.duration)inFlight++
    assert(q.d>q.d0&&q.d-q.d0<2.35)
    assert(Math.abs(q.l-q.l0)<.83)
  }
  return {moved,inFlight,snapshot:snapshot(),s}
}

test('Four original blade masks retain distinct profiles, veins and wax pores',()=>{
  const {image}=mesh.material.uniforms.cuticle.value
  assert.deepEqual([image.width,image.height],[256,256])
  const profiles=new Set()
  for(let kind=0;kind<4;kind++){
    const offset=(kind&1)*512+(kind>>1)*131072
    let fill=0,ribs=0,beads=0
    const width=new Uint8Array(128)
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
      const i=offset+(x+y*256)*4
      if(!image.data[i+3])continue
      assert(x>0&&x<127&&y>0&&y<127)
      width[y]++
      fill++
      if(image.data[i+1]>78)ribs++
      if(image.data[i+2]>128)beads++
    }
    assert(fill>4800&&fill<9200)
    assert(ribs>fill*.07&&ribs<fill*.25)
    assert(beads>30&&beads<fill*.08)
    assert(width[8]<9&&width[8]>0&&width[64]>38)
    profiles.add(width.toString())
  }
  assert.equal(profiles.size,4)
  assert.equal(scene.children.length,1)
  assert.equal(mesh.layers.mask,1<<7)
  assert.equal(mesh.geometry.index.count/3,20)
})

test('Settled blades follow the indexed road triangles within millimetres on both sides',()=>{
  const {position,index}=roadData(5200).find(item=>item.name==='road').packet
  const p=new Vector3(),nearest=new Vector3(),normal=new Vector3(),tri=new Triangle()
  const cell=litterPool(),rng=new LeafStream()
  let right=0,left=0
  for(let b=649;b<=660;b++){
    fillLitter(cell,b,rng)
    for(let i=0;i<cell.count;i++){
      const q=cell.items[i]
      if(q.d<5200||q.d>=5280)continue
      const start=Math.floor((q.d-5200)/2)*36
      p.setFromMatrixPosition(q.matrix)
      normal.setFromMatrixColumn(q.matrix,1).normalize()
      let gap=Infinity
      for(let j=start;j<start+36;j+=3){
        tri.a.fromArray(position,3*index[j])
        tri.b.fromArray(position,3*index[j+1])
        tri.c.fromArray(position,3*index[j+2])
        tri.closestPointToPoint(p,nearest)
        gap=Math.min(gap,p.distanceTo(nearest))
      }
      assert(gap>.00155&&gap<.00324,'gap '+gap+' at '+q.d)
      assert(normal.y>.989)
      if(q.l>0)right++
      else left++
    }
  }
  assert(right>80&&left>80)
})

test('Drifts reach into lanes and avoid edge paint, timing lines, buildings, decks, snow and portals',()=>{
  const rng=new LeafStream(),list=litterPool()
  let lane=0,total=0
  for(let i=-1;i<3000;i++){
    fillLitter(list,i,rng)
    for(let j=0;j<list.count;j++){
      const {d,l,size}=list.items[j],a=Math.abs(l)
      assert(!ranges(d,tunnels,16)&&!ranges(d,towns,6)&&!ranges(d,bridges,24))
      assert(d<=15900||d>=18600)
      assert(a>.255&&a<4.42&&Math.abs(a-3.937)>.16)
      assert(Math.abs(d-Math.round(d/4000)*4000)>.68)
      const mark=Math.round(d),gap=Math.abs(mark-d)
      if(l>4&&drainAt(mark))assert(gap>=.432)
      if(a>4&&a<4.248&&studAt(mark))assert(gap>=.193)
      assert(size>.06&&size<.19)
      if(a<2.86)lane++
      total++
    }
  }
  assert(total>12000)
  assert(lane>total*.08&&lane<total*.32)
})

test('Cherry blossom zones stop airborne petals but keep roadside litter and ordinary falling leaves',()=>{
  const seasonal=new Leaves(new Scene(),{})
  const fall=seasonal.fall
  let airborne=0
  seasonal.fall=()=>airborne++
  try{
    setRouteMode('skyisms')
    const state={time:1,d:0,l:0,vel:0,wetness:0,rain:0,wrecked:false}
    seasonal.update(state,roadPoint(-7.8,0,3.34,new Vector3()))
    assert.equal(airborne,0)
    assert.ok(seasonal.mesh.count>0)

    setRouteMode('passo')
    seasonal.reset()
    airborne=0
    state.d=5200
    seasonal.update(state,roadPoint(state.d-7.8,state.l,3.34,new Vector3()))
    assert.ok(airborne>0)
  }finally{
    setRouteMode('passo')
    seasonal.fall=fall
    seasonal.mesh.geometry.dispose()
    seasonal.mesh.material.dispose()
  }
})

test('Passage lifts the same blades at 30 and 120 Hz, with no second launch during exposure samples',()=>{
  const a=drive(30,0,0),b=drive(120,0,0)
  assert(a.inFlight>0&&a.moved>a.inFlight)
  assert.equal(a.moved,b.moved)
  assert.equal(a.inFlight,b.inFlight)
  assert.deepEqual(a.snapshot.pigment,b.snapshot.pigment)
  assert.equal(a.snapshot.pose.length,b.snapshot.pose.length)
  for(let i=0;i<a.snapshot.pose.length;i++)assert(Math.abs(a.snapshot.pose[i]-b.snapshot.pose[i])<1e-5)
  for(let sample=0;sample<8;sample++)view(b.s)
  assert.deepEqual(snapshot(),b.snapshot)
  assert(pigment.updateRanges.length===1&&mesh.instanceMatrix.updateRanges.length===1)
  assert.equal(pigment.updateRanges[0].count,mesh.count*4)
  assert.equal(mesh.instanceMatrix.updateRanges[0].count,mesh.count*16)
  const wet=drive(60,1,0),rain=drive(60,1,1)
  assert(wet.moved>0&&wet.moved<a.moved)
  assert.equal(rain.moved,0)
  assert(rain.snapshot.pose.length>0&&rain.snapshot.pose.length<a.snapshot.pose.length)
  assert.equal(drive(60,0,0,true).moved,0)
})

test('Restart and a route cut restore authored litter in the same fixed instance buffers',()=>{
  const s={d:5230,l:1.38,time:0,vel:0,wetness:1,rain:0}
  const matrix=mesh.instanceMatrix.array,color=pigment.array
  leaves.reset()
  view(s)
  const first=snapshot()
  drive(60,0,0)
  view(s)
  assert.deepEqual(snapshot(),first)
  for(const d of [5390,8160,9810,16673,18037]){
    view({...s,d})
    assert.equal(mesh.visible,false)
    assert.equal(mesh.count,0)
  }
  view(s)
  assert.deepEqual(snapshot(),first)
  assert.equal(mesh.instanceMatrix.array,matrix)
  assert.equal(pigment.array,color)
})


test('The stationary creek camera keeps its foreground litter across a 90 m car pass',()=>{
  const eye=roadPoint(4095,-3.98,.824)
  const s={time:101,d:4055,l:1.28,vel:36,rain:1,wetness:1}
  leaves.reset()
  leaves.update(s,eye)
  const start=snapshot()
  assert(mesh.count>125)
  for(let n=1;n<=12;n++){
    s.d=4055+n*7.5
    s.time=101+n*7.5/s.vel
    leaves.update(s,eye)
    assert.deepEqual(snapshot(),start)
  }
})

