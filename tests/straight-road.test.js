import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {
  setStraightRoad,heading,grade,curve,bank,altitude,
  roadPoint,direction,terrainHeight
} from '../src/route.js'
import {resetTraffic,updateTraffic} from '../src/traffic.js'
import {roadData} from '../src/road.js'
import {scatter,STRIDE} from '../src/scatter.js'

test('Straight test road has no curvature, gradient or traffic',()=>{
  setStraightRoad(true)
  try{
    for(let d=-100;d<=24000;d+=137){
      assert.equal(heading(d),0)
      assert.equal(grade(d),0)
      assert.equal(curve(d),0)
      assert.equal(bank(d),0)
      assert.equal(altitude(d),62)
      assert.equal(terrainHeight(d,-20),62)
      assert.equal(terrainHeight(d,20),62)
      const point=roadPoint(d,3.5,.009,new Vector3())
      assert.deepEqual([point.x,point.y,point.z],[3.5,62.009,-d])
      const dir=direction(d,new Vector3())
      assert.deepEqual([dir.x,dir.y,dir.z],[0,0,-1])
    }
    const state={straight:true,traffic:[{active:true}],nearby:[],passing:null,streaming:true,competing:false,pair:null}
    resetTraffic(state,0)
    assert.deepEqual(state.traffic,[])
    updateTraffic(state,1/120)
    assert.deepEqual(state.traffic,[])
    const packets=roadData(0)
    const asphalt=packets.find(({name})=>name==='road')?.packet.position
    assert.ok(asphalt?.length>0)
    for(let i=0;i<asphalt.length;i+=3){
      assert.ok(Math.abs(asphalt[i])<=4.586)
      assert.ok(asphalt[i+1]>=61.97&&asphalt[i+1]<=62)
      assert.ok(asphalt[i+2]<=0&&asphalt[i+2]>=-80)
    }
    assert.ok(!packets.some(({name})=>name==='stream'||name==='hard'||name==='sign'))
  }finally{
    setStraightRoad(false)
  }
})

test('Straight test road uses the existing native vegetation and ground assets',()=>{
  setStraightRoad(true)
  try{
    const records=scatter(4)
    const kinds=new Set()
    assert.ok(records.length>0)
    for(let i=0;i<records.length;i+=STRIDE){
      kinds.add(records[i+19])
      assert.ok(Math.abs(records[i+12])<150)
      assert.ok(records[i+14]<=-319&&records[i+14]>=-401)
    }
    assert.ok(kinds.has(17))
    assert.ok(kinds.has(23))
  }finally{
    setStraightRoad(false)
  }
})
