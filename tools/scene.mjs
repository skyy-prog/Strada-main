import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const w=Number(process.env.W||1230),h=Number(process.env.H||618)
await mkdir('temp/detail',{recursive:true})
try{
  const p=await browser.newPage({viewport:{width:w,height:h}})
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,800))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:61000})
  const need=process.argv.slice(2)
  await p.evaluate(()=>{
    const update=game.positionCamera.bind(game)
    game.positionCamera=(s,orbit)=>{
      update(s,orbit)
      const cam=game.camera
      const {azimuth,pitch,fov,up,paces}=window.sc
      cam.position.y+=up
      if(paces)cam.position.x+=paces
      cam.rotation.set(pitch,-azimuth,0,'YXZ')
      cam.fov=fov;cam.updateProjectionMatrix();cam.updateMatrixWorld()
      game.u.eyePos.value.copy(cam.position)
      game.car.visible=false
    }
  })
  for(const arg of need.length?need:['0,-.55,0,29,2.1']){
    const [d,a,t,f,y,x,style]=arg.split(',')
    await p.evaluate(args=>{
      const [d,a,t,f,y,x,style]=args
      window.sc={azimuth:+a,pitch:+t||0,fov:+f||32,up:+y||0,paces:+x||0}
      window.show(+d,style==='s'?'sunset':'afternoon',3)
    },[d,a,t,f,y,x,style])
    await p.waitForTimeout(140)
    await p.screenshot({path:'temp/detail/'+arg+'.png',timeout:14500})
  }
}finally{await browser.close()}
