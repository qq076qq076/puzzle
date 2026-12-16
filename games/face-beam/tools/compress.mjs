import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.env.BEAM_MODULES || 'tools/node_modules')
const use=file=>import(pathToFileURL(resolve(root,file)))
const {NodeIO}=await use('@gltf-transform/core/dist/index.js')
const {ALL_EXTENSIONS}=await use('@gltf-transform/extensions/dist/index.js')
const {meshopt}=await use('@gltf-transform/functions/dist/index.js')
const {MeshoptEncoder}=await use('meshoptimizer/meshopt_encoder.js')
await MeshoptEncoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
const doc=await io.read(process.argv[2])
for(const m of doc.getRoot().listMeshes()){
  const primitive=m.listPrimitives()[0]
  if(!primitive.getAttribute('COLOR_0'))throw Error('Missing baked light on '+m.getName())
}
await doc.transform(meshopt({encoder:MeshoptEncoder,level:'medium'}))
await io.write('assets/modules.glb',doc)
