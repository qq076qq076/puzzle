import {mobile} from './device.js'
import * as T from './three.mjs'

// An opaque box casts a convex cone beyond its front faces. Only discard
// a target if all eight corners are behind the SAME solid box. The player
// rotates in place, so this relationship survives every change of heading.
export function occlusion(objects){
  const origin=new T.Vector3(Infinity,Infinity,Infinity)
  const ray=new T.Ray(),corner=new T.Vector3(),hit=new T.Vector3()
  const solids=[]
  for(const owner of objects)for(const part of owner.parts){
    if(!part.structure || !part.bounds || part.mesh.geometry.type!=='BoxGeometry')continue
    const box=part.bounds.clone().expandByScalar(-.04)
    if(!box.isEmpty())solids.push({owner,box})
  }
  function hidden(box,block){
    for(let i=0;i<8;i++){
      corner.set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z)
      ray.direction.subVectors(corner,origin).normalize()
      if(!ray.intersectBox(block,hit) || origin.distanceToSquared(hit)>=origin.distanceToSquared(corner))return false
    }
    return true
  }
  return camera=>{
    const pos=ray.origin.setFromMatrixPosition(camera.matrixWorld)
    if(pos.equals(origin))return
    origin.copy(pos)
    for(const block of solids)block.distance=block.box.distanceToPoint(origin)
    solids.sort((a,b)=>a.distance-b.distance)
    for(const obj of objects){
      obj.occluder=null
      // On desktop keep street props in the multisampled pass. Coarse lamp
      // bounds and foliage cutouts can otherwise change silhouette samples.
      if(!mobile && (obj.coarseHit || obj.car || obj.duration<.2))continue
      const range=obj.box.distanceToPoint(origin)
      for(const block of solids){
        if(block.distance>=range)break
        if(!block.distance || block.owner===obj || block.box.intersectsBox(obj.box))continue
        if(hidden(obj.box,block.box)){
          obj.occluder=block.owner
          break
        }
      }
    }
  }
}
