// From the game root
// node tools/check-funivia.mjs                  published lift and terrain
// node tools/check-funivia.mjs --draft          dry geometry pass, no Blender
// node tools/check-funivia.mjs --plants         also check tree clearances
// node tools/check-funivia.mjs 17112 17238,4,s  stills at d[,time[,s[,view[,focus]]]]
// Positive focus tracks that cabin number. Zero aims at the upper station.
import {readFile,mkdir} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {Box3,Vector3 as V,Triangle,Matrix4} from 'three'
import {readFunivia,sampleCarrier} from '../src/funivia.js'
import {roadData} from '../src/road.js'
import {CHUNK,LENGTH} from '../src/route.js'
import {scatter,STRIDE} from '../src/scatter.js'

const opts=process.argv.slice(2)
const positions=opts.filter(x=>!x.startsWith('--'))
const draft=opts.includes('--draft')

async function model(){
  if(draft){
    const python=process.env.PYTHON|| (process.platform==='win32'?'.venv/Scripts/python.exe':'python3')
    return execFileSync(python,['-B','art/funivia.py','--draft'],{windowsHide:true,maxBuffer:4e6})
  }
  return gunzipSync(await readFile('public/models/funivia.bin'))
}

function sceneGraph(lift){
  const {root,run}=lift
  const p=new V(),n=new V()
  let walls=0,budget=0,near=0,mid=0
  for(const mesh of root.children){
    const {index,attributes:{position,coat,tint}}=mesh.geometry
    assert(position.count===coat.count&&tint.count===coat.count)
    assert(index.count>0&&index.count%3===0)
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i)
      n.fromBufferAttribute(coat,i)
      assert(Number.isFinite(p.lengthSq())&&Math.abs(n.length()-127)<1.02)
    }
    const a=new V(),b=new V(),c=new V()
    for(let i=0;i<index.count;i+=3){
      a.fromBufferAttribute(position,index.getX(i))
      b.fromBufferAttribute(position,index.getX(i+1))
      c.fromBufferAttribute(position,index.getX(i+2))
      const face=b.sub(a).cross(c.sub(a))
      n.fromBufferAttribute(coat,index.getX(i))
      assert(face.lengthSq()>1e-14&&face.dot(n)>0,'Broken triangle in '+mesh.name)
    }
    if(!mesh.isInstancedMesh)walls+=index.count/3
    if(mesh.name.endsWith('car.near'))near=index.count/3
    if(mesh.name.endsWith('car.middle'))mid=index.count/3
  }
  budget=walls+7*near+(run.cabins-7)*mid
  assert(budget<=30000,'Potential triangle budget exceeded')
  assert(root.children.length<=8)
  const matrix=new Matrix4()
  let peak=0,calls=0
  for(let d=0;d<=LENGTH;d++){
    lift.update(d,d*.741)
    if(!root.visible)continue
    let tris=0,commands=0,carriers=0
    for(const mesh of root.children){
      if(!mesh.visible)continue
      const {geometry:g}=mesh
      const count=g.drawRange.count
      assert(0<count&&count<=g.index.count&&count%3===0)
      tris+=(mesh.isInstancedMesh?mesh.count:1)*count/3
      if(mesh.isInstancedMesh){
        carriers+=mesh.count
        mesh.getMatrixAt(mesh.count-1,matrix)
        assert(Math.abs(matrix.determinant()-1)<.00001)
      }
      commands++
    }
    assert(carriers<=run.cabins)
    peak=Math.max(peak,tris)
    calls=Math.max(calls,commands)
  }
  assert(peak<30001&&calls<=8)
  console.log('Geometry', {static: walls,peak,calls,budget})
}

function rope(lift){
  const {run,root}=lift
  const {path,length,line,cycle,radius,cabins}=run
  assert(path[0]===0&&path[path.length-4]===length)
  for(let k=4;k<path.length;k+=4){
    const ds=path[k]-path[k-4]
    const dt=path[k+1]-path[k-3]
    const dh=path[k+2]-path[k-2]
    assert(ds>0&&dt>0&&Math.abs(ds-Math.hypot(dt,dh))<.00014)
    assert(Math.abs(path[k+3]-path[k-1])<.021,'Abrupt grip angle')
  }
  const g=root.children.find(x=>x.name.endsWith('rope')).geometry
  const p=g.attributes.position
  const rings=[]
  const a=new V(),mean=new V()
  let off=0
  for(let i=0;i<p.count;i+=5){
    mean.set(0,0,0)
    for(let j=0;j<5;j++)mean.add(a.fromBufferAttribute(p,i+j))
    mean.multiplyScalar(.2)
    if(Math.abs(mean.x-radius)<.001)rings.push({t:-mean.z,h:mean.y})
    for(let j=0;j<5;j++)assert(Math.abs(a.fromBufferAttribute(p,i+j).distanceTo(mean)-.034)<.000071)
  }
  let j=0
  for(let i=0;i<path.length;i+=4){
    const t=path[i+1],h=path[i+2]
    while(j<rings.length-2&&t>rings[j+1].t)j++
    const a=rings[j],b=rings[j+1]
    const f=(t-a.t)/(b.t-a.t)
    off=Math.max(off,Math.abs(a.h+f*(b.h-a.h)-h))
  }
  assert(off<.014,'Carrier is off the visible rope by '+off+' m')
  let sag=0
  for(let i=1;i<run.supports.length;i++){
    const a=run.supports[i-1],b=run.supports[i]
    let span=0
    for(let j=0;j<path.length;j+=4){
      const f=(path[j+1]-a.t)/(b.t-a.t)
      if(f>0&&f<1)span=Math.max(span,a.h+f*(b.h-a.h)-path[j+2])
    }
    assert(span>.012,'Sag missing between towers')
    sag=Math.max(sag,span)
  }
  let nearest=Infinity,maxError=0
  const f={},g1={},next={}
  for(let i=0;i<cycle*30;i++){
    const t=i/30
    sampleCarrier(run,t,0,f)
    sampleCarrier(run,t+1/30,0,g1)
    sampleCarrier(run,t,1,next)
    const v=Math.hypot(g1.q-f.q,g1.t-f.t,g1.h-f.h)*30
    maxError=Math.max(maxError,Math.abs(v-(f.speed+g1.speed)*.5))
    nearest=Math.min(nearest,Math.hypot(next.q-f.q,next.t-f.t,next.h-f.h))
    assert(Math.abs(f.roll)<.071&&Math.abs(f.pitch)<.086)
  }
  assert(maxError<.033&&nearest>6,'Discontinuous motion or carrier overlap')
  const atTop=sampleCarrier(run,line-run.phase,0)
  assert(Math.abs(atTop.q-radius)<.001&&Math.abs(atTop.t-214)<.001)
  console.log('Motion', {length,cycle,interval:cycle/cabins,nearest,sag,off,maxError})
}

function terrain(root){
  // Spatial lookup generated directly from roadData, including triangle
  // diagonals, embankments and the very steep lower face of the mountain.
  const cells=new Map()
  const key=(x,z)=>Math.floor(x*.16667)+Math.floor(z*.16667)*16384
  const worldToLine=root.matrix.clone().invert()
  for(let d=Math.floor(16660/CHUNK)*CHUNK;d<=17520;d+=CHUNK){
    for(const {name,packet} of roadData(d)){
      if(name!=='road'&&name!=='hill')continue
      const {position,index}=packet
      const vec=i=>new V().fromArray(position,index[i]*3).applyMatrix4(worldToLine)
      for(let j=0;j<index.length;j+=3){
        const a=vec(j),b=vec(j+1),c=vec(j+2)
        const bounds=[Math.min(a.x,b.x,c.x),Math.max(a.x,b.x,c.x),
                      Math.min(a.z,b.z,c.z),Math.max(a.z,b.z,c.z)]
        if(bounds[0]>13||bounds[1]<-13||bounds[3]<-228||bounds[2]>505)continue
        const data={a,b,c,street:name==='road'}
        for(let x=Math.floor(bounds[0]*.16667);x<=Math.floor(bounds[1]*.16667);x++)
          for(let z=Math.floor(bounds[2]*.16667);z<=Math.floor(bounds[3]*.16667);z++){
            const id=x+z*16384
            if(!cells.has(id))cells.set(id,[])
            cells.get(id).push(data)
          }
      }
    }
  }
  return function sample(x,t,checkRoad=false){
    const z=-t,options=cells.get(key(x,z))
    let max=-Infinity
    if(!options)return max
    for(const {a,b,c,street} of options){
      if(checkRoad&&!street)continue
      const x1=b.x-a.x,z1=b.z-a.z,x2=c.x-a.x,z2=c.z-a.z
      const det=x1*z2-x2*z1,dx=x-a.x,dz=z-a.z
      const u=(dx*z2-dz*x2)/det,v=(dz*x1-dx*z1)/det
      if(u>=-.00001&&v>=-.00001&&u+v<=1.00001)
        max=Math.max(max,a.y*(1-u-v)+b.y*u+c.y*v)
    }
    return max
  }
}

function clearance(lift){
  const {root,run}=lift
  const sample=terrain(root)
  for(const [x,t,base,cap] of [
    [0,-25,-19.9,-10.835],[0,34,1.57,5.148],[-2.15,105.9,-13,-7.41],
    [2.08,105.9,-8.7,-3.123],[2.08,110.12,-9.9,-4.21],[-2.19,110.17,-14,-8.591],
    [-7.533,204.48,18.32,46.6],[7.533,220.485,24.18,46.6],[0,-488,-362.3,-343.1]
  ]){
    const h=sample(x,t)
    assert(base<h&&h<cap,'Bad foundation at '+[x,t,h])
  }
  let road=Infinity,ground=Infinity,deck=Infinity
  const {path,radius}=run
  for(let i=0;i<path.length;i+=4){
    const [,t,h]=path.subarray(i,i+3)
    for(const q of [-1,1])for(const x of [radius-1.6,radius,radius+1.6])
      for(const dt of [-1.45,0,1.45]){
        const hill=sample(q*x,t+dt)
        const asphalt=sample(q*x,t+dt,true)
        assert(Number.isFinite(hill),'Missing terrain at '+[q*x,t+dt])
        road=Math.min(road,h-4.91-asphalt)
        ground=Math.min(ground,h-4.91-hill)
      }
  }
  for(const child of root.children){
    if(child.isInstancedMesh||child.name.endsWith('rope'))continue
    const {position}=child.geometry.attributes
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),h=position.getY(i),t=-position.getZ(i)
      deck=Math.min(deck,h-sample(x,t,true))
    }
  }
  console.log('Clearance',{asphalt:road,terrain:ground,structure:Number.isFinite(deck)?deck:'Outside pavement'})
  assert(road>8.5&&ground>.45&&deck>8.5)
}



function structures(lift){
  // Sweep a slightly expanded, stepped cabin envelope through the steel,
  // both terminals and the full turn. The moving grip intentionally touches
  // the rope train. The body and suspension arm must stay clear of it.
  const buckets=new Map()
  for(const child of lift.root.children){
    if(child.isInstancedMesh||child.name.endsWith('rope'))continue
    const {index,attributes:{position}}=child.geometry
    const vec=i=>new V().fromBufferAttribute(position,index.getX(i))
    for(let i=0;i<index.count;i+=3){
      const tri=new Triangle(vec(i),vec(i+1),vec(i+2))
      const q=new Box3().setFromPoints([tri.a,tri.b,tri.c])
      if(q.min.x>5.3||q.max.x< -5.3)continue
      for(let j=Math.floor(q.min.z-2.33);j<=Math.floor(q.max.z+2.33);j++){
        if(!buckets.has(j))buckets.set(j,[])
        buckets.get(j).push({tri,q,shape:child.name,face:i/3})
      }
    }
  }
  const box=(x,y,h,r)=>new Box3(new V(-x,h,-y),new V(x,r,y))
  const bounds=[box(1.219,1.121,-4.763,-4.402),box(1.353,1.233,-4.416,-2.221),
    box(1.247,1.134,-2.222,-1.908),box(.817,.836,-1.909,-1.807),
    new Box3(new V(.39,-1.337,-.118),new V(.628,-.158,.118))]
  const tr=new Triangle(),p={}
  const collisions=new Set(),hits=[]
  for(let i=0;i<lift.run.cycle/2*22;i++){
    const u=i/22-lift.run.phase
    for(const direction of [0,lift.run.cycle*.5]){
      sampleCarrier(lift.run,u+direction,0,p)
      const group=buckets.get(Math.floor(-p.t))
      if(!group)continue
      const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
      const cr=Math.cos(p.roll),sr=Math.sin(p.roll),cp=Math.cos(p.pitch),sp=Math.sin(p.pitch)
      function convert(a,b){
        const x=a.x-p.q,y=a.y-p.h,z=a.z+p.t
        const localX=c*x-s*z-.48,localZ=s*x+c*z
        const up=y*cr-localX*sr
        b.set(.48+localX*cr+y*sr,up*cp+localZ*sp,localZ*cp-up*sp)
      }
      for(const {tri,q,shape,face} of group){
        if(q.max.y<p.h-5.01||q.min.y>p.h-.091||q.min.x>p.q+2.18||q.max.x<p.q-2.18)continue
        convert(tri.a,tr.a);convert(tri.b,tr.b);convert(tri.c,tr.c)
        for(let j=0;j<bounds.length;j++)if(bounds[j].intersectsTriangle(tr)){
          const id=shape+' '+j+' '+Math.round(p.t)
          if(!collisions.has(id)&&hits.length<12)hits.push([id,face,
            tri.a.toArray().map(x=>+x.toFixed(2)),tri.b.toArray().map(x=>+x.toFixed(2)),tri.c.toArray().map(x=>+x.toFixed(2))])
          collisions.add(id)
          break
        }
      }
    }
  }
  if(collisions.size)console.log(hits)
  assert.equal(collisions.size,0,'Cabin envelope intersects structure')
}

function plants({root,run}){
  const inv=root.matrix.clone().invert()
  const p=new V(),conflicts=[]
  for(let chunk=Math.floor(17120/CHUNK);chunk<=Math.floor(17520/CHUNK);chunk++){
    const data=scatter(chunk)
    for(let i=0;i<data.length;i+=STRIDE){
      if(data[i+19]!==17)continue
      p.fromArray(data,i+12).applyMatrix4(inv)
      const gap=Math.abs(Math.abs(p.x)-run.radius)-1.44-.335*data[i]
      if(gap>0||-p.z>222||-p.z< -65)continue
      let k=0
      while(k<run.path.length-4&&run.path[k+1]< -p.z)k+=4
      const vertical=run.path[k+2]-(p.y+data[i+5])-4.84
      if(vertical<0)conflicts.push([p.x,-p.z,gap,vertical].map(a=>+a.toFixed(1)))
    }
  }
  if(conflicts.length)console.log('Possible canopy intersections',conflicts.slice(0,20))
  assert.equal(conflicts.length,0)
}

async function verify(){
  const raw=await model()
  const lift=readFunivia(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length))
  if(!opts.includes('--steel')){
    sceneGraph(lift)
    rope(lift)
    clearance(lift)
  }
  structures(lift)
  if(opts.includes('--plants'))plants(lift)
  console.log('Aquile survey passed',draft?'(draft)':'(Blender package)')
}

async function capture(tokens){
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({channel:'chrome',headless:true,
    args:['--enable-gpu','--use-angle=d3d11','--renderer-process-limit=1']})
  try{
    await mkdir('temp',{recursive:true})
    const width=+(process.env.W||1088),height=+(process.env.H||612)
    const page=await browser.newPage({viewport:{width,height}})
    const errors=[]
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-2300))})
    page.on('pageerror',m=>errors.push(String(m)))
    await page.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1',{waitUntil:'commit',timeout:60000})
    await page.waitForFunction(()=>window.ready,{},{timeout:85000})
    assert(await page.evaluate(()=>window.game.scene.children.some(o=>o.name==='Funivia delle Aquile')),'Lift missing')
    for(const token of tokens){
      assert(/^\d+(?:\.\d+)?(?:,(?:s|-?\d*\.?\d*)?){0,4}$/.test(token))
      const report=await page.evaluate(token=>{
        const [distance,seconds,style,cam,focus]=token.split(',')
        const draw=game.draw,positionCamera=game.positionCamera
        game.draw=function(s,_,orb){draw.call(game,s,+seconds||0,orb)}
        if(focus!==undefined)game.positionCamera=function(s,orb){
          positionCamera.call(game,s,orb)
          const root=game.funivia.root
          const target=root.position.clone().set(0,54.8,-214)
          let found=+focus===0
          if(!found)for(const m of root.children)if(m.isInstancedMesh){
            for(let i=0;i<m.count;i++)if(m.geometry.attributes.hanger.getW(i)===+focus){
              const transform=m.matrix.clone()
              m.getMatrixAt(i,transform)
              target.set(0,-2.685,0).applyMatrix4(transform)
              found=true
            }
          }
          if(!found)throw Error('Target is not visible at '+distance)
          game.camera.fov=27
          game.camera.lookAt(target.applyMatrix4(root.matrix))
          game.camera.updateProjectionMatrix()
          game.camera.updateMatrixWorld()
        }
        try{window.show(+distance,style==='s'?'sunset':'afternoon',+cam||0)}
        finally{game.draw=draw;game.positionCamera=positionCamera}
        return [game.r.info.render.calls,game.r.info.render.triangles]
      },token)
      console.log(token,...report)
      await page.waitForTimeout(120)
      await page.screenshot({path:'temp/funivia'+token+'.png',timeout:18000})
      if(errors.length)break
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
if(positions.length)await capture(positions)
else await verify()
