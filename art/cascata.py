"""Cascata dei Faggi • local metres at the forest stream.
Build only the Blender geometry and its packed runtime representation.
X upstream, Y across the falls, Z height above the lower pool.
"""
from pathlib import Path
from math import *
from random import Random
import struct
import bpy
import bmesh
from mathutils import Vector
from mathutils import noise

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene
seed=Random(4647)
u=seed.uniform
noise.seed_set(341)

def material(name,rgb,rough):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*rgb,1)
    m.roughness=rough
    if not m.node_tree:m.use_nodes=True
    p=next(x for x in m.node_tree.nodes if x.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Roughness'].default_value=rough
    return m

rock=material('Water-worn gneiss',(.106,.093,.081),.54)
dark=material('Exposed seam',(.056,.05,.044),.346)
wash=material('Spray and wet stone',(.092,.123,.082),.317)
water=material('Aerated water',(.374,.571,.595),.171)
pool=material('Blackwater',(.06,.189,.161),.123)
foam=material('Foam',(.659,.782,.858),.242)
lichen=material('Lime moss',(.092,.126,.041),.717)

def collection(name):
    c=bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c
walls=collection('01    Fractures and fault scarps')
bed=collection('02    Talus • impact apron')
flow=collection('03    Water • trajectories')
green=collection('04    Moss • recesses')

class Piece:
    def __init__(self):
        self.pts=[];self.face=[];self.attrib=[]
    def point(self,pos,tone):
        self.pts.append(pos);self.attrib.append(tone)
        return len(self.pts)-1
    def grid(self,j,row):
        self.face.extend([(j-row-1,j-row,j),(j-row-1,j,j-1)])
    def build(self,name,folder,m,smooth=False,closed=True):
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.pts,[],self.face);mesh.update()
        if closed:
            bm=bmesh.new();bm.from_mesh(mesh)
            assert all(e.is_manifold for e in bm.edges),name
            bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
            bm.to_mesh(mesh);bm.free()
        mesh.materials.append(m)
        for f in mesh.polygons:
            f.use_smooth=smooth
            assert f.area>2e-10,(name,f.index)
        mesh.attributes.new('Water and exposure','FLOAT_VECTOR','POINT')
        mesh.attributes.new('Surface family','FLOAT','POINT')
        for v,a in zip(mesh.attributes['Water and exposure'].data,self.attrib):v.vector=a[:3]
        for v,a in zip(mesh.attributes['Surface family'].data,self.attrib):v.value=a[3]
        mesh.update()
        o=bpy.data.objects.new(name,mesh)
        folder.objects.link(o)
        return o

def spow(x,e):return copysign(abs(x)**e,x)

def block(name,folder,x,y,bottom,top,rx,ry,angle=0,wear=.64,stone=rock,n=9,rough=.09,slant=0):
    # Irregular, bevelled strata with a sloping bedding plane. Create a
    # closed piece so the individual outcrops remain editable in Blender.
    g=Piece();h=top-bottom;phase=u(-.15,.15)
    shape=[];dx=u(-.065,.044);dy=u(-.046,.049)
    for k in range(n):
        a=tau*(k+phase+u(-.116,.116))/n
        t=u(.941,1.049)
        shape.append((rx*spow(cos(a),.624)*t,ry*spow(sin(a),.624)*t))
    tint=u(.791,1.171)
    wet=1 if stone==wash else wear
    moss=1 if stone==lichen else 0
    for ring,(f,fac) in enumerate([(0,.74),(.22,.96),(.712,1),(.932,.964),(1,.788)]):
        for k,(a,b) in enumerate(shape):
            step=fac+u(-rough,rough)
            px=x+(a*cos(angle)-b*sin(angle))*step+slant*(f-1)
            py=y+(b*cos(angle)+a*sin(angle))*step
            pz=bottom+h*f+dx*a+dy*b+min(.264,h*.29)*u(-.172,.174)
            ao=(.42+.6*f)*u(.851,1.059)
            j=g.point((px,py,pz),(ao,tint,wet,moss))
            if ring:
                prev=j-1 if k else j+n-1
                g.face.extend([(prev-n,j-n,j),(prev-n,j,prev)])
    for base,z in [(0,bottom-.019),(n*4,top)]:
        j=g.point((x+(0 if base else -slant),y,z),(1 if base else .33,tint,wet,moss))
        for k in range(n):g.face.append((j,base+k,base+(k+1)%n))
    return g.build(name,folder,stone)

# Each tier has its own support, overhang, pool floor and fractures.
block('Lower pier',walls,5.48,.21,-2.61,5.97,2.81,3.54,.013,.92,dark,13,slant=-.41)
block('Lower lip',walls,4.87,.05,4.7,6.661,2.783,2.974,.016,1,wash,12,.037,-.23)
block('Upper pier',walls,9.246,.31,4.31,13.69,3.121,3.827,-.07,.94,dark,11,slant=-.54)
block('Upper overhang',walls,8.787,.13,11.67,15.224,3.355,3.462,.022,.89,rock,12,.044,-.29)
block('Upper throat',walls,10.33,.17,14.4,15.446,1.77,2.81,-.079,.613,wash)
for s in (-1,1):
    for i in range(5):
        cx=5.3+1.499*i
        cy=s*(3.53+u(-.23,.56))+.2
        # The uphill wall sits further back to leave a clear line of sight.
        if s<0:cx+=1.392
        else:cx+=.574
        h=6.9+2.747*i+u(-.26,1.31)
        block('Fault %s %02d'%(s,i),walls,cx,cy,-.78+i*1.691,h,
              u(1.47,2.44),u(1.127,1.914),u(-.206,.21),.39,rock,8,.117,-.58)
    for i in range(17):
        height=u(1.249,5.761)
        h=u(.429,15.8)
        x=3.69+h*.445+u(-1.04,.531)
        y=s*u(2.84,4.846)
        if s<0:x+=1.56
        block('Skerry %s %02d'%(s,i),walls,x,y,h-height,h,u(.59,1.491),u(.58,1.67),
              u(-.49,.52),u(.267,.87),rock if i%2 else dark,7,.14,-u(.067,.486))
for i in range(24):
    upper=i%2==1
    x=(5.971 if upper else 2.71)+u(.246,.817)
    y=u(-2.919,2.927)
    z=(6.93 if upper else 0)+u(.637,6.447)
    block('Laminated face %02d'%i,walls,x,y,z-u(.403,2.65),z,u(.61,1.089),u(.72,1.964),
          u(-.14,.18),.88,wash if i%3==0 else dark,7,.096,-.192)
for i in range(69):
    # Larger fragments in the splash zone, small submerged flakes at the lip.
    hi=i%3==1
    s=-1 if i%2==0 else 1
    y=s*u(.97,3.91)
    x=u(.218,3.411)+(2.41 if hi else 0)
    if y>1.3:x+=.32
    z=6.82 if hi else 0
    a=u(.146,.681)
    h=a*(.97+.333*abs(y))
    block('Wet scree %02d'%i,bed,x,y,z-.863,z+h,a,a*u(.719,1.521),u(-.93,.84),.91,
          wash if i%2 else dark,6,.152,-a*.202)

# The time coordinate for a ribbon is its physical time since departure
# from the rock lip. Negative time follows the shelf into the waterfall.
# An independently seeded width profile breaks each veil into strands.
def ribbon(tier,number,y0,width,v,dx,dy,angle,fragile):
    g=Piece()
    tall=tier==1
    x0=(5.28 if tall else 2.157)+dx
    z0=15.546 if tall else 6.941
    zenith=6.68 if tall else -.319
    w0=u(.247,.458)
    fall=(sqrt(w0*w0+19.62*(z0-zenith))-w0)/9.81
    t0=-(5.957 if tall else 4.26)/v
    k0=10 if not fragile else 1
    k1=27 if not fragile else 17
    cols=8 if not fragile else 3
    ph=u(.01,5.75)
    for k in range(-k0,k1+1):
        f=max(0,k/k1)
        t=f*fall if k>=0 else -k/k0*(max(-.52,t0) if fragile else t0)
        px=x0-v*t
        pz=z0-w0*t-4.905*max(0,t)**2 if k>=0 else z0-(.139 if tall else .132)*t
        if not tall and k<0 and not fragile:pz+=.033*sin(t*4.71+ph)
        py=y0+dy*t if k>=0 else y0+.072*sin(4*t+ph)-.072*sin(ph)
        expand=1.+.267*f+.238*f*f
        if k<0:expand=1.-.051*t
        for c in range(cols):
            q=c/(cols-1)
            across=2*q-1
            r=width*.5*across*expand
            bump=sin(q*14+ph)*.033+sin(q*7.52+ph-2*t)*.034
            breakup=u(-.046,.046)*(.37+f)
            x=px+r*sin(angle)+bump+breakup
            y=py+r*cos(angle)+f*.041*sin(ph+8*t+q)
            z=pz-.062*r*sin(angle)+.016*sin(11*t+ph+q*3)+.77*breakup
            j=g.point((x,y,z),(q,t,ph+number*.139,2 if fragile else 1))
            if k>-k0 and c:g.grid(j,cols)
    obj=g.build('Veil %02d • %02d'%(tier,number),flow,foam if fragile else water,True,False)
    obj['Lip speed']=v
    obj['Drop time']=fall
    obj['Drop height']=z0-zenith
    obj['Discharge axis']=y0
    return obj

for tier in (0,1):
    for k,(y,w) in enumerate([(-1.597,.514),(-.973,.762),(-.25,.84),(.283,.613),(.924,.854),(1.524,.36)]):
        v=u(1.524,1.888) if tier else u(1.419,2.117)
        ribbon(tier,k,y+.054*tier,w,v,u(-.11,.12),u(-.116,.124),u(-.216,.223),False)
    for k in range(13):
        y=u(-1.991,1.857)
        ribbon(tier,6+k,y,u(.058,.184),u(1.88,2.293),u(-.21,.06),u(-.267,.31),u(-.239,.249),True)

# The upper pool is a slightly sloped surface over the first set of strata.
# The lower landing foam is shaded by creek.js, following its own mesh.
g=Piece()
for k in range(17):
    x=2.286+(.242*k)
    for j in range(19):
        y=(j-9)*.237
        z=6.922+.036*(x-2.28)+.024*sin(y*5.7+x*3.86)+.044*exp(-abs(x-3.136))
        p=g.point((x,y,z),(.5*(y+.017),x*-.611,2.78,3))
        if k and j:g.grid(p,19)
g.build('Middle basin • apron',flow,pool,True,False)

# Real moss fingers and hooked leaves sprout from the upward-facing seams.
# Select existing triangles and use their centres as the plant roots.
m=Piece()
surfaces=[]
for o in walls.objects:
    for poly in o.data.polygons:
        c=poly.center
        if c.z<.71 or c.z>17.9 or c.x>10.9 or poly.normal.x>.22:continue
        if abs(c.y)<2.16 or poly.normal.z<.12:continue
        surfaces.append((c.copy(),poly.normal.copy()))
seed.shuffle(surfaces)
for point,n in surfaces[:168]:
    for j in range(6):
        a=tau*j/6+u(-.28,.28)
        h=u(.181,.47)
        base=point-n*.031
        long=Vector((cos(a),sin(a),u(.136,.71))).normalized()
        across=Vector((-sin(a),cos(a),0))
        mid=base+(long*.39+Vector((0,0,.485)))*h
        tip=base+long*h+Vector((0,0,-.331*h))
        size=h*u(.082,.21)
        shade=u(.741,1.19)
        p=m.point(tuple(base),(.32,shade,.46,1))
        m.point(tuple(mid+across*size),(.74,shade,.47,1))
        m.point(tuple(mid-across*size),(.73,shade,.46,1))
        m.point(tuple(tip),(.94,shade,.52,1))
        m.face.extend([(p,p+1,p+2),(p+1,p+3,p+2)])
m.build('Stonecrop • talus seams',green,lichen,True,False)

def export(folders):
    v=[];idx=[]
    for folder in folders:
        for obj in folder.objects:
            mesh=obj.data
            attrs=mesh.attributes['Water and exposure'].data
            families=mesh.attributes['Surface family'].data
            first=len(v)
            for i,vert in enumerate(mesh.vertices):
                x,y,z=vert.co
                a,b,c=vert.normal
                assert a*a+b*b+c*c>.74
                v.append(struct.pack('<3f3f4f',x,z,-y,a,c,-b,*attrs[i].vector,families[i].value))
            for poly in mesh.polygons:
                assert len(poly.vertices)==3
                idx.extend([first+t for t in poly.vertices])
    print(folders[0].name,len(v),'pts',len(idx)//3,'triangles')
    assert len(v)<65535
    return struct.pack('<II',len(v),len(idx))+b''.join(v)+struct.pack('<%dH'%len(idx),*idx)
buf=b'CAS1'+export([walls,bed,green])+export([flow])
(ROOT/'public'/'models'/'cascata.bin').write_bytes(buf)
print(len(buf),'bytes',len(scene.objects),'objects')
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        region=area.spaces.active.region_3d
        region.view_distance=27
        region.view_location=(4,.47,8)
        region.view_rotation=Vector((.93,.434,-.218)).to_track_quat('-Z','Y')
        area.spaces.active.shading.color_type='MATERIAL'
        area.spaces.active.overlay.show_overlays=False
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Cascata.blend'),compress=True)
