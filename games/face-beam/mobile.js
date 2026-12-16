import {occlusion} from './visibility.js'
import * as T from './three.mjs'

export {mobile} from './device.js'

// Physics owns stable slots. Draw buffers keep only visible slots, in their
// original order, so turning never changes debris identities or depth ties.
export function mobileBatches(scene,objects){
  const frustum=new T.Frustum(), projection=new T.Matrix4(), previous=new T.Matrix4()
  const indexVisibility=occlusion(objects)
  const draws=[]
  const ownersByMesh=new Map()
  for(const obj of objects)for(const {mesh,i} of obj.parts){
    if(!ownersByMesh.has(mesh))ownersByMesh.set(mesh,[])
    ownersByMesh.get(mesh)[i]=obj
  }
  for(const source of [...scene.children]){
    if(!source.isInstancedMesh)continue
    const {geometry,material}=source
    const capacity=source.instanceMatrix.count
    const draw=new T.InstancedMesh(geometry,material,capacity)
    draw.frustumCulled=false
    draw.castShadow=source.castShadow
    draw.receiveShadow=source.receiveShadow
    draw.instanceMatrix.setUsage(T.DynamicDrawUsage)
    draw.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3)
    draw.instanceColor.setUsage(T.DynamicDrawUsage)
    const owners=ownersByMesh.get(source) || []
    // A facade's many parts usually occupy a single contiguous range.
    const runs=[]
    for(let start=0;start<capacity;){
      const owner=owners[start]
      let end=start+1
      while(end<capacity && owners[end]===owner)end++
      runs.push({start,end,owner})
      start=end
    }
    scene.remove(source)
    scene.add(draw)
    draws.push({draw,source,runs,slots:new Int32Array(capacity).fill(-1)})
  }
  const sphere=new T.Sphere(),matrix=new T.Matrix4()
  let lastFull
  return (camera,full=false)=>{
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    let changed=full!==lastFull || !previous.equals(projection)
    for(const obj of objects){
      if(obj.wasBroken!==obj.broken)changed=true
      obj.wasBroken=obj.broken
    }
    previous.copy(projection)
    lastFull=full
    if(changed && !full){
      frustum.setFromProjectionMatrix(projection)
      indexVisibility(camera)
      for(const obj of objects)obj.inView=(!obj.occluder || obj.occluder.broken) && frustum.intersectsBox(obj.box)
    }
    for(const batch of draws){
      const {draw,source,runs,slots}=batch
      const {geometry,instanceMatrix,instanceColor}=source
      const matricesChanged=batch.mv!==instanceMatrix.version
      const colorsChanged=batch.cv!==instanceColor?.version
      if(!changed && !matricesChanged && !colorsChanged && batch.size===source.count && !batch.debris)continue
      batch.mv=instanceMatrix.version
      batch.cv=instanceColor?.version
      batch.size=source.count
      batch.debris=false
      if(!geometry.boundingSphere)geometry.computeBoundingSphere()
      let count=0,firstMatrix=Infinity,firstColor=Infinity
      function append(start,end,moving){
        const n=end-start
        // Reuse the unchanged prefix even when the camera is rotating.
        const shifted=slots[count]!==start || slots[count+n-1]!==end-1
        if(shifted)for(let j=0;j<n;j++)slots[count+j]=start+j
        if(shifted || matricesChanged || moving){
          draw.instanceMatrix.array.set(instanceMatrix.array.subarray(start*16,end*16),count*16)
          firstMatrix=Math.min(firstMatrix,count)
        }
        if(shifted || colorsChanged){
          draw.instanceColor.array.set(instanceColor.array.subarray(start*3,end*3),count*3)
          firstColor=Math.min(firstColor,count)
        }
        count+=n
      }
      if(full && source.count)append(0,source.count,false)
      else for(const {start,end,owner} of runs){
        if(start>=source.count)break
        if(owner && !owner.broken){
          if(owner.inView)append(start,end,false)
          continue
        }
        if(owner)batch.debris=true
        for(let i=start;i<end && i<source.count;i++){
          source.getMatrixAt(i,matrix)
          if(matrix.elements[13]<-100)continue
          sphere.copy(geometry.boundingSphere).applyMatrix4(matrix)
          if(frustum.intersectsSphere(sphere))append(i,i+1,!!owner)
        }
      }
      if(count<draw.count)slots.fill(-1,count,draw.count)
      draw.count=count
      draw.visible=count>0
      upload(draw.instanceMatrix,firstMatrix,count)
      upload(draw.instanceColor,firstColor,count)
    }
  }
}

function upload(attr,start,count){
  if(start>=count)return
  attr.clearUpdateRanges()
  attr.addUpdateRange(start*attr.itemSize,(count-start)*attr.itemSize)
  attr.needsUpdate=true
}
