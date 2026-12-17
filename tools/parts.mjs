// Cost of each visible set of meshes. Use a short run on an idle computer.
import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=d3d11','--enable-webgl-developer-extensions']})
try{
  const p=await browser.newPage({viewport:{width:1540,height:868}})
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,2000))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183/')+'?test=1',{timeout:125000})
  await p.waitForFunction(()=>window.ready,{},{timeout:125000})
  for(const a of process.argv.slice(2)){
    const out=await p.evaluate(async spec=>{
      const g=window.game,s=window.state,r=g.r,gl=r.getContext()
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
      if(!ext)return 'No timers'
      const [d='0',q='1',v='0',hide='']=spec.split(',')
      const direct=r.renderBufferDirect
      const names=new Map()
      for(const [name,mat] of Object.entries(g.materials))names.set(mat,name)
      for(const [name,thing] of Object.entries({sky:g.sky,car:g.car,body:g.reflector,crash:g.crashes.root,cabin:g.cockpit.root,town:g.villages.root,lake:g.basin.root,bridge:g.bridges.root,tunnel:g.tunnels.root,lift:g.funivia.root})){
        thing.traverse(o=>names.set(o,name))
      }
      for(const [i,o] of g.nature.sets.entries())names.set(o,i<5?'hero':i<9?'stone':i<11?'scree':i===11?'fern':i<17?'cover':i===17?'poster':'crown')
      const pending=[],clocks={}
      const run=25
      g.scale=+q;g.nature.density=+q;g.resize()
      window.show(+d,'journey',+v)
      s.vel=27;s.toggleCruise()
      const raf=()=>new Promise(requestAnimationFrame)
      for(let i=0;i<15;i++){
        s.tick();s.tick();g.draw(s,s.time)
        await raf()
      }
      r.renderBufferDirect=function(camera,scene,geometry,mat,o,group){
        let key=names.get(o)||names.get(mat)||(o.layers.mask===32?'traffic':o.name||'other')
        if(hide&&key===hide)return
        const mesh=key
        const t=r.getRenderTarget()
        if(t===g.mainTarget||t===g.mirrorTex||t===g.cubeTarget){
          if(t===g.mirrorTex)key='m.'+key
          if(t===g.cubeTarget)key='c.'+key
          const id=gl.createQuery()
          const tri=r.info.render.triangles
          gl.beginQuery(ext.TIME_ELAPSED_EXT,id)
          direct.call(this,camera,scene,geometry,mat,o,group)
          gl.endQuery(ext.TIME_ELAPSED_EXT)
          pending.push([key,id,r.info.render.triangles-tri])
        }else direct.call(this,camera,scene,geometry,mat,o,group)
      }
      const read=()=>{
        while(pending.length&&gl.getQueryParameter(pending[0][1],gl.QUERY_RESULT_AVAILABLE)){
          const [k,id,n]=pending.shift()
          ;(clocks[k]??=[]).push([gl.getQueryParameter(id,gl.QUERY_RESULT)/1e6,n])
          gl.deleteQuery(id)
        }
      }
      try{
        for(let i=0;i<run;i++){
          s.tick();s.tick()
          g.draw(s,s.time)
          await raf()
          read()
        }
        for(let i=0;i<8&&pending.length;i++){await raf();read()}
      }finally{r.renderBufferDirect=direct}
      for(const [,id] of pending)gl.deleteQuery(id)
      const list=[]
      for(const [k,v] of Object.entries(clocks)){
        const avg=a=>a.reduce((x,y)=>x+y,0)/a.length
        const values=v.map(p=>p[0]).sort((a,b)=>a-b)
        // Trim time slices lost to the OS.
        const cost=avg(values.slice(0,Math.ceil(values.length*.87)))*v.length/run
        list.push([k,cost,Math.round(v.reduce((t,e)=>t+e[1],0)/run)])
      }
      return list.sort((a,b)=>b[1]-a[1]).filter(item=>item[1]>.075).map(([k,t,n])=>k+' '+t.toFixed(2)+'ms '+n).join('\n')
    },a)
    console.log(a+'\n'+out)
  }
}finally{await browser.close()}
