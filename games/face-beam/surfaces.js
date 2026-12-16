import {signAtlas,windowMap} from './architecture.js'
import {KTX2Loader} from './vendor/KTX2Loader.mjs'
import {mobile} from './mobile.js'
import * as T from './three.mjs'


const maps={
  stone:['brick_wall_001',3.3],
  plaster:['grey_plaster',3.8],
  roof:['clay_roof_tiles',4],
  street:['asphalt_02',5.5],
  paving:['concrete_pavement',4]
}
const library=new T.LoadingManager()
const pictures=new T.TextureLoader(library)
const url=file=>new URL('./assets/'+file,import.meta.url).href
const textures=new Map()
const pending=[]
// Resolve compressed assets before constructing materials. A failed texture
// falls through to the existing JPEG path, independently of the other maps.
export async function prepareTextures(renderer){
  const loader=new KTX2Loader().setTranscoderPath(new URL('./vendor/basis/',import.meta.url).href).setWorkerLimit(mobile?1:2)
  try{
    loader.detectSupport(renderer)
    if(!Object.values(loader.workerConfig).some(Boolean))return
    const jobs=[]
    for(const [base] of Object.values(maps)){
      for(const channel of mobile?['Diffuse']:['Diffuse','nor_gl','Rough']){
        const name=base+'_'+channel
        jobs.push(loader.loadAsync(url(name+'.ktx2')).then(tex=>{
          tex.colorSpace=channel==='Diffuse'?T.SRGBColorSpace:T.NoColorSpace
          tex.wrapS=tex.wrapT=T.RepeatWrapping
          tex.anisotropy=mobile?1:4
          textures.set(name,tex)
        }).catch(err=>console.warn('JPEG fallback',name,err)))
      }
    }
    await Promise.all(jobs)
  }finally{loader.dispose()}
}
function image(name,color=false){
  if(textures.has(name))return textures.get(name)
  let tex
  pending.push(new Promise((resolve,reject)=>{
    tex=pictures.load(url(name+'.jpg'),resolve,undefined,reject)
  }))
  if(color)tex.colorSpace=T.SRGBColorSpace
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.anisotropy=mobile?1:4
  textures.set(name,tex)
  return tex
}

// Called after town() has queued all material and mesh requests.
export function loadTownAssets(scene){
  if(!mobile){
    pending.push(import('./vendor/HDRLoader.mjs').then(async({HDRLoader})=>{
      const sky=await new HDRLoader(library).loadAsync(url('sky.hdr'))
      sky.mapping=T.EquirectangularReflectionMapping
      scene.environment=scene.background=sky
      scene.backgroundIntensity=1.48
      const backdrop=scene.getObjectByName('fallback-sky')
      if(backdrop)scene.remove(backdrop)
    }))
  }
  return Promise.all(pending)
}

export function surface(kind){
  const material=mobile ? new T.MeshLambertMaterial() : new T.MeshStandardMaterial({roughness:.84,envMapIntensity:.16})
  if(kind==='baked')material.vertexColors=true
  if(typeof document==='undefined')return material
  if(kind==='sign'){
    if(!textures.has(kind))textures.set(kind,signAtlas())
    material.map=textures.get(kind)
    material.emissiveMap=material.map
    material.emissive.setHex(0x888888)
    return material
  }
  if(kind==='window' || kind==='office'){
    material.map=windowMap()
    if(kind==='office'){
      material.map.wrapS=T.RepeatWrapping
      material.map.repeat.x=3
    }
    material.roughness=.24
    material.metalness=.32
    material.envMapIntensity=.52
    return material
  }
  if(kind==='glass'){
    material.roughness=.12
    material.metalness=.53
    material.envMapIntensity=1.15
    return material
  }
  if(kind==='paint'){
    material.roughness=.22
    material.metalness=.35
    material.envMapIntensity=.65
  }
  if(kind==='leaves'){
    material.map=image('leaves_diff',true)
    material.alphaMap=image('leaves_alpha')
    material.alphaTest=.46
    material.side=T.DoubleSide
    material.vertexColors=true
    material.envMapIntensity=.3
  }
  if(kind==='branches')material.map=image('branch_diff',true)
  if(kind==='lamp'){
    material.map=image('street_lamp_01_diff_1k',true)
    material.map.flipY=false
    if(mobile)return material
    material.normalMap=image('street_lamp_01_nor_gl_1k')
    material.metalnessMap=material.roughnessMap=image('street_lamp_01_arm_1k')
    material.metalness=1
    for(const tex of [material.map,material.normalMap,material.metalnessMap])tex.flipY=false
  }
  if(!maps[kind])return material
  const [name,scale]=maps[kind]
  material.map=image(name+'_Diffuse',true)
  if(!mobile){
    material.normalMap=image(name+'_nor_gl')
    material.roughnessMap=image(name+'_Rough')
  }
  material.roughness=1
  // Planar projection in local metres preserves texel density on scaled instances.
  material.userData.projection={scale,roof:kind==='roof'}
  material.customProgramCacheKey=()=>kind
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      vec3 p=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vec2 uvM=abs(normal.y)>.7?p.xz:(abs(normal.x)>.7?p.zy:p.xy);
      ${kind==='roof'?'uvM=uvM.yx;':''}
      vMapUv=uvM/${scale.toFixed(2)};
      #ifdef USE_NORMALMAP
        vNormalMapUv=vMapUv;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv=vMapUv;
      #endif
    `)
  }
  return material
}

// A single shared mesh for the nearby lamps. While it loads, keep a smaller
// procedural post so the street stays interactive even on a slow connection.
export function lampModel(){
  const geometry=new T.CylinderGeometry(.08,.14,3.87,12).translate(0,1.935,0)
  geometry.name='lamp'
  if(typeof document==='undefined')return geometry
  pending.push(fetch(url('lamp.bin')).then(response=>{
    if(!response.ok)throw Error(response.status)
    return response.arrayBuffer()
  }).then(data=>{
    // Interleaved position, normal, UV followed by 16-bit triangle indices.
    const length=new Uint32Array(data,0,1)[0]
    const buffer=new T.InterleavedBuffer(new Float32Array(data,4,length),8)
    const mesh=new T.BufferGeometry()
    mesh.setAttribute('position',new T.InterleavedBufferAttribute(buffer,3,0))
    mesh.setAttribute('normal',new T.InterleavedBufferAttribute(buffer,3,3))
    mesh.setAttribute('uv',new T.InterleavedBufferAttribute(buffer,2,6))
    mesh.setIndex(new T.BufferAttribute(new Uint16Array(data,4+4*length),1))
    mesh.name='lamp'
    geometry.dispose()
    geometry.copy(mesh)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }).catch(error=>console.warn('Lamp fallback',error)))
  return geometry
}
