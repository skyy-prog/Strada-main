"""Falesia. Relief sculpture for the six original schist outcrops.
Blender --background --factory-startup --threads 1 --python art/falesia.py
The shape key is also the runtime transition. Its rest cage is barycentric
on the actual triangles in Passo. All triangles under a living root are
fixed, including their edges. Nothing here renders a view.
"""
from pathlib import Path
import math, struct, gzip, json, os, sys
from math import sin, cos, pi, floor, sqrt
from mathutils import Vector as V, noise, Euler
from mathutils.bvhtree import BVHTree
import bpy
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'/'models'
NAMES=['Naso','Gola','Corno','Muro','Ciottolo','Macigno']
native=lambda p:(p[0],-p[2],p[1])
game=lambda p:(p[0],p[2],-p[1])
def sat(x):return min(1.,max(0.,x))
def smooth(u,v,x):
    t=sat((x-u)/(v-u))
    return t*t*(3.-2.*t)

def guide_meshes():
    data=(OUT/'pass.bin').read_bytes()
    pos=0
    for i in range(11):
        n,k=struct.unpack_from('<II',data,pos)
        pos+=8
        xyz=np.frombuffer(data,'<f4',n*12,pos).reshape((n,12)).copy()
        pos+=n*48
        faces=np.frombuffer(data,'<u4',k,pos).reshape((-1,3)).tolist()
        pos+=k*4
        if i>=5:yield xyz,faces
    assert pos==len(data)

def sockets():
    raw=(OUT/'ivy.bin').read_bytes()
    if raw[:2]==b'\x1f\x8b':raw=gzip.decompress(raw)
    magic,size=struct.unpack_from('<II',raw)
    assert magic==0x31595649
    head=json.loads(raw[8:8+size])
    a=np.frombuffer(raw,'<i2',head['vertices']*3,8+size).reshape((-1,3))
    return [np.unique(a[o['first']:o['first']+o['count']],axis=0).astype(float)/head['anchor'] for o in head['hosts']]

def split_faces(points,faces,edges):
    # Split the complete edge star. With two cuts, join them directly so a
    # cleft can pass from one side of the triangle to the other.
    temp=[]
    for a,b,c in faces:
        i,j,k=edges.get((a,b)),edges.get((b,c)),edges.get((c,a))
        if i and j and k:
            temp.extend(((a,i,k),(i,b,j),(k,j,c),(i,j,k)))
        elif not(i or j or k):
            temp.append((a,b,c))
        else:
            for _ in range(3):
                if i and not k:break
                a,b,c=b,c,a
                i,j,k=j,k,i
            if j:
                temp.append((i,b,j))
                if (points[i]-points[c]).length_squared<(points[a]-points[j]).length_squared:
                    temp.extend(((a,i,c),(i,j,c)))
                else:
                    temp.extend(((a,i,j),(a,j,c)))
            else:temp.extend(((a,i,c),(i,b,c)))
    return temp

def build_cage(v,faces,small):
    # The long diagonals of sloping plates need more cuts than the edges
    # of a broken chip. Bisecting a whole edge star leaves no T-junction.
    points=[V(a[:3]) for a in v]
    directions=[V(a[3:6]) for a in v]
    pigment=[V((a[9],a[10])) for a in v]
    stop=.261 if not small else .42
    for cycle in range(10):
        mark=set()
        for a,b,c in faces:
            for i,j in ((a,b),(b,c),(c,a)):
                if i>=j:continue
                p,q=points[i],points[j]
                m=(p+q)*.5
                coarse=smooth(-.29,.94,m.x)*.71+smooth(-.2,-.81,m.y)*.86
                if (q-p).length_squared>(stop*(1.+coarse))**2:mark.add((i,j))
        if not mark:break
        edges={}
        for i,j in sorted(mark):
            edges[i,j]=edges[j,i]=len(points)
            points.append((points[i]+points[j])*.5)
            directions.append((directions[i]+directions[j])*.5)
            pigment.append((pigment[i]+pigment[j])*.5)
        faces=split_faces(points,faces,edges)
        if len(faces)>(660 if small else 2240):break
    return points,directions,pigment,faces

def cleavage(index,p):
    # Strike and cross-joints in the game coordinate system. The strain
    # varies gently through each bed, much more slowly than the flake size.
    x,y,z=p
    dip=(.263,.421,-.196,.128,-.218,.326)[index]
    strike=y+dip*z+.146*x+.031*sin(4.13*x+z*2.08+index)
    split=z-.351*y+(.243+.159*cos(index*2.41))*x+.046*sin(index-.74*y+2.92*z)
    return ((2.34+.297*cos(index))*strike+index*.394+.136*sin(3.43*strike+.44*index),
            1.94*split+.712*index+.081*sin(split*5.13-index))

def cut_steps(index,points,normals,pigment,faces,fixed):
    # Insert points specifically at plane crossings. Original positions,
    # identities and the measured ivy contact triangles are immutable.
    layers=[cleavage(index,p) for p in points]
    choices=[]
    for a,b,c in faces:
        for i,j in ((a,b),(b,c),(c,a)):
            if i>=j or i in fixed or j in fixed:continue
            p,q=points[i],points[j]
            length=(p-q).length
            if length<.092:continue
            best=None
            for direction,importance in ((0,1.14),(1,.91)):
                lo,hi=layers[i][direction],layers[j][direction]
                if floor(lo)==floor(hi):continue
                t=(floor(min(lo,hi))+1-lo)/(hi-lo)
                if not .186<t<.814:continue
                x,y,z=p.lerp(q,t)
                exposed=(1.34-.72*smooth(-.32,.81,x))*(.36+.64*smooth(-.9,-.36,y))
                rank=importance*exposed*(.082+min(.25,length))*(1.-.72*abs(t-.5))
                if best is None or rank>best[0]:best=(rank,i,j,t)
            if best:choices.append(best)
    target=(308,329,264,298,31,43)[index]
    edges={}
    for _,i,j,t in sorted(choices,reverse=True)[:target]:
        edges[i,j]=edges[j,i]=len(points)
        for values in (points,normals,pigment):
            values.append(values[i].lerp(values[j],t))
    return split_faces(points,faces,edges)

def erosion(index,p):
    # Intersecting slabs carry independent slopes and mineral contents.
    # Glacial spalls leave a narrow undercut and an exposed pale crown.
    q=p+V((index*1.418+.46,.33,1.743))
    u,v=cleavage(index,p)
    row,col=floor(u),floor(v)
    a,b=u-row,v-col
    f=sin(5.83*index+4.29*row+.613*col)
    g=cos(.98*index+1.806*col-.517*row)
    east=1.-smooth(.012,.139,min(a,1.-a))
    north=1.-smooth(.008,.113,min(b,1.-b))
    spall=smooth(.04,.177,a)*(1.-smooth(.19,.62,a))
    crust=noise.noise(q*1.627,noise_basis='PERLIN_NEW')
    grain=noise.noise(q*6.817,noise_basis='PERLIN_NEW')
    lift=.033*f+.017*g+.037*(.49-a)+.024*(.53-b)
    lift+=.021*spall+.036*crust+.014*grain
    lift-=east*(.061+.009*g)+north*(.043-.008*f)
    wear=.977+.146*crust+.054*grain+.058*f+.032*spall
    return lift,wear,.148*east+.108*north

def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-12)

def sculpt(index,points,normals,faces,fixed):
    p=np.asarray(points,dtype=np.float64)
    raw,wear,groove=np.array([erosion(index,q) for q in points]).T
    raw*=np.array([smooth(-1.,-.53,q.y) for q in points])
    raw[list(fixed)]=0.
    n=unit(np.asarray(normals,dtype=np.float64))
    # Limit overhang on isolated sharp spurs. Normalise the average
    # separation of each cage independently of its number of root locks.
    gain=1.
    for _ in range(4):
        length=np.clip(raw*gain,-.106,.094)
        d=np.clip(p+n*length[:,None],-1.,1.)-p
        gain*=.0341/np.linalg.norm(d,axis=1).mean()
    a,b,c=np.array(faces).T
    x,y=p[b]-p[a],p[c]-p[a]
    base=np.cross(x,y)
    def dot(u,v):return np.sum(u*v,axis=1)
    area=dot(base,base)
    assert np.min(area)>1.e-16
    # The projected area is quadratic in the shape key. Test its interior
    # extremum as well as both ends, including the very thinnest slivers.
    for _ in range(24):
        s,t=d[b]-d[a],d[c]-d[a]
        finish=np.cross(x+s,y+t)
        end=dot(base,finish)/area
        second=dot(base,np.cross(s,t))/area
        first=end-1.-second
        q=np.clip(-first/np.maximum(2.*second,1.e-12),0.,1.)
        area_min=np.minimum(end,1.+q*(first+q*second))
        slope=dot(unit(base),unit(finish))
        bad=(area_min<.373)|(slope<.364)
        if not bad.any():break
        d[np.unique(np.stack((a[bad],b[bad],c[bad])))]*=.58
    assert not bad.any()
    print('  minimum projected area ratio',round(np.min(area_min),4),'minimum normal cosine',round(np.min(slope),4))
    xyz=[V(v) for v in p+d]
    for i in fixed:assert points[i]==xyz[i]
    return xyz,wear,groove

def shade_normals(actual,points,faces,normals):
    # Weight a broad flake more strongly than its narrow bevel. Keep the
    # result in the forward half-space of the source through the morph.
    p=np.array(points)
    t=np.array(faces)
    a,b,c=p[t].transpose(1,0,2)
    area=np.cross(b-a,c-a)
    planes=unit(area)
    mean=np.zeros_like(p)
    for k in range(3):np.add.at(mean,t[:,k],area)
    guide=unit(np.asarray(normals))
    model=np.array([game(v.normal) for v in actual.vertices])
    out=unit(model*.61+unit(mean)*.39)
    # Project outliers back inside the local normal cone. This prevents
    # narrow inward folds from creating reversed highlights in direct sun.
    for _ in range(48):
        bad=np.flatnonzero(np.sum(out*guide,axis=1)<.131)
        ix=np.flatnonzero(np.sum(out[t]*planes[:,None,:],axis=2)<.018)
        if not (len(bad) or len(ix)):break
        for k in ix:
            i=t[k//3,k%3]
            normal=planes[k//3]
            out[i]+=normal*max(0.,.024-np.dot(out[i],normal))
        bad=np.flatnonzero(np.sum(out*guide,axis=1)<.131)
        for i in bad:out[i]+=guide[i]*(.14-np.dot(out[i],guide[i]))
        out=unit(out)
    align=np.sum(out*guide,axis=1)
    out=unit(out+guide*np.maximum(0.,.13-align)[:,None])
    assert np.all(np.sum(out*guide,axis=1)>.09)
    return out

def rock(index,coarse,triangles,roots):
    small=index>=4
    noise.seed_set(9033+index)
    points,normals,pigment,faces=build_cage(coarse,triangles,small)
    cage=BVHTree.FromPolygons(points,faces,all_triangles=True)
    fixed=set()
    for p in roots:
        hit=cage.find_nearest(V(p))
        if hit[2] is not None:
            fixed.update(faces[hit[2]])
            # The root can straddle two plates. Protect the neighbour too.
            for touch in cage.find_nearest_range(V(p),max(.009,hit[3]+.002)):
                fixed.update(faces[touch[2]])
    faces=cut_steps(index,points,normals,pigment,faces,fixed)
    xyz,wear,fissures=sculpt(index,points,normals,faces,fixed)
    name=NAMES[index]
    mesh=bpy.data.meshes.new(name+' • schist')
    mesh.from_pydata([native(p) for p in points],[],faces);mesh.update()
    assert not mesh.validate(),name
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob.location=((index%3-1)*2.52,.5*(1-index//3*2)*2.84,1)
    ob.shape_key_add(name='Cage / Passo')
    detail=ob.shape_key_add(name='Frost and erosion')
    for i,p in enumerate(xyz):detail.data[i].co=native(p)
    detail.value=1.
    pins=ob.vertex_groups.new(name='Ivy • locked seams')
    if fixed:pins.add(sorted(fixed),1.,'REPLACE')
    for f in mesh.polygons:f.use_smooth=True
    for name2,values in [('Groove',fissures),('Mineral',wear)]:
        layer=mesh.attributes.new(name2,'FLOAT','POINT')
        layer.data.foreach_set('value',np.array(values,dtype=np.float32))
    bpy.context.view_layer.update()
    dgraph=bpy.context.evaluated_depsgraph_get()
    eval_ob=ob.evaluated_get(dgraph)
    actual=eval_ob.to_mesh()
    arr=np.empty((len(xyz),16),dtype=np.float32)
    relief_normals=shade_normals(actual,xyz,faces,normals)
    bvh=BVHTree.FromPolygons(xyz,faces,all_triangles=True)
    rays=[]
    for j in range(31):
        a=j*2.39996323
        t=(j+.5)/15.5-1.
        rays.append(V((cos(a)*sqrt(1-t*t),t,sin(a)*sqrt(1-t*t))))
    for i,v in enumerate(actual.vertices):
        assert (V(game(v.co))-xyz[i]).length<1.e-5
        arr[i,:3]=points[i];arr[i,3:6]=normals[i];arr[i,6:8]=pigment[i]
        arr[i,8:11]=xyz[i]-points[i]
        n=V(relief_normals[i])
        arr[i,11:14]=n
        origin=xyz[i]+n*.0061
        ao=0.
        for ray in rays:
            angle=n.dot(ray)
            if angle<=0:continue
            hit=bvh.ray_cast(origin,ray,.426)[3]
            if hit is not None:ao+=angle*sat(1.-hit/.426)
        arr[i,14]=max(.073,min(1.,(.584*pigment[i].x+.416*sat(.98-ao*.127))*(1.-fissures[i])))
        arr[i,15]=pigment[i].y*wear[i]
    eval_ob.to_mesh_clear()
    assert np.isfinite(arr).all() and len(arr)<65536
    print(name,len(points),'vertices,',len(faces),'triangles,',len(fixed),'fixed, mean offset',
          np.linalg.norm(arr[:,8:11],axis=1).mean(),flush=True)
    ob['Support']=['Naso','Gola','Corno','Muro','Scree A','Scree B'][index]
    ob['Pinned points']=len(fixed)
    ob['Source']='Passo / Schist '+str(index+1)
    return struct.pack('<II',len(arr),len(faces)*3)+arr.tobytes()+np.asarray(faces,'<u2').tobytes()

def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    scene=bpy.context.scene
    scene.name='Falesia • Alpi'
    scene['Authoring']='Basis fits Passo exactly. Enable Frost and erosion to display the near surface.'
    roots=sockets()+[[],[]]
    models=[rock(i,v,f,roots[i]) for i,(v,f) in enumerate(guide_meshes())]
    assert sum(struct.unpack_from('<I',obj,4)[0]//3 for obj in models)<=12000
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            v=area.spaces.active
            v.region_3d.view_distance=9.578
            v.region_3d.view_location=(0,0,.89)
            v.region_3d.view_rotation=Euler((1.021,0,-.394),'XYZ').to_quaternion()
            v.overlay.show_overlays=False
            v.shading.light='STUDIO'
            v.shading.show_cavity=True
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'Falesia.blend'),compress=True)
    tmp=ROOT/'temp'/'falesia.bin'
    tmp.parent.mkdir(exist_ok=True)
    tmp.write_bytes(b'FAL1'+b''.join(models))
    tmp.replace(OUT/'falesia.bin')
if __name__=='__main__':build()
