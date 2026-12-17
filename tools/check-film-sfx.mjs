// Silent synthetic cut list. Use --save to retain JSON and WAV in temp.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {renderStem,wave24} from './film-sfx.mjs'

const sr=48000
function fixture(i){
  const t=i/60
  const shot=(name,id,d,vel,rpm,gear,throttle,wet,interior,distance,pan=0,rate=1,brake=0)=>({
    shot:name,id,d,l:1.75,vel,rpm,gear,throttle,brake,wet,interior,distance,pan,rate,start:i===0
  })
  if(t<2)return shot('ignition',0,208,0,935,1,.031,.47,false,2.2,-.12)
  if(t<6){
    const u=t-2,v=u*10.4,k=v<19?1:v<30?2:3
    return shot('launch',0,208+5.2*u*u,v,Math.max(2040,v*[0,394,249,177][k]),k,.98,.46,false,4.7)
  }
  if(t<9){
    const x=(t-7.5)*43,d=Math.hypot(x,3.5)
    return shot('flyby',0,788+x,43,7421,3,.94,.88,false,d,.97*x/d)
  }
  if(t<13){
    const u=t-9,v=26+6*u,k=v<35?2:v<49?3:4
    return shot('tunnel',1,1471+26*u+3*u*u,v,v*[0,0,241,177,139][k],k,.92,.72,true,.59)
  }
  if(t<16)return shot('detail',2,2967+(t-13)*11,39,5490,3,.86,.96,false,2.65,.21,.282)
  if(t<20){
    const u=t-16
    return shot('lift',2,3015+46*u-2.2*u*u,46-4.4*u,6450-591*u,3,u<1.38?.94:0,.32,false,4.1,-.12,1,u>2?.71:0)
  }
  if(t<24)return shot('valley',1,13176+62*(t-20),62,7888,4,.83,.09,false,22,.36,.78)
  if(t<27.6)return shot('cockpit',1,17231+49*(t-24),49,6932,4,.92,.21,true,.88)
  return shot('coast',0,23715+46*(t-27.6),46,6394,4,t<28.6?.9:.12,.26,false,4+12*(t-27.6))
}

const frames=Array.from({length:1800},(_,i)=>fixture(i))
assert.throws(()=>renderStem(frames.slice(1)),/1800/)
assert.throws(()=>renderStem([{...frames[0],distance:NaN},...frames.slice(1)]),/distance/)
const result=renderStem(frames),{left,right,stats}=result
const bytes=wave24(result)
assert.equal(bytes.length,8640044)
assert.equal(bytes.readUInt16LE(22),2)
assert.equal(bytes.readUInt32LE(24),sr)
assert.equal(bytes.readUInt16LE(34),24)
assert.equal(bytes.readUInt32LE(40),sr*6*30)
assert.equal(stats.shots,9)
assert(stats.peakDBFS<=-4.5&&stats.rmsDBFS> -24&&stats.rmsDBFS< -17)
function rms(channel,a,b){
  let energy=0
  const first=Math.round(sr*a),last=Math.round(sr*b)
  for(let i=first;i<last;i++)energy+=channel[i]**2
  return Math.sqrt(energy/(last-first))
}
for(const channel of [left,right]){
  assert(channel[0]===0&&channel.at(-1)===0)
  assert(channel.every(Number.isFinite))
  assert(rms(channel,.017,.441)>.005,'Silent starter')
  assert(rms(channel,3.64,5.75)>rms(channel,1.3,1.93)*1.6,'Acceleration too quiet')
  assert(rms(channel,13.2,15.92)>.044,'Slow motion lost the engine')
  assert(rms(channel,7.37,7.63)>rms(channel,6.1,6.23)*1.75,'Weak pass')
  for(let i=1;i<frames.length;i++)if(frames[i].shot!==frames[i-1].shot){
    const at=i*800
    assert(Math.abs(channel[at]-channel[at-1])<.131,'Edit click')
    assert(rms(channel,i/60-.031,i/60+.031)>.004,'Empty edit')
  }
}
assert(rms(left,7.06,7.36)>rms(right,7.06,7.36)*1.36,'Incoming pan')
assert(rms(right,7.72,7.98)>rms(left,7.72,7.98)*1.36,'Outgoing pan')
// The flat six fires near 371 Hz here. Estimate the order from the
// samples themselves to catch Doppler reversals and missing pitch travel.
function order(channel,start){
  const n=6144,base=Math.round(sr*start),window=new Float64Array(n)
  for(let i=0;i<n;i++)window[i]=channel[base+i]*(.5-.5*Math.cos(i*2*Math.PI/(n-1)))
  function power(hz){
    const c=2*Math.cos(2*Math.PI*hz/sr)
    let a=0,b=0
    for(let i=0;i<n;i++){
      const t=window[i]+c*b-a
      a=b;b=t
    }
    return a*a+b*b-c*a*b
  }
  let best=0,bin=0
  for(let f=305;f<445;f+=2){
    const value=power(f)+power(f*2)+.54*power(3*f)+.62*power(f*.5)
    if(value>best){best=value;bin=f}
  }
  return bin
}
const incoming=order(left,7.14),outgoing=order(right,7.72)
assert(incoming>386&&incoming<431&&outgoing<357&&outgoing>316,'Passing pitch')
if(process.argv.includes('--save')){
  mkdirSync('temp',{recursive:true})
  writeFileSync('temp/sonic-film-fixture.json',JSON.stringify(frames))
  writeFileSync('temp/sonic-film-fixture.wav',bytes)
}
console.log({...stats,incoming,outgoing,sha256:createHash('sha256').update(bytes).digest('hex')})
