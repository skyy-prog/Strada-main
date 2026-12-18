import {clamp,curve,LENGTH} from './route.js'
import {receiveReaction} from './contact.js'
import {designFor} from './livery.js'
import {vehiclePaint} from './motor.js'

const {abs,round,sin,cos,min,max,exp,PI}=Math
const TAU=2*PI
const wrap=x=>x-TAU*round(x/TAU)
const q=x=>round(x*1000)/1000
const valid=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi
const whole=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
function reaction(h){
  if(!Array.isArray(h)||h.length!==17||!h.every(Number.isFinite))return false
  if(!whole(h[0],1e9)||!whole(h[1],1e9)||Math.hypot(h[2],h[3])>118)return false
  for(let i=4;i<12;i++)if(abs(h[i])>(i===5||i===9?3.5:1.75))return false
  return valid(h[12],0,250000)&&abs(h[13])<=110000&&abs(h[14])<=230&&valid(h[15],0,230)&&valid(h[16],0,26000000)
}
// Reaction zero is reserved for a cosmetic rail strike. Older clients
// ignore it as already acknowledged. It never enters the impulse solver.
// Retransmit the dominant strike so a missed packet cannot repair the car.
function railStrike(h){
  const [,id,deltaV,speed,x,z,nx,nz,side,scrape,critical,age,normalImpulse,tangentImpulse,slipSpeed,closing,energyJ]=h
  if(!id||deltaV<=0||abs(side)!==1||!whole(scrape,1)||!whole(critical,1)||
    !valid(age,0,1.75)||!valid(Math.hypot(nx,nz),.99,1.01))return null
  return {id,deltaV,speed,point:[x,.549,z],normal:[nx,0,nz],side,scrape:!!scrape,critical:!!critical,
    age,normalImpulse,tangentImpulse,slipSpeed,closing,energyJ,force:clamp(.065+deltaV/12.3,.065,1),traffic:false,other:null}
}
// Optional v2 sound and suspension telemetry. All scalar ranges and the
// exact count are checked before the numbers reach Web Audio or WebGL.
// Shared wheel order is FL, FR, RL, RR. There is no transmitted input.
const unit=x=>q(clamp(x||0,0,1))
function runningState(s){
  const r=s.ride
  const row=[round(clamp(s.rpm||0,0,15000)),unit(s.driveLoad),unit(s.hand),unit(s.slip),
    unit(s.shiftLength?s.shift/s.shiftLength:0),unit(r.wingStroke),unit(r.wingBrake),unit(s.engineDamage)]
  for(let i=0;i<4;i++){
    const w=r.wheels[i]
    row.push(unit(s.tyreDamage[i]),unit(w.pressure),q(clamp(w.travel,-.16,.16)),unit(w.load),
      unit(w.rotorGlow),q(clamp(w.fold,0,.06)),q(wrap(w.burstAngle)))
  }
  return row
}
function parseRunning(a,tyres){
  if(!Array.isArray(a)||a.length!==36||!whole(a[0],15000)||!a.every(Number.isFinite))return null
  for(let i=1;i<8;i++)if(!valid(a[i],0,1))return null
  const wheels=[]
  for(let i=0;i<4;i++){
    const k=8+7*i
    const damage=a[k],pressure=a[k+1],travel=a[k+2],load=a[k+3],rotorGlow=a[k+4],fold=a[k+5],burstAngle=a[k+6]
    if(!valid(damage,0,1)||!valid(pressure,0,1)||abs(travel)>.16||!valid(load,0,1)||
      !valid(rotorGlow,0,1)||!valid(fold,0,.06)||abs(burstAngle)>3.143)return null
    const burst=!!(tyres&(1<<i))
    wheels.push({damage,pressure,travel,load,rotorGlow,fold:burst?fold:0,burstAngle,burst})
  }
  return {rpm:a[0],driveLoad:a[1],hand:a[2],slip:a[3],shift:a[4],shiftLength:1,
    engineDamage:a[7],visualRide:{wheels,wingStroke:a[5],wingBrake:a[6],burstMask:tyres}}
}
export function readFrame(data){
  if(typeof data!=='string'||data.length>1800)return null
  let row
  try{row=JSON.parse(data)}catch{return null}
  if(!Array.isArray(row)||row.length<26||row.length>27||!row.slice(0,25).every(Number.isFinite))return null
  const [version,stamp,id,tint,a,b,c,d,l,speed,sideVel,yaw,rot,steer,pitch,roll,heave,brake,frontWheel,rearWheel,flags,life,ack,tyres,damage,hits]=row
  if(!(version===1&&row.length===26||version===2&&row.length===27)||!whole(stamp,9e15)||!whole(id,2)||!whole(tint,7)||!whole(flags,31)||
    !valid(d,0,LENGTH)||abs(l)>6||abs(speed)>140||abs(sideVel)>120||abs(yaw)>3.143||abs(rot)>5||
    abs(steer)>1.4||abs(pitch)>1||abs(roll)>1||abs(heave)>1||!valid(brake,0,1)||
    abs(frontWheel)>3.143||abs(rearWheel)>3.143||!whole(life,1e9)||!whole(ack,1e9)||
    !whole(tyres,15)||!valid(damage,0,1)||!Array.isArray(hits)||hits.length>5||!hits.every(reaction))return null
  const running=version===2?parseRunning(row[26],tyres):null
  if(version===2&&!running)return null
  let scar
  if(hits[0]?.[0]===0){
    scar=railStrike(hits.shift())
    if(!scar)return null
  }
  if(hits.some(h=>!h[0]))return null
  return {stamp,id,tint,scar,running,design:designFor([a,b,c]),d,l,speed,sideVel,yaw,rot,steer,pitch,roll,heave,brake,
    frontWheel,rearWheel,paused:!!(flags&1),wrecked:!!(flags&2),finished:!!(flags&4),reverseLight:flags&8?1:0,
    recovering:!!(flags&16),life,ack,tyres,damage,hits}
}

const smoothFields=['speed','sideVel','rot','steer','pitch','roll','heave']
function advance(p,dt){
  const dx=cos(p.yaw)*p.speed-sin(p.yaw)*p.sideVel
  const dy=sin(p.yaw)*p.speed+cos(p.yaw)*p.sideVel
  const k=curve(p.d)
  const deltaD=dx*dt/max(.75,1-k*p.l)
  p.d=clamp(p.d+deltaD,0,LENGTH)
  p.l=clamp(p.l+dy*dt,-4.7,4.7)
  p.yaw=wrap(p.yaw+p.rot*dt-k*deltaD)
}
function newPeer(){
  return {remote:true,active:false,id:0,sign:1,d:0,l:-1.6,speed:0,sideVel:0,yaw:0,rot:0,delay:0,steer:0,brake:0,travel:0,
    frontWheel:0,rearWheel:0,roll:0,pitch:0,heave:0,tyreDamage:[0,0,0,0],engineDamage:0,repairs:0}
}

// Interpolate toward a moving target, not a series of stale sample positions.
// Dynamics keep their 120 Hz clock even on 30 Hz displays or the HTTP relay.
export class RoadPair {
  constructor(seat,motion=1){
    this.motion=motion===2?2:1
    this.host=seat===0
    this.seat=seat
    this.life=0
    this.serial=0
    this.ack=0
    this.pending=[]
    this.incoming=[]
    this.peer=newPeer()
    this.stamp=0
    this.age=Infinity
    this.safe=0
    this.suspended=false
  }
  resetCar(){
    this.life++
    this.safe=1.05
    this.scar=null
    this.incoming.length=0
  }
  resume(row){
    if(row){
      this.life=row.life
      this.ack=row.ack
      this.stamp=row.stamp
      this.serial=row.hits.at(-1)?.[0]||0
    }
    this.resetCar()
  }
  rail(hit,time){
    if(hit.traffic||hit.deltaV<(hit.scrape?.836:1.946))return
    const prev=this.scar
    if(prev&&time-prev.time<.369&&hit.deltaV<prev.row[2]*1.38)return
    const row=[0,(prev?.row[1]||0)+1,hit.deltaV,hit.speed,hit.point[0],hit.point[2],hit.normal[0],
      hit.normal[2],hit.side,Number(hit.scrape),Number(hit.critical),0,hit.normalImpulse,hit.tangentImpulse,
      hit.slipSpeed,hit.closing,hit.energyJ].map(q)
    if(reaction(row)&&railStrike(row))this.scar={row,time}
  }
  frame(s,p,now,paused){
    const stamp=this.stamp=max(this.stamp+1,round(now))
    const id=s.carId,order=p.designs[id]
    const flags=(paused?1:0)|(s.wrecked?2:0)|(s.finished?4:0)|(s.reverseLight?8:0)|(this.safe>0?16:0)
    const tyres=s.ride?.burstMask||0
    let hits=this.pending
    if(this.scar&&hits.length<5){
      this.scar.row[11]=q(clamp(s.time-this.scar.time,0,1.75))
      hits=[this.scar.row,...hits]
    }
    const frame=[this.motion,stamp,id,vehiclePaint(p,id),...order,q(s.d),q(s.l),q(s.vel),q(s.sideVel),
      q(wrap(s.yaw)),q(s.rot),q(s.steer),q(s.pitch),q(s.roll),q(s.heave),q(s.brakeLight||0),
      q(wrap(s.frontWheel)),q(wrap(s.rearWheel)),flags,this.life,this.ack,tyres,q(s.bodyWear),hits]
    if(this.motion===2)frame.push(runningState(s))
    return JSON.stringify(frame)
  }
  receive(frame,now){
    const p=readFrame(frame)
    if(!p||abs(now-p.stamp)>8000||p.stamp<=(this.lastStamp??0))return false
    this.lastStamp=p.stamp
    const age=clamp((now-p.stamp)/1000,0,1.3)
    const was=this.target
    const replace=!was||was.id!==p.id
    const reset=replace||was.life!==p.life
    if(replace){this.peer.active=false;this.peer=newPeer()}
    const t=this.peer
    if(this.host){
      this.serial=max(this.serial,p.ack)
      this.pending=this.pending.filter(h=>h[0]>p.ack&&h[1]===p.life)
    }else{
      for(const h of p.hits){
        if(h[0]<=this.ack)continue
        this.ack=h[0]
        if(h[1]===this.life&&!this.suspended&&age<1)this.incoming.push(h)
      }
    }
    if(!p.paused&&!p.finished)advance(p,min(.225,age))
    if(reset||this.age>1.3||abs(t.d-p.d)>9||abs(t.l-p.l)>4.4||p.paused||p.finished){
      for(const key of [...smoothFields,'d','l','yaw'])t[key]=p[key]
      if(reset){
        t.repairs++;t.engineDamage=0;t.tyreDamage.fill(0)
        t.time=0;t.lastImpact=null;t.tyres=0;t.burstAt=-Infinity
      }
    }
    if(p.scar&&t.lastImpact?.id!==p.scar.id){
      t.lastImpact={...p.scar,time:t.time-p.scar.age-age}
    }
    if(p.tyres&~t.tyres){
      t.burstAt=reset||this.age>1.3?-Infinity:t.time-age
      t.burstCue={mask:p.tyres&~t.tyres,time:t.burstAt}
    }else if(reset)t.burstCue=null
    if(p.running)Object.assign(t,p.running)
    for(let i=0;i<4;i++){
      if(p.tyres&(1<<i))t.tyreDamage[i]=1
      else if(p.running)t.tyreDamage[i]=p.running.visualRide.wheels[i].damage
    }
    this.age=age
    this.target=p
    t.active=age<1.6
    t.id=p.id;t.tint=p.tint;t.design=p.design
    t.frontWheel=p.frontWheel;t.rearWheel=p.rearWheel
    t.brakeLight=t.brake=p.brake;t.reverseLight=p.reverseLight
    t.paused=p.paused;t.wrecked=p.wrecked;t.finished=p.finished
    t.tyres=p.tyres;t.bodyWear=p.damage
    return true
  }
  get solid(){
    return this.host&&this.peer.active&&!this.peer.paused&&!this.peer.finished&&!this.suspended&&
      !this.target?.recovering&&this.age<.52&&this.safe<=0
  }
  strike(other,hit,point,normal,u,v,impulse,friction,slip,closing,energy){
    if(!this.host||other!==this.peer||!this.target)return
    const record=[++this.serial,this.target.life,u,v,hit.point[0],hit.point[2],hit.normal[0],hit.normal[2],
      point[0],point[2],normal[0],normal[2],impulse,friction,slip,closing,energy].map(q)
    if(!reaction(record))return
    this.pending.push(record)
    if(this.pending.length>5)this.pending.shift()
    this.hold=.43
    // Predict the new course until the remote driver acknowledges the impulse.
    for(const key of ['speed','rot','sideVel','yaw','d','l'])this.target[key]=other[key]
  }
  step(s,dt){
    const t=this.peer,p=this.target
    if(!dt)return
    this.safe=max(0,this.safe-dt)
    this.age+=dt
    if(!p)return
    t.time+=dt
    if(this.incoming.length){
      if(!s.finished&&!this.suspended)for(const h of this.incoming)if(h[1]===this.life)receiveReaction(s,t,h)
      this.incoming.length=0
    }
    if(this.age>1.55){t.active=false;return}
    if(this.age>.39||p.paused||p.finished)return
    advance(t,dt);advance(p,dt)
    this.hold=max(0,(this.hold||0)-dt)
    if(!(this.pending.length&&this.hold>0)){
      const a=1-exp(-dt*(this.age<.11?31:16))
      for(const key of smoothFields)t[key]+=(p[key]-t[key])*a
      t.d+=(p.d-t.d)*a
      t.l+=(p.l-t.l)*a
      t.yaw=wrap(t.yaw+wrap(p.yaw-t.yaw)*a)
    }
    t.frontWheel+=dt*t.speed/.343
    t.rearWheel+=dt*t.speed/.351
  }
}
