import test from 'node:test'
import assert from 'node:assert/strict'
import {
  setRouteMode,sections,heading,altitude,roadPoint,coastBlend,
  terrainHeight,isSkyismsRoad,beachBlend,cherryBlend,coastPuddle
} from '../src/route.js'
import {climate} from '../src/climate.js'
import {scatter,STRIDE} from '../src/scatter.js'
import {Scene} from 'three'
import {ContactTrails} from '../src/contact-trails.js'

test('SKYISMS switches to its own six-section mountain and coastal route',()=>{
  try{
    const originalHeading=heading(9000)
    setRouteMode('skyisms')
    assert.equal(isSkyismsRoad(),true)
    assert.deepEqual(sections.map(({name})=>name),[
      'Aerie Crown','Thunderwood','Glasswater Coast','Sunfall Keys','Novacrest','Skybreak Ridge'
    ])
    assert.ok(altitude(3500)>900)
    assert.notEqual(heading(9000),originalHeading)
    assert.equal(coastBlend(12000),1)
    assert.ok(beachBlend(13000)>0)
    assert.ok(cherryBlend(0)>.5)
    assert.equal(cherryBlend(13000),0)
    assert.ok(coastPuddle(13000,.5)>.7)
    assert.equal(terrainHeight(12000,-166),-7)
    assert.ok(roadPoint(0).y>200)
    const grove=scatter(0)
    let blossomTrees=0
    for(let i=19;i<grove.length;i+=STRIDE)if(grove[i]===34)blossomTrees++
    assert.ok(blossomTrees>0)
  }finally{
    setRouteMode('passo')
  }
})

test('SKYISMS storm forest forces heavy rain while the original route remains unchanged',()=>{
  try{
    const original=altitude(0)
    setRouteMode('skyisms')
    const storm={}
    climate(storm,3,6000)
    assert.equal(storm.rain,1)
    assert.equal(storm.wetness,1)
    const clear={}
    climate(clear,3,9000)
    assert.equal(clear.rain,0)
    assert.ok(clear.wetness>.4)
    const changing={}
    climate(changing,0,9000)
    assert.equal(changing.rain,0)
    assert.ok(changing.wetness>.4)
    const beach={}
    climate(beach,3,13000)
    assert.ok(beach.wetness>.9)
    setRouteMode('passo')
    assert.equal(altitude(0),original)
    assert.equal(isSkyismsRoad(),false)
  }finally{
    setRouteMode('passo')
  }
})

test('Wet SKYISMS beach puddles generate tyre spray while the car drives through them',()=>{
  try{
    setRouteMode('skyisms')
    const trails=new ContactTrails(new Scene(),{damp:{value:1},rain:{value:0}})
    trails.sample=coastPuddle
    const state={
      time:0,d:13000,l:.5,yaw:0,vel:35,sideVel:0,wetness:1,rain:0,
      lamps:0,wrecked:false,carId:0,hand:0,frontSlip:0,rearSlip:0,
      scrape:0,steer:0
    }
    const car={data:{offset:.8,rear:-1.2,front:1.1}}
    trails.update(state,car,new Map())
    state.time=1/60
    state.d+=.58
    trails.update(state,car,new Map())
    assert.ok(trails.spray.g.instanceCount>0)
  }finally{
    setRouteMode('passo')
  }
})
