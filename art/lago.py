"""Build the 34 km far shoreline, inhabited islands and sailboats in Blender.
World basis in Blender is east, north, up. Elevations are metres over lake level.
The exported tiles are batches of the same meshes in the editable scene.
"""
from pathlib import Path
from math import *
from random import Random
import bpy, sys, struct, gzip
from mathutils import Vector
from mathutils.noise import noise
import numpy as np
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'/'models'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene
def sat(x):return max(0,min(1,x))
def smooth(a,b,x):
    t=sat((x-a)/(b-a))
    return t*t*(3-2*t)
def field(x,y,scale):
    return noise((x/scale+17.9,y/scale-65.4,1.739),noise_basis='PERLIN_NEW')
def shore(y):
    # Outcrops interrupted by coves and much wider stretches of open water.
    v=1315+222*sin(y*.00231+.942)+242*sin(y*.0017+1.692)+137*sin(y*.00313-.613)+66*field(31,y,192)+17*field(-36,y,68)
    v+=479*smooth(14600,19900,y)
    v-=287*exp(-((y-1248)/415)**2)
    v+=327*exp(-((y-10293)/674)**2)
    return max(649,v)
def surface(h,y):
    # h is the distance inland measured perpendicular to the route axis.
    ridge=.74+.22*sin(y*.003817+2.937)+.36*field(h-120,y,422)
    base=h*(.16+.159*ridge)+.039*h*sin(y*.004+.6)
    d=h-.39*y
    geol=81*field(d,y,307)+56*field(h,y,143)+22*field(h,y,54)+8*field(h,y,21)
    geol+=37*abs(field(h+650,y,112))
    z=base+geol*smooth(9,303,h)+1.4*field(h,y,42)
    z*=1.-.39*smooth(127,247,h)*(1-smooth(213,440,h))*(.5+.5*cos(y*.008))
    z+=78*ridge*exp(-((h-421)/213)**2)
    z*=.711+.154*sin(y*.00884-1.785)+.11*sin(y*.0042+2.417)
    z+=117*exp(-((h-423)/186)**2-((y-1788)/264)**2)
    z-=(1-smooth(0,10,h))*2
    z*=1.-.57*smooth(1379,1996,h)
    return z*(1.-smooth(1943,2600,h))
def bed(h,y):return (-shore(y)-h,y,surface(h,y))
def mix(a,b,x):return a+(b-a)*x
def tint(rgb,t):return [int(max(0,min(255,c*t))) for c in rgb]
palettes=[(69,92,62),(230,194,139),(117,76,51),(33,58,43),(167,153,132),(213,215,204),(18,43,54),(246,227,187),(194,70,42),(105,123,136)]
matNames=['Lake forest','Plaster','Coppi','Cypress','Ashlar','Canvas','Painted wood','Lantern','Vermilion','Slate']
materials=[]
for i,n in enumerate(matNames):
    mat=bpy.data.materials.new(name=n)
    mat.diffuse_color=(*[(c/255.)**2.12 for c in palettes[i]],1.)
    materials.append(mat)
def collection(n):
    c=bpy.data.collections.new(n);scene.collection.children.link(c);return c
mountain=collection('01   Spiagge e crinali')
villages=collection('02   Paesi e porti')
fleet=collection('03   Barche')
islands=collection('04   Isole')
class Geometry:
    def __init__(self):
        self.pos=[];self.face=[];self.tint=[];self.index=[]
    def point(self,p,i=0,c=None):
        self.pos.append(p)
        if c is None:c=palettes[i]
        self.tint.append((c[0],c[1],c[2],i))
        return len(self.pos)-1
    def add(self,*indices):
        self.face.append(indices)
        self.index.append(self.tint[indices[0]][3])
    def poly(self,poly,i,c):
        self.add(*(self.point(p,i,c) for p in poly))
    def box(self,p,w,l,h,a,i,c,top=False,reduce=1):
        x,y,z=p
        X,Y=cos(a),sin(a);v=[]
        for t in (0,1):
            mul=reduce if t else 1
            for b,d in [(-w,-l),(w,-l),(w,l),(-w,l)]:
                v.append(self.point((x+mul*(X*b-Y*d)*.5,y+mul*(Y*b+X*d)*.5,z+t*h),i,tint(c,.245) if i==1 and not t else c))
        for j in range(4):self.add(v[j],v[(j+1)%4],v[4+(j+1)%4],v[4+j])
        if top:self.add(*v[4:])
    def cap(self,p,w,l,h,a,i,c):
        x,y,z=p
        X,Y=cos(a),sin(a)
        def corner(b,d,t):
            return self.point((x+(X*b-Y*d)*.5,y+(Y*b+X*d)*.5,z+t),i,c)
        v=[corner(b,d,0) for b,d in [(-w,-l),(w,-l),(w,l),(-w,l)]]
        a0=corner(0,-max(0,l-w*.7),h)
        a1=corner(0,max(0,l-w*.7),h)
        self.add(v[0],v[1],a0);self.add(v[2],v[3],a1)
        self.add(v[1],v[2],a1,a0);self.add(v[3],v[0],a0,a1)
    def cypress(self,p,h,r,col=None):
        x,y,z=p
        i=rng.choice((11,11,12,13,14))
        shade=int(u(92,233))
        w=1.96*r+(.4 if i<13 else .19)*h
        q=min(126,int(w*6))
        k=[]
        for a,b in [(-1,0),(1,0),(1,1),(-1,1)]:
            k.append(self.point((x,y+.5*w*a,z+h*b),3,(round(a*q)+128,255*b,shade)))
            self.tint[-1]=(*self.tint[-1][:3],i)
        self.add(*k);self.index[-1]=3
    def chapel(self,p,scale,a):
        x,y,z=p
        warm=(221,196,155)
        cen=(x,y,z-4)
        self.box(cen,8.52*scale,9*scale,22*scale+4,a,1,warm)
        self.box((x,y,z+22*scale),9.2*scale,9.43*scale,1.3*scale,a,4,(172,152,132),True)
        self.box((x,y,z+23.*scale),7.4*scale,7.53*scale,6*scale,a,1,(231,209,176))
        self.box((x,y,z+28.6*scale),8.65*scale,8.66*scale,1.21*scale,a,4,(201,182,154),True)
        self.box((x,y,z+29.7*scale),8.28*scale,8.28*scale,10*scale,a,2,(121,66,46),True,.071)
        self.box((x,y,z+39.7*scale),.466,.466,2.13*scale,a,4,(76,61,45))
        dx=(sin(a)*14*scale);dy=(-cos(a)*14*scale)
        self.box((x+dx,y+dy,z-9),14*scale,22*scale,14*scale+9,a,1,warm)
        self.cap((x+dx,y+dy,z+14*scale),15*scale,23*scale,5.1*scale,a,2,(147,69,38))
    def villa(self,p,w,l,h,a):
        x,y,z=p
        c=tint(rng.choice([(229,209,163),(206,141,100),(232,214,177),(195,164,119),(228,185,111),(174,151,121),(229,216,195)]),u(.889,1.043))
        red=tint(rng.choice([(139,64,43),(183,106,65),(89,73,61),(153,69,39)]),u(.78,1.22))
        self.box((x,y,z-8),w,l,h+8,a,1,c)
        self.cap((x,y,z+h),w+1,l+1,min(w*.27,3.54),a,2,red)
        if rng.random()<.22:
            self.box((x+.28*w*cos(a),y+.28*w*sin(a),z+h+.15),1.2,1.5,3.3,a,4,c,True)
    def boat(self,x,y,size,a):
        # A keel, sheer line, coaming, tapered mast and two cut sails.
        def point(w,l,h):
            return (x+size*(w*cos(a)-l*sin(a)),y+size*(l*cos(a)+w*sin(a)),h*size)
        c=rng.choice([(235,235,213),(112,49,39),(208,226,228),(39,67,86)])
        v=[self.point(point(u,v,h),5,c) for u,v,h in [(-1.27,-5,.08),(1.27,-5,.08),(1.58,-.61,.14),(0,5.92,.1),(-1.58,-.61,.14),(-1.5,-5.24,1.36),(1.5,-5.24,1.36),(1.802,-.61,1.33),(0,6.37,1.79),(-1.802,-.61,1.33)]]
        for j in range(5):self.add(v[j],v[(j+1)%5],v[5+(j+1)%5],v[5+j])
        self.add(*v[5:])
        self.box(point(0,-.8,1.33),2.041*size,4*size,.84*size,a,6,(58,74,85),True,.706)
        self.box(point(0,.63,1.7),.134*size,.135*size,14.4*size,a,4,(227,218,191))
        if rng.random()<.16:return
        m=rng.choice([(194,207,208),(251,248,241),(236,205,158),(255,246,216)])
        self.poly([point(-.19,.74,15.77),point(-.21,.69,3.166),point(-2.41,-3.96,3.38),point(-1.611,-2.43,9.4)],5,m)
        self.poly([point(.11,1.02,14.108),point(1.284,5.397,2.214),point(.44,1.29,3.088)],5,tint(m,.872))
        self.poly([point(-.31,-.23,13.421),point(-.44,-.857,12.77),point(-.098,.691,12.77),point(-.104,.691,13.53)],8,(159,45,33))
    def output(self,coll,name,y0):
        if not self.pos:return b''
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.pos,[],self.face)
        mesh.update()
        for mat in materials:mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index',np.array(self.index,np.int32))
        if coll==mountain:mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
        m=bpy.data.objects.new(name,mesh)
        coll.objects.link(m)
        mesh.calc_loop_triangles()
        n=len(mesh.vertices);k=len(mesh.loop_triangles)*3
        assert n<65536
        pts=np.empty(n*3,np.float32);norm=np.empty_like(pts)
        mesh.vertices.foreach_get('co',pts);mesh.vertices.foreach_get('normal',norm)
        xyz=pts.reshape(-1,3)[:,(0,2,1)].copy()
        xyz[:,2]=y0-xyz[:,2]
        xyz[:,0]+=2048
        xyz=np.round(xyz*8)
        assert np.max(np.abs(xyz))<32768
        dirs=norm.reshape(-1,3)[:,(0,2,1)].copy()
        dirs[:,2]*=-1
        idx=np.empty(k,np.uint32);mesh.loop_triangles.foreach_get('vertices',idx)
        rgba=np.array(self.tint,dtype=np.uint8)
        return struct.pack('<II',n,k)+xyz.astype('<i2').tobytes()+np.rint(dirs*127).astype(np.int8).tobytes()+rgba.tobytes()+idx.astype('<u2').tobytes()

def build(i):
    global rng,u
    rng=Random(i*99+33728)
    u=rng.uniform
    q=Geometry();g=Geometry();b=Geometry();isl=Geometry()
    y0=i*640
    xs=[-18,-1,12,25,40,58,77,98,125,155,185,219,258,297,339,386,443,506,573,650,732,828,929,1049,1183,1331,1510,1723,1967,2224,2595]
    for j in range(33):
        y=y0+j*20
        for k,t in enumerate(xs):
            X,Y,Z=bed(t,y)
            n=field(X,Y,175)*.475+field(X,Y,51)*.264
            idx=q.point((X,Y,Z),0,tint((74,94,58),1+n))
            if j and k:
                w=len(xs)
                q.add(idx-w-1,idx-1,idx,idx-w)
    def foundation(t,y):
        j=0
        while j<len(xs)-2 and xs[j+1]<t:j+=1
        f=sat((t-xs[j])/(xs[j+1]-xs[j]))
        p=(y-y0)/20;i=floor(p);g=p-i
        def sample(i,j):return bed(xs[j],y0+20*i)
        a,b,c,d=sample(i,j),sample(i,j+1),sample(i+1,j+1),sample(i+1,j)
        if f>g:w=(1-f,f-g,g,0)
        else:w=(1-g,0,f,g-f)
        return tuple(sum(t*m for t,m in zip(w,v)) for v in zip(a,b,c,d))
    # Settlements follow contour lines. Narrow tower silhouettes are visible
    # from the coastal road. The lower floors step down into the rock.
    if rng.random()<.85 or i in [0,1,2,8,15,23]:
        center=y0+u(216,424)
        if i==2:center=1450
        reach=u(73,228)
        offset=u(18,34)
        a=atan2(shore(center+8)-shore(center-8),16)
        x,y,z=foundation(56,center)
        g.chapel((x,y,z+1),u(.769,1.115),a)
        for row in range(rng.randrange(2,6)):
            yy=center-reach+u(-13,10)
            while yy<center+reach:
                t=offset+row*25+u(-5,9)
                w=u(8.7,14.31);le=u(10.21,21.04)
                if abs(t-56)>16 or abs(yy-center)>24:
                    x,y,z=foundation(t,yy)
                    z=max(1,z)
                    ang=atan2(shore(y+9)-shore(y-9),18)
                    g.villa((x,y,z),w,le,u(7.1,13.07),ang+u(-.116,.13))
                    if rng.random()<.896:
                        x0,y1,z1=foundation(t-w*.79,yy-3)
                        g.cypress((x0,y1,z1-4),u(8,19),u(2.6,4.51))
                    if rng.random()<.806:
                        g.cypress((x+w*.59,y+le*.517,z-5),u(12,21),u(1.51,2.79))
                yy+=le+u(4.,14)*(1+row*.29)
        for j in range(12):
            t=u(97,412);yy=u(center-300,center+300)
            x,y,z=foundation(t,yy)
            if abs(surface(t+6,yy)-surface(t-6,yy))<8 and z>4:
                g.villa((x,y,z),u(11,17),u(13,25),u(10,16),a)
        for j in range(rng.randrange(1,4)):
            yy=center+u(-56,56)
            ang=atan2(shore(yy+9)-shore(yy-9),18)
            x,y,z=bed(-13,yy)
            g.box((x,y,0),u(42,75),6,u(1.43,2.564),ang,4,(168,143,116),True)
        for j in range(rng.randrange(1,4)):
            x,y,z=bed(-u(74,164),center+u(-103,86))
            b.boat(x,y,u(.693,1.18),u(-2.3,.86))
    # Secondary stands break up the forest skyline. Sample the filtered
    # terrain under the foot of the stem using the actual Blender quad split.
    for j in range(518):
        h=5+u(.01,1.)**1.87*762
        x,y,z=foundation(h,y0+u(0,640))
        if z>1:g.cypress((x,y,z-4.74),u(11.,25.),u(2.94,6.61))
    for j in range(rng.randrange(1,5)):
        y=y0+u(34,610)
        x=-u(218,min(759,shore(y)-81))
        b.boat(x,y,u(.737,1.547),u(-2.89,2.98))
    if i==0:
        b.boat(-184,341,1.019,-.747)
        b.boat(-199,367,1.45,-1.689)
        b.boat(-233,358,.868,-.224)
    places=[(1,(-331,724,1.04)),(5,(-407,3327,1.509)),(8,(-272,5555,1.923)),(13,(-349,8661,.897)),(18,(-290,11630,2.77)),(21,(-379,13691,2.67)),(26,(-305,16712,2.73)),(30,(-404,19474,1.21)),(33,(-501,21273,.828)),(36,(-721,23261,2.27))]
    for block,(x,y,sc) in places:
        if i!=block:continue
        base=9*sc
        radX=u(34,55)*sc;radY=u(61,99)*sc
        slices=29
        for j,(r,h) in enumerate([(1.07,-2.),(.992,1),(.89,3.4),(.67,7),(.4,9),(.01,9.15)]):
            for k in range(slices):
                angle=tau*k/slices
                v=r*(1+.131*cos(3*angle)+.091*sin(4*angle+.29)+u(-.057,.05))
                z=sc*h+min(r,1.)*u(-.2,.3)*base
                idx=isl.point((x+radX*v*cos(angle),y+radY*v*sin(angle),z),4 if j<3 else 3,tint((129,123,104) if j<3 else (51,70,39),u(.64,1.139)))
                if j:
                    h0=idx-1 if k else idx+slices-1
                    isl.add(h0-slices,idx-slices,idx,h0)
        if i%2==1 or i==30:
            # Painted stone light, with watch gallery and lantern.
            height=16+min(sc,2)*5
            cx=x+.113*radX
            isl.box((cx,y,base-3),6.82,6.82,height+3,.899,1,(227,215,182),True,.74)
            isl.box((cx,y,base+height-5.3),5.88,5.88,2.28,.899,8,(172,44,25))
            isl.box((cx,y,base+height),6.466,6.466,1.8,.899,4,(56,62,61),True)
            isl.box((cx,y,base+height+1.8),3.7,3.7,2.57,.899,7,(248,216,158),True)
            isl.box((cx,y,base+height+4.37),5.07,5.07,2.391,.899,8,(154,39,26),True,.234)
            isl.villa((x-9,y+8,base-1),10,16,6.,.08)
        else:
            isl.chapel((x,y,base-1),1.1,.051)
            for s in (-1,1):
                isl.villa((x+radX*.17,y+radY*.23*s,base),16,29,8,.164)
                isl.villa((x-radX*.31,y+radY*.21*s,base),16,19,10,.041)
        for j in range(round(27*sc)):
            a=u(0,tau);r=u(.294,.901)
            v=r*(1+.131*cos(3*a)+.091*sin(4*a+.29))
            elev=base*(1.-smooth(.369,1.08,r))
            isl.cypress((x+cos(a)*v*radX,y+sin(a)*v*radY,elev-2),u(7.,15.),u(1.71,4.35))
    groups=[q.output(mountain,'Sponda %03d'%i,y0),g.output(villages,'Borgo %03d'%i,y0),
            b.output(fleet,'Vele %03d'%i,y0),isl.output(islands,'Torre %03d'%i,y0)]
    groups=[g for g in groups if g]
    return struct.pack('<iI',y0,len(groups))+b''.join(groups)
blocks=list(range(-9,45))
data=[build(i) for i in blocks]
raw=struct.pack('<4sI',b'LAGO',len(blocks))+b''.join(data)
res=gzip.compress(raw,compresslevel=5,mtime=0)
print('Tiles',len(blocks),'raw',len(raw),'compressed',len(res),flush=True)
(OUT/'lago.bin').write_bytes(res)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        v=area.spaces.active
        v.clip_end=40000;v.clip_start=.61
        v.region_3d.view_distance=1800
        v.region_3d.view_location=(-574,1162,56)
        v.shading.color_type='MATERIAL'
        v.overlay.show_overlays=False
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Lago.blend'),compress=True)
