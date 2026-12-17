import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3,PerspectiveCamera,Frustum,Matrix4} from 'three'
import {falesiaData} from '../src/falesia.js'
import {pietraData} from '../src/pietra.js'
import {Nature,habitatData} from '../src/nature.js'
import {Landscape} from '../src/landscape.js'
import {StoneView} from '../src/stone-view.js'
import {grade,heading,roadPoint,bank} from '../src/route.js'

const {sin,cos}=Math
const center=new Vector3()
function lens(d,cam,player,view,drift,offset){
  const [back,h,down,fov]=view
  const a=heading(d)+drift
  roadPoint(d,offset,0,player.value)
  cam.position.copy(player.value)
  cam.position.x-=sin(a)*back
  cam.position.z+=cos(a)*back
  cam.position.y+=h-grade(d)*back
  cam.fov=fov
  cam.rotation.set(Math.atan(grade(d))-down,-a,bank(d)*.48,'YXZ')
  cam.updateProjectionMatrix();cam.updateMatrixWorld()
}
const views=[[5.39,2.067,.147,49.4],[7.8,3.34,.204,54],[.18,1.105,.054,64],[-2.34,.76,.038,65]]
test('A cached foreground survey refreshes on camera cuts, sideways slides and orbit mode',()=>{
  const player={value:new Vector3()},c=new PerspectiveCamera(54,16/9,.222,6600)
  const survey=new StoneView(player)
  lens(4210,c,player,views[0],0,0)
  assert(survey.begin(4210,c,false,true))
  const datum=new Matrix4()
  for(const s of [-1,1]){
    for(let i=-21;i<=21;i++){
      datum.makeScale(.7,1.4,.82).setPosition(roadPoint(4210+i,s*8,1))
      survey.visible(datum.elements,0)
    }
  }
  assert(survey.reach>20)
  lens(4210.2,c,player,views[0],0,.1)
  assert(!survey.begin(4210.2,c,false,false))
  lens(4210.5,c,player,views[0],.38,.2)
  assert(survey.begin(4210.5,c,false,false))
  lens(4210.5,c,player,views[0],.38,-3.3)
  assert(survey.begin(4210.5,c,false,false))
  assert(survey.begin(4210.5,c,true,false))
  assert(!survey.active)
  assert(!survey.begin(4210.5,c,true,false))
  assert(survey.begin(4210.5,c,false,false))
})
test('Every visible relief box keeps its exact host throughout turns and lens changes',async()=>{
  const current=globalThis.fetch
  const player={value:new Vector3()}
  const cam=new PerspectiveCamera(54,16/9,.222,6600)
  const frustum=new Frustum(),matrix=new Matrix4()
  let habitat,relief,patches
  try{
    globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
    ;[habitat,relief,patches]=await Promise.all([habitatData(),falesiaData(),pietraData()])
  }finally{globalThis.fetch=current}
  const land=new Landscape()
  const engine=new Nature([...habitat],{playerPos:player},land,relief,patches)
  const reference=new Nature([...habitat],{},land,relief,patches)
  let high=0,old=0,retained=0,transfers=0,frames=0
  for(const station of [0,387,4090,4656,5232,11882,14868,17333,21400]){
    const sign=station%2?1:-1
    for(let j=0;j<68;j++){
      const d=station+(j<42?j:84-j)*.304
      const lensId=(j>>4)%4
      cam.aspect=[1.78,1.6,.59,2.15][lensId]
      lens(d,cam,player,views[lensId],sign*.21*sin(.136*j),3.18*sin(.082*j))
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
      const dashboard=lensId===2
      engine.populate(d,!j,false,dashboard,cam)
      reference.populate(d,!j,false,dashboard,cam)
      engine.selectPass(0)
      for(let type=0;type<6;type++){
        const guide=engine.sets[5+type],data=guide.instanceMatrix.array
        const part=engine.falesia.layers[type]
        const radius=(type<4?19.2:11.2)*engine.density
        old+=reference.falesia.layers[type].count*part.geometry.index.count/3
        high+=part.count*part.geometry.index.count/3
        let rows=0
        for(let i=0;i<guide.total;i++){
          const base=i*16
          center.fromArray(data,base+12)
          if(data[base+7]===1){
            assert.equal(part.instanceMatrix.array[rows*16+12],center.x)
            assert.equal(part.instanceMatrix.array[rows*16+14],center.z)
            rows++
          }
          if((center.x-player.value.x)**2+(center.z-player.value.z)**2>=radius*radius)continue
          if(!frustum.containsPoint(center))continue
          assert.equal(data[base+7],1,'visible centre at '+d)
          retained++
        }
        assert.equal(rows,part.count)
        transfers+=guide.instanceMatrix.version
      }
      for(const m of engine.pietra.layers)assert(m.count<m.instanceMatrix.count)
      frames++
    }
  }
  console.log({frames,retained,triangles:Math.round(high/frames),original:Math.round(old/frames)})
  assert(high<.85*old&&retained>1500&&transfers>0)
})
