// Run from the project root. With no arguments this checks the full source
// survey offline. Pass camera positions (e.g. 700 746 9059,s) for stills from
// the running game. No interactive browser session or external network needed.
import {readFile,mkdir} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {Vector3} from 'three'
import {bridges,heading,roadPoint,bank,LENGTH} from '../src/route.js'
import {readSurvey} from '../src/bridges.js'

async function verify(){
  const raw=gunzipSync(await readFile(process.env.PROBE?'temp/bridge-probe.bin':'public/models/bridges.bin'))
  const start=performance.now()
  const kit=readSurvey(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length))
  const elapsed=performance.now()-start
  let total=0,maxTri=0,broken=0
  const p=new Vector3(),road=new Vector3()
  for(let i=0;i<bridges.length;i++){
    const [a,b]=bridges[i]
    const mid=(a+b)*.5
    kit.update(mid)
    const span=kit.root.children[i]
    if(process.env.PROBE&&i!==0&&i!==3)continue
    assert(span.visible&&span.children.length>0)
    const pivot=roadPoint(mid)
    let low=Infinity,side=Infinity,offending=[],tri=0,plaque=false
    const curbs=new Map()
    const test=(pos,corner=false)=>{
      const {x,y,z}=pos
      let d=mid+pivot.z-z
      for(let j=0;j<4;j++){
        roadPoint(d,0,0,road)
        const az=heading(d)
        d+=(x-road.x)*Math.sin(az)-(z-road.z)*Math.cos(az)
      }
      roadPoint(d,0,0,road)
      const az=heading(d)
      const l=(x-road.x)*Math.cos(az)+(z-road.z)*Math.sin(az)
      const h=y-road.y-l*bank(d)
      // Check both edges of the curb face against the live road survey.
      // A change in bank can leave the midpoint unchanged but open a seam.
      if(corner&&Math.abs(Math.abs(l)-4.35)<.005&&Math.abs(d-Math.round(d))<.005){
        const key=Math.sign(l)*Math.round(d)
        const edge=Math.abs(h-.105)<.005?1:Math.abs(h+.074)<.005?2:0
        if(edge)curbs.set(key,(curbs.get(key)||0)|edge)
      }
      if(Math.abs(l)<4.275&&h>-.025)low=Math.min(low,h)
      if(h>=.212&&h<4.7)side=Math.min(side,Math.abs(l))
      if(h<4.7&&h>-.025&&Math.abs(l)<4.275)offending.push([d,l,h])
    }
    for(const mesh of span.children){
      assert(mesh.position.distanceTo(pivot)<.008,'Survey changed at '+a+', regenerate with art/bridges.py')
      const g=mesh.geometry,idx=g.index.array
      const {position,packedNormal,finish}=g.attributes
      assert.equal(position.count,packedNormal.count)
      assert.equal(position.count,finish.count)
      assert.equal(idx.length%3,0)
      const A=new Vector3(),B=new Vector3(),C=new Vector3(),D=new Vector3(),E=new Vector3()
      for(let k=0;k<position.count;k++){
        p.fromBufferAttribute(position,k)
        assert(Number.isFinite(p.lengthSq()))
        assert(g.boundingSphere.containsPoint(p)||g.boundingSphere.distanceToPoint(p)<.005)
        A.fromBufferAttribute(packedNormal,k)
        assert(Math.abs(A.length()-127)<1.02)
        const code=packedNormal.getW(k)
        if(code===8+i)plaque=true
        test(p.add(mesh.position),true)
      }
      tri+=idx.length/3
      for(let j=0;j<idx.length;j+=3){
        const x=idx[j],y=idx[j+1],z=idx[j+2]
        assert(Math.max(x,y,z)<position.count)
        A.fromBufferAttribute(position,x)
        B.fromBufferAttribute(position,y)
        C.fromBufferAttribute(position,z)
        if(D.subVectors(B,A).cross(E.subVectors(C,A)).lengthSq()<1e-13)broken++
        // Check long edges as well. A straight stay can take a shortcut
        // across a curved deck even when both anchor points are outside.
        for(const [u,v] of [[A,B],[B,C],[C,A]]){
          const n=Math.ceil(u.distanceTo(v)/1.07)
          for(let t=1;t<n;t++)test(p.lerpVectors(u,v,t/n).add(mesh.position))
        }
      }
    }
    for(let d=a-2;d<=b+4;d+=2){
      for(const s of [-1,1])assert.equal(curbs.get(s*d),3,'Curb survey mismatch at '+d+' on side '+s)
    }
    console.log(a,span.children.length+' blocks',tri+' tris','side '+side.toFixed(2),'overhead '+(low===Infinity?'open':low.toFixed(2)))
    if(offending.length)console.log(offending.slice(0,4))
    assert.equal(offending.length,0,'Road clearance at '+a)
    assert(plaque,'Missing enamel sign at '+a)
    assert(tri<=50000)
    maxTri=Math.max(tri,maxTri);total+=tri
  }
  assert.equal(broken,0,'Degenerate triangles')
  // Track overlapping approach windows too. This is a conservative budget
  // without frustum cuts, prior to the renderer's per-pass visibility tests.
  const ranges=new Map()
  let maxActive=0,maxCalls=0
  for(let d=0;d<=LENGTH;d++){
    kit.update(d)
    let active=0,calls=0
    for(const span of kit.root.children){
      if(!span.visible)continue
      for(const mesh of span.children){
        if(!mesh.visible)continue
        const g=mesh.geometry,draw=g.drawRange.count
        assert(draw>0&&draw<=g.index.count&&draw%3===0)
        if(!ranges.has(g))ranges.set(g,new Set())
        ranges.get(g).add(draw)
        active+=draw/3
        calls++
      }
    }
    maxActive=Math.max(maxActive,active)
    maxCalls=Math.max(maxCalls,calls)
  }
  assert(maxActive<=50000,'Too many active bridge triangles at once')
  let distant=0
  for(const [g,tiers] of ranges){
    assert(tiers.has(g.index.count),'Section never reaches full detail')
    assert(tiers.size>=2,'Missing distance detail tier')
    distant+=Math.min(...tiers)/3
  }
  console.log('Geometry verified',{total,distant,maxTri,maxActive,maxCalls,decode_ms:Math.round(elapsed)})
}
async function inspect(input){
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
  try{
    await mkdir('temp',{recursive:true})
    const width=+(process.env.W||1416),height=+(process.env.H||798)
    const p=await browser.newPage({viewport:{width,height}})
    const errors=[]
    if(process.env.PROBE)await p.route('**/models/bridges.bin',r=>r.fulfill({path:'temp/bridge-probe.bin',contentType:'application/octet-stream'}))
    p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,2400));if(m.type()==='error')errors.push(m.text())})
    p.on('pageerror',m=>{console.warn(m);errors.push(String(m))})
    await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
    await p.waitForFunction(()=>window.ready,{},{timeout:65000})
    assert(await p.evaluate(()=>game.scene.children.some(o=>o.name==='I ponti')),'Bridge kit missing from scene')
    // Inspection-only orbit for examining arches and bearings from the lake.
    // The in-game camera is confined to the road for ordinary photo mode.
    if(input.some(token=>+token.split(',')[4]>20)){
      await p.evaluate(async()=>{
        const {heading}=await import('/src/route.js')
        const defaultPosition=game.positionCamera
        game.positionCamera=function(s,orbit){
          defaultPosition.call(this,s,orbit)
          if(!(orbit?.radius>20))return
          const t=heading(+s.d)+orbit.azimuth
          const length=orbit.radius*Math.cos(orbit.pitch)
          const cam=this.camera,center=this.car.position.clone()
          center.y+=orbit.height
          cam.position.copy(center)
          cam.position.y+=orbit.radius*Math.sin(orbit.pitch)
          cam.position.x-=Math.sin(t)*length
          cam.position.z+=Math.cos(t)*length
          cam.lookAt(center)
          cam.fov=orbit.fov
          cam.updateProjectionMatrix();cam.updateMatrixWorld()
          this.u.eyePos.value.copy(cam.position)
        }
      })
    }
    for(const token of input){
      const [m,light,cam,angle,radius,tilt]=token.split(',')
      const info=await p.evaluate(({m,light,cam,angle,radius,tilt})=>{
        const orbit=angle?{azimuth:+angle,height:.84,radius:+radius||6.48,pitch:tilt?+tilt:.221,fov:32}:null
        show(+m,light==='s'?'sunset':'afternoon',+cam||0,orbit)
        return [game.r.info.render.calls,game.r.info.render.triangles]
      },{m,light,cam,angle,radius,tilt})
      console.log(token,...info)
      await p.waitForTimeout(170)
      await p.screenshot({path:'temp/bridge'+token+'.png',timeout:16000})
      if(errors.length)break
    }
    assert.equal(errors.length,0)
  }finally{await browser.close()}
}
const args=process.argv.slice(2)
if(!args.length)await verify()
else await inspect(args)
