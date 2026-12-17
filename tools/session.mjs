import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const w=Number(process.env.W||1580),h=Number(process.env.H||890)
const errors=[]
const keyWait=Number(process.env.DELAY||160)
const folder='temp/session'+w
await mkdir(folder,{recursive:true})
try{
  const p=await browser.newPage({viewport:{width:w,height:h},hasTouch:!!process.env.TOUCH,acceptDownloads:true})
  const js=(...args)=>p.evaluate(...args)
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,800));if(m.type()==='error')errors.push(m.text())})
  p.on('pageerror',m=>{console.error(m);errors.push(String(m))})
  p.on('requestfailed',r=>{if(!r.url().includes('mp3'))console.warn(r.url().slice(0,200),r.failure()?.errorText)})
  const host=process.env.HOST||'http://127.0.0.1:5183/'
  await p.goto(host+'?diagnostics=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:73000})
  const wait=ms=>p.waitForTimeout(ms)
  const snap=async label=>{
    await wait(414)
    console.log(label,await js(()=>[app.menu.page,Math.round(state.d),Math.round(state.kmh),app.fps.toFixed(2),game.frame,game.r.info.render.calls,game.r.info.render.triangles]))
    await p.screenshot({path:folder+'/'+label+'.png',timeout:13000})
  }
  const action=async id=>{await p.locator('[data-action="'+id+'"]').first().click({timeout:8000});await wait(keyWait)}
  const press=async code=>{await p.keyboard.press(code);await wait(keyWait)}
  await wait(367)
  await snap('game')
  await press('Escape')
  await snap('pause')
  await action('garage')
  await snap('garage')
  if(!process.env.SHORT){
    await action('car-1')
    await p.waitForFunction(()=>state.carId===1)
    await action('paint-2')
    await snap('garage2')
    await press('c')
    await snap('garagefront')
    await action('car-2')
    await p.waitForFunction(()=>state.carId===2)
    await snap('garage3')
  }
  await press('Escape')
  for(const name of ['route','controls','settings','photo']){
    await action(name)
    await snap(name)
    if(name==='photo'&&!process.env.SHORT){
      await p.mouse.move(w*.56,h*.56)
      await p.mouse.down();await p.mouse.move(w*.38,h*.61,{steps:4});await p.mouse.up()
      await p.mouse.wheel(0,-95)
      await snap('orbited')
      const pending=p.waitForEvent('download',{timeout:12000})
      await action('download')
      const file=await pending
      await file.saveAs(folder+'/export.png')
    }
    await press('Escape')
  }
  await press('Escape')
  await p.keyboard.down('w')
  await wait(1295)
  await snap('moving')
  await p.keyboard.up('w')
  await press('v')
  assert.equal(await js(()=>state.autopilot),true)
  await wait(950)
  await snap('pilot')
  console.log('audio',await js(()=>[app.audio.ac?.state,!!app.audio.motor,app.audio.music?.currentTime,app.audio.unavailable]))
  assert(await js(()=>state.d>4))
  assert.equal(errors.length,0)
}finally{await browser.close()}
