import json, numpy as np, sys
from glbview import Glb
from skinvrm import *
# python3 make_john.py <john.glb từ fbx2gltf> <thư mục chứa CT_1001_08_*_Color1.jpeg> <ra: public/models/john.glb>
IN=sys.argv[1] if len(sys.argv)>1 else 'john.glb'; TEX=sys.argv[2] if len(sys.argv)>2 else '.'; OUTF=sys.argv[3] if len(sys.argv)>3 else 'john_vrm.glb'
g=Glb(IN); j=g.j; N=j['nodes']
par={}
for i,n in enumerate(N):
    for c in n.get('children',[]): par[c]=i
def local(n):
    t=np.array(n.get('translation',[0,0,0]),float); x,y,z,w=n.get('rotation',[0,0,0,1]); s=np.array(n.get('scale',[1,1,1]),float)
    R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
    M=np.eye(4); M[:3,:3]=R*s; M[:3,3]=t; return M
Wd={}
def world(i):
    if i not in Wd: Wd[i]=(world(par[i])@local(N[i])) if i in par else local(N[i])
    return Wd[i]
joints=j['skins'][0]['joints']; jset=set(joints)
def jparent(i):
    p=par.get(i)
    while p is not None and p not in jset: p=par.get(p)
    return p
bones=[]
for i in joints:
    p=jparent(i); bones.append({'name':N[i]['name'],'parent':(joints.index(p) if p is not None else -1),'pos':world(i)[:3,3].tolist()})
print('bones',len(bones),'roots',[b['name'] for b in bones if b['parent']<0])
o=Out()
tex={}
for nm in ['body','face','hair']:
    tex[nm]=o.image(open(f'{TEX}/CT_1001_08_{nm}_Color1.jpeg','rb').read(),'image/jpeg')
mats={'body':o.material('John_body',tex['body']),'face':o.material('John_face',tex['face']),'hair':o.material('John_hair',tex['hair'],True)}
use={'mask':('body',True),'body':('body',False),'face':('face',False),'hair':('hair',True)}
meshes=[]
for m in j['meshes']:
    p=m['primitives'][0]; at=p['attributes']; P=g.acc(at['POSITION']).astype(float)*100.0
    F=g.acc(p['indices']).reshape(-1,3).astype(int); Wt=g.acc(at['WEIGHTS_0']).astype(float); Wt/= np.maximum(Wt.sum(1,keepdims=True),1e-9)
    mk,dbl=use[m['name']]
    if m['name']=='mask':
        pass
    meshes.append({'name':m['name'],'P':P,'N':g.acc(at['NORMAL']),'UV':g.acc(at['TEXCOORD_0']),'F':F,'J':g.acc(at['JOINTS_0']).astype(int),'W':Wt,'mat':mats[mk]})
    if dbl: o.j['materials'][mats[mk]]['doubleSided']=True
hum={'hips':'Hips','spine':'Spine','chest':'Spine1','upperChest':'Spine2','neck':'Neck','head':'Head',
 'leftShoulder':'LeftShoulder','leftUpperArm':'LeftArm','leftLowerArm':'LeftForeArm','leftHand':'LeftHand','rightShoulder':'RightShoulder','rightUpperArm':'RightArm','rightLowerArm':'RightForeArm','rightHand':'RightHand',
 'leftUpperLeg':'LeftUpLeg','leftLowerLeg':'LeftLeg','leftFoot':'LeftFoot','leftToes':'LeftToeBase','rightUpperLeg':'RightUpLeg','rightLowerLeg':'RightLeg','rightFoot':'RightFoot','rightToes':'RightToeBase'}
names={b['name'] for b in bones}; miss=[v for v in hum.values() if v not in names]; print('thiếu xương',miss)
write(o,bones,meshes,hum,{'name':'John Smith','authors':['Strifffe (model gốc)'],'copyright':'Model nhân vật từ The Eminence in Shadow RPG — chuyển sang VRM để dùng trong game; quyền thuộc tác giả/chủ sở hữu gốc.'},OUTF)
import os; print(OUTF,os.path.getsize(OUTF))
