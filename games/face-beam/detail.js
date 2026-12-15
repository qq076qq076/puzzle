import * as T from './three.mjs'

// Shared branching tree. Each leaf uses a cutout from the scanned leaf atlas.
export function treeModel(density=42){
  let seed=303
  const rand=()=> (seed=seed*16807%2147483647)/2147483647
  const vertices=[],uv=[],colors=[],indices=[]
  const branches=[],barkUV=[],triangles=[]
  function limb(a,b,r){
    const dir=b.clone().sub(a)
    const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.clone().normalize())
    const base=branches.length/3
    for(let i=0;i<=7;i++){
      const angle=i*2*Math.PI/7
      const v=new T.Vector3(Math.cos(angle),0,Math.sin(angle)).applyQuaternion(q)
      branches.push(...a.clone().addScaledVector(v,r).toArray(),...b.clone().addScaledVector(v,r*.54).toArray())
      barkUV.push(i/7,0,i/7,1)
      const n=base+i*2
      if(i)triangles.push(n-2,n-1,n,n,n-1,n+1)
    }
  }
  const root=new T.Vector3(0,0,0)
  limb(root,new T.Vector3(0,3.5,0),.21)
  for(let i=0;i<16;i++){
    const angle=i*2.4
    const node=new T.Vector3(0,1.35+i*.13,0)
    const mid=new T.Vector3(.7*Math.cos(angle),node.y+.67,.7*Math.sin(angle))
    limb(node,mid,.085)
    for(let j=-1;j<=1;j++){
      const theta=angle+j*.65
      const r=(1.5-i*.056)*(.85+rand()*.36)
      const p=new T.Vector3(Math.cos(theta)*r,mid.y+rand()*.85+.38,Math.sin(theta)*r)
      limb(mid,p,.045)
      for(let k=0;k<density;k++){
        const x=p.x+rand()*1.3-.65,y=p.y+rand()*1.32-.55,z=p.z+rand()*1.3-.65
        const q=new T.Quaternion().setFromEuler(new T.Euler(rand()*2.9,rand()*6,rand()*6))
        const scale=(.095+rand()*.11)*Math.sqrt(42/density)
        const start=vertices.length/3
        const light=.65+rand()*.6+(y-3)*.16
        for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
          const a=new T.Vector3((u*2-1)*scale,(v*2-1)*scale*.78,0).applyQuaternion(q)
          vertices.push(x+a.x,y+a.y,z+a.z)
          uv.push(.665+u*.22,.621+v*.16)
          colors.push(light,light,light*.77)
        }
        indices.push(start,start+1,start+2,start,start+2,start+3)
      }
    }
  }
  function shape(name,positions,tex,index){
    const g=new T.BufferGeometry()
    g.name=name
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  }
  const leaves=shape('leaves',vertices,uv,indices)
  leaves.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return [shape('branches',branches,barkUV,triangles),leaves]
}

// Cross sections of a sedan, from rear bumper to bonnet.
export function carBody(profile,finish){
  const points=[],idx=[]
  for(const [z,w,bottom,top] of profile){
    const start=points.length/3
    for(const [u,v] of [[-1,0],[1,0],[1,.72],[.92,.94],[.76,1],[-.76,1],[-.92,.94],[-1,.72]]){
      points.push(u*w,bottom+v*(top-bottom),z)
    }
    if(start)for(let i=0;i<8;i++){
      const a=start+i,b=start+(i+1)%8
      idx.push(a-8,b-8,a,a,b-8,b)
    }
  }
  const last=points.length/3-8
  for(let i=1;i<7;i++)idx.push(0,i+1,i,last,last+i,last+i+1)
  const g=new T.BufferGeometry()
  g.name=finish
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
