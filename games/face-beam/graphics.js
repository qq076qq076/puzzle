import * as T from './three.mjs'
import {mobile} from './device.js'

// Load the WebGPU bundle only after the browser advertises an adapter.
export async function graphics(forceGL=false){
  if(!forceGL && navigator.gpu){
    let renderer
    try{
      const adapter=await navigator.gpu.requestAdapter()
      if(adapter){
        const G=await import('./vendor/three.webgpu.min.js')
        const nodes=await import('./vendor/three.tsl.min.js')
        renderer=new G.WebGPURenderer({antialias:!mobile})
        await renderer.init()
        if(!renderer.backend.isWebGPUBackend)throw Error('No native WebGPU backend')
        const {positionWorld:p,normalWorldGeometry:n,select,context,pass}=nodes
        function material(base){
          const info=base.userData.projection
          if(!info)return base
          const result=base.isMeshStandardMaterial?new G.MeshStandardNodeMaterial():new G.MeshLambertNodeMaterial()
          result.setValues({color:base.color,map:base.map})
          if(base.isMeshStandardMaterial)result.setValues({normalMap:base.normalMap,roughnessMap:base.roughnessMap,
            roughness:base.roughness,envMapIntensity:base.envMapIntensity})
          const uv=select(n.y.abs().greaterThan(.7),p.xz,select(n.x.abs().greaterThan(.7),p.zy,p.xy))
          result.contextNode=context({getUV:()=> (info.roof?uv.yx:uv).div(info.scale)})
          return result
        }
        const {ao}=mobile?{}:await import('./vendor/GTAONode.mjs')
        const {fxaa}=mobile?{}:await import('./vendor/FXAANode.mjs')
        return {renderer,material,pipeline(scene,camera){
          if(!ao)return ()=>renderer.render(scene,camera)
          const pipeline=new G.RenderPipeline(renderer)
          // GTAO reconstructs normals from a single-sampled depth texture.
          const view=pass(scene,camera,{samples:0})
          const ambient=ao(view.getTextureNode('depth'),null,camera)
          ambient.resolutionScale=.5
          ambient.samples.value=8
          ambient.radius.value=.85
          const light=ambient.getTextureNode().r.mul(.38).add(.62)
          const composite=view.getTextureNode('output').mul(nodes.vec4(light,light,light,1))
          pipeline.outputColorTransform=false
          pipeline.outputNode=fxaa(nodes.renderOutput(composite))
          return ()=>pipeline.render()
        }}
      }
    }catch(error){
      console.warn('WebGPU unavailable',error)
      renderer?.dispose()
    }
  }
  const renderer=new T.WebGLRenderer({antialias:!mobile})
  return {renderer,material:m=>m,pipeline:(scene,camera)=>()=>renderer.render(scene,camera)}
}
