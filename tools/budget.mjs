// GPU workload by render target, including secondary reflections.
import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const w=Number(process.env.W||1580),h=Number(process.env.H||890)
try{
  const p=await browser.newPage({viewport:{width:w,height:h}})
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,1000))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:45000})
  const need=process.argv.slice(2)
  const out=await p.evaluate((args)=>{
    const g=window.game,s=window.state,r=g.r
    let breakdown={}
    const targetName=()=>{
      const t=r.getRenderTarget()
      if(t===g.mirrorTex)return 'mirror'
      if(t===g.mainTarget)return 'main'
      if(t===g.cubeTarget)return 'probe'
      if(t===g.shadowTex)return 'shadow'
      return 'other'
    }
    const original=r.renderBufferDirect
    r.renderBufferDirect=function(camera,scene,geometry,mat,o,group){
      if(!breakdown)return original.call(r,camera,scene,geometry,mat,o,group)
      const label=targetName()
      const prev=r.info.render.triangles
      const result=original.call(r,camera,scene,geometry,mat,o,group)
      const n=r.info.render.triangles-prev
      if(n){
        const name=o.name||o.parent?.name||o.material?.name||'other'
        const item=breakdown[label]??={total:0,calls:0}
        item[name]=(item[name]||0)+n;item.total+=n;item.calls++
      }
      return result
    }
    const list=[]
    for(const arg of args){
      const [d='0',q='1',v='0',filter]=arg.split(',')
      g.nature.density=+q;g.scale=+q;g.resize()
      window.show(+d,'afternoon',+v)
      s.d+=.61
      g.nextFace=3;g.lightMark=-1000
      breakdown={}
      g.draw(s,.016)
      for(const value of Object.values(breakdown))for(const k in value)if(value[k]<100&&k!=='calls')delete value[k]
      list.push({arg,breakdown});breakdown=null
    }
    return list
  },need.length?need:['0,.88','330,.88'])
  console.log(JSON.stringify(out,null,1))
}finally{await browser.close()}
