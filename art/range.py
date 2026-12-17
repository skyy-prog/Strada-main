"""Off-line cylindrical terrain renderer. A folded and eroded height field is
shaded, then projected onto a ring around the course. No source artwork."""
from pathlib import Path
import math,sys,os,time
from math import *
import numpy as np
from numba import njit,prange,set_num_threads
from scipy.ndimage import gaussian_filter
from PIL import Image
set_num_threads(min(8,os.cpu_count() or 2))
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'/'surface'
seed=9274
lookup=np.random.default_rng(seed).uniform(-1,1,(512,512)).astype(np.float32)
@njit(inline='always')
def mix(a,b,x):return a+(b-a)*x
@njit(inline='always')
def clamp(x):return max(0.,min(1.,x))
@njit(inline='always')
def smooth(a,b,x):
    t=clamp((x-a)/(b-a))
    return t*t*(3.-2.*t)
@njit()
def n(x,y):
    i=floor(x);j=floor(y)
    u=x-i;v=y-j
    u=u*u*(3-2*u);v=v*v*(3-2*v)
    return mix(mix(lookup[j&511,i&511],lookup[j&511,(i+1)&511],u),mix(lookup[(j+1)&511,i&511],lookup[(j+1)&511,(i+1)&511],u),v)
@njit()
def f(x,y,k,p):
    z=0.;a=1.
    for i in range(k):
        z+=a*n(x,y)
        x,y=1.605*x-1.228*y+31.7,1.228*x+1.605*y+76.451
        a*=p
    return z
@njit()
def ridges(x,y,k):
    z=0.;a=1.;weight=1.
    for i in range(k):
        g=1-abs(n(x,y))
        g=g*g
        z+=a*(g-.46)*weight
        weight=.37+.63*clamp(g*1.66)
        x,y=1.582*x-1.25*y+43.5,1.25*x+1.582*y+17.81
        a*=.52
    return z
# angular position, distance, height relative to radius, falloff, azimuth of the spur
peaks=np.array([
    [-2.97,1.1,.275,.48,.41],[-2.63,1.0,.326,.78,.28],[-2.53,.967,.316,.89,.53],
    [-2.35,.845,.245,.62,-.51],[-2.17,.975,.283,.58,.21],
    [-1.77,.82,.224,.57,.23],[-1.533,.91,.291,.66,-.32],[-1.411,.955,.278,.65,-.59],
    [-1.257,1.002,.239,.55,-.33],[-.897,1.019,.15,.41,.126],[-.69,.827,.132,.43,-.11],
    [-.476,.974,.178,.72,.07],[-.371,1.044,.229,.839,.74],
    [-.307,1.02,.261,.985,-.425],[-.247,.999,.312,.905,-.39],
    [-.198,.946,.279,.82,-.355],[-.153,1.047,.25,.818,-.28],[-.105,1.11,.258,.715,-.45],
    [-.03,1.055,.186,.63,.61],[.143,1.079,.152,.54,-.54],
    [.363,1.04,.218,.534,.6],[.51,.91,.316,.77,.31],[.598,1.06,.298,.8,-.4],
    [.73,.91,.267,.649,-.3],[1.121,.938,.168,.52,-.65],[1.32,.965,.22,.557,.26],
    [1.73,.903,.284,.58,.44],[1.91,.982,.234,.65,-.55],[2.392,1.123,.351,.61,.364],
    [2.529,1.074,.304,.599,-.21],[2.99,.895,.211,.62,.345]
])
@njit()
def terrain(t,z):
    # Domain distortion at several scales. The leading spurs form sharp aretes.
    x=cos(t)*z+1.586;y=sin(t)*z+3.377
    a=t+.018*f(x*14.1+119,y*14,6,.45)+.006*f(x*55,y*55,4,.465)
    b=z+.024*f(x*10.4,y*10.4+38,6,.485)
    height=.043
    for i in range(len(peaks)):
        v=abs(peaks[i,0]-a)
        if min(v,tau-v)>.74:continue
        d=b-peaks[i,1]
        l=(a-peaks[i,0]+pi)%tau-pi
        h=peaks[i,2]
        width=peaks[i,3]
        u=l+d*peaks[i,4]
        p=max(h-sqrt(u*u+d*d*.58)*width,
              h-sqrt((l-d*.52)**2*.52+d*d)*width,
              h-abs(u)*.93-abs(d)*width*.59)
        height=max(height,p)
    amp=smooth(.018,.2,height)
    height+=.026*f(x*7.7+12,y*7.7,6,.493)*(.89-.51*amp)
    # Plicate lithology, cascading ribs, weathered stone
    x+=.023*f(x*8-40,y*8,6,.45)
    y+=.023*f(x*10+12,y*10,5,.474)
    height+=.031*ridges(x*14+61,y*14,8)*(.8+.41*amp)
    height+=.009*ridges(x*58+82,y*58,6)
    return max(.003,height)*smooth(.503,.74,z)-.027*(1-smooth(.505,.65,z))
@njit(parallel=True)
def make(w,m):
    r=w/tau
    field=np.zeros((m,w),np.float32)
    for j in prange(m):
        z=.495+j/r
        for i in range(w):
            field[j,i]=terrain((i-w*.5)/r,z)*r
    return field
@njit()
def erode(h,rngxy,wind):
    # Semi-Lagrangian downhill sediment transport. Periodic at the seam.
    m,w=h.shape
    for index in range(len(rngxy)):
        x=(rngxy[index,0]*(w-5))+2;y=(rngxy[index,1]*(m-5))+2
        dx=0.;dy=0.;sed=0.;water=1.0
        for j in range(78):
            i=int(x);k=int(y);u=x-i;v=y-k
            a=h[k,i];b=h[k,i+1];c=h[k+1,i];d=h[k+1,i+1]
            z=mix(mix(a,b,u),mix(c,d,u),v)
            dx=.66*dx-.34*mix(b-a,d-c,v)
            dy=.66*dy-.34*mix(c-a,d-b,u)
            l=hypot(dx,dy)
            if l<.006:break
            dx/=l;dy/=l
            tx=x+dx;ty=y+dy
            ii=int(tx);kk=int(ty)
            if ii<1 or kk<1 or ii>=w-2 or kk>=m-2:break
            tz=mix(mix(h[kk,ii],h[kk,ii+1],tx-ii),mix(h[kk+1,ii],h[kk+1,ii+1],tx-ii),ty-kk)
            drop=z-tz
            cap=max(.036,drop)*water*1.22
            if drop<0:amt=min(-drop,sed)
            elif sed>cap:amt=(sed-cap)*.264
            else:amt=-min((cap-sed)*.117,drop*.5)
            sed-=amt
            h[k,i]+=amt*(1-u)*(1-v)
            h[k,i+1]+=amt*u*(1-v)
            h[k+1,i]+=amt*(1-u)*v
            h[k+1,i+1]+=amt*u*v
            water*=.985;x=tx;y=ty
@njit(parallel=True)
def shade(h,b,c):
    m,w=h.shape; r=w/tau
    out=np.zeros((m,w,3),np.uint8)
    for j in prange(2,m-2):
        z=.495+j/r
        for i in range(w):
            t=(i-w*.5)/r
            y=h[j,i];alt=y/r
            dx=(h[j,(i+1)%w]-h[j,i-1])*.5/z
            dz=(h[j+1,i]-h[j-1,i])*.5
            l=sqrt(1+dx*dx+dz*dz)
            bx=(b[j,(i+2)%w]-b[j,i-2])*.25/z
            bz=(b[j+2,i]-b[j-2,i])*.25
            sl=sqrt(1+bx*bx+bz*bz)
            sa=-1.56-t
            sx=sin(sa);sz=cos(sa)
            sun_angle=.416
            nl=clamp((sun_angle-sx*dx-sz*dz)/l)
            sha=1.
            if nl>.012:
                steps=1.8
                for k in range(47):
                    jj=int(j+sz*steps)
                    if jj<=0 or jj>=m-1:break
                    hh=h[jj,int(i+sx*steps/z)%w]
                    sha=min(sha,clamp(.65+(y+steps*sun_angle-hh)/(.17+steps*.049)))
                    if sha<.02:break
                    steps=steps*1.101+1.76
            x=cos(t)*z+29.529;q=sin(t)*z+24.159
            alabaster=f(x*115+q*68+alt*56,q*204-x*54-alt*33,4,.521)
            jags=n(x*1401,q*1401)
            crease=clamp(.5+(b[j,i]-y)*.162)
            ao=clamp(.935+(y-c[j,i])*.035+min(.029,(y-b[j,i])*.041))
            snowline=.094+.014*f(x*7+95,q*7,4,.415)+.012*alabaster-.012*crease
            snow=clamp((alt-snowline)*12.81+(1./sl-.757)*1.055+(1/l-.745)*.818+.18*crease+.097*jags+.027*alabaster)
            snow=smooth(.27,.79,snow)
            albedo=.53+.13*alabaster+.116*jags+.105*f(x*25,q*25,4,.56)-.17*crease
            direct=nl**.7*(sha*.87+.13)
            sky=(.41+.36/l+.171/sl)*(.62+.38*ao)
            rr=(.41*albedo*sky+.49*albedo*direct)*(.75+.25*ao)
            gg=(.43*albedo*sky+.43*albedo*direct)
            bb=(.48*albedo*sky+.33*albedo*direct)
            ice=(.68+.26/l+.035*jags+.039*alabaster)*(.8+.2*ao)
            rr=mix(rr,ice*(.892+.64*direct),snow)
            gg=mix(gg,ice*(.975+.495*direct),snow)
            bb=mix(bb,ice*(1.+.33*direct),snow)
            green=clamp(1.29-alt*13+1/sl*.43+jags*.28)*smooth(.18,.86,1/sl)
            rr=mix(rr,(.109+.144*direct)*(.81+.28*jags),green)
            gg=mix(gg,(.143+.145*direct)*(.82+.21*jags),green)
            bb=mix(bb,(.117+.103*direct)*(.81+.2*jags),green)
            fog=clamp(.081+.427*exp(-alt*14.1)+.222*(z-.62)+.086*alabaster*green)
            warm=exp(-((t+.61)*2.12)**2)
            fog+=.181*warm
            rr=mix(rr,.629+.286*warm,fog)
            gg=mix(gg,.739+.153*warm,fog)
            bb=mix(bb,.878-.042*warm,fog)
            out[j,i,0]=int(255*clamp(rr))
            out[j,i,1]=int(255*clamp(gg))
            out[j,i,2]=int(255*clamp(bb))
    return out
@njit(parallel=True)
def project(field,rgb,w,H):
    m,n=field.shape
    r=w/tau;s=n/tau
    dst=np.zeros((H,w,4),np.uint8)
    for i in prange(w):
        last=0;ii=int(i*s/r)
        for j in range(2,m-2):
            a=field[j,ii]/(.495*s+j)
            l=min(H,int((a+.051)*H/.47))
            for k in range(last,l):
                for b in range(3):dst[H-k-1,i,b]=rgb[j,ii,b]
                dst[H-k-1,i,3]=255
            last=max(last,l)
            if last==H:break
    return dst
def main():
    scale=2 if 'full' in sys.argv else 1
    w=8192*scale;m=int(.95*w/tau)
    file=ROOT/'temp'/('karst-%s.npy'%w)
    if file.exists() and 'new' not in sys.argv:field=np.load(file)
    else:
        print('Raising spurs',w,m,flush=True)
        field=make(w,m)
        print('Incising gullies',flush=True)
        erode(field,np.random.default_rng(seed).random((int(w*m*.133),2),dtype=np.float32),1.)
        np.save(file,field)
    field=field*.759
    field=.65*field+.35*gaussian_filter(field,1.8*scale,mode='wrap')
    print('Baking light',flush=True)
    b=gaussian_filter(field,1.67*scale,mode='wrap')
    c=gaussian_filter(field,9*scale,mode='wrap')
    rgb=shade(field,b,c)
    out=project(field,rgb,w,768*scale)
    image=Image.fromarray(out).resize((8192,768),Image.Resampling.LANCZOS)
    image.save(OUT/'aretes.webp',quality=96,method=5)
    image.crop((2850,80,4800,710)).save(ROOT/'temp'/'range.png')
    print('Done')
if __name__=='__main__':main()
