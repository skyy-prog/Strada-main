// Offline effects stem for the 60 fps trailer. No browser, audio device,
// wall clock or recorded samples. Run with node tools/film-sfx.mjs input.json output.wav.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {engineBank,motorWorklet} from '../src/engine.js'
import {AcousticCues} from '../src/sonic-cues.js'
import {SonicState} from '../src/sonic-state.js'
import {setup} from '../src/chassis.js'
import {clamp,curve,mix,random,smooth} from '../src/route.js'

const {abs,min,max,sqrt,exp,round,floor,PI,sin}=Math
const rate=48000,fps=60,frame=rate/fps,count=30*fps,size=count*frame
const pole=hz=>1-exp(-2*PI*hz/rate)
const db=x=>+(20*Math.log10(max(1e-10,x))).toFixed(2)
const channel=()=>new Float32Array(size)

function validate(frames){
  if(!Array.isArray(frames)||frames.length!==count)throw Error('Expected exactly 1800 frames at 60 fps.')
  const fail=(i,k)=>{throw Error('Invalid '+k+' in frame '+i)}
  for(const [i,f] of frames.entries()){
    if(!f||typeof f.shot!=='string')fail(i,'shot')
    if(![0,1,2].includes(f.id))fail(i,'car id')
    if(!Number.isInteger(f.gear)||f.gear<1||f.gear>7)fail(i,'gear')
    if(typeof f.interior!=='boolean')fail(i,'interior')
    if(f.start!=null&&typeof f.start!=='boolean')fail(i,'start')
    for(const k of ['l','d','rpm','vel','distance','brake','wet','throttle','rate','pan']){
      if(!Number.isFinite(f[k]))fail(i,k)
    }
    for(const k of ['rpm','vel','distance'])if(f[k]<0)fail(i,k)
    for(const k of ['brake','wet','throttle','rate'])if(f[k]<0||f[k]>1)fail(i,k)
    if(abs(f.pan)>1)fail(i,'pan')
  }
}

// The exact game worklet runs on this thread. The code string is built
// solely by src/engine.js, independently of the film's JSON data.
function processorClass(){
  let Processor
  class OfflineProcessor{constructor(){this.port={}}}
  const register=(_,ctor)=>{Processor=ctor}
  new Function('registerProcessor','AudioWorkletProcessor','sampleRate',motorWorklet)(register,OfflineProcessor,rate)
  return Processor
}

// The game's material kernels need only this small part of BaseAudioContext.
// Place the very same paddle, clutch, driveshaft and bridge contacts into PCM.
class FilmCues extends AcousticCues{
  constructor(){
    super({sampleRate:rate,currentTime:0,createBuffer(ch,n,sr){
      const samples=new Float32Array(n)
      return {duration:n/sr,sampleRate:sr,getChannelData:()=>samples}
    }})
    this.left=channel()
    this.right=channel()
  }
  contact(key,gain,delay=0,pan=0,pitch=1){
    const b=this.contacts[key],y=b.getChannelData(0),p=this.pose
    const step=pitch*p.pitch*b.sampleRate/rate
    const first=round((this.ac.currentTime+delay)*rate)
    const balance=clamp(p.pan+pan*(p.inside?1:.64),-.95,.95)
    const scale=gain*p.level*(p.inside?1.12:.94)
    const l=sqrt(.5-.5*balance)*scale,r=sqrt(.5+.5*balance)*scale
    const cutoff=p.inside?pole(3270):p.air
    let low=0
    for(let i=first,d=0;i<size&&d<y.length-1;i++,d+=step){
      const k=floor(d)
      low+=cutoff*(mix(y[k],y[k+1],d-k)-low)
      this.left[i]+=l*low
      this.right[i]+=r*low
    }
  }
  // Solenoid, reduction gear and uneven compression loads before the
  // engine catches. The firing order and rising note come from the motor.
  ignition(catchTime){
    this.contact('lever',.104,0,-.21,1.08)
    this.contact('actuator',.113,.022,.15,1.19)
    this.contact('engage',.124,.049,.043,.86)
    this.contact('thud',.242,catchTime-.017,0,.849)
    this.contact('lever',.087,catchTime+.059,.17,.723)
    const p=this.pose,rand=random(0xd50ab),begin=round(this.ac.currentTime*rate)
    const body=pole(1100),metal=pole(3090)
    let rotor=0,rattle=0,hum=0,drive=0
    for(let i=0;i<rate*(catchTime+.089)&&begin+i<size;i++){
      const t=i/rate,v=smooth(.038,catchTime,t),tail=smooth(catchTime,catchTime+.084,t)
      const g=smooth(.031,.088,t)*(1-tail)
      const load=.5+.5*sin(2*PI*(7*t+6*t*v))
      const noise=rand()*2-1
      hum+=body*(noise-hum)
      rattle+=metal*(noise-rattle)
      rotor+=2*PI*(133+204*v-37*load-93*tail+43*hum)/rate
      drive+=body*(.086*sin(rotor)+.061*sin(2.07*rotor)+.275*rattle-drive)
      const x=g*(.314+.379*load)*(drive+.083*(rattle-hum))*p.level
      this.left[begin+i]+=x*.859
      this.right[begin+i]+=x
    }
  }
}

// Distance derivatives stop at edits. Compress time dilation in pitch
// only, keeping the gear and throttle events locked to picture time.
function lens(frames,i,first,last){
  const f=frames[i],inside=f.interior
  const a=max(first,i-2),b=min(last-1,i+2),dt=fps/max(1,b-a)
  const radial=inside?0:clamp((frames[b].distance-frames[a].distance)*dt,-76,76)
  const angle=inside?0:abs(frames[b].pan-frames[a].pan)*dt
  const d=inside?0:max(.3,f.distance)
  const speed=.914+.086*f.rate
  const pitch=speed*343/(343+.732*radial)
  const pan=inside?0:.835*f.pan
  const passing=min(1,abs(radial)/34+angle*.29)
  const wash=passing*smooth(34,2,d)*smooth(5,37,f.vel)
  const level=inside?1.073:.178+.968/(1+(d/14.8)**1.421)
  const air=pole(inside?8744:13434/(1+d*.032))
  const width=inside?.924:.329+.558/(1+d*.033)
  return {inside,pitch,pan,wash,level,air,width}
}

function groups(frames){
  const cuts=[0],out=[]
  for(let i=1;i<count;i++){
    const a=frames[i-1],b=frames[i]
    if(a.shot!==b.shot||a.id!==b.id||a.interior!==b.interior||abs(a.d-b.d)>22)cuts.push(i)
  }
  cuts.push(count)
  // Extend the overlap when the next microphone is much further away.
  // Both shots use exactly the same boundary and equal-power handles.
  const handles=cuts.map((boundary,k)=>{
    if(!k||boundary===count)return 0
    const a=frames[boundary-1],b=frames[boundary]
    const distance=abs(Math.log((2+a.distance)/(2+b.distance)))
    const blend=min(8,3+1.4*distance+(a.interior!==b.interior?1.12:0))
    return round(frame*min(blend,.4*(boundary-cuts[k-1]),.4*(cuts[k+1]-boundary)))
  })
  for(let k=0;k<cuts.length-1;k++){
    out.push({first:cuts[k],last:cuts[k+1],pre:handles[k],post:handles[k+1]})
  }
  return out
}

function score(frames,shots,cues){
  const ignition=frames.findIndex(f=>f.start)
  const catchTime=ignition<0?0:frames[ignition].vel>4?.163:.349
  const plan=[]
  const state=new SonicState()
  const s={nearby:[],yaw:0,lat:0,sideVel:0,normalG:1,heaveRate:0,pitchRate:0,rollRate:0,
    bodyWear:0,scrape:0,grinding:0,hand:0,curb:0,frontSlip:0,rearSlip:0}
  let old=frames[0],change=-20,duration=.15,down=false,prior=0,load=0
  for(const {first,last} of shots){
    const model=setup[frames[first].id]
    state.reset()
    for(let i=first;i<last;i++){
      const f=frames[i],pose=lens(frames,i,first,last),t=i/fps
      const linked=i>0&&old.id===f.id&&abs(old.d-f.d)<5&&abs(old.vel-f.vel)<5
      const delta=linked?f.gear-old.gear:0
      if(!linked){change=-20;load=f.throttle}
      const shifts=abs(delta)===1&&t-change>.092&&f.vel>2
      if(shifts){
        change=t
        prior=old.rpm
        down=delta<0
        duration=(down?.126:[.151,.092,.243][f.id])*(1.15-.15*f.rate)
      }
      const elapsed=t-change
      let rpm=max(815,f.rpm),gas=f.throttle,live=1
      if(elapsed<duration)rpm=mix(prior,rpm,smooth(.025,.75,elapsed/duration))
      const fired=(i-ignition)/fps-catchTime
      if(ignition>=0&&fired<.91){
        const cranking=smooth(-catchTime,-.015,fired)
        const catchUp=smooth(-.049,.16,fired)
        const release=1-smooth(.16,.874,fired)
        const surge=release*catchUp
        rpm=mix(273+187*cranking,max(rpm,915+1291*release),catchUp)
        gas=gas*catchUp+.576*surge*(1-gas)
        live=.241*cranking+.759*smooth(-.012,.076,fired)
      }
      load+=(gas-load)*(1-exp(-1/(fps*model.delivery)))
      const ay=clamp(curve(f.d)*f.vel*f.vel,-11,11)
      const launch=smooth(2,10,f.vel)*smooth(23,13,f.vel)*smooth(.66,.985,gas)
      const brake=f.brake*smooth(1,12,f.vel)
      Object.assign(s,{time:t,d:f.d,l:f.l,vel:f.vel,carId:f.id,gear:f.gear,
        shiftLength:duration,shift:max(0,duration-elapsed),downshift:down,
        rpm,throttle:gas,driveLoad:load,brake,wetness:f.wet,ay,
        slip:.116*launch+.149*brake+.101*smooth(6,11,abs(ay)),
        tcs:(f.id===2?.162:.308)*launch,abs:.29*smooth(.774,1,brake)})
      const p=state.sample(s,f.interior?4:0).slice()
      p[0]=clamp(rpm,256,model.redline)
      p[10]=live
      p[20]=min(1.13,p[20]+.185*pose.wash)
      if(!p.every(Number.isFinite))throw Error('Non-finite sound controls on frame '+i)
      const wall=(1-state.bridge)*(1-.59*state.forest)
      const dry=1-.63*p[14]
      const space=(.013+.103*state.tunnel+.067*state.village+.018*state.forest)*dry
      Object.assign(pose,{p,wet:p[5],left:space+.071*wall*dry*state.cutL,
        right:space+.071*wall*dry*state.cutR,hall:state.tunnel*dry})
      cues.ac.currentTime=t
      cues.pose=pose
      if(i===ignition)cues.ignition(catchTime)
      if(shifts)cues.shift(delta,p)
      if(linked&&state.bridge)cues.joints(s,old.d)
      plan.push(pose)
      old=f
    }
  }
  return plan
}

// Run full 128-sample worklet quanta with fractional-speed readout.
// Resampling after combustion preserves the redline, turbine inertia
// and transmission cuts when the listener is moving towards the car.
function renderShot(Processor,bank,plan,shot,outL,outR){
  const {first,last,pre,post}=shot,start=first*frame,stop=last*frame
  const warm=min(8743+(first%13)*127,stop-start)
  const engine=new Processor({processorOptions:{bank}})
  const a=new Float32Array(129),b=a.slice(),audio=[[a.subarray(1),b.subarray(1)]]
  const controls=plan[first].p.slice(),event={data:controls}
  const rand=random(0xe4c3b9+first)
  const bass=pole(184),tone=pole(1280),treble=pole(5320),slow=pole(18)
  let rotor=128,bodyL=0,bodyR=0,airL=0,airR=0
  let rumble=0,hiss=0,motion=0
  let pan=plan[first].pan,wash=0,level=plan[first].level
  let freq=plan[first].air,width=plan[first].width
  for(let i=start-pre-warm;i<stop+post;i++){
    const index=clamp(i/frame,first,last-1)
    const k=floor(index),f=index-k,p=plan[k],next=plan[min(k+1,last-1)]
    if(rotor>=128){
      a[0]=a[128];b[0]=b[128]
      for(let j=0;j<controls.length;j++)controls[j]=mix(p.p[j],next.p[j],f)
      engine.port.onmessage(event)
      engine.process([],audio)
      rotor-=128
    }
    const j=floor(rotor),u=rotor-j
    const l=mix(a[j],a[j+1],u),r=mix(b[j],b[j+1],u)
    rotor+=mix(p.pitch,next.pitch,f)
    if(i<start-pre)continue
    level+=slow*(p.level-level);pan+=slow*(p.pan-pan)
    freq+=slow*(p.air-freq);width+=slow*(p.width-width)
    wash+=slow*(p.wash-wash)

    // The short wake near a roadside microphone has a slow buffeting
    // component and a brighter, later spray from the contact patches.
    const n=2*rand()-1
    rumble+=bass*(n-rumble)
    motion+=tone*(n-motion)
    hiss+=treble*(n-hiss)
    const gust=wash*(.677*rumble+(.044+.116*p.wet)*(hiss-motion))
    airL+=freq*(l-airL);airR+=freq*(r-airR)
    bodyL+=bass*(airL-bodyL);bodyR+=bass*(airR-bodyR)
    const mid=.5*(airL+airR)+gust
    const side=.5*(airL-airR)*width
    const body=p.inside?.294:.158
    let gain=level
    if(pre&&i<start+pre)gain*=sin(PI*.5*smooth(start-pre,start+pre,i))
    if(post&&i>stop-post)gain*=sin(PI*.5*smooth(stop+post,stop-post,i))
    outL[i]+=(mid+side+body*bodyL)*gain*sqrt(1-pan)
    outR[i]+=(mid-side+body*bodyR)*gain*sqrt(1+pan)
  }
}

// Light stereo returns from the game road's rock cuts, bridge decks
// and tunnels. The delay lines continue ringing through camera edits.
function space(left,right,plan){
  const ring=()=>new Float32Array(16384)
  const l=ring(),r=ring(),ll=ring(),rr=ring(),mask=l.length-1
  const wall=pole(3712),damp=pole(2051),slew=pole(5.1),dc=pole(22)
  let a=0,b=0,c=0,d=0,hall=0,gL=0,gR=0,biasL=0,biasR=0,sum=0
  for(let i=0;i<size;i++){
    const p=plan[floor(i/frame)]
    hall+=slew*(p.hall-hall)
    gL+=slew*(p.left-gL);gR+=slew*(p.right-gR)
    const j=i&mask
    a+=wall*(.73*left[i]+.27*right[i]-a)
    b+=wall*(.73*right[i]+.27*left[i]-b)
    l[j]=a*gL;r[j]=b*gR
    const earlyL=l[(j-802)&mask]+.433*l[(j-279)&mask]
    const earlyR=r[(j-1411)&mask]+.358*r[(j-438)&mask]
    const feedback=.206+.298*hall
    c+=damp*(earlyL+feedback*rr[(j-6117)&mask]-c)
    d+=damp*(earlyR+feedback*ll[(j-4942)&mask]-d)
    ll[j]=c;rr[j]=d
    const gain=.269+.56*hall
    const x=left[i]+earlyL+gain*ll[(j-4955)&mask]
    const y=right[i]+earlyR+gain*rr[(j-6111)&mask]
    biasL+=dc*(x-biasL);biasR+=dc*(y-biasR)
    const taper=smooth(0,193,i)*smooth(size-1,size-11041,i)
    left[i]=(x-biasL)*taper
    right[i]=(y-biasR)*taper
    sum+=left[i]**2+right[i]**2
  }
  return sqrt(sum/(2*size))
}

// Linked look-ahead gain protects short gear attacks without shifting the
// stereo image. Leave a -4.5 dBFS peak margin for the separate score.
function master(left,right,rms){
  if(!(rms>0&&Number.isFinite(rms)))throw Error('Effects stem is silent or invalid.')
  const gain=clamp(.104/rms,.52,1.59)
  const ceiling=.593,gains=channel(),release=1-exp(-1/(.071*rate))
  let future=1,control=1,peak=0,power=0,worst=1
  for(let i=size-1;i>=0;i--){
    const top=gain*max(abs(left[i]),abs(right[i]))
    gains[i]=future=min(1,future+.00291,ceiling/max(.001,top))
  }
  for(let i=0;i<size;i++){
    control=min(gains[i],control+(1-control)*release)
    worst=min(worst,control)
    left[i]*=gain*control;right[i]*=gain*control
    power+=left[i]**2+right[i]**2
    peak=max(peak,abs(left[i]),abs(right[i]))
  }
  return {rmsDBFS:db(sqrt(power/(2*size))),peakDBFS:db(peak),limiterDB:db(worst)}
}

export function renderStem(frames){
  validate(frames)
  const shots=groups(frames),cues=new FilmCues()
  const plan=score(frames,shots,cues)
  const Processor=processorClass(),bank=engineBank(rate)
  const {left,right}=cues
  for(const shot of shots)renderShot(Processor,bank,plan,shot,left,right)
  const rms=space(left,right,plan)
  const stats={shots:shots.length,seconds:size/rate,rate,frames:size,...master(left,right,rms)}
  return {left,right,stats}
}

export function wave24({left,right}){
  const b=Buffer.alloc(44+size*6),rand=random(0x3945de)
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22)
  b.writeUInt32LE(rate,24);b.writeUInt32LE(6*rate,28)
  b.writeUInt16LE(6,32);b.writeUInt16LE(24,34)
  b.write('data',36);b.writeUInt32LE(6*size,40)
  const pcm=x=>x===0?0:round(x*8388607+rand()-rand())
  for(let i=0;i<size;i++){
    b.writeIntLE(pcm(left[i]),44+i*6,3)
    b.writeIntLE(pcm(right[i]),47+i*6,3)
  }
  return b
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [input,output]=process.argv.slice(2)
  if(!input||!output||!output.toLowerCase().endsWith('.wav')||resolve(input)===resolve(output)){
    throw Error('Run node tools/film-sfx.mjs input.json output.wav')
  }
  const frames=JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))
  const stem=renderStem(frames)
  mkdirSync(dirname(resolve(output)),{recursive:true})
  writeFileSync(output,wave24(stem))
  console.log(JSON.stringify(stem.stats))
}
