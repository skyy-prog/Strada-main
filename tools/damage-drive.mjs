import assert from 'node:assert/strict'
import {chromium} from 'playwright'

// Exercise the actual fixed-step physics and event path. No frame loop runs
// in studio mode. Intermediate steps do not issue WebGL draw calls.
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
const width=Number(process.env.W||1152),height=Number(process.env.H||648)
const url=(process.env.HOST||'http://127.0.0.1:5183')+'/?test=1'
try{
  const p=await browser.newPage({viewport:{width,height}})
  const errors=[]
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  p.on('pageerror',e=>errors.push(String(e)))
  if(process.env.NO_WORKER)await p.addInitScript(()=>{window.Worker=undefined})
  await p.goto(url)
  await p.waitForFunction(()=>window.ready,{},{timeout:41000})
  const impact=await p.evaluate(async({d,night,offset})=>{
    const g=window.game,s=window.state,fx=g.crashes
    await fx.jobs.idle()
    g.rig.style=night?'sunset':'afternoon'
    s.reset(d)
    s.l=-.83;s.vel=48.2;s.gear=4
    const t=window.vehicle=s.traffic.find(v=>v.sign<0)
    Object.assign(t,{active:true,d:d+7.13,l:s.l+offset,yaw:0,rot:0,speed:22,sideVel:0})
    s.updateTraffic(0)
    const advance=window.advance=()=>{
      s.tick({},1/60)
      g.updateCar(s)
      g.positionCamera(s,null)
      g.updateTraffic(s,true)
      fx.update(s,g.car,g.trafficLookup)
    }
    for(let i=0;i<32&&!s.wrecked;i++)advance()
    await fx.jobs.idle()
    return {worker:!!fx.jobs.worker,critical:s.wrecked,otherWreck:t.wrecked,dv:s.contact?.deltaV,otherDv:s.contact?.otherDeltaV,
      player:fx.player.events,traffic:fx.traffic.get(t)?.panels.events,heat:fx.heat.w,model:g.trafficLookup(t)?.data.id}
  },{d:Number(process.env.D||32),night:!!process.env.NIGHT,offset:Number(process.env.OFFSET||.44)})
  console.log(impact)
  assert.equal(impact.worker,!process.env.NO_WORKER)
  assert.ok(impact.critical&&impact.otherWreck&&impact.player>0&&impact.traffic>0&&impact.heat>0)
  const args=process.argv.slice(2)
  for(const arg of args.length?args:['0.18','0.37:1.04','1.4','3:1.5']){
    const out=await p.evaluate(async arg=>{
      const g=window.game,s=window.state,fx=g.crashes,t=window.vehicle
      const [stamp,angle]=arg.split(':')
      while(s.wreckTime<+stamp&&s.wreckTime<5)window.advance()
      await fx.jobs.idle()
      const orbit=angle?{radius:8.1,pitch:.321,azimuth:+angle,height:.88,fov:43}:null
      g.draw(s,s.time,orbit)
      return [arg,s.vel,t.speed,s.d,t.d,s.l,t.l,fx.heat.w,g.r.info.render.calls,g.r.info.memory.geometries]
    },arg)
    console.log(JSON.stringify(out))
    await p.screenshot({path:'temp/damage-drive-'+arg.replaceAll(':','-')+'.png',timeout:15000})
  }
  const check=await p.evaluate(async()=>{
    const s=window.state,g=window.game,fx=g.crashes
    s.recover()
    const hit={point:[.92,.55,.13],normal:[1,0,0],side:1,deltaV:2.5,speed:28,scrape:true,force:.32}
    // Cancel an outstanding deformation before the worker can return it.
    fx.impact(hit);fx.update(s,g.car,g.trafficLookup)
    const pending=fx.player.queued.length
    fx.reset()
    fx.impact({...hit,point:[-.92,.55,.13],normal:[-1,0,0],side:-1})
    fx.update(s,g.car,g.trafficLookup)
    await fx.jobs.idle()
    const rest=g.car.data.body.attributes.position.array
    const current=g.car.shell.geometry.attributes.position.array
    let changedLeft=0,changedRight=0
    for(let i=0;i<rest.length;i+=3)if(rest[i]!==current[i]){
      if(rest[i]>0)changedRight++
      if(rest[i]<0)changedLeft++
    }
    fx.reset()
    const active=fx.player.events||fx.traffic.size||fx.root.visible||fx.heat.w
    return {pending,active,changedLeft,changedRight,restored:rest.every((x,i)=>x===current[i]),worker:!!fx.jobs.worker}
  })
  console.log(check)
  assert.ok(check.changedLeft>0&&check.changedRight===0&&check.restored&&!check.active)
  if(impact.worker)assert.ok(check.pending&&check.worker)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
