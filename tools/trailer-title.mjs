// Render only the game's existing vector lettering, in a transparent strip.
// This pass has no scenery, desktop access or GPU requirement.
import {chromium} from 'playwright'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {directory} from './trailer-common.mjs'
const target=directory(process.argv[2]||'treMotori')
const wordmark=readFileSync('brand/wordmark.svg','utf8').replace('currentColor','#fffcf5')
const type=readFileSync('src/instrument-type.js','utf8').replaceAll('export function','function')
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--mute-audio','--no-default-browser-check']})
try{
  const page=await browser.newPage({viewport:{width:720,height:180}})
  await page.addScriptTag({content:type})
  const data=await page.evaluate(async svg=>{
    const canvas=document.createElement('canvas'),s=4
    canvas.width=720*s;canvas.height=180*s
    const c=canvas.getContext('2d')
    const image=new Image()
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
    await image.decode()
    c.scale(s,s)
    c.drawImage(image,47.25,18,625.5,72)
    const cap='PASSO SERA',tracking=98,dy=22
    const width=measureLegend(cap,tracking)*dy/100
    c.save()
    c.translate(360-width*.5,135)
    for(const letter of cap){
      const advance=measureLegend(letter,tracking)*dy/100
      label(c,letter,advance*.5,0,dy/.699,'#fffcf5',435)
      c.translate(advance+tracking*dy/100,0)
    }
    c.restore()
    const out=document.createElement('canvas')
    out.width=720;out.height=180
    const g=out.getContext('2d')
    g.imageSmoothingQuality='high'
    g.drawImage(canvas,0,0,out.width,out.height)
    return out.toDataURL()
  },wordmark)
  const strip=join(target,'endmark.png')
  writeFileSync(strip,Buffer.from(data.split(',')[1],'base64'))
  console.log(strip)
}finally{
  await browser.close()
}
