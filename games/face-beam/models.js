import * as T from './three.mjs'
import {GLTFLoader} from './vendor/GLTFLoader.mjs'
import {MeshoptDecoder} from './vendor/meshopt_decoder.mjs'

const library=new Map()
export function moduleGeometry(name){return library.get(name)}

export async function prepareModels(bytes){
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const prefab=bytes ? await loader.parseAsync(bytes,'') : await loader.loadAsync(new URL('./assets/modules.glb',import.meta.url).href)
  prefab.scene.updateMatrixWorld(true)
  prefab.scene.traverse(node=>{
    if(!node.isMesh)return
    const source=node.geometry
    const shape=new T.BufferGeometry()
    // Meshopt quantization stores the inverse scale on the original node.
    // Expand once, before batching it into local metre-scale instances.
    for(const name of ['position','normal','color']){
      const a=source.getAttribute(name)
      const data=new Float32Array(a.count*3)
      for(let i=0;i<a.count;i++)data.set([a.getX(i),a.getY(i),a.getZ(i)],i*3)
      shape.setAttribute(name,new T.BufferAttribute(data,3))
    }
    shape.setIndex(source.index)
    shape.applyMatrix4(node.matrixWorld)
    shape.name='baked'
    shape.userData.module=node.name
    library.set(node.name,shape)
  })
  return library
}
