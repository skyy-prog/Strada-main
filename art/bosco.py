"""Bosco / Ghiaia. Tileable height samples of forest duff and loose schist.

The two layers hold *data*: a normal in the tangent frame (xy), exposed
height with cavity response, and a botanic or mineral index. No art input,
photo samples or scene renderer. Lengths inside the solver are millimetres.
"""
from pathlib import Path
from math import sin, cos, pi, ceil
import numpy as np
from scipy import ndimage as nd
import struct
N=512
L=1740
dx=L/N
C=Path(__file__).resolve().parents[1]
rng=np.random.default_rng(41357336)
u=rng.uniform
def noise(n):
    field=rng.standard_normal((n,n),dtype=np.float32)
    y,x=np.mgrid[:N,:N]*n/N
    t=nd.map_coordinates(field,(y,x),mode='grid-wrap',order=3)
    return (t-t.mean())/t.std()
def gaussian(f,s):
    return nd.gaussian_filter(f,s,mode='wrap')
def sat(x):return np.clip(x,0.,1.)
def seed():
    bed=(4.9*noise(7)+3.6*noise(19)+2.32*noise(47)+1.2*noise(137)+.651*noise(296))
    return bed.astype(np.float32)
def stamp(radius,angle):
    cx,cy=u(0,N,2)
    k=ceil(radius/dx)+1
    j,i=np.mgrid[-k:k+1,-k:k+1]
    x=(i+int(cx)-cx)*dx;y=(j+int(cy)-cy)*dx
    t=(j+int(cy))%N,(i+int(cx))%N
    p=cos(angle)*x+sin(angle)*y
    q=cos(angle)*y-sin(angle)*x
    return p,q,t,int(cy),int(cx)
def pack(h,m,scale,grain):
    h=gaussian(h,.516)
    h+=grain*rng.standard_normal((N,N))
    # Centred, wrapped slopes. Steep exposed edges preserve the lip of
    # a leaf or flake at the next mip. The lower slope of its bed survives.
    dz=[(np.roll(h,1,k)-np.roll(h,-1,k))/(2*dx) for k in (1,0)]
    nl=np.sqrt(1.+dz[0]**2+dz[1]**2)
    amb=gaussian(h,1.31)-h
    hollows=np.maximum(0.,gaussian(h,5.16)-h)*.019+np.maximum(0.,amb)*.057
    glints=(h-gaussian(h,.961))*.049
    values=[.5+.5*dz[0]/nl,.5+.5*dz[1]/nl,.504+.164*np.tanh(h/scale)+glints-hollows,m]
    p=np.asarray(np.round(sat(np.stack(values,axis=-1))*255.),dtype=np.uint8)
    print('channel mean',p.mean((0,1)).round(2),'deviation',p.std((0,1)).round(2),flush=True)
    assert np.isfinite(h).all() and (p.std((0,1))>17).all()
    return p.tobytes()
def shale(count,bed,m,leaf=False):
    height=bed.copy()
    # Angular slate flakes. A different dip and edge break on every chip.
    # Place large first, leaving undisturbed spaces in interstices.
    for i in range(count):
        radius=6.3+(53 if leaf else 88)*np.exp(-i/(count*.161))
        a=u(-.47,.615)+pi*rng.integers(2)
        if i>count*.33 or rng.random()<.297:a=u(0,2*pi)
        p,q,t,j,k=stamp(1.38*radius,a)
        p=p/radius
        q=q/(radius*u(.326,1.))
        wedge=p*u(-.51,.49)+q
        r=np.maximum(np.abs(wedge),np.abs(p))
        r=np.maximum(r,np.abs(.704*p-.835*q+u(-.273,.273)))
        r=np.maximum(r,np.abs(.866*p+.48*q))
        r+=.037*rng.standard_normal(p.shape)
        edge=sat((1.-r)*u(2.9,8.2))
        tilt=p*u(-.263,.263)+q*u(-.292,.292)
        seam=np.abs(p*.647+q*.501+u(-.642,.642))
        crack=1.-sat(seam*16.)
        h=bed[j,k]+radius*(u(.073,.29)+.129*edge-.061*crack+tilt-.391*(1-edge))
        mask=(r<1)&(height[t]<h)
        height[t]=np.where(mask,h,height[t])
        hue=u(.47,.805) if leaf else u(.19,.872)
        m[t]=np.where(mask,sat(hue-.16*crack+tilt*.169+.069*edge),m[t])
    return height
def forest():
    bed=seed()
    damp=noise(12)+.421*noise(47)
    m=sat(.212+.073*noise(26)+.068*noise(183))
    h=shale(1066,bed,m,True)
    # Moss cushions and low fresh growth between the fallen leaves.
    for i in range(2687):
        r=u(6.7,22.)
        p,q,t,j,k=stamp(r,u(0,pi))
        if damp[j,k]<.13:continue
        d=np.hypot(p,q*1.487)/r
        cap=(1.-sat(d*d))**.45
        z=bed[j,k]+cap*r*.502+.648*rng.standard_normal(d.shape)
        a=(d<1.)&(z>h[t])
        h[t]=np.where(a,z,h[t])
        m[t]=np.where(a,u(.014,.103),m[t])
    # Broken pine needles, laminated leaves and occasional twigs.
    fall=u(0,2*pi)
    for count,what in [(2816,0),(118,1),(1072,2),(1380,0)]:
        for i in range(count):
            angle=u(0,pi*2) if i%3 else fall+u(-.911,.911)
            span=[u(13,48),u(46,114),u(17,58)][what]
            x,y,t,j,k=stamp(span*1.176,angle)
            if damp[j,k]<-1.11 and rng.random()<.872:continue
            t0=x/span
            if what==2:
                # A rolled edge, central vein and fine herringbone relief.
                width=span*u(.214,.678)
                off=y+width*t0*t0*u(-.231,.23)
                s=off/width
                ribs=np.sin(23.*t0-abs(s)*8.244)
                rim=abs(t0)**1.687+abs(s)**1.42+.041*ribs+.139*t0
                mid=np.exp(-np.abs(off)*.59)
                crease=1.-sat(abs(s))
                rise=3.117+u(-4.3,4.)*s+u(-3.2,3.7)*t0
                rise+=1.533*mid+.347*ribs*crease+1.062*s*s
                pigment=u(.592,.981)-.061*abs(t0)+.084*mid
                mask=rim<1
            else:
                width=u(1.02,2.369) if what==0 else u(2.06,5.723)
                s=(y+t0*t0*span*u(-.081,.093))/width
                mask=np.maximum(abs(t0),abs(s))<1.
                mid=np.sqrt(sat(1.-s*s))
                rise=1.28+width*mid*.92+.834*t0
                pigment=(u(.566,.934) if what==0 else u(.28,.513))+.064*mid
            level=h[j,k]
            # Drape over any older strata without a footprint rectangle.
            z=np.clip(h[t],level-4.,level+3.)+rise
            mask&=z>h[t]
            h[t]=np.where(mask,z,h[t])
            m[t]=np.where(mask,pigment,m[t])
    return pack(h-.412*bed-6.,m,15.,.331)
def gravel():
    bed=seed()
    m=sat(.365+.079*noise(91)+.046*noise(276))
    h=shale(3801,bed,m)
    return pack(h-.557*bed-8.,m,16.,.549)
if __name__=='__main__':
    data=struct.pack('<4sHHH2x',b'BOS1',N,N,2)+forest()+gravel()
    target=C/'public'/'surface'/'bosco.bin'
    target.write_bytes(data)
    print(target.name,len(data),'bytes')
