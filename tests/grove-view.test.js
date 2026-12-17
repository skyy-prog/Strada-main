import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,InstancedMesh,MeshBasicMaterial,PerspectiveCamera,Color,Matrix4,Vector3} from 'three'
import {GroveView} from '../src/grove-view.js'
import {corridor,roadData} from '../src/road.js'
import {profiles,effectPlan,reflectionSchedule} from '../src/fidelity.js'

function set(id,placements){
  const host=new InstancedMesh(new BoxGeometry(1,2,1),new MeshBasicMaterial(),placements.length)
  new Group().add(host)
  for(const [i,[x,z,w=0,f=0]] of placements.entries()){
    const m=new Matrix4().makeTranslation(x,0,z)
    m.elements[3]=w;m.elements[7]=f
    host.setMatrixAt(i,m)
    host.setColorAt(i,new Color(.25*i,.365,.325))
  }
  host.total=placements.length
  const stores=[]
  stores[id]=host
  const player={value:new Vector3()},garden=new GroveView(stores,player)
  const camera=new PerspectiveCamera(65,1.66,.1,1530)
  function take(update=false){
    camera.position.copy(player.value)
    camera.updateMatrixWorld(true)
    garden.update(camera,profiles[5],update,true)
    garden.select(true)
    return garden.streams[id]?.mesh
  }
  return {garden,player,camera,take,host}
}

test('Packing excludes hidden crowns and preserves colour, source transforms and the padded frustum',()=>{
  const {garden,take,player,host,camera}=set(0,[[10,-3],[0,-26],[1,20],[0,-42],[0,-39]])
  const original=host.instanceMatrix.array.slice()
  const mesh=take(true)
  assert.equal(mesh.count,2)
  assert.equal(mesh.instanceMatrix.array[14],-26)
  assert.equal(mesh.instanceColor.array[0],.25)
  assert.equal(mesh.instanceMatrix.array[30],-39)
  assert.equal(host.visible,false)
  assert.equal(mesh.visible,true)
  const stamp=mesh.instanceMatrix.version
  player.value.z=-1.98
  take()
  assert.equal(mesh.instanceMatrix.version,stamp)
  player.value.z=-3.3
  take()
  assert.equal(mesh.count,3)
  camera.rotation.y=Math.PI
  take()
  assert.equal(mesh.count,1)
  assert.equal(mesh.instanceMatrix.array[14],20)
  host.visible=true
  garden.select(false)
  assert(!mesh.visible&&host.visible)
  assert.deepEqual(host.instanceMatrix.array,original)
})
test('Structural and twig streams overlap for the full dissolve and far trees keep their original buffer',()=>{
  const mid=set(18,[[1,-7,0,1],[1,-28,0,1],[1,-7,0,0],[1,-125],[3,-137]])
  assert.equal(mid.take(true).count,3)
  const far=set(17,[[2,-1215],[4,-34]])
  assert.equal(far.take(true),undefined)
  assert.equal(far.host.visible,true)
  const shelf=set(6,[[1,-7,-45,1],[2,-11,-45],[2,-75,-45]])
  assert.equal(shelf.take(true).count,1)
  shelf.host.instanceMatrix.array[7]=0
  assert.equal(shelf.take().count,2)
})
test('At distance the rail silhouette reuses only valid vertices from the complete surface',()=>{
  const m=new MeshBasicMaterial()
  let sections=0
  for(const d of [0,160,3680,4800,8640,16800,17200,22320,23520]){
    const data=roadData(d)
    const p=data.find(e=>e.name==='hard')?.packet
    if(!p?.contour)continue
    const group=corridor(d,{road:m,stream:m,hill:m,hard:m,sign:m},data)
    const {works,worksFull,contour}=group.userData
    assert.deepEqual(works.drawRange,{start:0,count:p.index.length})
    assert.equal(worksFull,p.index.length)
    assert.equal(contour,p.contour.length)
    assert.equal(contour%3,0)
    assert(contour<p.far)
    assert.deepEqual(works.index.array.subarray(worksFull),p.contour)
    assert(works.index.array.every(i=>i<works.attributes.position.count))
    sections++
  }
  assert(sections>5)
})
test('Reflection deadlines are bounded and recover immediately from a fast turn or a camera cut',()=>{
  let road=-5,paint=-5,used=0
  for(let f=0;f<=120;f++){
    const hits=reflectionSchedule(f,true,true,f%11<2,(f-road)*.58,.017,(f-paint)*.58,f-road,f-paint)
    if(hits&1)road=f
    if(hits&2)paint=f
    if(hits)used++
    assert(f-road<4&&f-paint<4)
  }
  assert(used<105&&used>55)
  assert.equal(reflectionSchedule(1,true,true,true,1,.1,.3,1,1),1)
  assert.equal(reflectionSchedule(3,true,true,true,3.8,0,3.8,1,1),3)
  assert.equal(reflectionSchedule(1,false,false,true,0,0,.7,1,1),3)
  const q=profiles[5]
  for(const [moving,exportSize] of [[false,0],[true,2000000]]){
    assert.deepEqual(effectPlan(q,.48,moving,exportSize),{detail:q.air,atlas:q.shadow,paint:q.probe})
  }
  assert.equal(effectPlan(q,.48,true).atlas,2560)
})
