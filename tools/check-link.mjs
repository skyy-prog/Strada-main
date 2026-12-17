// Two independent browser contexts, plus an uninvited third client.
// Test server never leaves loopback, and uses a different key on every run.
import {chromium} from 'playwright'
import {previewDrive} from './drive-preview.mjs'
import {readFile,mkdir,copyFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root='temp/link-check'
await mkdir(root,{recursive:true})
await writeFile(root+'/index.html','<!doctype html><title>Local room</title>')
await copyFile('src/private-link.js',root+'/private-link.js')
const {origin,host,close}=await previewDrive({root})
let browser
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--mute-audio']})
  const errors=[]
  const pages=await Promise.all([0,1,2].map(async id=>{
    const p=await browser.newPage({isMobile:id===1,hasTouch:id===1})
    p.on('pageerror',e=>errors.push(String(e)))
    await p.goto(origin)
    await p.evaluate(async id=>{
      const {PrivateLink}=await import('/private-link.js')
      window.prepare=(direct=true,code,seat=id?1:0)=>{
        window.count=0;window.mode='waiting'
        window.link=new PrivateLink({seat,code,direct},{
          start:()=>window.mode='start',
          frame:t=>JSON.stringify({d:Math.round(t),id}),
          receive:packet=>{
            if(JSON.parse(packet).id!==1-id)return false
            window.count++
            return true
          },
          end:reason=>window.mode=reason
        })
      }
    },id)
    return p
  }))
  const [a,b,c]=pages
  for(const direct of [true,false]){
    const code=await a.evaluate(async({host,direct})=>{
      prepare(direct)
      await window.link.begin('create',{host,setup:{sector:1,car:2,sky:1,weather:0}})
      return link.code
    },{host,direct})
    const pin=await b.evaluate(async({code,direct})=>{prepare(direct,code);await link.begin('join');return link.pin},{code,direct})
    assert.equal(await c.evaluate(async code=>{
      prepare(false,code)
      try{await link.begin('join');return 'open'}catch(e){return e.message}
    },code),'closed')
    await a.waitForFunction(value=>link.pin===value,pin,{timeout:5000})
    assert.equal(await a.evaluate(()=>window.count),0)
    await a.evaluate(()=>link.admit())
    const timing=await Promise.all([a,b].map(async p=>{
      await p.waitForFunction(()=>window.count>=7,null,{timeout:13500})
      if(direct)await p.waitForFunction(()=>link.fast,null,{timeout:13000}).catch(()=>{})
      return p.evaluate(()=>({direct:link.fast,frames:window.count,start:link.start,port:link.peer?.pc?.connectionState}))
    }))
    console.log(direct?'Automatic':'Forced relay',timing)
    assert.equal(timing[0].start,timing[1].start)
    assert.ok(timing[0].start>0)
    if(direct&&timing.every(i=>i.direct)){
      await a.evaluate(()=>link.peer.close())
      await b.waitForFunction(()=>!link.fast,null,{timeout:4100})
      const before=await b.evaluate(()=>window.count)
      await b.waitForFunction(start=>window.count>start+3,before,{timeout:6000})
      console.log('Direct interruption recovered through relay')
    }
    if(!direct){
      await b.context().setOffline(true)
      await b.waitForFunction(()=>link.failures>=2,null,{timeout:8500})
      const before=await b.evaluate(()=>window.count)
      await b.context().setOffline(false)
      await b.waitForFunction(n=>link.failures===0&&window.count>n+3,before,{timeout:6000})
      assert.equal(await b.evaluate(()=>window.mode),'start')
      console.log('Same seats resumed after one device lost connectivity')
    }
    await a.evaluate(()=>link.leave())
    await b.waitForFunction(()=>window.mode==='closed',null,{timeout:5000})
  }
  assert.deepEqual(errors,[])
  console.log('Two-seat transport confirmed')
}finally{
  await browser?.close()
  close()
}
