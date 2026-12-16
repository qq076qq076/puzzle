// Run from the game folder. Tool dependencies live outside the published site.
import {copyFile,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.env.BEAM_MODULES || 'tools/node_modules')
const {build}=await import(pathToFileURL(resolve(root,'esbuild/lib/main.js')))
const copy=(file,dest)=>copyFile(resolve(root,file),dest)
for(const name of ['core','module','webgpu','tsl']){
  const file='three.'+name+'.min.js'
  const src=await readFile(resolve(root,'three/build',file),'utf8')
  await writeFile('vendor/'+file,src.replaceAll("'three/webgpu'","'./three.webgpu.min.js'").replaceAll('"three/webgpu"','"./three.webgpu.min.js"'))
}
for(const ext of ['js','wasm'])await copy('three/examples/jsm/libs/basis/basis_transcoder.'+ext,'vendor/basis/basis_transcoder.'+ext)
await copy('three/LICENSE','LICENSE-three.txt')
await copy('meshoptimizer/LICENSE.md','vendor/LICENSE-meshoptimizer.md')
await copy('meshoptimizer/meshopt_decoder.mjs','vendor/meshopt_decoder.mjs')
await copy('@dimforge/rapier3d-compat/rapier.mjs','vendor/rapier.mjs')
for(const [name,path] of Object.entries({KTX2Loader:'loaders',GLTFLoader:'loaders',HDRLoader:'loaders',GTAONode:'tsl/display',FXAANode:'tsl/display'})){
  await build({entryPoints:[resolve(root,'three/examples/jsm/'+path+'/'+name+'.js')],bundle:true,format:'esm',
    minify:true,legalComments:'inline',outfile:'vendor/'+name+'.mjs',plugins:[{name:'local-three',setup(b){
      b.onResolve({filter:/^three(\/webgpu|\/tsl)?$/},({path})=>({path:'./three.'+(path.split('/')[1]||'module')+'.min.js',external:true}))
    }}]})
}
