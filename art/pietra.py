"""Pietra • wind-cut bank strata and recently fallen fragments.
All pieces are modelled on the Blender Z axis. X points into the slope.
No texture baking. The mineral, strata and shelter attributes are numeric
vertex fields. Run Blender headless with --factory-startup --threads 1.
"""
import bpy
import struct
import math
import mathutils
from math import sin,cos,tau,sqrt,copysign
from mathutils import Vector as V, Euler, noise
from mathutils.bvhtree import BVHTree
from random import Random
from pathlib import Path
import numpy as np
root=Path(__file__).resolve().parents[1]
output=root/'public'/'models'/'pietra.bin'
source=root/'art'/'Pietra.blend'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene
scene.name='Pietra • the foot of the cliff'
material=bpy.data.materials.new('Gneiss')
material.diffuse_color=(.292,.246,.197,1)
names=['Costa • exposed layers','Sasso • frost fracture','Scheggia • talus','Tròta • water worn']
def sat(x):return min(1.,max(0.,x))
def game(v):return (v[0],v[2],-v[1])
def sculpt(i):
    noise.seed_set(9114+43*i)
    pts=[];faces=[];deposits=[];palette=[]
    rng=Random(9120+37*i)
    u=rng.uniform
    def plate(offset,scale,dip,orientation,n,profiles,main=.964,tip=False):
        # A block has two different mineral planes. Following the bedding
        # through successive rings gives it an overhang and a chipped lip.
        centre=V(offset)
        axis=Euler((*dip,orientation),'ZYX').to_matrix()
        phase=u(-.81,.8)
        walls=[]
        for j in range(n):
            angle=(j+phase+u(-.235,.218))*tau/n
            x,y=cos(angle),sin(angle)
            grain=.715 if i==3 else .51
            x=copysign(abs(x)**grain,x)*u(.841,1.016)
            y=copysign(abs(y)**grain,y)*u(.792,1.074)
            walls.append((x,y,u(-.078,.073),u(-.115,.11)))
        first=len(pts)
        axis1=u(-.17,.179);axis2=u(-.19,.18)
        for k,(z,r,col) in enumerate(profiles):
            a=len(pts)
            for x,y,d,s in walls:
                w=r*(1.+d*z+u(-.052,.051))
                h=z+s*(.313+.71*abs(z))+u(-.045,.047)
                p=V(((x*w+axis1*z)*scale[0],(w*y+axis2*z)*scale[1],h*scale[2]))
                p=axis@p+centre
                # A cut face at the foot of the same mass may run out
                # into two shorter planes with different cleavage heights.
                p.z+=.13*p.x-.087*p.y+.043*noise.noise(p*2.7,noise_basis='PERLIN_NEW')
                pts.append(p)
                deposits.append((sat(.617+.325*z),col*main*u(.955,1.086)))
            for j in range(n):
                if not k:break
                p=a+j;q=a+(j+1)%n
                faces.append((p-n,q-n,q,p))
        faces.append(tuple(first+j for j in range(n-1,-1,-1)))
        if tip:
            peak=len(pts)
            p=axis@V((u(-.39,.38)*scale[0],u(-.19,.371)*scale[1],1.2*scale[2]))+centre
            p.z+=.13*p.x-.087*p.y
            pts.append(p)
            deposits.append((.917,main*1.041))
            for j in range(n):faces.append((a+j,a+(j+1)%n,peak))
        else:faces.append(tuple(a+j for j in range(n)))
    rough=[(-1.,.592,.736),(-.31,.886,.887),(.203,1.,1.02),(.746,.974,1.001),(.93,.823,1.093),(1.,.51,1.075)]
    vein=[(-1.,.81,.75),(-.253,.883,.849),(.352,1.,.936),(.631,.958,.989),(.843,.813,1.046),(1.,.742,1.062)]
    cap=[(-1.,.739,.812),(-.214,1.,.939),(.659,.93,1.),(.981,.587,1.128)]
    if i==0:
        plate((.05,.05,-.21),(.79,1.087,.589),(.233,-.146),-.21,9,rough)
        plate((.073,.022,.376),(.716,.974,.322),(.208,-.259),-.253,9,vein,1.033,True)
        plate((.349,-.223,.602),(.473,.649,.287),(.057,-.307),-.176,8,cap,.977,True)
        plate((-.45,.47,.118),(.324,.534,.417),(.163,-.289),.462,7,cap,1.033,True)
        plate((-.558,-.499,-.071),(.352,.397,.376),(.083,-.222),-.307,6,cap,.957)
    elif i==1:
        plate((.126,.013,.046),(.73,.917,.797),(-.127,.128),.252,9,vein)
        plate((-.347,-.491,.022),(.431,.521,.703),(-.174,-.17),-.171,7,rough,.952,True)
        plate((-.592,.187,.041),(.284,.626,.483),(-.217,-.284),.283,8,vein,1.079)
        plate((-.328,.657,-.156),(.44,.397,.503),(-.342,.038),.178,6,cap,.998,True)
    elif i==2:
        plate((-.084,.063,-.032),(.844,.76,.615),(.079,-.436),.246,8,cap,1.,True)
        plate((.388,-.247,-.13),(.509,.422,.53),(.33,.077),.139,7,cap,.946)
    else:
        plate((-.01,0,0),(.89,.963,.87),(-.254,.26),.237,8,rough,1.018,True)
    # Keep a generous solid centre underground and normalize each local
    # axis, so the survey knows a hard clearance even for a tilted placement.
    for j in range(3):
        lo=min(p[j] for p in pts);hi=max(p[j] for p in pts)
        for p in pts:p[j]=2*(p[j]-lo)/(hi-lo)-1.
    mesh=bpy.data.meshes.new(names[i])
    mesh.from_pydata(pts,[],faces);mesh.update()
    assert not mesh.validate(),mesh.name
    mesh.materials.append(material)
    obj=bpy.data.objects.new(mesh.name,mesh)
    scene.collection.objects.link(obj)
    obj.location=(2.528*(i-1.5),0,1.01)
    obj.scale.z=(.615,.971,.503,.73)[i]
    for f in mesh.polygons:f.use_smooth=True
    mesh.calc_loop_triangles()
    tree=BVHTree.FromPolygons(pts,[list(f.vertices) for f in mesh.loop_triangles],all_triangles=True)
    colors=mesh.attributes.new('Petrology','FLOAT_COLOR','POINT')
    rays=[]
    for j in range(32):
        h=(j+.5)/16.-1.
        rays.append(V((cos(j*2.3999)*sqrt(1.-h*h),sin(j*2.3999)*sqrt(1.-h*h),h)))
    for v in mesh.vertices:
        ao=0.
        p=v.co+v.normal*.017
        for direction in rays:
            facing=direction.dot(v.normal)
            if facing<.001:continue
            t=tree.ray_cast(p,direction,.641)[3]
            if t is not None:ao+=facing*sat(1.-t/.641)
        level,glint=deposits[v.index]
        palette.append((3.,(.53+.498*level)*max(.31,1.-.097*ao),glint,level))
        colors.data[v.index].color=palette[-1]
    # The stone splits along its mineral planes. A separate normal for
    # each side of the lip keeps a chiseled silhouette rather than a lump.
    buf=[];ix=[];mapping={}
    for tri in mesh.loop_triangles:
        for index in tri.vertices:
            key=(tri.polygon_index,index)
            if key not in mapping:
                v=mesh.vertices[index]
                hardness=(.593,.544,.549,.219)[i]
                n=v.normal.lerp(mesh.polygons[tri.polygon_index].normal,hardness).normalized()
                mapping[key]=len(buf)
                buf.append((*game(v.co),*game(n),0.,0.,*palette[index]))
            ix.append(mapping[key])
    print(names[i],len(buf),'vertices',len(ix)//3,'triangles',flush=True)
    data=np.asarray(buf,'<f4')
    assert np.isfinite(data).all() and len(ix)%6==0
    return struct.pack('<II',len(buf),len(ix))+data.tobytes()+np.asarray(ix,'<u2').tobytes()

models=[sculpt(i) for i in range(4)]
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        v=area.spaces.active
        v.region_3d.view_distance=9.728
        v.region_3d.view_location=(0,0,.91)
        v.region_3d.view_rotation=Euler((1.22,0,-.335),'XYZ').to_quaternion()
        v.overlay.show_overlays=False
        v.shading.show_cavity=True
bpy.ops.wm.save_as_mainfile(filepath=str(source),compress=True)
output.write_bytes(b'PIE1'+b''.join(models))
