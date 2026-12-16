import {surface} from './surfaces.js'
import {collapse} from './collapse.js'
import * as T from './three.mjs'

// Keep the town batched for rendering, but trace each destructible object's
// geometry separately so a ray can pass through gaps and demolished lots.
export function destructibles(scene,batches,objects){
  const material=surface('plain')
  const probe=new T.Mesh(undefined,material)
  const bounds=new T.Box3()
  for(const [shape,list] of batches){
    shape.computeBoundingBox()
    const mesh=new T.InstancedMesh(shape,shape.name?surface(shape.name):material,list.length)
    mesh.castShadow=mesh.receiveShadow=true
    if(shape.name==='lamp')mesh.frustumCulled=false
    list.forEach(([matrix,color,owner,structure,assembly],i)=>{
      mesh.setMatrixAt(i,matrix)
      mesh.setColorAt(i,color)
      if(!owner)return

      bounds.copy(shape.boundingBox).applyMatrix4(matrix)
      if(shape.name==='lamp')bounds.expandByVector(new T.Vector3(.26,0,.26))
      owner.box.union(bounds)
      const broad=shape.name==='lamp' || shape.name==='branches'
      if(broad)owner.coarseHit=true
      owner.parts.push({mesh,i,matrix,color,structure,assembly,bounds:bounds.clone()})
    })
    scene.add(mesh)
  }
  const hits=[]
  function trace(raycaster){
    let target,point,nearest=Infinity
    const ray=raycaster.ray
    for(const obj of objects){
      if(obj.broken || !ray.intersectsBox(obj.box))continue
      if(obj.coarseHit){
        const hit=ray.intersectBox(obj.box,new T.Vector3())
        if(hit && ray.origin.distanceTo(hit)<nearest){
          nearest=ray.origin.distanceTo(hit)
          point=hit
          target=obj
        }
        continue
      }
      for(const part of obj.parts){
        if(!ray.intersectsBox(part.bounds))continue
        probe.geometry=part.mesh.geometry
        probe.matrixWorld.copy(part.matrix)
        hits.length=0
        probe.raycast(raycaster,hits)
        for(const hit of hits)if(hit.distance<nearest){
          nearest=hit.distance
          target=obj
          point=hit.point
        }
      }
    }
    if(!point && ray.direction.y<0)point=ray.at(-ray.origin.y/ray.direction.y,new T.Vector3())
    return {target,point}
  }
  return {objects,trace,...collapse(scene,objects,material)}
}
