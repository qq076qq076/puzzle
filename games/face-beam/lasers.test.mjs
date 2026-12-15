import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './three.mjs'
import {createLasers} from './lasers.mjs'

test('雙眼及嘴部立體光芯在轉向後仍抵達偏離中心的世界座標，停火後隱藏',()=>{
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(64,1.6,.1,300)
  camera.position.set(0,12,0)
  camera.rotation.set(.1,-1,0,'YXZ')
  camera.updateMatrixWorld()
  const end=new T.Vector3(.36,-.25,.99).unproject(camera)
  const update=createLasers(scene)
  for(const blast of [false,true]){
    assert.ok(update(camera,end,1,!blast,blast,true,.4))
    scene.updateMatrixWorld()
    const origins=[]
    scene.traverseVisible(mesh=>{
      if(mesh.geometry?.type!=='CylinderGeometry' || mesh.renderOrder!==5)return
      const tip=new T.Vector3(0,0,1).applyMatrix4(mesh.matrixWorld)
      assert.ok(tip.distanceTo(end)<1e-6)
      origins.push(mesh.getWorldPosition(new T.Vector3()).project(camera))
    })
    assert.equal(origins.length,blast?1:2)
    if(blast)assert.ok(origins[0].y < -1)
    else assert.ok(origins[0].x < -1 && origins[1].x > 1)
  }
  assert.ok(update(camera,end,2,false,false,false,0))
  assert.equal(update(camera,end,3,false,false,false,0),false)
  scene.traverseVisible(obj=>assert.ok(!obj.isMesh))
})
