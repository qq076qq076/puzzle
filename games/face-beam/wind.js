import * as T from './three.mjs'

// A tapered fan of ribbons, with transparent ends and depth-tested against town geometry.
export function windTrails(scene){
  const count=32, segments=14, vertices=[], alphas=[], indices=[]
  for(let i=0;i<count;i++){
    for(let j=0;j<=segments;j++){
      const n=vertices.length/3
      vertices.push(0,0,0,0,0,0)
      const a=Math.sin(Math.PI*j/segments)
      alphas.push(a,a)
      if(j)indices.push(n-2,n-1,n,n,n-1,n+1)
    }
  }
  const meshData=new T.BufferGeometry()
  const positions=new T.Float32BufferAttribute(vertices,3)
  meshData.setAttribute('position',positions)
  meshData.setAttribute('opacity',new T.Float32BufferAttribute(alphas,1))
  meshData.setIndex(indices)
  const trails=new T.Mesh(meshData,new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:'attribute float opacity; varying float a; void main(){a=opacity; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float a; void main(){gl_FragColor=vec4(.74,1.,.97,.84*a);}'
  }))
  trails.frustumCulled=false
  trails.visible=false
  scene.add(trails)
  const axis=new T.Vector3(), local=new T.Vector3()
  return (camera,ray,time,length,enabled)=>{
    const changed=trails.visible || enabled
    trails.visible=enabled
    if(!enabled)return changed
    trails.position.set(0,-.48,-.5).applyMatrix4(camera.matrixWorld)
    ray.at(length,axis)
    trails.lookAt(axis)
    const depth=axis.distanceTo(trails.position)
    let n=0
    for(let i=0;i<count;i++){
      const phase=(time*(.63+i%4*.1)+i*.618)%1
      for(let j=0;j<=segments;j++){
        const t=T.MathUtils.clamp(phase*1.35-.35+.35*j/segments,0,1)
        const z=t*t*depth, r=(.04+z*.20)*(.25+.14*(i%6))
        const angle=i*2.4+t*4-time*2
        const width=(.009+.004*z)*Math.sin(Math.PI*j/segments)
        local.set(Math.cos(angle)*r,Math.sin(angle)*r,z)
        for(const s of [-1,1])positions.setXYZ(n++,local.x+s*width*Math.sin(angle),local.y-s*width*Math.cos(angle),z)
      }
    }
    positions.needsUpdate=true
    return changed
  }
}
