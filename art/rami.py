"""Two small shoots for the undersides of the Passo canopy.

Geometry-only Blender authoring. Local Y grows out of the parent branch
and Z is the sun-facing side. Each blade has a ridge and a lower edge.
Pigment and gust leverage are vertex attributes, with no textures.
"""
from pathlib import Path
from math import sin, cos, pi, tau
from random import Random
import struct
import bpy
from mathutils import Vector as V

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
scene=bpy.context.scene
rng=Random(47161)
u=rng.uniform
up=V((0,0,1))
front=V((0,1,0))
def s8(x):return min(127,max(-127,round(x*127)))
def u8(x):return min(255,max(0,round(x*255)))
def col(c,b=1):return tuple(min(1,k*b) for k in c)
def mat(name,c):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*c,1)
    m.roughness=.76
    return m
materials=[
  mat('Stem • lignin',(.138,.083,.034)),
  mat('Sun • cellular green',(.174,.236,.047)),
  mat('Shade • chlorophyll',(.076,.124,.033)),
  mat('Silver fir',(.065,.127,.072)),
]
class Shoot:
    def __init__(self,name):
        self.name=name
        self.v=[];self.tone=[];self.pigment=[]
        self.faces=[];self.kinds=[];self.uv=[]
    def add(self,p,rgb,elastic,uv=(0.,0.)):
        k=len(self.v)
        self.v.append(p);self.uv.append(uv)
        self.tone.append((*rgb,elastic))
        return k
    def face(self,kind,*indices):
        self.faces.append(indices);self.kinds.append(kind)
    def stem(self,path,radius):
        # A tapered three-sided twig. Keep the cross-section parallel.
        side=None
        last=len(path)-1
        for i,p in enumerate(path):
            z=(path[min(last,i+1)]-path[max(0,i-1)]).normalized()
            if side is None:side=z.orthogonal()
            side=(side-side.dot(z)*z).normalized()
            normal=z.cross(side)
            for k in range(3):
                a=tau*k/3
                r=radius*(1.-.821*i/last)
                q=p+(cos(a)*side+sin(a)*normal)*r
                tone=col((.291,.211,.119),(.71,.91,1.08)[k])
                j=self.add(q,tone,0)
                if i:
                    d=-2 if k==2 else 1
                    self.face(0,j-3,j+d-3,j+d)
                    self.face(0,j-3,j+d,j)
    def blade(self,origin,d,L,hand,t):
        # Opposite lobes alternate their twist, catching the low lake light.
        W=L*u(.263,.371)
        long=d.normalized()
        across=up.cross(long).normalized()
        normal=long.cross(across)
        slant=hand*u(.181,.859)
        x=across*cos(slant)+normal*sin(slant)
        y=long.cross(x)
        bend=u(-.178,.072)
        def pinch(a,b,h):
            return origin+long*(a*L)+x*(b*W)+y*(h*W+bend*L*a*a)
        kind=1 if rng.random()<.673 else 2
        tint=col((.374,.447,.177) if kind==1 else (.323,.397,.166),u(.73,1.14)*(.903+.19*t))
        k=self.add(origin,col(tint,.54),0,(0,0))
        for a,b,h,pale in [(.343,-.93,-.083,.886),(.513,0,.061,1.057),(.408,.911,-.085,.979),
                            (.714,.728,-.042,1.086),(1.,.032,.014,1.129),(.728,-.756,-.073,.957)]:
            self.add(pinch(a,b,h),col(tint,pale),a,(b,a))
        rim=(0,1,6,5,4,3)
        for j,i in enumerate(rim):
            self.face(kind,k+2,k+i,k+rim[(j+1)%6])
    def needles(self,p,end,hand):
        # Narrow paired needles with a silver underside on each branchlet.
        v=end-p
        side=v.cross(up).normalized()
        axis=v.normalized()
        norm=side.cross(axis)
        j=self.add(p,(.173,.158,.061),0)
        self.add(p+side*.008,(.219,.17,.092),0)
        self.add(end,(.22,.28,.112),.64)
        self.face(0,j,j+1,j+2)
        for i in range(6):
            f=(i+.17)/6
            o=p+v*f
            for sign in (-1,1):
                a=axis*u(.37,.84)+side*sign*u(.43,.88)+norm*u(-.51,.59)
                direction=a.normalized()
                size=(1.-f*.31)*u(.071,.125)
                c=col((.271,.361,.201),u(.742,1.16))
                j=self.add(o,col(c,.52),f*.73,(0,0))
                self.add(o+direction*(size*.357)+axis*u(.008,.016),col(c,.948),.31+.46*f,(.87,.31))
                self.add(o+direction*size,col(c,1.251),.54+.46*f,(0,1))
                self.face(3,j,j+1,j+2)
    def export(self,origin):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v,[],self.faces);mesh.update()
        for m in materials:mesh.materials.append(m)
        for poly,idx in zip(mesh.polygons,self.kinds):
            poly.material_index=idx;poly.use_smooth=True
            assert poly.area>1e-8
        data=mesh.attributes.new('Cell colour and wind','FLOAT_COLOR','POINT')
        for pt,value in zip(data.data,self.tone):pt.color=value
        uv=mesh.uv_layers.new(name='Venation')
        for loop in mesh.loops:uv.data[loop.index].uv=self.uv[loop.vertex_index]
        obj=bpy.data.objects.new(self.name,mesh)
        scene.collection.objects.link(obj)
        obj.location=origin
        obj['surface']='Leaf veins are parametric along the UV ridge'
        obj['attachment']='Base at (0,0,0), growth along local Y'
        buf=bytearray(struct.pack('<HH',len(self.v),len(self.faces)))
        for i,point in enumerate(mesh.vertices):
            p=point.co;n=point.normal
            assert n.length>.85 and max(abs(x) for x in p)<1.9
            buf+=struct.pack('<3h3b2b4BB',*(round(x*16000) for x in (p.x,p.z,-p.y)),
                             *(s8(x) for x in (n.x,n.z,-n.y)),*(s8(x) for x in self.uv[i]),
                             *(u8(x) for x in self.tone[i]),int(self.uv[i]!=(0,0)))
        for x in self.faces:buf+=struct.pack('<3H',*x)
        print(self.name,len(mesh.vertices),'vertices,',len(self.faces),'triangles')
        return buf
def bud(i):
    f=i/7
    return V((.046*sin(f*6.96),.873*f,f*.197-f*f*.314))
def broad():
    g=Shoot('01     Acero • lower bough')
    path=[bud(i) for i in range(8)]
    g.stem(path,.0107)
    for i in range(1,8):
        for k in (1,-1):
            if (i,k) in [(2,-1),(4,1)]:continue
            a=k*(u(.693,1.357)-i*.037)
            d=V((sin(a),cos(a),u(-.74,.44)))
            g.blade(path[i],d,u(.097,.154)*(1.08-.017*i),k,i/7)
    g.blade(path[-1],V((.059,1,-.314)),.127,-1,1)
    # The outer compound forks roll and drop away in different planes.
    for i,hand in ((2,-1),(4,1)):
        origin=path[i]
        start=origin+V((hand*.114,.076,-.023))
        end=start+V((hand*.139,.083,.061*hand))
        g.stem([origin,start,end],.006)
        for j,s in enumerate((start,end)):
            for k in (-1,1):
                a=hand*.971+k*(.987-j*.284)
                g.blade(s,V((sin(a),cos(a),u(-.691,.27))),u(.091,.141),k,.51+.183*j)
    return g.export((-.487,0,0))
def conifer():
    g=Shoot('02     Abete • drooping branchlet')
    path=[V((.014*sin(i*.93),i*.168,.026*i-.017*i*i)) for i in range(6)]
    g.stem(path,.011)
    for i in range(1,6):
        for k in [1,-1]:
            v=V((k*(.367-.038*i),u(.138,.234),u(-.215,.034)))
            g.needles(path[i],path[i]+v,k)
    return g.export((.489,0,0))
buf=b'RAM1'+broad()+conifer()
(ROOT/'public'/'models'/'rami.bin').write_bytes(buf)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        v=area.spaces.active
        v.region_3d.view_distance=2.61
        v.region_3d.view_location=(0,.48,-.02)
        v.shading.color_type='MATERIAL'
        v.overlay.show_overlays=False
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Rami.blend'),compress=True)
