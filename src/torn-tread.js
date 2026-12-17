import {BufferGeometry,Float32BufferAttribute,Uint8BufferAttribute,Mesh} from 'three'
import {random} from './route.js'

// Geometry grown along the cut in the rotating wheel's own coordinates.
// Radius and bead planes match the three coachbuilt STR1 wheels. The tread
// separates from the fabric plies in curved strips. Exposed short cords
// remain at the lips of the cut. Only failed corners need the extra draw.
const belts=new Map()
const {cos,sin,PI}=Math
function tornTread(data,lip){
  if(belts.has(data.id))return belts.get(data.id)
  const width=[.147,.149,.130][data.id]
  const radius=data.radius
  const p=[],m=[],tri=[]
  const rnd=random(87017+97*data.id)
  function vertex(x,r,a,ink,light){
    const i=p.length/3
    p.push(x,-cos(a)*r,-sin(a)*r)
    m.push(ink,Math.round(light*255))
    return i
  }
  function connect(i,n){
    const a=i-n,b=a+1,c=i,d=c+1
    tri.push(a,b,c,c,b,d)
  }
  // Three zones of the same tear: a broad folded shoulder, lengthwise
  // strips lifted by rotation and short frays around the bead. Most of the
  // circumference stays intact. The lips taper to ragged, staggered ends.
  function flap(angle,span,length,peel,phase,baseFraction,outerFraction){
    const size=14
    const base=lip+(radius-lip)*baseFraction
    const high=lip+(radius-lip)*outerFraction
    const slant=(rnd()-.5)*.021
    const tips=[.738+rnd()*.16,.986,.823+rnd()*.13,1,.62+.29*rnd()]
    for(let i=0;i<=size;i++){
      const u=i/size
      for(let j=0;j<=4;j++){
        const s=j*.25,bow=sin(s*PI)
        const t=u*(1+(tips[j]-1)*u*u)
        const twist=sin(5.83*t+phase)
        const curl=sin(PI*t*.84)
        const mid=angle+t*length
        const rip=(.37+t*t)*(rnd()-.5)*.0071
        const taper=1-.61*t*t
        const r=base+(high-base)*s*taper+(.5*(high-base)+slant)*t*t-.005*bow+
          t*.006*sin(4*mid+phase)+rip+(.006+.012*peel)*curl*twist
        const reach=peel*(.051*curl+.028*t+.005*sin(14*t+phase))*(.77+.22*bow)
        const x=width-.027*(1-t)**3+reach-.009*s*s+.006*bow+.004*sin(8*t+phase+4*s)+.018*t*(s-.5)*twist
        const a=mid+(s-.5)*span*taper+.007*(rnd()-.5)
        const k=vertex(x,r,a,j===0?19:18,.52+.28*bow+.14*rnd())
        if(i&&j)connect(k-1,5)
      }
    }
  }
  flap(-.248,.092,.729,.88,.731,.08,.91)
  flap(.526,.131,-.423,.73,1.98,.31,.944)
  flap(-.486,-.088,.295,.67,2.4,.327,.73)
  for(let i=0;i<13;i++){
    const a=(rnd()-.5)*(i<10?1.507:3.37)
    const span=.027+rnd()*.1
    const len=(rnd()<.37?-1:1)*(.089+.31*rnd())
    const root=.017+rnd()*.44
    flap(a,span,len,(.25+.49*rnd())*(.68+.32*cos(a)),rnd()*PI,root,root+.145+rnd()*.42)
  }
  // Draw independent bundles of short exposed fibres instead of evenly
  // spaced bands. The tips curve in the same direction as their parent.
  for(let group=0;group<8;group++){
    const a=(rnd()-.5)*1.264
    const start=lip+.006+rnd()*.036
    const h=.005+.027*rnd(),length=.073+.27*rnd(),side=group%3?1:-1
    const lift=.009+.031*rnd()
    for(let i=0;i<8;i++){
      const y=start+i*.00127
      const range=length*(.55+.45*rnd())
      const tone=.41+.55*rnd(),lean=.005*rnd()
      for(let j=0;j<=6;j++){
        const t=j/6,f=sin(t*PI)
        for(let u=0;u<2;u++){
          const r=y+t*h+u*(.00125-.00043*t)+.0023*sin(j+a)+t*t*(rnd()-.5)*.012
          const x=width-.006*(1-t)+lift*(.41*t+f)+lean*t+.004*sin(t*9)
          const k=vertex(x,r,a+t*range*side+i*.009,i%3?20:19,tone)
          if(u&&j)connect(k-1,2)
        }
      }
    }
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(p,3))
  geo.setAttribute('finish',new Uint8BufferAttribute(m,2))
  geo.setIndex(tri)
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  belts.set(data.id,geo)
  return geo
}

// Retain the single shared wheel material. Spindle flex and the deck
// clamp in flex.js still run in shadow and reflection views.
export function showTear(car,wheel,theta){
  const u=wheel.userData
  if(!u.belt){
    const {tyreProfile}=car.material.uniforms
    if(!tyreProfile||!wheel.add)return
    const geo=tornTread(car.data,tyreProfile.value[1])
    const mesh=new Mesh(geo,car.material)
    mesh.layers.mask=wheel.layers.mask
    mesh.name='Separated tread and ply cords'
    wheel.add(mesh)
    u.belt=mesh
  }
  u.belt.rotation.x=theta
  u.belt.visible=true
}
