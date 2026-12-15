import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './three.mjs'
import {mobileBatches} from './mobile.js'

test('切換視角時只送出畫面內物件，倒塌碎片依新位置顯示',()=>{
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(60,1,.1,100)
  const source=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),2)
  scene.add(source)
  const objects=[-8,8].map((z,i)=>{
    source.setMatrixAt(i,new T.Matrix4().makeTranslation(0,0,z))
    source.setColorAt(i,new T.Color(i?0xff0000:0xffffff))
    return {box:new T.Box3(new T.Vector3(-1,-1,z-1),new T.Vector3(1,1,z+1)),parts:[{mesh:source,i}]}
  })
  const prepare=mobileBatches(scene,objects)
  const draw=scene.children[0]
  prepare(camera)
  assert.equal(draw.count,1)
  assert.equal(draw.instanceMatrix.array[14],-8)
  camera.rotation.y=Math.PI
  camera.updateMatrixWorld()
  prepare(camera)
  assert.equal(draw.count,1)
  assert.equal(draw.instanceMatrix.array[14],8)
  assert.equal(draw.instanceColor.array[1],0)
  objects[0].broken=true
  source.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,4))
  prepare(camera)
  assert.equal(draw.count,2)
  source.setMatrixAt(0,new T.Matrix4().makeTranslation(0,-200,0))
  prepare(camera)
  assert.equal(draw.count,1)
})
