// Generate the relief plate from the same world survey as the drivable road.
// Each sample is 3.2 metres wide. The route and needle are never baked in.
import {altitude,roadPoint,sidePoint,heading,terrainHeight,forests,towns,tunnels,bridges,creeks,ranges,noise,smooth,clamp,mix} from '../src/route.js'
import {extent} from '../src/chart-extent.js'
import {Vector3} from 'three'
import {spawnSync} from 'node:child_process'
import {statSync} from 'node:fs'

const {cols:w,rows:h,pitch:k,north:z0,west:x0}=extent
const height=new Float32Array(w*h),classification=new Uint8Array(w*h),rgb=Buffer.alloc(w*h*3)
const {min,max,sin,cos,abs,sqrt}=Math
const center=new Vector3(),p=new Vector3()
// Parameterise each east/west line so the road offset is measured in the
// plane of its actual bank. This also preserves the outline of each cutting.
let along=25480
for(let j=0;j<h;j++){
  const z=j*k+z0
  while(roadPoint(along,0,0,center).z<z&&along>-1500)along-=1
  const roadX=center.x
  const wet=ranges(along,bridges),town=ranges(along,towns),creek=ranges(along,creeks)
  const bore=ranges(along,tunnels),wood=ranges(along,forests)
  for(let i=0;i<w;i++){
    const x=i*k+x0,r=x-roadX
    let a=-7,d=along,l=r
    if(r> -220&&r<142){
      for(let t=0;t<3;t++){
        const s=sin(heading(d)),c=cos(heading(d))
        const b=roadPoint(d,0,0,p)
        const nx=x-b.x,nz=z-b.z
        l=nx*c+nz*s
        const leap=nx*s-nz*c
        // The broad shoulder is extruded due east beyond 32 m.
        if(abs(l)>32){
          l=(l<0?-32:32)
          const b=sidePoint(d,l,0,p)
          d+=b.z-z
          l+=x-b.x
        }else d+=leap
      }
      a=terrainHeight(d,l)
      if(bore)a+=max(0,40-abs(l))*.78
      if(a>0&&a<6&&!wet)a+=1.25*noise(x*.059,z*.077)
    }
    const ridge=altitude(along)+40+max(0,r-100)*.29+noise(x*.002,z*.003)*86+
                  noise(x*.009,z*.007)*27+noise(x*.017,z*.02)*9
    a=mix(a,ridge,smooth(74,141,r))
    const b=j*w+i
    height[b]=a
    if(a>=.3)classification[b]=creek&&l>5&&l<12?4:town&&abs(r)<37?3:wood?2:1
  }
}
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k0=j*w+i,x=x0+i*k,z=z0+j*k,kind=classification[k0],a=height[k0]
  const m=noise(x*.006,z*.007),m2=noise(x*.016,z*.018),m3=noise(x*.049,z*.039)
  const sand=noise(x*.294,z*.294),brush=noise(x*.124,z*.141)
  let r,g,b
  if(!kind||kind===4){
    const shallow=smooth(-7,.3,a)
    const glint=1+(.09*m+.055*m2+.025*m3+.022*brush+.014*sand)
    r=26*glint+14*shallow;g=68*glint+38*shallow;b=103*glint+15*shallow
    const bank=classification[k0-1]||classification[k0+1]||classification[k0-w]||classification[k0+w]
    if(bank){r+=17;g+=14;b+=5}
  }else{
    const dx=((height[k0+1]??a)-(height[k0-1]??a))/(2*k)
    const dz=((height[k0+w]??a)-(height[k0-w]??a))/(2*k)
    const slope=dx*dx+dz*dz
    const diffuse=clamp((.59*dx+.62*dz+.515)/sqrt(1+slope),-.8,1)
    const shade=(.731+.494*diffuse)*(.926+.105*m2+.092*m3+.118*brush+.139*sand)
    const forest=clamp(.65+.774*m+.472*m2+.25*m3+.122*brush+(kind===2?.451:0),0,1)
    const pale=smooth(.832,3.8,slope)+.244*smooth(199,348,a)
    r=(103-53*forest+72*pale)*shade
    g=(114-36*forest+46*pale)*shade
    b=(69-12*forest+53*pale)*shade
    const village=kind===3&&a>3?1:0
    const snow=smooth(330,407,a+54*m+24*m3+6*sand)*smooth(15302,17305,-z)*smooth(18451,17465,-z)
    if(village){
      const brick=noise(Math.floor((x+.4*z)/8),Math.floor((z-x*.4)/9))
      r+=64+67*brick;g+=39+44*brick;b+=35+34*brick
    }
    r=mix(r,199*shade,snow);g=mix(g,209*shade,snow);b=mix(b,218*shade,snow)
    if(a<3.6){r+=54;g+=39;b+=21}
  }
  rgb[3*k0]=clamp(r,2,236);rgb[3*k0+1]=clamp(g,2,236);rgb[3*k0+2]=clamp(b,2,236)
}
const dest='public/surface/relief.webp'
const run=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','1','-filter_threads','1',
  '-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-i','pipe:0','-frames:v','1','-c:v','libwebp',
  '-quality','82','-compression_level','5','-threads','1',dest],{input:rgb,windowsHide:true})
if(run.status!==0)throw Error(run.stderr.toString())
console.log(w,h,statSync(dest).size,dest)
