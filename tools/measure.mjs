import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const w=Number(process.env.W||1580),h=Number(process.env.H||890)
try{
  const p=await browser.newPage({viewport:{width:w,height:h}})
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,1000))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:80000})
  const need=process.argv.slice(2)
  console.log(w,h)
  for(const arg of need.length?need:['0','330','4350']){
    const out=await p.evaluate(async({arg,N})=>{
      const [d,scale,tree,v,filter]=arg.split(',')
      const g=window.game,s=window.state
      if(scale){g.scale=+scale;g.resize()}
      if(tree)g.nature.density=+tree
      if(filter==='static'){g.mirror=()=>{};g.reflections=()=>{};g.shadow=()=>{}}
      if(filter==='flat'){g.nature.root.visible=false}
      if(filter==='nocube')g.reflections=()=>{}
      if(filter==='nomirror')g.mirror=()=>{}
      window.show(+d)
      const frames=[],cpu=[],full=[],gpu=[]
      const gl=g.r.getContext()
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
      let previous=0,q=[]
      for(let i=0;i<N+28;i++){
        const timestamp=await new Promise(r=>requestAnimationFrame(r))
        if(i>27)frames.push(timestamp-previous)
        previous=timestamp;s.vel=+(v??37);s.d+=s.vel/60
        const start=performance.now()
        let query
        if(ext&&i>=28){
          query=gl.createQuery()
          gl.beginQuery(ext.TIME_ELAPSED_EXT,query)
        }
        s.time=i/60
        g.draw(s,s.time)
        if(query){gl.endQuery(ext.TIME_ELAPSED_EXT);q.push(query)}
        if(i>27){cpu.push(performance.now()-start);full.push(g.r.info.render.triangles)}
        if(q.length>0&&gl.getQueryParameter(q[0],gl.QUERY_RESULT_AVAILABLE)){
          const t=q.shift();gpu.push(gl.getQueryParameter(t,gl.QUERY_RESULT)/1e6);gl.deleteQuery(t)
        }
      }
      const percent=(arr)=>{
        if(!arr.length)return 'n/a'
        arr.sort((a,b)=>a-b)
        return [arr.reduce((a,b)=>a+b)/arr.length,arr[~~(arr.length*.5)],arr[~~(arr.length*.95)],arr.at(-1)].map(n=>Number(n.toFixed(2)))
      }
      return {arg,avgfps:Math.round(1000*frames.length/frames.reduce((a,b)=>a+b)),frame:percent(frames),cpu:percent(cpu),gpu:percent(gpu),tri:percent(full)}
    },{arg,N:Number(process.env.FRAMES||120)})
    console.log(JSON.stringify(out))
  }
}finally{await browser.close()}
