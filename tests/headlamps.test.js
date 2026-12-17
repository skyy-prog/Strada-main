import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Ray,Vector3 as Point} from 'three'
import {vehicleData} from '../src/motor.js'
import {prepareGlass} from '../src/damage-glass.js'
import {lampProbes} from '../src/dent-lamps.js'

// Independent measurements on the packed beam axes. A low-detail lens
// is a broad annulus, but its focal point stays on the same axis.
const beams=[
  [[.657,.761,.056]],
  [[.587,.652,.042],[.677,.722,.036]],
  [[.543,.776,.052],[.659,.776,.047]]
]
const stock=[]
const original=globalThis.fetch
try{
  globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
  for(let id=0;id<3;id++)for(const lite of [false,true])stock.push(await vehicleData(id,lite))
}finally{globalThis.fetch=original}

function lampParts(body){
  const {position:p,finish:f}=body.attributes,I=body.index.array
  const parts=[]
  for(let i=0;i<I.length;i+=3){
    const j=I[i]
    if(p.getZ(j)>-1.42||p.getY(j)<.139)continue
    const a=new Point().fromBufferAttribute(p,j)
    const b=new Point().fromBufferAttribute(p,I[i+1])
    const c=new Point().fromBufferAttribute(p,I[i+2])
    parts.push({a,b,c,material:f.getX(j)})
  }
  return parts
}

// Probe only the physical centre and rim seats. A displaced lid or a
// painted shell intersecting a lens must not cover an emitter.
function firstSurface(parts,x,y){
  const ray=new Ray(new Point(x,y,-4),new Point(0,0,1))
  const p=new Point()
  let z=0,m=-1
  for(const {a,b,c,material} of parts){
    if(ray.intersectTriangle(a,b,c,false,p)&&p.z<z){z=p.z;m=material}
  }
  return {z,m}
}

for(const {label,id,lite,body} of stock){
  const name=label+(lite?' traffic':' full')
  test(name+' exposes an emitter, convex glass and recessed metal at every projector',()=>{
    const parts=lampParts(body)
    const metal=lite?4:5
    for(const [x,y,r] of beams[id])for(const side of [-1,1]){
      const at=(u,v=0)=>firstSurface(parts,side*(x+u*r),y+v*r)
      const core=at(0)
      assert.equal(core.m,10)
      for(const sign of [-1,1]){
        const lens=at(.366*sign)
        assert.equal(lens.m,1)
        assert.equal(at(0,.332*sign).m,1)
        const cup=at(.718*sign)
        assert.equal(cup.m,metal)
        assert.ok(cup.z-core.z>.062*r)
      }
      // A compound parabola untapered by shell pitch has comparable
      // depths on either side, with the crown in front of both edges.
      const crest=.5*(at(.366).z+at(-.366).z)-core.z
      assert.ok(crest>.018*r&&crest<.126*r)
    }
    if(id===2)for(const side of [-1,1]){
      for(const x of [.522,.55,.585])
        assert.equal(firstSurface(parts,side*x,.284).m,10,'Fog slit behind reflector')
      // One narrow ground flute crosses the filament at 579 mm.
      if(!lite)assert.equal(firstSurface(parts,side*.579,.284).m,4)
    }
  })
  test(name+' keeps front emitters small and handles their lenses separately from windscreen glass',()=>{
    const {position,normal,finish}=body.attributes
    const source={rest:position.array,normal:normal.array,ids:finish.array,variant:id,scale:32000}
    const {label:pane}=prepareGlass(source)
    const holders=lampProbes(source)
    assert.ok(holders[0].length&&holders[0].length===holders[1].length)
    for(let i=0;i<position.count;i++){
      if(finish.getX(i)===1&&position.getZ(i)<-1.54)
        assert.equal(pane[i],0)
    }
    const aToB=new Point(),aToC=new Point()
    const area=[0,0]
    for(const {a,b,c,material} of lampParts(body)){
      if(material!==10||a.y<.53)continue
      const n=aToB.subVectors(b,a).cross(aToC.subVectors(c,a))
      assert.ok(n.lengthSq()>0)
      area[Number(a.x>0)]+=Math.abs(n.z)*.5
    }
    // Projected area in square metres, per side. The vintage twin
    // filaments illuminate only the centre of their two glass lenses.
    for(const face of area){
      assert.ok(face>.0002)
      assert.ok(face<(id===2?.0015:.009))
    }
    assert.ok(Math.abs(area[0]-area[1])<.000005)
  })
}
