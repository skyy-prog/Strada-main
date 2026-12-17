// Playwright runs a short bounded photometric and frame-time survey. Do
// not use --disable-frame-rate-limit; the target is delivery to the screen.
import {chromium} from 'playwright'
import {writeFile,mkdir} from 'node:fs/promises'
import os from 'node:os'
const width=Number(process.env.W||1580),height=Number(process.env.H||890)
const frames=Number(process.env.FRAMES||72)
const samples=process.argv.slice(2)
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const label=process.env.NAME||'profile'
const args=['--enable-gpu','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']
if(process.env.STAGES)args.push('--enable-webgl-developer-extensions')
const browser=await chromium.launch({channel:process.env.CHANNEL||'chrome',headless:true,args})
const errors=[]
const totals={cpu:os.cpus()[0].model,version:browser.version(),freeMemoryGB:os.freemem()/2**30,views:[],errors}
try{
  const p=await browser.newPage({viewport:{width,height}})
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  p.on('pageerror',m=>errors.push(String(m)))
  const host=process.env.HOST||'http://127.0.0.1:5183/'
  await p.goto(host+'?test=1',{timeout:95000})
  await p.waitForFunction(()=>window.ready,{},{timeout:125000})
  const header=await p.evaluate(()=>{
    const r=game.r,gl=r.getContext()
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer:debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      timer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
      cores:navigator.hardwareConcurrency,
      initMs:Math.round(performance.now())
    }
  })
  Object.assign(totals,header);console.log({...totals,views:undefined,errors:undefined})
  for(const spec of samples.length?samples:['0,.82','3910,.82','8964,.82','17079,.82']){
    const report=await p.evaluate(async({spec,frames,stages})=>{
      const g=window.game,s=window.state,r=g.r,gl=r.getContext(),app=window.app
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const [d='0',q='1',view='0',filter='',car='0',weather='0']=spec.split(',')
      if(g.car.data.id!==+car)await g.changeCar(+car)
      g.scale=+q;g.nature.density=Math.max(.68,+q);g.resize()
      g.rig.weather=+weather
      window.show(+d,'journey',+view)
      s.vel=27;s.toggleCruise()
      const clocks={},pending=[],interruptions=[]
      let bad=false
      const add=(name,num)=>{(clocks[name]??=[]).push(num)}
      function start(name){
        const id=gl.createQuery()
        gl.beginQuery(ext.TIME_ELAPSED_EXT,id)
        pending.push([name,id])
      }
      function read(){
        if(!ext)return
        if(gl.getParameter(ext.GPU_DISJOINT_EXT))bad=true
        while(pending.length&&gl.getQueryParameter(pending[0][1],gl.QUERY_RESULT_AVAILABLE)){
          const [name,id]=pending.shift()
          if(!bad)add('gpu.'+name,gl.getQueryParameter(id,gl.QUERY_RESULT)/1e6)
          gl.deleteQuery(id)
        }
      }
      function label(){
        const t=r.getRenderTarget()
        if(t===g.mirrorTex)return 'mirror'
        if(t===g.mainTarget)return 'main'
        if(t===g.cubeTarget)return 'cube'
        if(t===g.shadowTex)return 'shadow'
        if(t===g.optics.current)return 'resolve'
        if(t===g.optics.light)return 'bright'
        if(t===g.optics.scatter)return 'scatter'
        if(t===g.optics.localAir)return 'occlusion'
        if(t===g.basin.target)return 'lake'
        return t?'aux':'final'
      }
      let active=false
      const origRender=r.render,origRef=g.reflections,origMirror=g.mirror,origAir=g.optics.finish
      const oldForest=g.nature.root.visible
      if(filter.includes('static')){g.reflections=()=>{};g.mirror=()=>{}}
      if(filter.includes('noMirror'))g.mirror=()=>{}
      if(filter.includes('noCube'))g.reflections=()=>{}
      if(filter.includes('bare'))g.nature.root.visible=false
      if(filter.includes('noPost'))g.optics.finish=()=>r.setRenderTarget(null)
      if(stages)r.render=function(scene,camera){
        if(!active)return origRender.call(this,scene,camera)
        const key=label(),now=performance.now()
        if(ext)start(key)
        const tri=r.info.render.triangles
        origRender.call(this,scene,camera)
        if(ext)gl.endQuery(ext.TIME_ELAPSED_EXT)
        add('cpu.'+key,performance.now()-now)
        add('tri.'+key,r.info.render.triangles-tri)
      }
      const raf=()=>new Promise(requestAnimationFrame)
      let then=await raf(),wall=performance.now(),instrumented=0
      const warm=31
      let passed=0
      for(let i=0;i<frames+warm;i++){
        const stamp=await raf()
        active=i>=warm
        const elapsed=stamp-then
        if(active){add('frame',elapsed);passed+=elapsed}
        const mark=performance.now()
        if(elapsed>80||mark-wall>80)interruptions.push({i,d:s.d.toFixed(1),elapsed:elapsed.toFixed(1),time:(mark-wall).toFixed(1),oldCPU:instrumented.toFixed(1),dom:document.visibilityState,focus:document.hasFocus()})
        wall=mark
        then=stamp
        const startCPU=performance.now()
        if(ext&&!stages&&active)start('frame')
        for(let j=0;j<2;j++)s.tick()
        if(!app.hud.root.hidden)app.hud.update(s,stamp,60)
        g.draw(s,s.time)
        if(ext&&!stages&&active)gl.endQuery(ext.TIME_ELAPSED_EXT)
        if(active){
          instrumented=performance.now()-startCPU
          add('cpu',instrumented)
          add('tri',r.info.render.triangles);add('calls',r.info.render.calls)
        }
        read()
      }
      active=false
      for(let i=0;i<7&&pending.length;i++){await raf();read()}
      for(const [,id] of pending)gl.deleteQuery(id)
      r.render=origRender;g.reflections=origRef;g.mirror=origMirror;g.optics.finish=origAir
      g.nature.root.visible=oldForest
      const output={}
      const pct=(a,r)=>a[Math.min(a.length-1,Math.floor(a.length*r))]
      const round=n=>Math.round(n*100)/100
      for(const [name,v] of Object.entries(clocks)){
        v.sort((a,b)=>a-b)
        output[name]={n:v.length,avg:round(v.reduce((a,b)=>a+b)/v.length),
          p50:round(pct(v,.5)),p90:round(pct(v,.90)),p99:round(pct(v,.99))}
      }
      return {spec,pixels:[gl.drawingBufferWidth,gl.drawingBufferHeight],fps:round(frames*1000/passed),...output,
        programs:r.info.programs.length,resources:{...r.info.memory},heapMB:Math.round(performance.memory?.usedJSHeapSize/2**20),
        interruptions,glError:gl.getError(),disjoint:bad,pending:pending.length}
    },{spec,frames,stages:!!process.env.STAGES})
    console.log(JSON.stringify({spec,px:report.pixels,fps:report.fps,frame:report.frame,cpu:report.cpu,tri:report.tri.avg,calls:report.calls.avg,heap:report.heapMB,gpu:report['gpu.frame'],err:report.glError}))
    totals.views.push(report)
    if(process.env.SHOTS)await p.screenshot({path:'temp/'+label+'-'+spec+'.png'})
    await pause(350)
  }
  if(errors.length){console.error(errors);process.exitCode=1}
}finally{
  await browser.close()
  await mkdir('temp',{recursive:true})
  await writeFile('temp/'+label+'.json',JSON.stringify(totals,null,2))
}
