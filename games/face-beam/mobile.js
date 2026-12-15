import * as T from './three.mjs'

export {mobile} from './device.js'

// Physics writes to stable instance slots. Compact the visible slots into a
// separate draw buffer so culling cannot change hit tests or debris identities.
export function mobileBatches(scene,objects){
  const frustum=new T.Frustum(), projection=new T.Matrix4()
  const draws=[]
  for(const source of [...scene.children]){
    if(!source.isInstancedMesh)continue
    const {geometry,material}=source
    const draw=new T.InstancedMesh(geometry,material,source.instanceMatrix.count)
    draw.frustumCulled=false
    draw.instanceMatrix.setUsage(T.DynamicDrawUsage)
    draw.instanceColor=new T.InstancedBufferAttribute(new Float32Array(draw.count*3),3)
    draw.instanceColor.setUsage(T.DynamicDrawUsage)
    const owners=[]
    for(const obj of objects){
      for(const part of obj.parts)if(part.mesh===source)owners[part.i]=obj
    }
    scene.remove(source)
    scene.add(draw)
    draws.push({draw,source,owners})
  }
  const sphere=new T.Sphere(),matrix=new T.Matrix4()
  return camera=>{
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projection)
    for(const obj of objects)obj.inView=frustum.intersectsBox(obj.box)
    for(const {draw,source,owners} of draws){
      const geometry=source.geometry
      if(!geometry.boundingSphere)geometry.computeBoundingSphere()
      let count=0
      for(let i=0;i<source.count;i++){
        const obj=owners[i]
        if(obj && !obj.broken){
          if(!obj.inView)continue
        }else{
          source.getMatrixAt(i,matrix)
          if(matrix.elements[13]<-100)continue
          sphere.copy(geometry.boundingSphere).applyMatrix4(matrix)
          if(!frustum.intersectsSphere(sphere))continue
        }
        const matrices=source.instanceMatrix.array,colors=source.instanceColor.array
        for(let k=0;k<16;k++)draw.instanceMatrix.array[count*16+k]=matrices[i*16+k]
        for(let k=0;k<3;k++)draw.instanceColor.array[count*3+k]=colors[i*3+k]
        count++
      }
      draw.count=count
      draw.visible=count>0
      if(!count)continue
      for(const attr of [draw.instanceMatrix,draw.instanceColor]){
        attr.clearUpdateRanges()
        attr.addUpdateRange(0,count*attr.itemSize)
        attr.needsUpdate=true
      }
    }
  }
}
