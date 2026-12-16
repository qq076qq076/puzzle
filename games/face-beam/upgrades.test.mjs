import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from './three.mjs'
import {town} from './town.js'
import {prepareModels} from './models.js'
import {mobileBatches} from './mobile.js'

const file=name=>readFile(new URL('./assets/'+name,import.meta.url))

test('Meshopt 模組保留光照、三級細節和碎牆切面',async()=>{
  const bytes=await file('modules.glb')
  const json=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  assert.ok(json.extensionsRequired.includes('EXT_meshopt_compression'))
  const models=await prepareModels(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
  for(const name of ['Condenser','Entrance']){
    let previous=Infinity
    for(let i=0;i<3;i++){
      const mesh=models.get(name+i)
      assert.ok(mesh.index.count<previous)
      previous=mesh.index.count
      assert.equal(mesh.attributes.color.count,mesh.attributes.position.count)
      mesh.computeBoundingBox()
      assert.ok(mesh.boundingBox.max.y>.35)
    }
  }
  const s=new T.Scene(),city=town(s)
  const rubble=s.getObjectByName('fallen-panels')
  assert.equal(rubble.geometry,models.get('Fracture'))
  assert.ok(rubble.geometry.index.count>36)
  const hotel=city.objects.find(obj=>obj.parts.some(p=>p.mesh.geometry===models.get('Entrance0')))
  assert.ok(hotel)
  city.destroy(hotel)
  for(let i=0;i<24;i++)city.update(1/60)
  assert.ok(rubble.count>0)
  city.reset()
  assert.equal(rubble.count,0)
  city.dispose()
})

test('遮蔽剔除在拆除及重建後即時更新，陰影仍可取得完整場景',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(64,1,.1,100)
  const source=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),3)
  scene.add(source)
  const objects=[[0,-4,3],[0,-10,1],[3.8,-9,3]].map(([x,z,size],i)=>{
    const bounds=new T.Box3().setFromCenterAndSize(new T.Vector3(x,0,z),new T.Vector3(size,size,1))
    source.setColorAt(i,new T.Color())
    source.setMatrixAt(i,new T.Matrix4().makeScale(size,size,1).setPosition(x,0,z))
    return {box:bounds,parts:[{mesh:source,i,structure:i===0,bounds}]}
  })
  const prepare=mobileBatches(scene,objects)
  const draw=scene.children[0]
  prepare(camera)
  assert.equal(draw.count,2)
  assert.equal(objects[1].occluder,objects[0])
  assert.equal(objects[2].occluder,null)
  prepare(camera,true)
  assert.equal(draw.count,3)
  prepare(camera)
  objects[0].broken=true
  prepare(camera)
  assert.equal(draw.count,3)
  objects[0].broken=false
  prepare(camera)
  assert.equal(draw.count,2)
})

test('KTX2 貼圖包含完整 mipmap 層級',async()=>{
  for(const base of ['brick_wall_001','grey_plaster','asphalt_02','clay_roof_tiles','concrete_pavement']){
    for(const channel of ['Diffuse','Rough','nor_gl']){
      const data=await file(base+'_'+channel+'.ktx2')
      assert.equal(data.toString('ascii',1,7),'KTX 20')
      assert.equal(data.readUInt32LE(40),1+Math.floor(Math.log2(data.readUInt32LE(20))))
    }
  }
})
