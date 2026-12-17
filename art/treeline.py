"""Author the distant foliage material from the original Passo branch kit.

Each compass direction has a 512-texel swatch. Branch axes guide lengths,
colour, and the density of individual leaflet impressions taken from the same
botany cells as the live trees. No graphics API or scene is involved.
"""
from pathlib import Path
from io import BytesIO
from math import hypot, ceil, floor
import os
for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[key]='1'

import argparse
import struct
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'/'surface'
SIZES=((17.37,19.37),(18.54,19.09),(16.42,22.58),(11.125,22.224),(3.957,16.827))
N=512
MASK=.395
NAMES=('Oak','Maple','Birch','Fir','Cypress')

def botany():
    # Mip averages are evaluated only once for all directions. Retain the
    # source vein and pigment fluctuations, including on the finer needles.
    data=np.asarray(Image.open(OUT/'botany.webp').convert('RGBA'))
    cells=[]
    for i in range(6):
        x=i%4*N
        y=i//4*N
        a=data[y:y+N,x:x+N].astype('f')
        m=a.reshape(64,8,64,8,4).mean(axis=(1,3))
        m[:,:,3]=np.clip((m[:,:,3]/255.-(.326 if i<4 else .304))*3.46,0.,1.)
        m[:2,:,3]=0
        m[:,[0,-1],3]=0
        cells.append(m)
    return cells

def survey(f):
    # The profiles have a seam at u=0 and u=1. Each leader carries a
    # younger, independent fork when present. Do not merge these origins.
    n,indices=struct.unpack('<II',f.read(8))
    pts=np.frombuffer(f.read(n*48),dtype='<f4').reshape(n,12)
    f.seek(indices*4,1)
    limbs=[]
    sprays=[]
    k=0
    while k<n:
        if pts[k,8]>1.5:
            card=pts[k:k+4]
            assert card[2,11]>.66 and card[0,11]==0.
            p=card[:2,:3].mean(axis=0)
            q=card[2:,:3].mean(axis=0)
            width=.5*(card[1,:3]-card[0,:3]+card[3,:3]-card[2,:3])
            cell=int(card[0,6]*4)+(3-int(card[0,7]*4))*4
            assert 0<=cell<6
            # Keep the same silhouette leaders and exposed secondaries as
            # crownMesh. Hidden inner forks otherwise seal the outer gaps.
            if card[2,11]>.9 or p[1]<6.31 or p[0]**2+p[2]**2>20.7:
                sprays.append((p,q,width,cell,float(card[0,10]),float(card[:,9].mean())))
            k+=4
        else:
            sides=1
            while pts[k+sides,6]<1.:sides+=1
            assert sides>=3
            shade=pts[k,10]
            prev=None
            while k<n and pts[k,8]<1.5 and pts[k,10]==shade:
                ring=pts[k:k+sides,:3]
                center=ring.mean(axis=0)
                radius=np.linalg.norm(ring-center,axis=1).mean()
                curr=(center,float(radius))
                if prev is not None:limbs.append((*prev,*curr,float(shade)))
                prev=curr
                k+=sides+1
    return limbs,sprays

class Crown:
    def __init__(self,species,direction,cells):
        self.species=species
        self.noise=np.random.default_rng(12871+species*37+direction)
        self.width,self.height=SIZES[species]
        self.px=self.width/N
        self.py=self.height/N
        self.x=(np.arange(N,dtype='f')+.5-N/2)*self.px
        self.y=(N-np.arange(N,dtype='f')-.5)*self.py-.84
        self.colour=np.zeros((N,N,3),'f')
        self.pigment=np.zeros((N,N),'f')
        self.mask=np.zeros((N,N),'f')
        self.cells=cells
        self.i,self.sign=((0,1),(2,-1),(0,-1),(2,1))[direction]
        self.j=2-self.i
        self.face=self.sign if self.i==0 else -self.sign
    def box(self,x,y,u,v,rx,ry):
        x0=max(0,floor((min(x,u)-rx)/self.px+N/2))
        x1=min(N,ceil((max(x,u)+rx)/self.px+N/2))
        y0=max(0,floor(N-(max(y,v)+ry+.84)/self.py))
        y1=min(N,ceil(N-(min(y,v)-ry+.84)/self.py))
        if x1<=x0 or y1<=y0:return None
        return np.s_[y0:y1,x0:x1],self.x[None,x0:x1]-x,self.y[y0:y1,None]-y
    def stem(self,p,r,q,s,tone):
        # Continuous taper between measured cambium rings. A minuscule
        # low-contrast fibre at the finest end keeps the foliage connected.
        x=self.sign*p[self.i];y=p[1]
        u=self.sign*q[self.i];v=q[1]
        a=u-x;b=v-y
        limit=max(r,s)+self.py
        area=self.box(x,y,u,v,limit,limit)
        if area is None:return
        box,dx,dy=area
        t=np.clip((dx*a+dy*b)/max(.000001,a*a+b*b),0.,1.)
        sx=dx-t*a
        sy=dy-t*b
        distance=np.sqrt(sx*sx+sy*sy)
        w=max(.014,min(.032,self.px))
        radius=r+(s-r)*t
        alpha=np.clip((radius-distance)/w+.643,0.,1.)
        pigment=self.pigment[box]
        # Bias the camera-side branches modestly, leaving the crown to
        # obscure most of the inner wood.
        weight=alpha*(.824+.81*self.face*p[self.j]/self.width)
        use=weight>pigment
        if not use.any():return
        colour=self.colour[box]
        bark=(155.,151.,142.) if self.species==2 else (72.,59.,44.)
        gain=(1.-.346*distance/(radius+.012))*tone
        colour[use]=gain[use,None]*np.asarray(bark,'f')
        np.maximum(pigment,weight,out=pigment)
        np.maximum(self.mask[box],alpha,out=self.mask[box])
    def foliage(self,p,q,width,cell,shade,occlusion):
        # Fold the authored leaf distribution around each growing axis.
        # The influence radius follows the lateral reach of this fork.
        x=self.sign*p[self.i];y=p[1]
        u=self.sign*q[self.i];v=q[1]
        a=u-x;b=v-y
        length=hypot(a,b)
        if length<.06:return
        ax=a/length;ay=b/length
        side=self.sign*width[self.i]*ay-width[1]*ax
        spread=max(.053*hypot(width[0],hypot(width[1],width[2])),abs(side))
        if spread<.075:return
        area=self.box(x,y,u,v,abs(ay)*spread*.57,abs(ax)*spread*.57)
        if area is None:return
        box,dx,dy=area
        # Stamp in material space, not in world or screen pixels. Every
        # cell carries a different stem structure and paired leaf pigment.
        t=(dx*ax+dy*ay)*(1./length)
        s=(dx*ay-dy*ax)*((1. if side>=0 else -1.)/spread)
        ix=np.clip((s+.5)*64.,0,63).astype('i')
        iy=np.clip((1.-t)*64.,0,63).astype('i')
        sample=self.cells[cell][iy,ix]
        alpha=sample[:,:,3]
        alpha[t<0.]=0.
        colour=self.colour[box]
        pigment=self.pigment[box]
        facing=self.face*(p[self.j]+q[self.j])*.5/self.width
        weight=alpha*(1.027+.936*facing+.152*(shade-1.))
        use=weight>pigment
        if not use.any():return
        # Dense overlapping clusters retain the pigment of their strongest
        # branch instead of averaging all the way to a muddy uniform colour.
        scale=shade*(.707+.329*occlusion)*(.989+.239*facing+.226*y/self.height)
        colour[use]=sample[use,:3]*scale
        np.maximum(pigment,weight,out=pigment)
        np.maximum(self.mask[box],alpha,out=self.mask[box])
    def finish(self):
        # Sheltered centres are cool and dark. Isolated young leaves are
        # brighter. Extending RGB into the narrow gutters keeps edges clean.
        density=ndi.gaussian_filter(self.mask,3.8)
        # Leave small air pockets between interleaved layers. Their physical
        # radius is measured in metres so a narrow cypress keeps the same
        # leaflet scale as a broad oak. Bark is continuous through every gap.
        gaps=self.noise.standard_normal(self.mask.shape,dtype='f')
        pores=ndi.gaussian_filter(gaps,(.063/self.py,.063/self.px))
        pores+=.173*ndi.gaussian_filter(gaps,(.024/self.py,.024/self.px))
        pores/=max(.001,pores.std())
        loss=np.clip((pores-1.071)*1.23,0.,1.)
        self.mask=np.maximum(self.wood,self.mask*(1.-.94*loss))
        gain=1.151-.229*density-.069*np.clip(pores,-1.7,1.7)
        if self.species>=3:gain+=.077
        self.colour*=gain[:,:,None]
        neutral=self.colour[:,:,0]*.267+self.colour[:,:,1]*.621+self.colour[:,:,2]*.112
        self.colour=.853*self.colour+.147*neutral[:,:,None]
        valid=self.mask>.117
        iy,ix=ndi.distance_transform_edt(~valid,return_distances=False,return_indices=True)
        a=np.empty((N,N,4),'uint8')
        a[:,:,:3]=np.clip(self.colour[iy,ix]+.5,0,255)
        fade=np.clip((np.minimum(np.arange(N),np.arange(N)[::-1])-3.)/8.,0.,1.)
        a[:,:,3]=np.uint8(self.mask*255.*fade[None,:]*fade[:,None]+.5)
        return a

def quality(a,threshold):
    # Fraction of tissue and fraction of neighbouring texels separated by
    # a silhouette boundary at the working mip sizes, not a graphics test.
    h,w,_=a.shape
    alpha=a[:,:,3].astype('f')/255.
    coverage=[];detail=[]
    for scale in [1,2,4,8]:
        cut=alpha.reshape(h//scale,scale,w//scale,scale).mean(axis=(1,3))>threshold
        coverage.append(round(float(cut.mean()),3))
        detail.append(round(float((cut[:,1:]!=cut[:,:-1]).mean()),3))
    mean=np.uint8(np.round(a[alpha>threshold,:3].mean(axis=0)))
    return coverage,detail,mean

def verify(data):
    """Inspect all silhouettes and their mip levels after WebP encoding."""
    assert data.shape==(5*N,4*N,4)
    for i,name in enumerate(NAMES):
        area=[]
        for j in range(4):
            tile=data[i*N:(i+1)*N,j*N:(j+1)*N]
            mask=tile[:,:,3]>MASK*255.
            assert not (mask[[0,-1],:].any() or mask[:,[0,-1]].any()), 'Tile bleeding: '+name
            assert mask[450:493,225:287].any(axis=1).all(), 'Missing lower trunk: '+name
            coverage,detail,_=quality(tile,MASK)
            assert min(coverage)>.13 and max(coverage)<.37, 'Crown extent: '+name
            assert min(detail)>(.043 if i<4 else .028), 'Indistinct foliage: '+name
            area.append(coverage[2])
        assert max(area)-min(area)<.05, 'Uneven coverage around tree: '+name

def build(check):
    cells=botany()
    directions=1 if check else 4
    data=np.zeros((5*N,directions*N,4),'uint8')
    with (ROOT/'public'/'models'/'pass.bin').open('rb') as f:
        for i in range(5):
            limbs,sprays=survey(f)
            row=data[N*i:N*(i+1)]
            for j in range(directions):
                tree=Crown(i,j,cells)
                for limb in limbs:tree.stem(*limb)
                tree.wood=tree.mask.copy()
                for twig in sprays:tree.foliage(*twig)
                row[:,N*j:N*(j+1)]=tree.finish()
            print(NAMES[i],*quality(row,MASK),flush=True)
    if check:return
    buf=BytesIO()
    Image.fromarray(data).save(buf,'WEBP',quality=94,method=3,exact=True)
    payload=buf.getvalue()
    decoded=np.asarray(Image.open(BytesIO(payload)).convert('RGBA'))
    assert decoded.shape==data.shape and np.array_equal(decoded[:,:,3],data[:,:,3])
    verify(decoded)
    print('Treeline atlas',len(payload),'bytes')
    (OUT/'treeline.webp').write_bytes(payload)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--check',action='store_true',help='Measure one direction without writing the texture')
    mode.add_argument('--verify',action='store_true',help='Validate the existing 20 swatches, including mip silhouettes')
    args=parser.parse_args()
    if args.verify:
        verify(np.asarray(Image.open(OUT/'treeline.webp').convert('RGBA')))
        print('20 foliage swatches verified')
    else:build(args.check)
