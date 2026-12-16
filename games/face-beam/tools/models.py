"""Build local-space architectural modules in Blender. +Z is up, -Y faces the street."""
import bpy, math, sys
from mathutils import Vector, bvhtree
from math import pi, sin, cos

bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, tints = [], [], []
metal, dark, alloy, brass = (0.48,0.5,0.47),(.042,.056,.059),(.69,.67,.58),(.62,.36,.13)

def prism(points,z,h,color):
    n=len(points)
    base=len(verts)
    for height in (z-h/2,z+h/2):
        verts.extend((x,y,height) for x,y in points)
    for f in [list(reversed(range(n))),list(range(n,2*n))]+[[i,(i+1)%n,n+(i+1)%n,n+i] for i in range(n)]:
        faces.append([base+j for j in f])
        tints.append(color)

def box(x,y,z,w,d,h,color,bevel=0):
    a,b=w/2,d/2
    corners=[(-a,-b),(a,-b),(a,b),(-a,b)]
    if bevel:
        c=bevel
        corners=[(-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c),(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c)]
    prism([(x+i,y+j) for i,j in corners],z,h,color)

def disc(r,z,c,n):
    prism([(r*cos(i*2*pi/n),r*sin(i*2*pi/n)) for i in range(n)],z,.024,c)

def finish(name):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    # Bake diffuse sky visibility per face corner. The occluders are part of
    # the same module, so the shading stays attached after destruction.
    tree=bvhtree.BVHTree.FromPolygons(verts,faces)
    attr=mesh.color_attributes.new(name='Sky',type='BYTE_COLOR',domain='CORNER')
    rays=[]
    for k in range(32):
        z=(k+.5)/32
        rays.append(Vector((cos(k*2.4)*math.sqrt(1-z*z),sin(k*2.4)*math.sqrt(1-z*z),z)))
    for face,c in zip(mesh.polygons,tints):
        n=face.normal
        samples=[d for d in rays if d.dot(n)>.03]
        for i in face.loop_indices:
            v=mesh.vertices[mesh.loops[i].vertex_index].co
            origin=v.lerp(face.center,.055)+n*.002
            hits=sum(tree.ray_cast(origin,d,.8)[0] is not None for d in samples)
            shade=.94+.06*n.z-.45*hits/max(1,len(samples))
            attr.data[i].color=(*[v*shade for v in c],1)
    mesh.color_attributes.active_color=attr
    verts.clear()
    faces.clear()
    tints.clear()

for level in range(3):
    box(0,0,0,1.6,1.76,.76,metal,.063)
    box(0,0,.39,1.64,1.8,.07,alloy,.063)
    disc(.68,.43,dark,[32,16,8][level])
    for side in (-1,1):
        box(side*.55,0,-.41,.15,1.7,.08,dark)
        box(side*.797,0,0,.028,1.37,.52,dark)
        box(0,side*.883,0,1.27,.028,.52,dark)
    if level<2:
        for side in (-1,1):
            for j in range(-3,4):
                box(side*.817,0,j*.073,.045,1.4,.024,metal)
                box(0,side*.905,j*.073,1.32,.045,.024,metal)
        for i in range(7):
            a=i*2*pi/7
            prism([(r*cos(a+t),r*sin(a+t)) for r,t in [(.11,0),(.60,.25),(.6,.58),(.11,.33)]],.45,.018,metal)
        disc(.134,.485,alloy,12)
    if not level:
        for j in range(-5,6):
            box(j*.105,0,.51,.017,2*math.sqrt(.66**2-(j*.105)**2),.021,dark)
        for s in (-1,1):
            box(s*.72,-.89,.18,.08,.05,.19,brass)
    finish('Condenser'+str(level))
    # Art deco door surround and handles. The glass belongs to the facade.
    for s in (-1,1):
        box(s*.76,0,0,.12,.16,2.28,dark,.018)
        box(s*.76,-.088,0,.046,.035,2.23,brass)
        box(s*.034,0,0,.047,.107,2.21,metal)
        if level<2:
            box(s*.19,-.13,-.07,.05,.06,.58,brass,.012)
            for j in (-1,1):
                box(s*.19,-.069,-.07+j*.23,.05,.14,.047,brass)
                box(s*.76,-.01,j*1.03,.18,.22,.17,alloy,.025)
    box(0,0,1.14,1.72,.2,.1,dark)
    box(0,-.08,-1.12,1.76,.36,.075,alloy)
    if not level:
        for i in range(9):
            box((i-4)*.153,-.116,1.15-abs(i-4)*.004,.027,.05,.14,brass)
    finish('Entrance'+str(level))

# Matching broken edges tile in X and Z. Each cast panel is a solid shell.
outline=[(-.5,-.5),(-.25,-.45),(-.12,-.54),(.18,-.48),(.5,-.5),(.45,-.3),(.54,.06),(.46,.22),(.5,.5),(.18,.52),(-.12,.46),(-.25,.55),(-.5,.5),(-.54,.22),(-.46,.06),(-.55,-.3)]
prism(outline,0,1,(.94,.89,.84))
verts[:]=[(x,-z,y) for x,y,z in verts]
finish('Fracture')
bpy.ops.export_scene.gltf(filepath=sys.argv[-1],export_format='GLB',export_materials='NONE',export_vertex_color='ACTIVE',export_all_vertex_colors=True,export_normals=True,export_yup=True)
