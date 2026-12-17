// Geometric visibility check only. No drawing or browser needed.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {roadSigns,mountingHeight} from '../src/sign-sites.js'
import {kits} from '../src/sign-kits.js'
import {roadPoint,CHUNK,bridges,tunnels,ranges,heading} from '../src/route.js'
import {corridor} from '../src/road.js'
import {readSurvey} from '../src/bridges.js'
import {readTunnelSurvey} from '../src/tunnels.js'
import {STRIDE,scatter} from '../src/scatter.js'
import {habitatData} from '../src/nature.js'
import {pietraData} from '../src/pietra.js'
import {falesiaData} from '../src/falesia.js'

globalThis.fetch=async p=>new Response(await readFile(new URL('../public/'+p,import.meta.url)))
const habitat=await habitatData()
const scree=await pietraData(),frost=await falesiaData()
for(const g of frost){
  const pos=g.attributes.position,h=g.attributes.erosion
  for(let i=0;i<pos.count;i++)pos.setXYZ(i,pos.getX(i)+h.getX(i),pos.getY(i)+h.getY(i),pos.getZ(i)+h.getZ(i))
  g.computeBoundingSphere()
}
const solid=new T.MeshBasicMaterial({side:T.DoubleSide}),foil=new T.MeshBasicMaterial({side:T.FrontSide})
const materials={road:solid,hard:solid,hill:solid,stream:solid,sign:foil}
const memory=new Map()
function load(index){
  if(memory.has(index))return memory.get(index)
  const g=corridor(index*CHUNK,materials)
  const list=g.children.slice()
  const records=scatter(index)
  for(let i=0;i<records.length;i+=STRIDE){
    const type=records[i+19]
    if(type>10&&(type<27||type>30))continue
    const m=new T.Mesh(type>=27?scree[type-27]:type>=5?frost[type-5]:habitat[type],solid)
    m.matrixWorld.fromArray(records,i)
    m.matrixWorld.elements[3]=m.matrixWorld.elements[7]=m.matrixWorld.elements[11]=0
    m.name=(type<5?'tree':'rock')+'-'+type
    list.push(m)
  }
  for(const key of memory.keys())if(key<index-3)memory.delete(key)
  memory.set(index,list)
  return list
}

const long=process.argv.includes('long')
const models=[]
if(long){
  const read=async name=>{
    const data=gunzipSync(await readFile(new URL('../public/models/'+name+'.bin',import.meta.url)))
    return data.buffer.slice(data.byteOffset,data.byteOffset+data.length)
  }
  models.push(
    [bridges,readSurvey(await read('bridges'),solid).root,8],
    [tunnels,readTunnelSurvey(await read('tunnels'),tunnels.map(()=>solid)).root,12]
  )
  for(const [,root] of models)root.updateMatrixWorld(true)
}

// Check the corners as well as the ink. Use points inside the cut foil for
// the round discs and the equilateral warning triangle.
const centres=[[0,0],[0,.237],[0,-.254],[.233,-.23],[-.233,-.23]]
const targets=kind=>kind==='warning'?[[0,.37],[.39,-.44],[-.39,-.44],[0,-.44]]:
  kind==='speed'?[[0,.445],[.445,0],[-.445,0],[0,-.445]]:
  [[-.448,.416],[.448,.416],[-.448,-.416],[.448,-.416],[0,.416],[0,-.416]]

// Guardrail returns, portal wings, parapets and high cut banks may clip a
// post or the back of a plate without ever obscuring the centre of its face.
// Test in sign-local metres. Leave out the deliberately buried foundation.
function intrusion(site,mesh){
  const {geometry:g}=mesh
  const p=roadPoint(site.d,site.x)
  if(!g.boundingBox)g.computeBoundingBox()
  if(g.boundingBox.distanceToPoint(p.clone().sub(mesh.position))>5)return
  const boxes=[]
  const box=(x,y,z,dx,dy,dz)=>new T.Box3(new T.Vector3(x,y,z),new T.Vector3(dx,dy,dz))
  for(const {kind,h:y} of site.boards){
    const {w,h}=kits[kind]
    boxes.push([kind,box(-w/2,y-h/2,-.01,w/2,y+h/2,.045)])
  }
  for(const dx of site.boards[0].kind==='direction'?[-.88,.88]:[0]){
    const y=mountingHeight(site,dx)+.183
    boxes.push(['post',box(dx-.043,y,.057,dx+.043,site.h+.198,.143)])
  }
  const co=Math.cos(site.yaw),si=Math.sin(site.yaw)
  const {position}=g.attributes,index=g.index.array
  const local=(out,i)=>{
    const {x,y,z}=out.fromBufferAttribute(position,i).add(mesh.position).sub(p)
    out.set(x*co+z*si,y,x*si-z*co)
  }
  const tri=new T.Triangle(),{a,b,c}=tri
  for(let i=0;i<index.length;i+=3){
    local(a,index[i]);local(b,index[i+1]);local(c,index[i+2])
    if(Math.min(a.z,b.z,c.z)>.17||Math.max(a.z,b.z,c.z)<-.02)continue
    for(const [name,bounds] of boxes)if(bounds.intersectsTriangle(tri))return name
  }
}

// The bridge and tunnel name plates belong to the imported structures. Read
// the four foil corners directly from their enamel material IDs to check
// that no approach chevron crosses a name, pictogram or length inscription.
function* plaques(){
  for(const [regions,root,first] of models){
    for(const [i,[start]] of regions.entries()){
      const origin=roadPoint(start),yaw=heading(start)
      const points=[]
      for(const mesh of root.children[i].children){
        const {position,packedNormal}=mesh.geometry.attributes
        for(let id=0;id<position.count;id++){
          if(packedNormal.getW(id)%32!==first+i)continue
          const p=new T.Vector3().fromBufferAttribute(position,id).applyMatrix4(mesh.matrixWorld)
          if(p.distanceTo(origin)<16)points.push(p)
        }
      }
      assert.equal(points.length,4,'Entrance plaque '+start)
      const x=p=>p.x*Math.cos(yaw)+p.z*Math.sin(yaw)
      points.sort((a,b)=>a.y-b.y)
      const [bl,br]=points.slice(0,2).sort((a,b)=>x(a)-x(b))
      const [tl,tr]=points.slice(2).sort((a,b)=>x(a)-x(b))
      const point=(u,v)=>bl.clone().lerp(br,u).lerp(tl.clone().lerp(tr,u),v)
      const dir=new T.Vector3(Math.sin(yaw),0,-Math.cos(yaw))
      yield {start,d:start+point(.5,.5).sub(origin).dot(dir),point}
    }
  }
}
const counts={},issues=[]
const ray=new T.Raycaster()
const stops=long?[12,18,30,44]:[18]
let n=0,blocking=0,behind=0,unseen=0,contacts=0,hidden=0,plaqueRays=0
for(const site of roadSigns){
  const at=Math.floor(site.d/CHUNK)
  const objects=[...load(at-1),...load(at),...load(at+1)]
  const signs=objects.filter(o=>o.name==='sign')
  const obstruction=objects.filter(o=>o.name!=='sign')
  if(long){
    const fixed=objects.filter(o=>o.name==='hard'||o.name==='hill')
    for(const [regions,root] of models){
      const region=ranges(site.d,regions,72)
      if(!region)continue
      const meshes=root.children[regions.indexOf(region)].children
      fixed.push(...meshes)
      obstruction.push(...meshes)
    }
    for(const mesh of fixed){
      const part=intrusion(site,mesh)
      if(part){contacts++;issues.push([site.d,part,'intersects',mesh.name])}
    }
  }
  const views=stops.map(step=>[step,1.48,1.154])
  // The bumper sits low enough for a roadside reflector to clip a
  // lower plaque. The high chase view can overlap the bridge sign.
  if(long&&site.boards[0].kind==='tunnel')views.push([43,1.675,.76])
  if(long&&site.boards[0].kind==='chevron'&&ranges(site.d,bridges,18))views.push([18,1.675,3.34])
  for(const [step,l,h] of views){
    const eye=roadPoint(site.d-step,l,h)
    const result={}
    for(const face of site.boards){
      const shape=kits[face.kind]
      const samples=long?[...centres,...targets(face.kind)]:centres
      for(const [x,y] of samples){
        const target=roadPoint(site.d,site.x,face.h+y*shape.h)
        target.x+=x*shape.w*Math.cos(site.yaw)
        target.z+=x*shape.w*Math.sin(site.yaw)
        const len=eye.distanceTo(target)
        ray.set(eye,target.sub(eye).normalize())
        ray.far=len+.055
        const hits=ray.intersectObjects(signs,false)
        const first=hits[0]
        if(!first){unseen++;result.missing=true;continue}
        const zone=first.object.geometry.attributes.tone.getZ(first.face.a)
        if(zone||Math.abs(first.distance-len)>.016){
          behind++
          result.foil=[zone,first.distance-len,x,y]
        }
        ray.far=len-.025
        const top=ray.intersectObjects(obstruction,false).find(hit=>{
          if(!hit.object.name.startsWith('tree'))return true
          return hit.object.geometry.attributes.info.getX(hit.face.a)<.5
        })
        if(top){
          const name=top.object.name
          counts[name]=(counts[name]||0)+1
          result[name]=(result[name]||0)+1
          blocking++
        }
        n++
      }
    }
    if(Object.keys(result).length)issues.push([site.d,site.side,step,h,site.boards[0].kind,result])
  }
}
for(const {d,start,point} of plaques()){
  const at=Math.floor(d/CHUNK)
  const signs=[...load(at-1),...load(at),...load(at+1)].filter(o=>o.name==='sign')
  for(const step of stops){
    const eye=roadPoint(d-step,1.48,1.154)
    for(const u of [.05,.21,.33,.5,.69,.83,.95]){
      for(const v of [.08,.32,.5,.68,.92]){
        const target=point(u,v)
        ray.far=eye.distanceTo(target)-.02
        ray.set(eye,target.sub(eye).normalize())
        if(ray.intersectObjects(signs,false)[0]){
          hidden++
          issues.push([start,'name plate',step,u,v])
        }
        plaqueRays++
      }
    }
  }
}
console.log({sites:roadSigns.length,n,blocking,behind,unseen,contacts,plaqueRays,hidden,counts})
if(issues.length)console.log(JSON.stringify(issues.slice(0,35)))
assert.equal(unseen,0)
assert.equal(behind,0)
assert.equal(blocking,0)
assert.equal(contacts,0)
assert.equal(hidden,0)
