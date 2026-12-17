import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Ray,Vector3 as Point,Vector4} from 'three'
import {Motor,vehicleData} from '../src/motor.js'
import {PanelDamage,impactPrograms} from '../src/damage.js'
import {common} from '../src/light.js'

// Check every placement against the wheel, caliper and shell geometry
// distributed with the game. Dimensions below are in metres.
const original=globalThis.fetch,masters=[],mirrors=[]
try{
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  for(let id=0;id<3;id++){
    masters.push(await vehicleData(id))
    mirrors.push(await vehicleData(id,true))
  }
}finally{globalThis.fetch=original}

const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const tau=Math.PI*2
function pitch(angle,count,phase,r){
  const index=(angle-phase)*count/tau
  return (index-Math.round(index))*tau*r/count
}

for(const data of masters){
  const {wheel,body,id,label}=data
  const {position:p,finish:f}=wheel.attributes
  const parts=Array.from({length:p.count},(_,i)=>{
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    return {x,y,z,m:f.getX(i),r:Math.hypot(y,z),angle:Math.atan2(y,-z)}
  })
  const car=new Motor(data,{},common,0)
  const {x:lip,y:radius,z:width}=car.params.wheelFinish.value
  test(label+' carries the nominal tyre size between the raised lettering and the mould split',()=>{
    const centre=.5*(lip+radius-.009)
    const walls=parts.filter(p=>p.m===6).map(p=>p.x)
    const section=Math.max(...walls)-Math.min(...walls)
    near(section,id===2?.255:.295,.004)
    near(100*(radius-lip)/section,id===2?45:30,1.5)
    let legend=0,grade=0,split=0
    for(const {x,y,z,m,r} of parts){
      if(m!==3||r<lip||r>=radius-.019)continue
      const u=Math.abs(Math.atan2(-z,Math.abs(y)))*centre
      assert.ok(x>width&&Math.abs(r-centre)<.0105)
      // The service marking, arrows and fluting occupy the unused arcs.
      assert.ok(u<.056||u>.385)
      if(u>.385)split++
      else if(y>=0)legend++
      else grade++
    }
    assert.ok(legend>160&&grade>140&&split===48)
    const valve=parts.filter(q=>q.m===3&&q.x>.1&&Math.abs(q.r-lip+.018)<.006)
    assert.equal(valve.length,25)
    const angle=Math.atan2(-valve.reduce((sum,q)=>sum+q.z,0),valve.reduce((sum,q)=>sum+q.y,0))
    near(angle,id===1?1.3007963:1.1787963,.00024)
  })
  test(label+' separates all 56 drilled port bevels from the friction track and vented edge',()=>{
    const R=lip*.782,holes=new Map()
    let track=0,edge=0
    for(const {x,r,m,angle} of parts){
      const u=r/R
      if(m===15&&x>.020&&x<.044&&u>.967&&u<1.01)edge++
      if(x>=.05)continue
      if(m===17){
        assert.ok(x>.0429&&x<.0436&&u>.492&&u<.991)
        track++
      }
      if(m!==3)continue
      const row=u<.626?0:u<.729?1:u<.829?2:3
      const d=r-R*[.571,.681,.777,.881][row]
      const tangent=pitch(angle,14,row*.081,r)
      near(Math.hypot(d,tangent),.0047,.0001)
      const key=14*row+(14+Math.round((angle-.081*row)*14/tau))%14
      holes.set(key,(holes.get(key)??0)+1)
    }
    assert.equal(track,192)
    assert.equal(edge,192)
    assert.equal(holes.size,56)
    assert.ok([...holes.values()].every(n=>n===7))
  })
  test(label+' keeps the lug sockets, centre lock and deep-dish fasteners on the correct casting',()=>{
    let lug=0,outer=0,lock=0,spoke=0
    for(const {m,r,x,angle} of parts){
      if(m===16){
        assert.ok(r>.0319&&r<.0521&&x>.126)
        lock++
      }
      if(m===[4,17,13][id]&&r>.069&&r<lip-.011&&x>.066)spoke++
      if(m!==17||x<.05||id===1)continue
      const dish=x<.1
      const t=pitch(angle,dish?25:5,dish?0:Math.PI*.2,r)
      const d=Math.hypot(t,r-(dish?.19:.045))
      assert.ok(d<(dish?.0052:.0095))
      if(d<.00015){if(dish)outer++;else lug++}
    }
    assert.ok(spoke>140)
    assert.equal(lug,id===1?0:5)
    assert.equal(outer,id===2?25:0)
    assert.equal(lock,id===1?48:0)
  })
  test(label+' has continuous sprung liners across both shoulders and the centre of each wheel',()=>{
    const well=car.params.wheelWell
    const heat=new Vector4()
    const [proxy]=impactPrograms([car],{wear:null,heat})
    const panel=new PanelDamage(car,null,heat)
    const shader=panel.material.fragmentShader
    assert.ok(shader.startsWith('#define COACH_SKIN 1\n'))
    assert.equal(proxy.material.fragmentShader,shader)
    assert.equal(car.shell.material,panel.material)
    assert.ok(!car.material.fragmentShader.includes('#define COACH_SKIN'))
    // The rolling assembly and all four independent brake carriers keep
    // their original programme when a shell enters the damage solver.
    for(const node of car.children)if(node!==car.shell)assert.equal(node.material,car.material)
    assert.equal(panel.material.uniforms.wheelWell,well)
    assert.deepEqual(well.value.toArray(),[data.front,data.rear,data.frontRadius,data.offset])
    const {position,finish}=body.attributes,index=body.index.array
    const tri=[],point=i=>new Point().fromBufferAttribute(position,i)
    for(let i=0;i<index.length;i+=3){
      if(finish.getX(index[i])!==3)continue
      const vertices=[point(index[i]),point(index[i+1]),point(index[i+2])]
      if(vertices.some(q=>Math.abs(q.x)>.46&&q.y>.27&&q.y<.773&&Math.abs(q.z)>.72&&Math.abs(q.z)<1.9))
        tri.push(vertices)
    }
    for(const wheel of car.rims)for(const shift of [-.118,0,.074]){
      const hub=wheel.position.clone()
      hub.x+=Math.sign(hub.x)*shift
      for(let j=0;j<31;j++){
        const angle=Math.PI*(j+.31)/31
        const ray=new Ray(hub,new Point(0,Math.sin(angle),Math.cos(angle))),pt=new Point()
        let nearest=Infinity
        for(const [a,b,c] of tri)if(ray.intersectTriangle(a,b,c,false,pt))
          nearest=Math.min(nearest,pt.distanceTo(hub))
        near(nearest-wheel.userData.radius,.023,.0007)
      }
    }
    panel.detach()
    assert.equal(car.shell.material,car.material)
    assert.ok(panel.attach(car))
    assert.equal(car.shell.material.uniforms.wheelWell,well)
    for(const wheel of car.rims)assert.equal(wheel.material,car.material)
    panel.dispose()
    proxy.material.dispose()
    car.material.dispose()
  })
}

test('Mirror and traffic wheel draws do not allocate the hero wheelhouse field',()=>{
  for(const data of mirrors){
    const car=new Motor(data,{},common,0)
    assert.equal(car.params.wheelWell,undefined)
    assert.equal(car.material.defines.LITE,1)
    car.material.dispose()
  }
})
