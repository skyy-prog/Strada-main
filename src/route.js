import {Vector3, MathUtils} from 'three'
export const {clamp,lerp}=MathUtils
export const mix=lerp
export const TAU=Math.PI*2
export const LENGTH=24000, STAGE=4000, CHUNK=80, PAVE=4.25, RAIL=4.68
const passoSections=[
  {name:'Lago di Sera',label:'Lakeside',start:0},
  {name:'Bosco Verde',label:'Old forest',start:4000},
  {name:'San Luca',label:'The villages',start:8000},
  {name:'Val di Rocca',label:'Upper valley',start:12000},
  {name:'Passo delle Aquile',label:'Mountain pass',start:16000},
  {name:'Costa d’Oro',label:'Sunset coast',start:20000}
]
const skyismsSections=[
  {name:'Aerie Crown',label:'High peaks',start:0},
  {name:'Thunderwood',label:'Storm forest',start:4000},
  {name:'Glasswater Coast',label:'Turquoise ocean',start:8000},
  {name:'Sunfall Keys',label:'Cherry blossom shore',start:12000},
  {name:'Novacrest',label:'Modern city',start:16000},
  {name:'Skybreak Ridge',label:'Stunt highlands',start:20000}
]
const passoFeatures={
  sections:passoSections,finishName:'Punta Stella',
  tunnels:[[1472,1648],[5352,5512],[7112,7352],[10400,10560],[12912,13128],[14800,14944],[16312,16720],[19040,19144],[21136,21336],[22960,23152]],
  bridges:[[712,1032],[2896,3128],[5896,6080],[8936,9312],[11304,11576],[14104,14456],[17832,18144],[19712,19928],[20600,20976],[22520,22704],[23592,23792]],
  towns:[[2096,2392],[3248,3520],[7792,8544],[9632,9920],[10720,11112],[12128,12400],[15304,15648],[18640,18840],[21456,21920],[23232,23472]],
  creeks:[[3720,4676],[4968,5264]],
  forests:[[185,593],[1100,1440],[1730,1920],[2512,2776],[3696,5312],[5528,5856],[6224,7056],[7384,7624],[9440,9592],[11592,11960],[12600,12880],[13296,13904],[15016,15208],[15920,16200],[18360,18592],[19360,19648],[22064,22416]]
}
const skyismsFeatures={
  sections:skyismsSections,finishName:'Skybreak Point',
  tunnels:[],bridges:[],towns:[],creeks:[[3880,5180]],
  forests:[[-200,3900],[4096,7850],[19600,20400],[21700,23900]]
}
export let sections=passoFeatures.sections
export let finishName=passoFeatures.finishName
export let tunnels=passoFeatures.tunnels
export let bridges=passoFeatures.bridges
export let towns=passoFeatures.towns
export let creeks=passoFeatures.creeks
export let forests=passoFeatures.forests
let routeMode='passo'
export const ranges=(d,arr,pad=0)=>{
  for(let i=0;i<arr.length;i++){
    const a=arr[i]
    if(d<a[0]-pad)return null
    if(d<=a[1]+pad)return a
  }
  return null
}
export function smooth(a,b,x){
  const f=clamp((x-a)/(b-a),0,1)
  return f*f*(3-2*f)
}
export function blend(d,list,pad){
  const m=ranges(d,list,pad)
  return m?smooth(-pad,0,Math.min(d-m[0],m[1]-d)):0
}
export function random(seed){
  let x=seed|0
  return ()=>{
    x=x+0x6d2b79f5|0
    let t=Math.imul(x^x>>>15,1|x)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}
function hash(i){
  let k=Math.imul(i^0x51b7028f,0x68e31da4)
  k=Math.imul(k^(k>>>14),0x1b56c4e9)
  return ((k^k>>>13)>>>0)/2147483648-1
}
export function noise(x,z){
  const i=Math.floor(x),j=Math.floor(z),fx=smooth(0,1,x-i),fz=smooth(0,1,z-j)
  const k=i+j*9311
  return mix(mix(hash(k),hash(k+1),fx),mix(hash(k+9311),hash(k+9312),fx),fz)
}
export const stageAt=d=>clamp(Math.floor(d/STAGE),0,sections.length-1)
export function timeStr(t){
  if(!(t>=0)||!Number.isFinite(t))return '–:––.–––'
  const ms=Math.floor(t*1000+1e-6)
  return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0')
}
// All world queries share the same arc length table. Positive offset is the uphill shoulder.
const pad=1600, size=LENGTH+pad*2+10
const elevation=[
  [-1700,48],[-200,68],[0,62],[181,55],[530,61],[1130,85],[1600,67],[2270,34],[2690,25],[2970,39],[3500,20],[4040,38],
  [4700,71],[4960,68],[5540,95],[5910,121],[6400,99],[6760,103],[7350,57],[7800,26],[8400,11],[8750,24],[9170,29],[9610,18],[10106,36],[10740,62],[11060,65],[11450,88],[11720,79],[12410,117],
  [13190,174],[13600,185],[14180,217],[14600,198],[15500,267],[15940,289],[16380,322],[16700,338],[17440,354],[18000,326],[18300,301],[18880,278],[19400,242],[19770,214],[20100,222],[20600,184],[21030,163],[21440,135],[22040,119],[22540,83],[23010,75],[23400,47],[23870,58],[24180,65],[25700,72]
]
function sampleSpline(points,d,i){
  const [a,y]=points[i], [b,t]=points[i+1], [c,r]=points[Math.max(0,i-1)], [e,q]=points[Math.min(i+2,points.length-1)]
  const f=(d-a)/(b-a)
  const m0=(t-r)*(b-a)/(b-c),m1=(q-y)*(b-a)/(e-a)
  return mix(y,t,f*f*(3-2*f))+f*(1-f)*((1-f)*m0-f*m1)
}
const initHeading=[[-1700,0],[-440,-.16],[-189,.31],[-76,-.028],[-12,-.009],[5,.007],[73,.395],[105,.48],[190,-.281],[235,-.336],[317,.385],[376,.416],[468,-.174],[552,-.465],[661,.199],[721,.192],[851,-.354],[999,-.196]]
const skyismsHeading=[[-1700,0],[-440,.24],[-189,-.34],[-76,-.07],[-12,.015],[5,.025],[73,-.17],[105,-.44],[190,.38],[235,.16],[317,-.4],[376,.54],[468,-.22],[552,.61],[661,-.13],[721,-.29],[851,.42],[999,.17]]
const skyismsElevation=[
  [-1700,280],[-200,230],[0,260],[800,380],[1800,680],[2900,900],[3650,1040],[4300,970],
  [5200,760],[6200,560],[7200,350],[8000,190],[8700,115],[9600,74],[10500,38],[11500,22],
  [12500,32],[13600,53],[14800,96],[15800,138],[16500,158],[17600,188],[18800,142],
  [19800,120],[20700,220],[21600,450],[22600,760],[23600,990],[24180,1020],[25700,920]
]
function buildPath(seed,headingPoints,elevationPoints,twists,bendSpans){
  const X=new Float64Array(size), Z=new Float64Array(size), Y=new Float64Array(size),
        A=new Float64Array(size), K=new Float64Array(size), S=new Float64Array(size), B=new Float64Array(size)
  const nodes=headingPoints.slice()
  const rng=random(seed)
  let d=999,a=headingPoints.at(-1)[1]
  while(d<LENGTH+pad+20){
    const sec=stageAt(d)
    const twist=twists[sec]
    const b=rng()>.73?a*.48+(rng()-.5)*.51:-Math.sign(a||1)*(.15+rng()*.57)*twist
    const span=Math.max(Math.abs(a-b)*bendSpans[sec],(74+rng()**2*125)/twist)
    d+=span
    nodes.push([d,b]);a=b
    if(rng()<.21){
      d+=28+26*rng()
      a*=.945; nodes.push([d,a])
    }
  }
  let gi=0,hi=0
  for(let i=0;i<size;i++){
    const d=i-pad
    while(d>nodes[gi+1][0])gi++
    while(d>elevationPoints[hi+1][0])hi++
    A[i]=sampleSpline(nodes,d,gi)
    Y[i]=sampleSpline(elevationPoints,d,hi)+1.55*Math.sin(.019*d+.16)+.8*Math.sin(.0083*d+.51)+.117*Math.sin(d*.047)
    if(i>0){
      const theta=(A[i-1]+A[i])*.5
      const len=Math.sqrt(1-(Y[i]-Y[i-1])**2)
      X[i]=X[i-1]+Math.sin(theta)*len;Z[i]=Z[i-1]-Math.cos(theta)*len
    }
  }
  for(let i=1;i<size-1;i++){
    S[i]=(Y[i+1]-Y[i-1])*.5
    K[i]=(A[i+1]-A[i-1])*.5
    B[i]=clamp((A[Math.min(size-1,i+15)]-A[Math.max(0,i-15)])*-.114,-.065,.065)
  }
  const ox=X[pad],oz=Z[pad]
  for(let i=0;i<size;i++){X[i]-=ox;Z[i]-=oz}
  return {X,Z,Y,A,K,S,B}
}
const passoPath=buildPath(0xd66e21,initHeading,elevation,[.9,.93,.84,1.04,1.16,.90],[118,107,132,100,86,111])
const skyismsPath=buildPath(0x5ca71d,skyismsHeading,skyismsElevation,[1.12,1.08,.82,.76,.93,1.24],[90,99,144,157,126,78])
let {X,Z,Y,A,K,S,B}=passoPath
const get=(data,d)=>{const a=clamp(d+pad,1,size-3),i=Math.floor(a);return mix(data[i],data[i+1],a-i)}
export function setRouteMode(world='passo',straight=false){
  if(world!=='passo'&&world!=='skyisms')throw Error('Unknown world route: '+world)
  routeMode=straight?'straight':world
  const feature=routeMode==='skyisms'?skyismsFeatures:passoFeatures
  sections=feature.sections;finishName=feature.finishName
  tunnels=feature.tunnels;bridges=feature.bridges;towns=feature.towns
  creeks=feature.creeks;forests=feature.forests
  ;({X,Z,Y,A,K,S,B}=routeMode==='skyisms'?skyismsPath:passoPath)
}
export function setStraightRoad(enabled){setRouteMode('passo',enabled)}
export function isStraightRoad(){return routeMode==='straight'}
export function isSkyismsRoad(){return routeMode==='skyisms'}
export function coastBlend(d){
  return isSkyismsRoad()?smooth(7800,8400,d)*(1-smooth(15600,16200,d)):smooth(17260,20620,d)
}
export function beachBlend(d){
  return isSkyismsRoad()?coastBlend(d)*(.45+.55*smooth(11200,11800,d)*(1-smooth(14800,15400,d))):0
}
export function cherryBlend(d){
  if(!isSkyismsRoad())return 0
  return smooth(-200,120,d)*(1-smooth(3900,4300,d))
}
export function coastPuddle(d,l=0){
  const lane=Math.abs(l)
  if(!isSkyismsRoad()||lane>4.45)return 0
  const pattern=.5+.25*Math.sin(d*.19+Math.sin(lane*2.1)*1.3)+.25*Math.sin(d*.071+lane*4.4)
  return beachBlend(d)*(1-smooth(3.55,4.45,lane))*.84*smooth(.48,.82,pattern)
}
export const heading=d=>isStraightRoad()?0:get(A,d)
export const grade=d=>isStraightRoad()?0:get(S,d)
export const altitude=d=>isStraightRoad()?62:get(Y,d)
export const curve=d=>isStraightRoad()?0:get(K,d)
export const bank=d=>isStraightRoad()?0:get(B,d)
export function roadPoint(d,l=0,h=0,target=new Vector3()){
  if(isStraightRoad())return target.set(l,62+h,-d)
  const a=heading(d)
  return target.set(get(X,d)+l*Math.cos(a),get(Y,d)+h+l*bank(d),get(Z,d)+l*Math.sin(a))
}
export function direction(d,target=new Vector3()){
  if(isStraightRoad())return target.set(0,0,-1)
  const a=heading(d)
  return target.set(Math.sin(a),grade(d),-Math.cos(a)).normalize()
}
export function sidePoint(d,l,h=0,target=new Vector3()){
  const limited=clamp(l,-32,32)
  roadPoint(d,limited,h,target)
  target.x+=l-limited
  return target
}
export const creekExtent=d=>blend(d,creeks,31)
export const creekWidth=d=>10.84+1.38*noise(d*.034,932)+.516*noise(d*.093,388)
// Sample the longitudinal profile through a monotone warp. Closely
// spaced contours form little pools and rapids without reversing the flow.
export const creekHead=d=>altitude(d+1.538*Math.sin(.45*d)+.171*Math.sin(1.34*d))-.388+bank(d)*5.25
// Uneven banks left by the plough. Their height also controls the snow
// coverage in the ground material. Keep the kerbs and bridge joints clear.
export function drift(d,l){
  if(isSkyismsRoad())return 0
  if(d<16732||d>18344)return 0
  const width=Math.abs(l)
  if(width<4.53||width>8.38)return 0
  const verge=smooth(4.53,5.25,width)*(1-smooth(5.41,8.38,width))
  const line=smooth(16732,16926,d)*(1-smooth(17980,18344,d))*(1-blend(d,bridges,35))
  const pile=noise(d*.056,Math.sign(l)*8+.047*width)+.313*noise(d*.311,l*.651)
  return (.023+.287*smooth(-.223,.794,pile))*line*verge
}
export function terrainHeight(d,l){
  if(isStraightRoad())return 62
  if(l< -32){
    if(isSkyismsRoad()&&!coastBlend(d))return terrainHeight(d,-l)
    // Continue the road section down to the actual water level. The old
    // profile resumed climbing offshore and was cut off at a constant
    // offset, leaving angular yellow wedges across the mouth of a bay.
    if(l<=-166)return -7
    const edge=terrainHeight(d,-32)
    if(edge<0)return -7
    if(isSkyismsRoad()){
      const coast=coastBlend(d)
      const x=-l-32
      if(coast>0){
        const back=Math.max(edge,-1.2)
        const sand=smooth(0,58,x)*(1-smooth(62,82,x))
        const beach=mix(back,.08,sand)
        if(x<=82)return mix(back,beach,coast)
        const shallow=mix(.08,-.72,smooth(82,166,x))
        return mix(back,shallow,coast)
      }
    }
    const wood=blend(d,forests,76)
    const broad=noise(d*.0082,62.59),bay=noise(d*.021,19.36)
    const span=clamp(7+Math.pow(edge,.863)*1.32+wood*18+broad*18+bay*9,13,142)
    const x=-l-32
    const along=noise(d*.052,x*.039)+.47*noise(d*.119,x*.092)
    const f=(x+smooth(0,22,x)*(along*4.32+2.35*noise(d*.155,x*.182)))/span
    const rough=(3.47*along+7.82*broad+4.31*bay+2.64*noise(d*.029,x*.031))*smooth(0,13,x)
    // Shadowed ribs alternate with lower coves. Even in heavily wooded
    // areas the outermost points meet the lake on an irregular contour.
    const rib=1.-Math.abs(noise(.034*d+x*.006,x*.032))
    // Vertical curtains at the end of a gallery used to read as straight
    // triangular ramps across the lake. Interleave a short crest, steeper
    // joint faces and a longer foot of loose stone. The surface still
    // shares its first point with the regularly spaced verge survey.
    const cap=smooth(47,108,edge)
    const fault=noise(d*.031+x*.014,104.31+x*.022)
    const offset=.107*cap*fault+.041*noise(d*.137,x*.053)
    const front=f+offset*smooth(0,.26,f)
    const scar=.221*smooth(-.04,.261,front)+.493*smooth(.192,.424,front)+
               .213*smooth(.373,.767,front)+.073*smooth(.61,.931,front)
    const fall=mix(f,scar,.802*cap*smooth(0,7,x))
    const fluting=(rib-.558)*6.7+noise(d*.162,x*.263)*2.61
    const base=rough*(1.-smooth(.78,1.08,f))
    const shoulder=smooth(0,.157,f)*(1.-smooth(.54,1.,f))
    const y0=edge*(1.-fall)+base+shoulder*(rib*7.9-6.+cap*fluting*1.72)
    return mix(clamp(y0,-7,Math.max(6,edge+3)), -7, smooth(107,134,x))
  }
  const a=Math.max(0,Math.abs(l)-PAVE)
  const rocky=(noise(d/21,l/9)+.55*noise(d/7,l/3)+.2*noise(d/2,l/1.26))*Math.min(3.1,.07+a*.128)
  const viaduct=blend(d,bridges,24)
  const village=blend(d,towns,32)
  const wood=blend(d,forests,76)
  const cliff=blend(d,tunnels,35)
  const gradeBias=bank(d)*clamp(l,-32,32)
  let height
  if(l>0){
    const strength=.87+.31*Math.cos(d*.021)+.56*noise(d/83,15)
    height=.043+Math.max(0,a-.95)*(.78+.36*strength)*Math.max(.16,strength)
    height+=rocky+.14*noise(d*.24,l*.2)
    height+=smooth(.6,10,a)*cliff*11.6
    height=mix(height,Math.max(0,a-14)*1.07+.01+rocky*.16,village)
    if(d>3686&&d<5296&&l<21){
      const ext=creekExtent(d)
      if(ext>0){
        const end=creekWidth(d)
        const channel=smooth(5.03,6.55,l)*(1-smooth(end-1.62,end+.57,l))
        const flood=creekHead(d)-altitude(d)-gradeBias-.44+rocky*.212
        const rise=.113+Math.max(0,l-end)*(.87+strength*.722)+rocky*.678
        const slope=mix(rise,height,smooth(end+2.35,20.,l))
        height=mix(height,mix(slope,flood,channel),ext*smooth(4.93,5.51,l))
      }
    }
  }else{
    const slope=1.09+.35*noise(d*.009,52)
    height=.01-Math.max(0,a-1.11)*slope+rocky
    height=mix(height,Math.max(0,a-1.32)*(.35+noise(d*.019,42)*.32)+rocky*1.29,wood*.98)
    height=mix(height,.01+rocky*.11-Math.max(0,a-14)*1.17,village*.78)
    height=mix(height,Math.max(0,a-.33)*1.41+rocky+11*smooth(.8,8,a),cliff)
  }
  const y=altitude(d)+gradeBias-.038+smooth(0,.84,a)*height+drift(d,l)
  // The cut under a bridge is full width beneath the deck. Farther
  // out, gullies meet it at oblique angles. Keep the abutments fixed.
  const west=smooth(10,32,-l)
  let notch=viaduct
  if(west&&ranges(d,bridges,56)){
    const swale=blend(d,bridges,39+12*noise(d*.038,l*.147))
    notch=mix(viaduct,swale,west)
  }
  let final=mix(y,Math.min(-3,y-51),notch)
  if(l>25){
    const p=sidePoint(d,l)
    const n=noise(p.x*.006,p.z*.006)
    const far=altitude(d)+10+Math.min(126,l*.433)*(.68+.56*n)+noise(d*.019,l*.052)*6
    final=mix(final,far,smooth(25,84,l))
  }
  if(l< -29)final-=(-(l+29)/54)*Math.max(0,final+5)*.81
  return final
}
export function groundPoint(d,l,h=0){
  const v=sidePoint(d,l);v.y=terrainHeight(d,l)+h
  return v
}
export function tunnelShade(d){
  const m=ranges(d,tunnels,9)
  return m?smooth(-7,9,Math.min(d-m[0],m[1]-d)):0
}
