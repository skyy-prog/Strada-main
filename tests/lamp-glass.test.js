import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadLampGlass} from '../src/lamp-glass.js'
import {Motor,vehicleData} from '../src/motor.js'
import {PanelDamage} from '../src/damage.js'

const original=globalThis.fetch,models=[]
const uniforms={eyePos:{value:new T.Vector3()},beads:{value:null},probe:{value:null}}
let optics
try{
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  optics=await loadLampGlass(uniforms)
  for(let i=0;i<3;i++)models.push(await vehicleData(i))
}finally{globalThis.fetch=original}

const {root}=optics,mesh=root.children[0]
const {min,max,abs}=Math
const point=(p,i)=>new T.Vector3().fromBufferAttribute(p,i)
function install(data){
  const car=new Motor(data,{},'',0)
  car.updateMatrixWorld()
  uniforms.eyePos.value.set(.8,.71,-2.62)
  optics.update(car,{},true)
  root.updateMatrixWorld()
  return car
}

// Intersect the actual exported caps from inside. Reverse winding for
// the ray so that only the camera-facing surface can satisfy a sample.
function outwardRay(parts,sign){
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,0,sign))
  const hit=new T.Vector3()
  const patches=parts.filter(({a})=>a.z*sign>0)
  return p=>{
    let nearest=Infinity,bond=0
    ray.origin.copy(p)
    for(const f of patches){
      if(p.x<f.x0||p.x>f.x1||p.y<f.y0||p.y>f.y1)continue
      if(!ray.intersectTriangle(f.a,f.c,f.b,true,hit))continue
      const gap=(hit.z-p.z)*sign
      if(gap<nearest){nearest=gap;bond=f.bond}
    }
    return {gap:nearest,bond}
  }
}

for(const data of models)test(data.label+' covers each projector and brake guide without crossing the seal',t=>{
  const car=install(data),g=mesh.geometry,idx=g.index.array
  const {position,normal,lensFinish}=g.attributes
  assert.ok(idx.length<=6600*3&&idx.length===g.drawRange.count)
  const parts=[]
  const edgeUse=new Map()
  for(let i=0;i<idx.length;i+=3){
    const j=idx[i],k=idx[i+1],l=idx[i+2]
    const a=point(position,j),b=point(position,k),c=point(position,l)
    const kind=lensFinish.getZ(j)
    assert.equal(kind,i<g.userData.front?data.id:data.id===2?4:3)
    const plane=b.clone().sub(a).cross(c.clone().sub(a))
    const avg=point(normal,j).add(point(normal,k)).add(point(normal,l))
    assert.ok(plane.lengthSq()>1e-20&&plane.normalize().dot(avg.normalize())>.17)
    const bond=max(lensFinish.getX(j),lensFinish.getX(k),lensFinish.getX(l))
    parts.push({a,b,c,bond,x0:min(a.x,b.x,c.x),x1:max(a.x,b.x,c.x),y0:min(a.y,b.y,c.y),y1:max(a.y,b.y,c.y)})
    for(const [x,y] of [[j,k],[k,l],[l,j]]){
      const key=min(x,y)*65536+max(x,y)
      edgeUse.set(key,(edgeUse.get(key)??0)+1)
    }
  }
  // The only free boundary is the bonded edge of each moulding.
  for(const [key,n] of edgeUse){
    assert.ok(n===2||n===1&&lensFinish.getX(key>>16)>224&&lensFinish.getX(key%65536)>224)
  }
  const front=outwardRay(parts,-1),rear=outwardRay(parts,1)
  const {position:surface,finish}=data.body.attributes
  const p=new T.Vector3()
  let forward=0,back=0,closest=Infinity,projector=Infinity
  for(let i=0;i<surface.count;i++){
    const m=finish.getX(i)
    p.fromBufferAttribute(surface,i)
    if(abs(p.z)<1.6)continue
    if(p.z<0){
      if((m!==10&&m!==1)||p.y<.53)continue
      forward++
    }else{
      if(m<7||m>10||p.y<.57||p.y>.81)continue
      back++
    }
    const {gap,bond}=(p.z<0?front:rear)(p)
    assert.ok(gap>.001&&gap<.18,p.toArray()+' optical clearance '+gap)
    if(m!==7)assert.ok(bond<63,'An emitter is sitting behind a sealing lip')
    if(m===1)projector=min(projector,gap)
    closest=min(closest,gap)
  }
  assert.ok(forward>600&&back>750&&projector>.008)
  t.diagnostic(forward+' front and '+back+' rear samples, minimum '+(closest*1000).toFixed(2)
    +' mm, projector '+(projector*1000).toFixed(2)+' mm')
  car.material.dispose()
})

test('One exterior draw preserves the body mask, follows the sprung shell and trims the chase view',()=>{
  assert.equal(root.children.length,1)
  const {material}=mesh
  assert.ok(root.layers.mask===4&&mesh.layers.mask===4)
  assert.ok(material.transparent&&!material.depthWrite&&material.depthTest)
  assert.equal(material.blending,T.CustomBlending)
  assert.equal(material.blendSrcAlpha,T.ZeroFactor)
  assert.equal(material.blendDstAlpha,T.OneFactor)
  assert.equal(material.uniforms.probe,uniforms.probe)
  assert.equal(material.uniforms.beads,uniforms.beads)
  for(const data of models){
    const car=install(data)
    car.position.set(-68.74,402.51,-23580)
    car.rotation.set(.078,-.54,-.068,'YXZ')
    car.pose(6,.12,-.043,.032,-.008,.63,1)
    car.updateMatrixWorld()
    const shell=car.shell.matrixWorld
    uniforms.eyePos.value.set(0,2,5.4).applyMatrix4(shell)
    optics.update(car,{},true)
    root.updateMatrixWorld()
    assert.ok(root.visible&&mesh.matrixWorld.equals(shell))
    const g=mesh.geometry
    assert.equal(g.drawRange.start,g.userData.front)
    assert.equal(g.drawRange.count,g.index.count-g.userData.front)
    uniforms.eyePos.value.set(-4,.85,-.046).applyMatrix4(shell)
    optics.update(car,{},true)
    assert.equal(g.drawRange.count,g.index.count)
    for(const state of [{damage:.01},{bodyWear:.04},{wrecked:true}]){
      optics.update(car,state,true)
      assert.equal(root.visible,false)
    }
    optics.update(car,{},false)
    assert.equal(root.visible,false)
    car.visible=false
    optics.update(car,{},true)
    assert.equal(root.visible,false)
    car.material.dispose()
  }
})

test('Unmodified glass disappears on a panel strike and returns only on repair',()=>{
  const car=install(models[1])
  const original=car.shell.geometry,idx=original.index.array.slice()
  const damage=new PanelDamage(car,null,new T.Vector4())
  optics.update(car,{},true)
  assert.equal(root.visible,true)
  damage.strike({point:[-.62,.64,-2.01],normal:[-.31,0,-.96],speed:36,deltaV:27,traffic:true})
  optics.update(car,{},true)
  assert.equal(root.visible,false)
  damage.repair()
  optics.update(car,{},true)
  assert.equal(root.visible,true)
  damage.dispose()
  assert.equal(original,car.shell.geometry)
  assert.deepEqual(original.index.array,idx)
  car.material.dispose()
  optics.dispose()
})
