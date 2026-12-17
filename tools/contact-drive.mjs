// Exercise the wet and dry effects with deterministic timed positions. Use
// the production physics suite for collisions, this tool inspects the image.
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
const errors=[]
const w=Number(process.env.W||1376),h=Number(process.env.H||774)
await mkdir('temp/trails',{recursive:true})
try{
  const p=await browser.newPage({viewport:{width:w,height:h}})
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  p.on('pageerror',m=>errors.push(String(m)))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:91000})
  const list=process.argv.slice(2)
  for(const arg of list.length?list:['water','dry','sunlight','cockpit','left']){
    const report=await p.evaluate(({arg})=>{
      const g=window.game,s=window.state,hydro=g.trails.sample
      let d=39
      const dry=arg==='dry',cockpit=arg==='cockpit',rain=arg==='water'||cockpit
      if(rain)d=4700
      if(arg==='left'||arg==='right'){
        for(let i=56;i<500;i+=.3){
          const l=hydro?.(.58,i)??0,r=hydro?.(2.18,i)??0
          if((arg==='left'?l-r:r-l)>.974){d=i+1.4;break}
        }
      }
      g.rig.weather=rain?2:dry?3:1
      const cam=cockpit?4:dry||arg==='left'||arg==='right'?1:0
      window.show(d-16,'afternoon',cam)
      g.trails.reset()
      s.vel=dry?23:35
      s.started=true
      const N=32
      for(let i=0;i<=N;i++){
        s.d=d-16+16*i/N
        s.time=i*16/(N*s.vel)
        s.yaw=dry? Math.sin(i/N*1.63)*.262:.018
        s.sideVel=dry?-4.6:0
        s.hand=dry?1:0;s.rearSlip=dry?.273:0
        s.steer=dry?-.18:.011;s.slip=dry?.873:.01
        s.wheel=s.frontWheel=s.time*s.vel/.355
        s.rearWheel=dry?0:s.frontWheel
        s.brakeLight=dry?.90:0
        if(i<N-7)g.trails.update(s,g.car,g.trafficPool)
        else g.draw(s,s.time)
      }
      const m=g.trails.spray
      return {arg,d,t:s.time,traces:g.trails.tracks.g.instanceCount,spray:m.g.instanceCount,shower:g.u.rain.value,water:[hydro?.(.58,d-1.4),hydro?.(2.18,d-1.4)],error:g.r.getContext().getError()}
    },{arg})
    console.log(JSON.stringify(report))
    assert.ok(report.traces>0&&report.spray>0)
    assert.equal(report.error,0)
    assert.notEqual(report.water[0],undefined)
    await p.screenshot({path:'temp/trails/'+arg+'.png',timeout:33000})
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
