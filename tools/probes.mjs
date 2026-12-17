import {chromium} from 'playwright'
import {writeFile} from 'node:fs/promises'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
try{
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  p.on('console',m=>{if(!m.text().includes('vite'))console.log(m.text().slice(0,875))})
  p.on('pageerror',m=>console.error(m))
  await p.goto((process.env.HOST||'http://127.0.0.1:5183')+'/?test=1')
  await p.waitForFunction(()=>window.ready,{},{timeout:41000})
  const list=process.argv.slice(2)
  const {png,info}=await p.evaluate((positions)=>{
    const g=window.game,r=g.r,t=g.cubeTarget,n=t.width
    const canvas=document.createElement('canvas'),info=[]
    canvas.width=n*6;canvas.height=n*positions.length
    const c=canvas.getContext('2d')
    for(let i=0;i<positions.length;i++){
      window.show(Number(positions[i]))
      g.force=true
      g.draw(window.state,1/60,null)
      info.push({at:positions[i],cube:g.cubeCam.position.toArray(),actual:g.cubeCam.children[2].matrixWorld.toArray().slice(-4),car:g.car.position.toArray(),shared:g.car.params.probe.value===t.texture})
      for(let j=0;j<6;j++){
        const data=new Uint8Array(n*n*4)
        r.readRenderTargetPixels(t,0,0,n,n,data,j)
        c.putImageData(new ImageData(new Uint8ClampedArray(data.buffer),n,n),n*j,n*i)
      }
    }
    const gl=r.getContext()
    for(const entry of r.info.programs){
      const log=gl.getProgramInfoLog(entry.program)
      if(!log)continue
      const shader=entry.diagnostics?.material
      info.push({log,name:entry.name,mat:shader?.name,source:shader?.fragmentShader?.slice(-285),vertex:shader?.vertexShader?.slice(-136)})
      for(const src of gl.getAttachedShaders(entry.program)??[]){
        const body=gl.getShaderSource(src)
        info.push({end:body.slice(-125),suspect:body.split('\n').slice(92,103).join('\n')})
      }
    }
    return {png:canvas.toDataURL(),info}
  },list.length?list:['0','341','4670','21015'])
  await writeFile('temp/probes.png',Buffer.from(png.split(',')[1],'base64'))
  console.log(info)
}finally{await browser.close()}
