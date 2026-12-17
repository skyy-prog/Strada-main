import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
try{
  const p=await browser.newPage({viewport:{width:1250,height:690}})
  p.on('console',m=>console.log(m.text()))
  p.on('pageerror',m=>console.error(m))
  await p.goto('http://127.0.0.1:5183/inspection.html')
  await p.waitForFunction(()=>window.ready,{},{timeout:20000})
  const need=process.argv.slice(2)
  for(const i of [0,1,2])for(const [k,...args] of [['rear',0,2.25,5.58,28,1.021],['side',4.86,1.76,4.39,29,.68],['front',-4.35,1.79,-4.78,29,.68],['top',0,7,.6,43,.5]]){
    if(need.length&&!need.includes(i+k))continue
    await p.evaluate(args=>window.inspect(...args),[i,...args])
    await p.screenshot({path:'temp/'+i+k+'.png'})
  }
}finally{await browser.close()}
