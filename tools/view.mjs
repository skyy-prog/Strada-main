import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const w=Number(process.env.W||1580),h=Number(process.env.H||890)
try{
  const p=await browser.newPage({viewport:{width:w,height:h}})
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,4000))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1&samples='+(process.env.SAMPLES||1))
  await p.waitForFunction(()=>window.ready,{},{timeout:74000})
  const need=process.argv.slice(2)
  for(const arg of need.length?need:['0']){
    const [pos,style,v,car,side,orb,weather]=arg.split(',')
    await p.evaluate(async({pos,style,v,car,side,orb,weather})=>{
      if(car!==undefined&&car!=='')await window.game.changeCar(+car)
      let orbit=null
      if(orb)orbit={radius:6,azimuth:+orb,height:.7,pitch:.236,fov:32}
      window.game.rig.weather=weather?+weather:0
      window.show(+pos,style==='s'?'sunset':'afternoon',+v||0,orbit,side?+side:1.38)
    },{pos,style,v,car,side,orb,weather})
    await p.waitForTimeout(295)
    console.log(arg,await p.evaluate(()=>[window.game.r.info.render.calls,window.game.r.info.render.triangles,window.game.r.info.memory]))
    await p.screenshot({path:'temp/view'+arg+'.png',timeout:15000})
  }
}finally{await browser.close()}
