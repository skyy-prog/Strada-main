// Run from the game root. No arguments verifies the geometry and all
// distance tiers offline. For bounded Chrome stills, pass stations, e.g.
// node tools/check-tunnels.mjs 1433 1492,s 16411,,4 23123,s,3,-2
// A token is distance[,sunset=s[,camera[,lateral[,azimuth,radius,pitch]]]].
import {readFile,mkdir} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {Vector3} from 'three'
import {tunnels,roadPoint,bank,heading,LENGTH,CHUNK} from '../src/route.js'
import {roadData} from '../src/road.js'
import {readTunnelSurvey} from '../src/tunnels.js'
import {tunnelLampColors} from '../src/tunnels-light.js'

const probe=process.env.PROBE
async function verify(){
  const raw=gunzipSync(await readFile(probe?'temp/tunnel-probe.bin':'public/models/tunnels.bin'))
  const start=performance.now()
  const kit=readTunnelSurvey(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length))
  const elapsed=performance.now()-start
  let total=0,lenses=0,broken=0
  const road=new Vector3(),p=new Vector3(),n=new Vector3()
  for(let i=0;i<tunnels.length;i++){
    const [a,b]=tunnels[i]
    const group=kit.root.children[i]
    if(probe&&!group.children.length)continue
    kit.update((a+b)*.5)
    assert(group.visible&&group.children.length>0)
    const fixtures=new Map(),edges=new Set(),violations=[]
    let overhead=Infinity,wall=Infinity,triangles=0,sign=false,exit=false,phone=false
    const test=(point,d,hill=false)=>{
      for(let j=0;j<3;j++){
        roadPoint(d,0,0,road)
        const az=heading(d)
        d+=(point.x-road.x)*Math.sin(az)-(point.z-road.z)*Math.cos(az)
      }
      roadPoint(d,0,0,road)
      const az=heading(d)
      const lateral=(point.x-road.x)*Math.cos(az)+(point.z-road.z)*Math.sin(az)
      const x=Math.abs(lateral),h=point.y-road.y-lateral*bank(d)
      if(hill&&(d<a-3.99||d>b+3.99))return
      if(x<4.3&&h>-.022)overhead=Math.min(overhead,h)
      if(h>=0.&&h<=4.7)wall=Math.min(wall,x)
      if(h<4.7&&h>-.022&&x<4.3&&violations.length<8)violations.push([d,x,h,hill?'terrain':'mesh'])
    }
    const A=new Vector3(),B=new Vector3(),C=new Vector3(),D=new Vector3(),E=new Vector3()
    const sample=(u,v,d0,d1,hill=false)=>{
      if(hill&&(d0<a-6||d0>b+6))return
      const count=Math.ceil(u.distanceTo(v)/.97)
      for(let k=1;k<count;k++)test(p.lerpVectors(u,v,k/count),d0+(d1-d0)*k/count,hill)
    }
    for(const mesh of group.children){
      const g=mesh.geometry
      const {position,packedNormal,survey,finish,metres}=g.attributes
      const index=g.index.array
      for(const field of [packedNormal,survey,finish,metres])assert.equal(position.count,field.count)
      assert.equal(index.length%3,0)
      triangles+=index.length/3
      for(let k=0;k<position.count;k++){
        p.fromBufferAttribute(position,k)
        n.fromBufferAttribute(packedNormal,k)
        assert(Number.isFinite(p.lengthSq())&&g.boundingBox.containsPoint(p))
        assert(Math.abs(n.length()-127)<1.02,'Invalid normal')
        const kind=packedNormal.getW(k)%32
        if(kind===12+i)sign=true
        if(kind===22)exit=true
        if(kind===23)phone=true
        const l=survey.getX(k)/1024,d=a+survey.getY(k)/64,h=survey.getZ(k)/1024
        if(Math.abs(Math.abs(l)-4.35)<.001&&Math.abs(h-.22)<.001)edges.add(Math.sign(l)*Math.round(d))
        p.add(mesh.position)
        assert(roadPoint(d,l,h,road).distanceTo(p)<.016,'Bad survey at '+d)
        if(kind===28&&Math.abs(h-6.28)<.002){
          const lamp=Math.floor(d/8)*8+4
          const key=lamp*Math.sign(l)
          const light=fixtures.get(key)||new Set()
          assert(Math.abs(Math.abs(l)-2.42)>.141&&Math.abs(Math.abs(l)-2.42)<.143)
          assert(Math.abs(Math.abs(d-lamp)-1.13)<.006)
          light.add([Math.sign(d-lamp),Math.sign(Math.abs(l)-2.42)].join(','))
          fixtures.set(key,light)
          for(let j=0;j<3;j++)assert(Math.abs(finish.array[k*4+j]/255-tunnelLampColors[i][j])<.003)
        }
        test(p,d)
      }
      for(let j=0;j<index.length;j+=3){
        const x=index[j],y=index[j+1],z=index[j+2]
        assert(Math.max(x,y,z)<position.count)
        A.fromBufferAttribute(position,x).add(mesh.position)
        B.fromBufferAttribute(position,y).add(mesh.position)
        C.fromBufferAttribute(position,z).add(mesh.position)
        if(D.subVectors(B,A).cross(E.subVectors(C,A)).lengthSq()<1.e-13)broken++
        const tx=a+survey.getY(x)/64,ty=a+survey.getY(y)/64,tz=a+survey.getY(z)/64
        sample(A,B,tx,ty);sample(B,C,ty,tz);sample(C,A,tz,tx)
      }
    }
    // Verify the live road mesh too. A change to the hillside cuts should
    // not raise terrain through a footway or into the lane at a portal.
    for(let d=Math.floor((a-4)/CHUNK)*CHUNK;d<=b+4;d+=CHUNK){
      const hill=roadData(d).find(part=>part.name==='hill').packet
      const {position,uv,index}=hill
      for(let j=0;j<index.length;j+=3){
        const x=index[j],y=index[j+1],z=index[j+2]
        if(Math.min(Math.abs(uv[2*x]),Math.abs(uv[2*y]),Math.abs(uv[2*z]))>6.25)continue
        const tx=uv[x*2+1],ty=uv[y*2+1],tz=uv[z*2+1]
        A.fromArray(position,3*x);B.fromArray(position,3*y);C.fromArray(position,3*z)
        if(tx>=a-4&&tx<=b+4&&Math.abs(uv[x*2])<=6.25){
          const height=A.y-roadPoint(tx,uv[x*2],0,road).y
          assert(height<-.06,'Cut intersects service path at '+tx)
        }
        test(A,tx,true);sample(A,B,tx,ty,true);sample(B,C,ty,tz,true);sample(C,A,tz,tx,true)
      }
    }
    for(let d=a;d<=b;d+=2)for(const s of [-1,1])assert(edges.has(s*d),'Missing curb at '+d)
    for(let d=a+4;d<b;d+=8)for(const s of [-1,1])assert.equal(fixtures.get(d*s)?.size,4,'Lens at '+d)
    assert.equal(fixtures.size,(b-a)/4)
    assert(sign&&exit&&phone,'Missing signage at '+a)
    console.log(a,group.children.length+' blocks',triangles+' tris',fixtures.size+' lamps','wall '+wall.toFixed(3),'height '+overhead.toFixed(3))
    if(violations.length)console.log(violations)
    assert.equal(violations.length,0,'Lane intrusion at '+a)
    // Each two-metre chord can shorten the 4.35m curb radius by a few mm.
    assert(wall>=4.33&&wall<=4.36,'Unexpected curb clearance at '+a)
    assert(overhead>5.6&&overhead<7,'Unexpected overhead clearance at '+a)
    total+=triangles;lenses+=fixtures.size
  }
  assert.equal(broken,0,'Degenerate triangles')
  let peak=0,calls=0
  const levels=new Map()
  for(let d=0;d<=LENGTH;d++){
    kit.update(d)
    let drawn=0,commands=0
    for(const group of kit.root.children)if(group.visible)for(const mesh of group.children){
      if(!mesh.visible)continue
      const g=mesh.geometry
      const count=g.drawRange.count
      assert(count>0&&count<=g.index.count&&count%3===0)
      if(!levels.has(g))levels.set(g,new Set())
      levels.get(g).add(count)
      drawn+=count/3;commands++
    }
    peak=Math.max(peak,drawn);calls=Math.max(calls,commands)
  }
  for(const [g,tiers] of levels){
    assert(tiers.has(g.index.count),'Section never reaches full detail')
    assert(tiers.size>=2,'Missing distance detail tier')
  }
  assert(peak<50000,'Excessive tunnel detail')
  console.log('Geometry verified',{total,lenses,peak,calls,decode_ms:Math.round(elapsed)})
}

async function capture(tokens){
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
  try{
    await mkdir('temp',{recursive:true})
    const width=+(process.env.W||1280),height=+(process.env.H||720)
    const page=await browser.newPage({viewport:{width,height}})
    const errors=[]
    if(probe)await page.route('**/models/tunnels.bin',r=>r.fulfill({path:'temp/tunnel-probe.bin',contentType:'application/octet-stream'}))
    page.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,3200));if(m.type()==='error')errors.push(m.text())})
    page.on('pageerror',m=>{console.warn(m);errors.push(String(m))})
    await page.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
    await page.waitForFunction(()=>window.ready,{},{timeout:65000})
    assert(await page.evaluate(()=>window.game.scene.children.some(o=>o.name==='Gallerie')),'Tunnel kit missing from scene')
    for(const token of tokens){
      assert(/^\d+(?:\.\d+)?(?:,(?:s|-?\d*\.?\d*)?){0,6}$/.test(token))
      const report=await page.evaluate(token=>{
        const [distance,light,cam,side,angle,radius,tilt]=token.split(',')
        const orbit=angle?{azimuth:+angle,height:.84,radius:+radius||6.48,pitch:tilt?+tilt:.221,fov:32}:null
        show(+distance,light==='s'?'sunset':'afternoon',+cam||0,orbit,side?+side:1.38)
        return [game.r.info.render.calls,game.r.info.render.triangles]
      },token)
      console.log(token,...report)
      await page.waitForTimeout(140)
      await page.screenshot({path:'temp/tunnel'+token+'.png',timeout:16000})
      if(errors.length)break
    }
    assert.equal(errors.length,0)
  }finally{await browser.close()}
}
const args=process.argv.slice(2)
if(!args.length)await verify()
else await capture(args)
