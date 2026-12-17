import {chromium} from 'playwright'

// Render only requested instants. Intermediate particle steps are CPU-only.
// Example: node tools/damage-preview.mjs front:0.21:chase rear:7:rear scrape:0.1:side
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
const width=Number(process.env.W||1152),height=Number(process.env.H||648)
const url=(process.env.HOST||'http://127.0.0.1:5183')+'/damage-view.html'
const args=process.argv.slice(2)
try{
  const p=await browser.newPage({viewport:{width,height}})
  let errors=0
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,4000));if(m.type()==='error')errors++})
  p.on('pageerror',m=>{console.error(m);errors++})
  await p.route('**/damage-view.html',route=>route.fulfill({contentType:'text/html',body:'<style>body{margin:0}canvas{width:100%;height:100%;display:block}</style><canvas id="world"></canvas>'}))
  await p.goto(url)
  await p.evaluate(async({d,style})=>{
    const {Renderer}=await import('/src/renderer.js')
    const {CrashFX}=await import('/src/crash-fx.js')
    const g=window.renderer=new Renderer(document.getElementById('world'))
    await g.prepare()
    if(!g.crashes){
      g.crashes=new CrashFX(g.scene,g.u)
      const place=g.positionCamera.bind(g)
      g.positionCamera=(s,orbit)=>{place(s,orbit);g.crashes.update(s,g.car)}
      g.mirrorCamera.layers.enable(4)
    }
    window.baseD=d
    const s=window.state={d,l:1.55,vel:0,time:0,nearby:[],traffic:[],damage:0,weather:1,brake:0,lamps:0,sideVel:0,yaw:0,contact:null,carId:0,steer:0,roll:0,heave:0}
    g.rig.style=style
    g.draw(s,s.time)
    await g.crashes.jobs.idle()
  },{d:Number(process.env.D||32),style:process.env.STYLE||'afternoon'})
  for(const arg of args.length?args:['rear:0.25:rear','front:0.23:chase','front:3:front','scrape:0.15:side']){
    const result=await p.evaluate(async arg=>{
      const [scenario,time,view,id,paint]=arg.split(':')
      const g=window.renderer,s=window.state
      if(s.carId!==+(id||0)||paint)await g.changeCar(s.carId=+(id||0),paint?+paint:undefined)
      const fx=g.crashes
      fx.reset()
      s.time=0;s.d=window.baseD;s.vel=0;s.scrape=0;s.contact=null;s.l=view==='side'?-1.31:1.55
      g.updateCar(s)
      fx.update(s,g.car)
      const presets={
        rear:{point:[.45,.549,2.185],normal:[0,0,1],deltaV:24,speed:-9},
        front:{point:[.184,.549,-2.16],normal:[0,0,-1],deltaV:27,speed:57},
        diagonal:{point:[.82,.549,-2.03],normal:[.53,0,-.848],deltaV:18,speed:42},
        light:{point:[.59,.549,2.168],normal:[0,0,1],deltaV:6.4,speed:24},
        scrape:{point:[.968,.55,.13],normal:[1,0,0],deltaV:1.8,speed:32,scrape:true},
        side:{point:[.941,.58,-.38],normal:[1,0,0],deltaV:19.6,speed:40}
      }
      const hit=presets[scenario]
      const start=performance.now()
      if(hit){
        fx.impact({...hit,side:1,traffic:!hit.scrape,force:Math.min(1,hit.deltaV/13),critical:hit.deltaV>=15})
        if(hit.scrape){
          s.vel=hit.speed;s.contact=hit;s.scrape=.74
        }
      }
      fx.update(s,g.car)
      const impactMS=performance.now()-start
      const end=Number(time||0)
      let count=0
      while(s.time<end){
        const dt=Math.min(1/60,end-s.time)
        if(hit?.scrape&&s.time<.4){s.d+=s.vel*dt;g.updateCar(s)}
        else if(s.scrape){s.scrape=0;s.vel=0}
        s.time+=dt
        fx.update(s,g.car)
        count++
      }
      const updateMS=performance.now()-start-impactMS
      await fx.jobs.idle()
      const angles={side:-1.59,front:-2.57,rear:-.57,low:-.14,high:-2.81}
      let orbit=null
      if(view&&view!=='chase')orbit={radius:5.7,azimuth:angles[view]??+view,height:.72,pitch:view==='high'?.55:.225,fov:32}
      g.draw(s,s.time,orbit)
      return [arg,g.r.info.render.calls,g.r.info.render.triangles,Object.fromEntries(Object.entries(fx.draws).map(([k,b])=>[k,b.mesh.geometry.instanceCount])),{worker:!!fx.jobs.worker,hits:fx.player.events,impactMS,stepMS:count?updateMS/count:0}]
    },arg)
    console.log(JSON.stringify(result))
    await p.screenshot({path:'temp/damage-'+arg.replaceAll(':','-')+'.png',timeout:15000})
  }
  if(errors)process.exitCode=1
}finally{await browser.close()}
