// Capture the same instruments and type as the driving HUD in vector form.
// This records paths in the dials' native coordinates, never rasterises them,
// and doesn't require a browser, a graphics context or an external typeface.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {Vector4} from 'three'
import {Drive} from '../src/drive.js'
import {makeInstruments,mechanicalReadings,auxiliarySweep} from '../src/cockpit-dials.js'
import {instrumentGlyphs} from '../src/instrument-type.js'

const {abs,PI}=Math
const n=x=>Math.round(x*100)/100
function tone(c){
  if(typeof c==='object')return tone(c.stops.sort((a,b)=>abs(a[0]-.5)-abs(b[0]-.5))[0][1])
  if(c.startsWith('rgba(')){
    const [r,g,b,a]=c.slice(5,-1).split(',').map(Number)
    const f=i=>Math.round(i*a+16*(1-a))
    return (f(r)<<16)+(f(g)<<8)+f(b)
  }
  return parseInt(c.slice(1,7),16)
}
const gradient=()=>({stops:[],addColorStop(k,c){this.stops.push([k,c])}})
function vectorSheet(){
  let tx=0,ty=0,sx=1,sy=1,clip=null,path=null
  const stack=[],draw=[]
  const x=v=>n(tx+sx*v),y=v=>n(ty+sy*v)
  function push(c,w=0){
    // Wide road overlays extend past the edges of the screen and have the
    // same flat hue as its backing in the solid studio preview.
    if(!path||path.length<5||w>35)return
    draw.push([tone(c),n(w),...path])
  }
  const sheet={draw,getContext(){return recorder}}
  const recorder={
    canvas:sheet,createLinearGradient:gradient,createRadialGradient:gradient,
    save(){stack.push([tx,ty,sx,sy,clip])},
    restore(){[tx,ty,sx,sy,clip]=stack.pop()},
    translate(a,b){tx+=a*sx;ty+=b*sy},
    scale(a,b){sx*=a;sy*=b},
    fillText(str,a,b,limit){
      const size=+this.font.match(/([\d.]+)px/)[1]
      const X=x(a),Y=y(b)
      if(clip&&(X<clip[1]||Y<clip[2]||X>clip[1]+clip[3]||Y>clip[2]+clip[4]))return
      draw.push([tone(this.fillStyle),0,'t',X,Y,String(str),n(size*sx),n(size*sy),
        this.textAlign,n(limit*sx),this.font.includes('italic'),
        Number(this.font.match(/(\d+)\s+[\d.]+px/)?.[1]??500),this.lettering])
    },
    beginPath(){path=null},closePath(){if(path?.[0]==='p')path.push(path[1],path[2])},
    setLineDash(){},clip(){clip=path},
    moveTo(a,b){path=['p',x(a),y(b)]},
    lineTo(a,b){if(!path)this.moveTo(a,b);else path.push(x(a),y(b))},
    bezierCurveTo(a,b,c,d,e,f){
      const X=path.at(-2),Y=path.at(-1)
      for(let j=1;j<=10;j++){
        const t=j/10,u=1-t
        const bez=(p,q,r,s)=>n(u*u*u*p+3*u*u*t*q+3*u*t*t*r+t*t*t*s)
        path.push(bez(X,x(a),x(c),x(e)),bez(Y,y(b),y(d),y(f)))
      }
    },
    roundRect(a,b,w,h,r=0){path=['b',x(a),y(b),n(w*sx),n(h*sy),n(r)]},
    rect(a,b,w,h){this.roundRect(a,b,w,h)},
    fillRect(a,b,w,h){this.rect(a,b,w,h);this.fill()},
    arc(a,b,r,lo,hi){path=['a',x(a),y(b),n(r),lo,hi]},
    fill(){push(this.fillStyle)},stroke(){push(this.strokeStyle,this.lineWidth)},
    drawImage(base){draw.length=0;draw.push(...base.draw)}
  }
  return sheet
}
const base=new URL('../',import.meta.url)
const digest=createHash('sha256')
  .update(readFileSync(new URL('src/cockpit-dials.js',base)))
  .update(readFileSync(new URL('src/instrument-type.js',base))).digest('hex')
const data={version:2,digest,glyphs:instrumentGlyphs(),cars:[],tiles:Array.from({length:53},()=>[])}
const surface=globalThis.document
try{
  globalThis.document={createElement(type){
    if(type!=='canvas')throw new Error('Unsupported instrument command')
    return vectorSheet()
  }}
  for(let id=0;id<3;id++){
    const s=new Drive()
    s.select(id)
    s.reset()
    s.d=[2540,6240,12100][id]
    s.vel=[128,191,104][id]/3.6
    s.gear=[4,5,3][id]
    s.rpm=[4220,6810,3640][id]
    s.driveLoad=s.throttle=[.46,.83,.62][id]
    s.runTime=s.time=[79.142,165.214,317.73][id]
    s.ay=-.68*9.81
    s.ride.wheels.forEach((v,i)=>v.rotorC=[314,369,297,246][i])
    const panel=makeInstruments()
    panel.update(s,id,false,.8)
    const [a,b]=auxiliarySweep
    const sample={speed:Math.round(s.kmh),gear:s.gear,rpm:s.rpm,rev:s.rpm/s.maxRPM,
      angles:mechanicalReadings(s,false,new Vector4()).toArray(),
      aux:[s.timing*PI/30-PI*.5,a+(b-a)*s.driveLoad,a+(b-a)*(.5+.25*s.ay/9.81)],
      face:panel.dials.image.draw,nav:panel.radio.image.draw}
    if(!sample.face.some(([,,kind,,,v])=>kind==='t'&&v===String(sample.speed)))
      throw new Error('Telemetry did not reach the digital face')
    data.cars.push(sample)
    if(id===0)for(const item of panel.stamps.image.draw){
      const [, ,k,x,y]=item
      const u=Math.floor(x/96),v=Math.floor(y/96)
      const op=item.slice()
      for(let i=3;i<(k==='p'?item.length:5);i+=2){op[i]-=u*96;op[i+1]-=v*96}
      data.tiles[u+v*8].push(op)
    }
    console.log('Car',id,'speed',sample.speed,'instruments',sample.face.length,'navigation',sample.nav.length)
  }
}finally{
  if(surface===undefined)delete globalThis.document
  else globalThis.document=surface
}
if(data.tiles.some(t=>!t.length))throw new Error('Incomplete engravings')
const json=JSON.stringify(data,(_,v)=>{
  if(typeof v==='number'&&!Number.isFinite(v))throw new Error('Invalid vector coordinate')
  return v
})
mkdirSync(new URL('temp/',base),{recursive:true})
writeFileSync(new URL('temp/cockpit-layout.json',base),json)
console.log('Studio command stream',json.length,'bytes')
