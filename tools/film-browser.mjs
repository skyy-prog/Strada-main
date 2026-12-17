// Called through Playwright in an isolated copy of the actual offline build.
// No changes to the game, no HUD capture and no real time screen recording.
export function director(){
  const {game:g,app,state:s}=window
  app.saving=true
  app.still=true
  const gl=g.r.getContext()
  const info=gl.getExtension('WEBGL_debug_renderer_info')
  const camera=g.positionCamera
  const expose=g.optics.expose
  const cockpitReflect=g.cockpit.reflect
  let cue,pose,sub=0,n=1,buffer
  const opponents=new Map()
  // The lens moves round an ellipse. The optical axis is translated back
  // on the focus plane. No blur filter is applied to the finished image.
  const offsets=[0,.5,.75,.25,.375,.875,.625,.125]
  g.positionCamera=function(s,orbit){
    if(!cue||!pose)return camera.call(g,s,orbit)
    const cam=g.camera
    if(pose.interior){
      camera.call(g,s,null)
      const root=g.cockpit.root
      cam.position.fromArray(pose.eye).applyQuaternion(root.quaternion).add(root.position)
      cam.rotation.set(...pose.angles,'YXZ')
      cam.quaternion.premultiply(root.quaternion)
      cam.near=.042
    }else{
      g.incident=false;g.car.visible=true
      g.cockpit.root.visible=false
      if(cam.view?.enabled)cam.clearViewOffset()
      cam.near=pose.focus<1.6?.066:pose.focus>18?.422:.153
      cam.position.fromArray(pose.eye)
      cam.up.set(0,1,0)
      cam.lookAt(...pose.aim)
      cam.rotateZ(pose.roll)
    }
    cam.fov=pose.fov
    cam.updateProjectionMatrix()
    if(n>1&&pose.stop>0){
      const theta=(sub*2.39996323+.332)
      const radius=Math.min(.022,cam.getFocalLength()*.001/(2*pose.stop))*Math.sqrt(offsets[sub%8]+.027)
      const x=Math.cos(theta)*radius,y=Math.sin(theta)*radius
      cam.translateX(x);cam.translateY(y)
      const m=cam.projectionMatrix.elements
      m[8]-=m[0]*x/pose.focus
      m[9]-=m[5]*y/pose.focus
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
    }
    cam.updateMatrixWorld()
    g.u.eyePos.value.copy(cam.position)
  }
  g.optics.expose=function(cam,car,time,reset){
    // Each frame has a new exposure. The per-shot render never depends on
    // how much time Chrome or the encoder took to finish the previous one.
    expose.call(this,cam,car,time,reset,true,false,sub)
  }
  g.cockpit.reflect=function(r,scene,s,car,force){
    return cockpitReflect.call(this,r,scene,s,car,force||!sub)
  }
  async function setShot({shot,quality,model,width,height,paint,design}){
    cue=shot
    opponents.clear()
    if(shot.crash)g.crashes.jobs.fallback()
    app.hud.root.hidden=true
    app.restart(0,'drive')
    await app.select(model)
    Object.assign(app.prefs,{weather:shot.weather,camera:shot.interior?4:0,sky:shot.sky,car:model,
      quality,traffic:false,motion:false,muted:true,hands:true,imperial:true})
    app.prefs.paints[model]=paint
    app.prefs.designs[model]=design
    app.applyDesign()
    app.restart(shot.d,'drive')
    g.resize(width*height)
    if(gl.drawingBufferWidth!==width||gl.drawingBufferHeight!==height)throw Error('Export size mismatch')
    g.force=true
    if(!buffer||buffer.byteLength!==width*height*4)buffer=new Uint8Array(width*height*4)
    app.hud.root.hidden=true
    return {fidelity:g.view.label,probe:g.cubeTarget.width,mirror:g.mirrorTex.width}
  }
  async function frame({samples,post,frame,still}){
    if(app.lost||gl.isContextLost())throw Error('Lost graphics context')
    n=samples.length
    // All six paint directions must show the same stretch of road.
    g.probeMark=-Infinity
    if(still)g.force=true
    for(sub=0;sub<n;sub++){
      const data=samples[sub]
      pose=data.cam
      const {gridCars,railRecord,...body}=data.state
      Object.assign(s,body)
      if(gridCars){
        s.nearby=gridCars.map(car=>{
          if(!opponents.has(car.grid))opponents.set(car.grid,{})
          return Object.assign(opponents.get(car.grid),car)
        })
      }
      if(railRecord&&railRecord.revision!==s.rails.revision){
        s.rails.nodes=new Map(railRecord.nodes)
        s.rails.revised=new Map(railRecord.revised)
        s.rails.revision=railRecord.revision
      }
      for(const hit of data.impacts||[]){
        g.crashes.impact(hit)
        g.cockpit.impact?.(hit)
      }
      if(!cue.ignition)s.lamps=1
      const orbit=pose.interior?null:{azimuth:0,radius:5,pitch:.1,fov:pose.fov}
      g.draw(s,s.time,orbit,true)

    }
    if(g.nature.overflow)throw Error('Visibility budget '+g.nature.overflow)
    if(still)return g.canvas.toDataURL('image/png').split(',')[1]
    gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,buffer)
    const code=gl.getError()
    if(code!==gl.NO_ERROR)throw Error('Frame read '+code)
    const r=await fetch(post+'/'+frame,{method:'POST',body:buffer,cache:'no-store',credentials:'omit'})
    if(!r.ok)throw Error('Encoder did not accept frame '+frame)
    return {calls:g.r.info.render.calls,tris:g.r.info.render.triangles,
      ...(cue.crash?{dented:!!g.crashes.player?.damaged,fire:!!g.crashes.fire,wear:s.bodyWear,rail:s.rails.revision}: {})}
  }
  window.film={setShot,frame}
  return {gpu:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'Unknown',startupMs:Math.round(performance.now()),programs:g.r.info.programs.length}
}
