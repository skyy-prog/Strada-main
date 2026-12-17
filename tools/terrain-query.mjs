import * as T from 'three'
import {roadPoint,groundPoint,heading} from '../src/route.js'
import {cuts} from '../src/verge-ground.js'
const {abs,cos,sin,floor}=Math
// Invert the local road transform to find the cross-section holding
// a point on a stem. A short projection iteration converges at bends.
const base=new T.Vector3(),v=new T.Vector3()
function closest(p,d){
  for(let k=0;k<4;k++){
    const a=heading(d)
    roadPoint(d,0,0,base)
    const dd=(p.x-base.x)*sin(a)-(p.z-base.z)*cos(a)
    d+=dd
    if(abs(dd)<.00001)break
  }
  return d
}
function lateral(p,d){
  roadPoint(d,0,0,base)
  return (p.x-base.x)*cos(heading(d))+(p.z-base.z)*sin(heading(d))
}
const soil=new Map()
function station(d,i,s){
  const k=64*d+i*s+(s<0?-1:0)
  if(!soil.has(k))soil.set(k,groundPoint(d,cuts[i]*s))
  return soil.get(k)
}
function testCell(p,d,i,s){
  if(i<0||i>cuts.length-2)return -Infinity
  const j=s>0?i:i+1,k=j+s
  const a=station(d,j,s),b=station(d,k,s),c=station(d+2,k,s),e=station(d+2,j,s)
  if((e.x-b.x)*(p.z-b.z)-(e.z-b.z)*(p.x-b.x)>0)return triangleY(p,b,c,e)
  return triangleY(p,a,b,e)
}
function triangleY(p,a,b,c){
  const x=b.x-a.x,z=b.z-a.z,u=c.x-a.x,t=c.z-a.z
  const det=x*t-u*z
  const i=((p.x-a.x)*t-(p.z-a.z)*u)/det,j=((p.z-a.z)*x-(p.x-a.x)*z)/det
  if(i< -1e-5||j< -1e-5||i+j>1.00001)return -Infinity
  return a.y+i*(b.y-a.y)+j*(c.y-a.y)
}
function measure(p,approx){
  const d=closest(p,approx),l=lateral(p,d)
  const s=Math.sign(l),first=floor(d*.5)*2
  let i=0
  while(cuts[i+1]<abs(l)&&i<cuts.length-2)i++
  for(const n of [first,first+2,first-2])for(const offset of [0,1,-1]){
    const y=testCell(p,n,i+offset,s)
    if(Number.isFinite(y))return p.y-y
  }
  throw Error('Unlocated point at '+d+', '+l)
}

export {base,v,closest,lateral,measure,soil}
