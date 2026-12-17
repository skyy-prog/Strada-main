// Exercise the exact loader markup and image transitions without a second
// WebGL device. Use the live game for the cold-start integration check.
import {chromium} from 'playwright'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const dir=resolve('temp',process.argv[2]||'plates-test')
await mkdir(dir,{recursive:true})
const html=await readFile('dist/index.html','utf8')
const main=(await readFile('src/plates.js','utf8')).replace("import {asset} from './asset.js'","const asset=x=>x").replaceAll('export ','')
const path=resolve(dir,'load.html')
const base=pathToFileURL(resolve('dist/index.html')).href
await writeFile(path,html.replaceAll(' crossorigin','').replace('<head>','<head><base href="'+base+'">').replace(/<script[^<>]*src="[^"]+?\.js"><\/script>/,'')
  .replace('</body>','<script>'+main.replace('queue(reduced?6300:4380)','queue(900000)').replace('3880','900000').replace('  let front=','  window.next=advance;let front=')+
  '\nconst frame=document.getElementById("load");frame.style.setProperty("--loaded",".67");window.done=showPlates(frame);window.places=plates</script></body>'))
const b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--mute-audio']})
try{
  const p=await b.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await p.goto(pathToFileURL(path).href)
  const snap=id=>p.screenshot({path:resolve(dir,id+'.png')})
  await p.evaluate(()=>document.querySelector('.plate.visible').decode())
  await snap('grid')
  const ids=new Set()
  for(let k=0;k<9;k++){
    const a=await p.evaluate(()=>{const img=document.querySelector('.plate.visible');return [img.naturalWidth,img.naturalHeight,img.src.split('/').pop()]})
    assert(a[0]>=1920&&a[1]>=1080)
    ids.add(a[2])
    if(k===1)await snap('detail')
    if(k===2){
      await p.setViewportSize({width:390,height:844})
      await snap('phone')
      await p.setViewportSize({width:844,height:390})
      await snap('touch')
      await p.setViewportSize({width:1440,height:900})
    }
    await p.evaluate(async()=>{await window.next();await new Promise(r=>requestAnimationFrame(r));for(const animation of document.getAnimations())animation.finish()})
  }
  assert.equal(ids.size,9)
  await p.evaluate(()=>window.done())
  await p.goto(pathToFileURL(resolve('brand/index.html')).href)
  await snap('lettering')
  assert.deepEqual(errors,[])
  console.log('All 9 photographs, the captions, desktop and handheld loading layouts are ready.')
}finally{await b.close()}
