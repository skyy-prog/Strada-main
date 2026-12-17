/**
 * Finite Chrome inspection. Start the project's dev server before running.
 * Each argument is car,distance,sky,kmh,steer,damage,rain,time.
 * Example: node tools/check-cockpit.mjs 0,0,a,118,.03 1,9850,s 2,11280,a
 * HANDS=1 enables driving gloves, PROFILE=1 times four draws.
 * The editable Blender instruments use tools/cockpit-layout.mjs independently.
 */
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
await mkdir('temp',{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding'
]})
const width=Number(process.env.W||1580),height=Number(process.env.H||890)
const opts={hands:process.env.HANDS==='1',hud:process.env.HUD==='1'}
const tag=(process.env.TAG||'').replace(/[^A-Za-z0-9_-]/g,'')
let failed=false
try{
  const p=await browser.newPage({viewport:{width,height}})
  // Keep the inspected version stable when other project modules are edited.
  await p.routeWebSocket(/^ws:\/\/(localhost|127\.0\.0\.1):\d+\//,()=>{})
  p.on('console',m=>{
    if(m.type()==='error')failed=true
    if(!m.text().includes('vite'))console.log(m.text().slice(0,2000))
  })
  p.on('pageerror',m=>{failed=true;console.error(m)})
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:90000})
  const requests=process.argv.slice(2)
  for(const arg of requests.length?requests:['0,0,a,118,0','1,10028,s,167,.04','2,580,a,89,-.026']){
    const [id,d,style,kmh,steer,damage,rain,at]=arg.split(',')
    assert.match(id,/^[012]$/)
    const result=await p.evaluate(async({id,d,style,kmh,steer,damage,rain,at,opts})=>{
      const g=window.game,s=window.state
      if(g.car.data.id!==+id)await g.changeCar(+id)
      g.cockpit.repair()
      g.cockpit.hands=opts.hands
      g.cockpit.imperial=style==='i'
      g.u.rain??={value:0}
      g.u.rain.value=Number(rain||0)
      window.show(+d,style==='s'?'sunset':'afternoon',4)
      if(kmh!==undefined||steer||damage){
        s.vel=Number(kmh||0)/3.6
        s.gear=s.vel<0?-1:Math.max(1,Math.min(6,Math.ceil(Math.abs(s.vel)/13.5)))
        s.steer=Number(steer||0)
        s.rpm=Math.min(s.maxRPM,Math.max(917,Math.abs(s.setRatio(true))))
        s.time=Number(at||1.02)
        s.runTime=17.265+s.time
        s.throttle=.937
        s.driveLoad=.842
        s.damage=Number(damage||0)
        s.bodyWear=s.damage
        if(s.damage){
          s.contact={point:[-.79,.603,-2.14],normal:[-.41,0,-.911],side:-1,deltaV:s.damage*15.3}
          g.cockpit.impact(s.contact)
        }
        g.draw(s,s.time)
        g.draw(s,s.time)
      }
      if(!opts.hud)for(const e of document.querySelectorAll('body>*'))if(!e.contains(g.canvas))e.hidden=true
      const meshes=[]
      g.cockpit.root.traverse(o=>{if(o.isMesh&&o.visible)meshes.push(o)})
      const u=meshes[0].material.uniforms
      const stats={
        active:g.cockpit.root.visible,body:g.car.visible,near:g.camera.near,
        draws:meshes.length,layers:meshes.every(o=>o.layers.mask===4),
        tris:meshes.reduce((a,m)=>a+m.geometry.index.count/3,0),
        steer:meshes[1].rotation.z,wiper:u.sweep.value,cracks:u.cracks.value,
        folded:Math.max(u.foldA.value.y,u.foldB.value.y),rev:u.revs.value,
        glError:g.r.getContext().getError()
      }
      return {stats}
    },{id,d,style,kmh,steer,damage,rain,at,opts})
    const t=result.stats
    console.log(arg,t)
    assert(t.active&&!t.body&&t.layers&&Math.abs(t.near-.077)<.00001)
    assert(t.tris<65000)
    assert.equal(t.draws,opts.hands?4:3)
    assert.equal(t.glError,0)
    if(+steer)assert.equal(Math.sign(t.steer),-Math.sign(+steer))
    if(+damage>.58)assert(t.cracks&&t.folded>0)
    if(!+damage)assert(!t.cracks&&!t.folded)
    await p.waitForTimeout(140)
    await p.screenshot({path:'temp/cockpit'+tag+id+'.png',timeout:30000})
  }
  const audit=await p.evaluate(async profile=>{
    const g=window.game,gl=g.r.getContext(),r=g.r
    const shaderWarnings=[]
    for(const p of r.info.programs){
      const log=gl.getProgramInfoLog(p.program)
      if(!log)continue
      const ours=gl.getAttachedShaders(p.program).some(sh=>gl.getShaderSource(sh).includes('movePanel'))
      if(ours)shaderWarnings.push(log.slice(0,300))
    }
    const ext=profile&&gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const cost=[]
    if(ext&&!gl.getParameter(ext.GPU_DISJOINT_EXT)){
      // Isolated cabin draw only. Avoid synchronous GPU readback.
      const prior=r.getRenderTarget()
      const queries=[]
      r.setRenderTarget(g.mainTarget)
      for(let i=0;i<4;i++){
        const query=gl.createQuery()
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query)
        r.render(g.cockpit.root,g.camera)
        gl.endQuery(ext.TIME_ELAPSED_EXT)
        queries.push(query)
      }
      r.setRenderTarget(prior)
      for(let i=0;i<15&&!gl.getQueryParameter(queries[3],gl.QUERY_RESULT_AVAILABLE);i++){
        await new Promise(resolve=>requestAnimationFrame(resolve))
      }
      for(const q of queries){
        if(!gl.getParameter(ext.GPU_DISJOINT_EXT)&&gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)){
          cost.push(+(gl.getQueryParameter(q,gl.QUERY_RESULT)*.000001).toFixed(3))
        }
        gl.deleteQuery(q)
      }
    }
    g.cockpit.repair()
    const units=g.cockpit.root.children[0].material.uniforms
    const cleared=!units.cracks.value&&!units.foldA.value.y&&!units.foldB.value.y
    g.camIndex=0
    g.positionCamera(window.state,null)
    return {shaderWarnings,cost,cleared,exterior:g.car.visible&&!g.cockpit.root.visible,near:g.camera.near}
  },process.env.PROFILE==='1')
  console.log('Audit',audit)
  assert(audit.cleared&&audit.exterior&&audit.near>.1)
  assert.equal(audit.shaderWarnings.length,0)
}finally{await browser.close()}
if(failed)process.exitCode=1
