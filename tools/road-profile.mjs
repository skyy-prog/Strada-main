// Opt-in local diagnostics. No prototype changes or extra GL calls ship
// with the game. With timer queries, measurements are collected after a
// full batch to avoid serialising CPU/GPU work on the measured frames.
export async function inspectDrive({steps,scale,details=false,variant='base',fixed}){
  const {game:g,app,state:s}=window
  const r=g.r,gl=r.getContext()
  const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  app.saving=true
  const adaptive=variant.includes('adaptive')
  const mirror=g.view.mirror||(scale>.93?.463:.354)
  g.reconstruct=variant.includes('recon')
  g.setFidelity(g.view,scale,adaptive?Math.min(mirror,.219+scale*.363):mirror,adaptive)
  g.reflectionCrop=!variant.includes('nocrop')
  g.bodyDepth=!variant.includes('skipZ')
  g.cabinDepth=!variant.includes('noCabin')
  g.mergeStrips=!variant.includes('noMerge')
  g.longRails=!variant.includes('heavyrails')
  g.interleave=!variant.includes('frequent')
  const queue=[],frames=[],census={},events=[]
  const draw=r.render,buffer=r.renderBufferDirect
  const passName=(o,cam)=>{
    if(cam===g.camera)return 'main'
    if(cam===g.shadowCamera)return 'sun'
    if(cam===g.basin.cam)return 'lake'
    if(cam===g.cockpit?.sunMap?.camera)return 'interiorLight'
    if(cam===g.mirrorCamera)return 'puddle'
    if(cam===g.optics.camera)return ['resolve','glow','scatter','final','local'][g.optics.passes.indexOf(o)]||'post'
    if(r.getRenderTarget()===g.cubeTarget)return 'paint'
    return 'mirror'
  }
  s.d=fixed;s.time=17.213
  g.force=true
  const culling=g.nature.groveView
  const was=culling?.enabled
  if(culling)culling.enabled=!variant.includes('whole')
  let event,phase,probe,index,span
  function groupOf(obj,mat){
    if(obj.name==='stoneZ')return 'stoneZ'
    for(let o=obj;o&&o!==g.scene;o=o.parent){
      if(o===g.car||o===g.lampGlass.root)return 'hero'
      if(o===g.cockpit.root)return mat.transparent?'glass':'cabin'
      if(o===g.stage)return obj.name||'works'
      if(o===g.nature.root){
        if(mat===g.nature.mat){
          if(obj===g.nature.sets[17])return 'distant'
          const i=g.nature.sets.findIndex((o,k)=>o===obj||culling?.streams[k]?.mesh===obj)
          if(i>=11&&i<=16)return 'shrubs'
          return 'trees'
        }
        if(mat===g.nature.rock)return 'rocks'
        return 'close'
      }
      if(o===g.sky)return 'sky'
      if(o===g.basin.root)return 'basin'
      if(o===g.riva.root)return 'coast'
      if(o===g.ivy.root||o===g.sprigs.root||o===g.understory.root)return 'detail'
    }
    return 'others'
  }
  function mark(name){
    if(span?.event.pass===name)return
    if(span){
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      span.event.cpu=performance.now()-span.event.start
      span.event.calls=r.info.render.calls-span.event.calls
      span.event.tris=r.info.render.triangles-span.event.tris
      queue.push([span.event,span.q])
      events.push(span.event)
      span=null
    }
    if(!name)return
    const q=gl.createQuery()
    span={event:{pass:name,index,start:performance.now(),calls:r.info.render.calls,tris:r.info.render.triangles},q}
    gl.beginQuery(timer.TIME_ELAPSED_EXT,q)
  }
  r.renderBufferDirect=function(cam,scene,geometry,material,obj,group){
    if(details&&timer&&phase==='main')mark(groupOf(obj,material))
    if(probe){
      let label=obj.name||obj.parent?.name||material.name||('shader '+material.id)
      if(!label||label.startsWith('shader '))label=obj.parent?.parent?.name||label
      const root=phase+'/'+label
      const c=census[root]??={calls:0,tris:0}
      const count=Math.min(geometry.drawRange.count,geometry.index?.count||geometry.attributes.position.count)
      c.calls++
      c.tris+=Math.round((obj.isInstancedMesh?obj.count:1)*count/3)
    }
    return buffer.call(this,cam,scene,geometry,material,obj,group)
  }
  r.render=function(o,c,...args){
    phase=passName(o,c)
    const result={pass:phase,ms:null,start:performance.now(),index}
    const q=timer&&(!details||phase!=='main')?gl.createQuery():null
    if(q)gl.beginQuery(timer.TIME_ELAPSED_EXT,q)
    const info=r.info.render
    const a=info.calls,b=info.triangles
    draw.call(this,o,c,...args)
    if(q){gl.endQuery(timer.TIME_ELAPSED_EXT);queue.push([result,q])}
    if(span)mark(null)
    result.calls=info.calls-a;result.tris=info.triangles-b
    result.cpu=performance.now()-result.start
    events.push(result)
  }
  const pause=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  try{
    for(index=-3;index<steps;index++){
      probe=index<0
      if(index===0&&!details)r.renderBufferDirect=buffer
      event={index}
      const start=performance.now()
      s.time+=1/60;s.d+=.465
      g.draw(s,s.time,null,false)
      event.cpu=performance.now()-start
      event.tris=r.info.render.triangles
      event.calls=r.info.render.calls
      event.start=start
      frames.push(event)
      await pause()
    }
    gl.flush()
    const start=performance.now()
    while(queue.length&&!gl.getQueryParameter(queue.at(-1)[1],gl.QUERY_RESULT_AVAILABLE)&&performance.now()-start<5500)await pause()
    const disjoint=timer&&gl.getParameter(timer.GPU_DISJOINT_EXT)
    for(const [result,q] of queue){
      if(!disjoint&&gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))result.ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6
      gl.deleteQuery(q)
    }
    const stats={}
    for(const e of events)if(e.index>=0){
      const o=stats[e.pass]??={cpu:0,gpu:0,calls:0,tris:0}
      o.cpu+=e.cpu;o.gpu+=e.ms||0;o.calls+=e.calls;o.tris+=e.tris
    }
    for(const o of Object.values(stats))for(const k of Object.keys(o))o[k]=+(o[k]/steps).toFixed(3)
    return {timer:!!timer,disjoint,frames,events,census,stats,scale,reflect:[g.mirrorTex.width,g.mirrorTex.height,g.mirrorTex.scissor.w],shadow:g.shadowTex.width}
  }finally{r.render=draw;r.renderBufferDirect=buffer;if(culling)culling.enabled=was}
}
