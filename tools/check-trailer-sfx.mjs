// Silent synthetic cut list. Use --save to retain JSON and WAV in temp.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {prepareFrames,renderStem,wave24} from './trailer-sfx.mjs'

const sr=48000,at=1800
const hit={speed:54,deltaV:24,closing:24,energyJ:416000,normalImpulse:36800,
  tangentImpulse:11031,side:-1,point:[-.935,.55,-1.89],normal:[-.85,0,-.52],
  slipSpeed:26,critical:true,fire:false}
function fixture(i){
  const t=i/60
  const shot=(name,id,d,vel,rpm,gear,throttle,wet,interior,distance,pan=0,rate=1,brake=0)=>({
    shot:name,model:id,d,l:1.75,vel,rpm,gear,throttle,brake,wet,interior,distance,pan,rate,start:i===0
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
  const contactD=3520
  if(t<27.6){
    const u=t-24
    return shot('cockpit',1,contactD-129.6-49*3.6-2.5*3.6+49*u+.69444*u*u,49+1.389*u,
      6932+189*u,4,.92,.21,true,.88)
  }
  if(t<30){
    const u=t-27.6
    return {...shot('brake',1,contactD+54*(t-30),54,7612,4,t<29.63?.88:0,
      .63,false,8-u,.21-u*.18,1,t>=29.63?.81:0),
      l:1.75-4.2*(u/2.4)**6,slip:Math.max(0,(u-2)*1.98)}
  }
  if(t<34.6){
    const u=t-30,slow=u<2.8,v=Math.max(-1.6,22-9*u)
    return {...shot(slow?'contact':'release',1,contactD+4*u-.8*u*u,v,0,v<0?-1:4,0,
      .64,false,slow?3.5+u*.88:8.2,-.25+u*.075,slow?.18:1),
      l:-2.45,impact:i===at?hit:null,wrecked:true,fire:false,sideVel:6*Math.exp(-2*u),
      slip:Math.max(0,1-.67*u),scrape:Math.max(0,.84-.63*u),grinding:Math.max(0,.77-.62*u)}
  }
  const u=t-34.6
  return shot('coast',0,23715+46*u,46,6394,4,u<1.6?.9:.12,.26,false,4+12*u)
}

const frames=Array.from({length:2400},(_,i)=>fixture(i))
const alt=(i,f)=>frames.map((x,j)=>i===j?{...x,...f}:x)
assert.throws(()=>renderStem(frames.slice(1)),/2400/)
assert.throws(()=>prepareFrames(alt(1,{distance:NaN})),/distance/)
assert.throws(()=>prepareFrames(alt(7,{model:6})),/model/)
assert.throws(()=>prepareFrames(alt(80,{impactFrame:2400})),/impactFrame/)
assert.throws(()=>prepareFrames(alt(at,{impact:{point:[1,NaN,2]}})),/impact.point/)
const marker=alt(at,{impact:null}).map((x,i)=>({...x,id:2,wrecked:undefined,
  impactFrame:x.shot==='contact'?at:undefined,impact:i===at+210||i===at+211?true:null}))
const indices=a=>prepareFrames(a).flatMap((f,i)=>f.impact?[i]:[])
assert.deepEqual(indices(marker),[at,at+210])
assert.equal(prepareFrames(marker)[at].id,1)
assert.equal(prepareFrames(marker)[at].impact.fire,false)
assert.deepEqual(indices(alt(at,{impact:null})),[at])
assert.deepEqual(indices(alt(at,{impact:true})),[at])
assert.deepEqual(indices(alt(at,{impact:hit,impactFrame:at})),[at])
assert.deepEqual(indices(frames.map((x,i)=>i>=at&&i<at+6?{...x,wrecked:false}:x)),[at])
assert.deepEqual(indices(alt(at,{model:1,id:2,vel:-1.6})),[at])
assert.deepEqual(indices(alt(at-1,{impact:{critical:false,scrape:true,deltaV:.8}})),[at-1,at])
assert.deepEqual(indices(alt(at+1,{impact:hit})),[at])
assert.deepEqual(indices(alt(at,{impact:{...hit,fire:true}})),[at])
assert.equal(prepareFrames(alt(at,{model:undefined,id:1}))[at].id,1)
const copy=JSON.stringify(frames)
const result=renderStem(frames),{left,right,stats}=result
const bytes=wave24(result)
assert.equal(bytes.length,11520044)
assert.equal(bytes.readUInt16LE(22),2)
assert.equal(bytes.readUInt32LE(24),sr)
assert.equal(bytes.readUInt16LE(34),24)
assert.equal(bytes.readUInt32LE(40),sr*6*40)
assert.equal(JSON.stringify(frames),copy)
assert.deepEqual(stats.models,[0,1,2])
assert.deepEqual(stats.impacts,[at])
assert.equal(stats.shots,12)
assert.equal(stats.frames,sr*40)
assert.deepEqual(stats.shifts,[230,294,630,770])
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
    if(frames[i].shot!=='release')assert(rms(channel,i/60-.031,i/60+.031)>.004,'Empty edit')
  }
}
assert(rms(left,7.06,7.36)>rms(right,7.06,7.36)*1.36,'Incoming pan')
assert(rms(right,7.72,7.98)>rms(left,7.72,7.98)*1.36,'Outgoing pan')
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
assert(incoming>385&&outgoing<357,'Doppler pitch missing')
const hitL=rms(left,30,30.125),hitR=rms(right,30,30.125)
const pre=rms(left,29.926,29.999),first=rms(left,30,30.011)
const tail=rms(left,30.24,30.51),release=rms(left,33.11,34.02)
assert(hitL>hitR*1.12,'Contact pan')
assert(hitL>.094&&first>.088&&first>pre*2,'Weak contact onset')
assert(tail>.003&&tail<hitL*.75&&release<hitL*.21,'Crash decay')
function treble(channel,a,b){
  let energy=0
  for(let i=sr*a;i<sr*b;i++)energy+=(channel[i]-channel[i-1])**2
  return Math.sqrt(energy/(sr*(b-a)))
}
const debris=treble(left,30.75,31.75)
assert(debris>treble(left,33.25,34.25)*1.5,'Lost impact debris')
if(process.argv.includes('--save')){
  mkdirSync('temp',{recursive:true})
  writeFileSync('temp/sonic-trailer-fixture.json',JSON.stringify(frames))
  writeFileSync('temp/sonic-trailer-fixture.wav',bytes)
}
console.log({...stats,incoming,outgoing,hitL,hitR,pre,first,tail,debris,release,sha256:createHash('sha256').update(bytes).digest('hex')})
