"""Tabulate the radiative transfer through one seeded bank of orographic cloud.

The two WebP textures are six scalar lookup channels, not a pair of skies.
The browser shades a single continuous cloud volume while the light moves.
Run with 'full' for 6144 longitudes or 'draft' to write to temp/clouds.
The single small offscreen tile is intentionally synchronised and throttled.
"""
from pathlib import Path
import math
import sys
import time
import moderngl as gl
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ('temp/clouds' if 'draft' in sys.argv else 'public/surface')
OUT.mkdir(exist_ok=True, parents=True)
ctx = gl.create_standalone_context(require=430)
rng = np.random.default_rng(5353)
R = 128
tex = ctx.texture3d((R, R, R), 1, rng.integers(0, 256, (R, R, R), dtype=np.uint8).tobytes())
tex.filter = (gl.LINEAR, gl.LINEAR)
tex.use(0)
prog = ctx.program(vertex_shader="""#version 430
void main(){
    gl_Position=vec4((gl_VertexID==1?3.:-1.),(gl_VertexID==2?3.:-1.),0.,1.);
}""",fragment_shader="""#version 430
layout(location=0) out vec4 volume;
layout(location=1) out vec4 sunPaths;
uniform sampler3D lattice;
uniform vec2 size,tile;
const float PI=3.14159265359;
const float bottom=1.124;
const float top=3.07;
const mat3 airFlow=mat3(.00,.80,.60, -.80,.36,-.48, -.60,-.48,.64);
float hash(vec2 p){
    vec3 r=fract(vec3(p.xyx)*.1031);
    r+=dot(r,r.yzx+33.33);
    return fract((r.x+r.y)*r.z);
}
float noise(vec3 p){
    vec3 t=fract(p);
    return textureLod(lattice,(floor(p)+t*t*(3.-2.*t)+.5)/128.,0.).r*2.-1.;
}
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float vapour(vec3 p,bool detailed){
    // Dimensions in km. A common low condensation level gives a ragged
    // but well-defined base. Individual cells grow to different heights.
    float h=(p.y-bottom)/(top-bottom);
    if(h<=0.||h>=1.)return 0.;
    vec3 a=p*vec3(.397,.659,.397)+vec3(73.,47.,49.);
    vec2 shift=vec2(noise(a*2.813+47.19),noise(a*3.94+19.319));
    a.xz+=.114*shift;
    a.y+=.159*noise(a*1.217+vec3(3.43,43.26,58.97));
    float base=noise(a*.57+10.)*.427+noise(a)*.564+.258*noise(a*2.39+7.);
    float relief=noise(airFlow*a*3.1+41.);
    float lift=h+.052*relief+.033*base;
    float profile=.294-1.11*sq(lift-.363)-.238*lift;
    float density=base+profile-.368;
    if(density<-.622||lift<-.067)return 0.;
    // Break up broad surfaces with wind-sheared curls. Unlike a hole
    // aligned with the key ray, disjoint cells allow horizontal gaps.
    vec3 q=airFlow*(a*3.81)+vec3(13.45,7.23,17.)+.264*relief;
    float f=.342*noise(q);
    q=airFlow*q*2.107+vec3(25.1,3.8,8.2);
    f+=.223*noise(q+.921*f);
    q=airFlow*q*2.125+vec3(7.5,23.2,12.4);
    f+=.136*noise(q+.92*f);
    q=airFlow*q*2.139+vec3(9.9,6.1,4.7);
    f+=.084*noise(q+f*1.29);
    if(detailed){
        q=airFlow*q*2.191+vec3(14.1,17.4,21.);
        f+=.064*noise(q+f*2.1);
        q=airFlow*q*2.011+vec3(21.3,1.4,4.9);
        f+=.042*noise(q+3.*f)+.024*noise(q*2.114+f*3.2);
    }
    float flow=noise(a*.728+vec3(11.13,71.9,42.47));
    float opening=smoothstep(.22,.764,flow+.417*relief);
    density+=1.129*f-.223*opening;
    float foot=smoothstep(.002,.099,lift+.046*f+.033);
    return smoothstep(-.056,.353,density)*foot*(1.-smoothstep(.531,1.,lift));
}
float radiance(vec3 p,vec3 sun,float shift){
    float optical=0.,stride=.029;
    float dist=.014;
    for(int i=0;i<8;i++){
        optical+=vapour(p+sun*dist*shift,false)*stride;
        dist+=stride;
        stride*=1.795;
    }
    // Multiple-scattering approximation with a broad diffusion lobe.
    return .681*exp(-optical*6.86)+.319*exp(-optical*1.19);
}
float cirrus(vec3 d){
    float y=max(.021,d.y);
    vec3 q=d*(7.58/y)*vec3(.259,.3,.724)+vec3(26.,110.,94.);
    float s=noise(q*.138)+.628*noise(q*.27)+.343*noise(q*.484);
    q+=vec3(.27,.0,.38)*s;
    s+=.201*noise(q*.95)+.14*noise(q*2.07)+.078*noise(q*5.378)+.048*noise(q*11.41);
    return smoothstep(-.232,1.1,s)*smoothstep(.021,.164,y);
}
void main(){
    vec2 sampleID=gl_FragCoord.xy+tile;
    vec2 st=sampleID/size;
    float a=(st.x-.5)*2.*PI;
    float h=mix(-.045,PI*.5,st.y);
    vec3 d=vec3(sin(a)*cos(h),sin(h),-cos(a)*cos(h));
    float sid=-.536;
    vec3 day=vec3(sin(sid)*cos(.206),sin(.206),-cos(sid)*cos(.206));
    vec3 late=vec3(sin(sid)*cos(.062),sin(.062),-cos(sid)*cos(.062));
    float lo=bottom/max(.001,d.y);
    float hi=min(top/max(.001,d.y),51.);
    float trans=1.,ambient=0.,aerial=0.;
    vec2 direct=vec2(0.);
    if(hi>lo){
        float jitter=hash(sampleID)-.5;
        float stride=min(.116,(hi-lo)/181.);
        float dist=lo+stride*(.5+jitter*.622);
        for(int i=0;i<292;i++){
            if(trans<.003||dist>=hi)break;
            vec3 p=d*dist;
            float density=vapour(p,true);
            if(density>.0001){
                float weight=trans*(1.-exp(-density*stride*8.373));
                float sky=sat((p.y-bottom)*.726+.246*(1.-density));
                float visibility=exp(-.046*max(0.,dist-2.1));
                float fog=visibility*(1.-smoothstep(29.,51.,dist));
                float life=weight*fog;
                ambient+=life*sky;
                aerial+=life;
                float shift=1.+jitter*.148;
                direct.x+=life*radiance(p,day,shift);
                direct.y+=life*radiance(p,late,shift);
                trans-=weight;
            }
            dist+=stride;
        }
    }
    volume=vec4(1.-trans,ambient,aerial,1.);
    sunPaths=vec4(direct,cirrus(d),1.);
}""")
vao=ctx.vertex_array(prog,[])
W=6144 if 'full' in sys.argv else 3072
H=W//4
b=64
target=ctx.framebuffer([ctx.texture((b,b),3) for _ in range(2)])
target.use()
prog['size'].value=(W,H)
result=np.zeros((2,H,W,3),np.uint8)
print('Scalar transfer table',W,H,ctx.info.get('GL_RENDERER'),flush=True)
start=time.monotonic()
for y in range(0,H,b):
    for x in range(0,W,b):
        prog['tile'].value=(x,y)
        t=time.monotonic()
        vao.render(vertices=3)
        for k in range(2):
            raw=target.read(components=3,alignment=1,attachment=k)
            result[k,H-y-b:H-y,x:x+b]=np.frombuffer(raw,np.uint8).reshape((b,b,3))[::-1]
        # Share the integrated GPU even if the table is rebuilt while the
        # game is open. Yield at least as long as each small transfer.
        time.sleep(min(.022,max(.001,time.monotonic()-t)))
    print('Row',y+b,'of',H,'seconds',round(time.monotonic()-start,1),flush=True)
for j,name in enumerate(('luce','tramonto')):
    dest=OUT/(name+'.webp')
    Image.fromarray(result[j]).save(dest,quality=96,method=4)
    print(name,dest.stat().st_size,flush=True)
# Runtime reads each channel as linear numerical data. Report optical
# thickness and forward illumination in the opening view for diagnosis.
for extent in ((-48,-15,3,18),(-15,12,10,19),(-90,90,3,28),(-180,180,4,89)):
    l,r,b,t=extent
    a=int((.5+l/360)*W);z=int((.5+r/360)*W)
    v=lambda t:int(H*(1-(math.radians(t)+.045)/1.6157963))
    zone=result[:,v(t):v(b),a:z].astype(np.float32)/255
    print(extent,'mean',zone.mean((1,2)).astype(float).round(2).tolist(),'sigma',zone.std((1,2)).astype(float).round(2).tolist())
