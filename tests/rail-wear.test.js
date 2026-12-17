import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshBasicMaterial,Vector3} from 'three'
import {Drive} from '../src/drive.js'
import {railKind,RailHistory} from '../src/rails.js'
import {BarrierMeshes} from '../src/rail-repair.js'
import {roadData,corridor} from '../src/road.js'
import {barrierContact,roadWidth} from '../src/contact.js'
import {roadPoint,RAIL,CHUNK} from '../src/route.js'
import {paint} from '../src/motor.js'
import {ballistic} from '../src/debris.js'
import {verge} from '../src/crash-road.js'

const material=new MeshBasicMaterial()
const materials=Object.fromEntries(['hill','road','hard','stream','sign'].map(k=>[k,material]))
const p=paint(1).toArray()
const xyz=(arr,j)=>new Vector3().fromArray(arr,j*3)

test('Only real spans take a permanent set and a high speed rub can transfer paint without bending a bay',()=>{
  const r=new RailHistory()
  for(const [d,side,k] of [[1522,-1,0],[2286,-1,0],[24000,-1,0],[740,-1,1],[740,1,1],[140,-1,1],[140,1,0],[4200,1,2]]){
    assert.equal(railKind(d,side),k)
    assert.equal(r.strike(d,side,9,38,false,p),k!==0)
    if(k){
      assert(r.at(d,side).bend>0)
      assert(r.at(d,side).paint===p)
    }
  }
  assert(r.offset(140,-1)>.069)
  assert.equal(r.offset(740,1),0)
  assert.equal(r.offset(740,-1),0)
  assert(r.shift(740,-1)>0&&r.shift(740,1)>0)
  assert(r.strike(200,-1,.219,34,true,p))
  assert.equal(r.shift(200,-1),0)
  assert(r.at(200,-1).coat>.3)
  for(let i=0;i<50;i++)r.strike(140,-1,15,28,false,p)
  assert(r.at(140,-1).bend<=.19801)
})
test('A damaged guardrail joins exactly on both sides of a streaming boundary, leaving cached geometry immutable',()=>{
  const history=new RailHistory(),wear=new BarrierMeshes(),chunks=new Map()
  const records=[]
  for(const start of [0,80]){
    const packets=roadData(start)
    const original=packets.find(v=>v.name==='hard').packet
    const group=corridor(start,materials,packets)
    const {position,normal,enamel}=group.getObjectByName('hard').geometry.attributes
    assert.equal(position.array,original.position)
    const baseline=position.array.slice(),face=normal.array.slice()
    let node
    for(let i=0;i<original.rails.length;i+=4){
      const [d,side,first]=original.rails.subarray(i,i+4)
      if(side===-1&&d===(start?80:78))node=first
    }
    assert(node!=null)
    records.push({position,normal,enamel,node,baseline,face,original})
    chunks.set(start/CHUNK,group)
  }
  wear.apply(history,chunks,0)
  assert.equal(records[0].position.version,0)
  history.strike(80.17,-1,19,45,true,p)
  wear.apply(history,chunks,0)
  const [a,b]=records
  for(let k=0;k<48;k+=4)for(let j=0;j<2;j++){
    const u=a.node+k+3-j,v=b.node+k+j
    assert(xyz(a.position.array,u).equals(xyz(b.position.array,v)))
    assert(xyz(b.position.array,v).distanceTo(xyz(b.baseline,v))>.105)
    assert(a.enamel.getW(u)>.882)
    assert.equal(a.enamel.getW(u),b.enamel.getW(v))
    assert(Math.abs(a.enamel.getX(u)-p[0])<.003)
  }
  for(const record of records){
    assert.deepEqual(record.original.position,record.baseline)
    assert.deepEqual(record.original.normal,record.face)
    assert.notDeepEqual(record.position.array,record.baseline)
    assert(record.normal.array.every(Number.isFinite))
  }
  const version=a.position.version
  wear.apply(history,chunks,0)
  assert.equal(a.position.version,version)
  const saved=b.position.array.slice()
  const recent=corridor(80,materials)
  chunks.set(1,recent)
  wear.apply(history,chunks,1)
  assert.deepEqual(recent.getObjectByName('hard').geometry.attributes.position.array,saved)
  wear.apply(new RailHistory(),chunks,1)
  assert.deepEqual(a.position.array,a.baseline)
  assert.deepEqual(a.normal.array,a.face)
  assert(a.enamel.array.every(q=>q===0))
})
test('Physical hits update the collision envelope and chip bounce point until a new drive',()=>{
  const s=new Drive()
  s.trafficEnabled=false;s.reset(98)
  s.l=-(roadWidth(98,-1)-s.car.edge+.06)
  s.vel=29;s.sideVel=-12;s.railPaint=p
  barrierContact(s)
  assert(s.contact&&!s.contact.traffic)
  const r=s.rails
  const joint=[...r.nodes.keys()].sort((a,b)=>r.at(b,-1).bend-r.at(a,-1).bend)[0]
  assert(joint!==undefined)
  const shift=r.shift(joint,-1)
  assert(shift>.06)
  assert(roadWidth(joint,-1,r)>roadWidth(joint,-1)+.05)
  const chip=ballistic()
  chip.radiusHit=.003
  chip.p.copy(roadPoint(joint,-RAIL-.02,.55))
  chip.ground.locate(chip.p,joint)
  chip.ground.rails=r
  const before=chip.p.clone()
  verge(chip,-RAIL+.089,.55)
  assert(before.equals(chip.p))
  chip.ground.rails=null
  verge(chip,-RAIL+.089,.55)
  assert(chip.p.distanceTo(before)>.005)
  s.recover()
  assert.equal(s.rails,r)
  assert.equal(s.rails.shift(joint,-1),shift)
  s.reset()
  assert.equal(s.rails.nodes.size,0)
  assert.equal(s.rails.offset(joint,-1),0)
})
