import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './three.mjs'
import {town} from './town.js'

test('瞄準不同街區、倒塌後穿透和重建',()=>{
  const city=town(new T.Scene())
  const aim=(x,y,z)=>city.trace(new T.Raycaster(new T.Vector3(0,12,0),new T.Vector3(x,y,z).normalize()))
  const station=aim(0,-.158,-1)
  assert.ok(station.target)
  assert.ok(aim(-.6,-.3,-1).target)
  assert.ok(aim(.6,-.3,-1).target)
  assert.notEqual(aim(-.6,-.3,-1).target,aim(.6,-.3,-1).target)
  assert.equal(aim(0,1,0).point,undefined)
  const nearby=city.objects.filter(o=>o.box.distanceToPoint(station.point)<=8)
  assert.ok(nearby.length>1)
  nearby.forEach(city.destroy)
  city.update(.5)
  assert.notEqual(aim(0,-.158,-1).target,station.target)
  city.reset()
  assert.equal(aim(0,-.158,-1).target,station.target)
  assert.ok(city.objects.every(obj=>!obj.broken))
})

test('鐘樓拆塊、剛體下落碰撞、重建後還原原始模型',()=>{
  const scene=new T.Scene()
  const city=town(scene)
  const {target,point}=city.trace(new T.Raycaster(new T.Vector3(0,12,0),new T.Vector3(0,-.158,-1).normalize()))
  const rubble=scene.getObjectByName('fallen-panels')
  const matrix=new T.Matrix4()
  function heights(){
    return Array.from({length:rubble.count},(_,i)=>{
      rubble.getMatrixAt(i,matrix)
      assert.ok(matrix.elements.every(Number.isFinite))
      return matrix.elements[13]
    })
  }
  city.destroy(target,point,true)
  const initial=heights()
  assert.ok(initial.length>40)
  assert.ok(scene.children.some(o=>o.isSprite))
  for(let i=0;i<300;i++)city.update(1/60)
  const fallen=heights()
  const average=values=>values.reduce((a,b)=>a+b,0)/values.length
  assert.ok(average(fallen)<average(initial)-2)
  assert.ok(Math.min(...fallen)>-.1)
  assert.ok(fallen.some(h=>h<1))
  city.reset()
  assert.equal(rubble.count,0)
  assert.equal(city.update(1/60),false)
  assert.ok(!scene.children.some(o=>o.isSprite))
  for(const part of target.parts){
    part.mesh.getMatrixAt(part.i,matrix)
    assert.deepEqual(matrix.elements,part.matrix.elements.map(Math.fround))
  }
})

test('持續吹風推倒街道物件，保留建築並可重建',()=>{
  const city=town(new T.Scene())
  const ray=new T.Ray(new T.Vector3(0,12,0),new T.Vector3(0,-.158,-1).normalize())
  let hits=0
  for(let i=0;i<100;i++){
    hits+=city.blow(ray,34,1/60)
    city.update(1/60)
  }
  assert.ok(hits>0)
  assert.ok(city.objects.filter(o=>o.broken).every(o=>o.duration<=.35))
  city.reset()
  assert.ok(city.objects.every(o=>!o.broken))
})

test('街角招牌命中所屬街屋，拆除後不擋射線，重建還原立面',()=>{
  const city=town(new T.Scene())
  const origin=new T.Vector3(0,12,0)
  const ray=new T.Raycaster(origin,new T.Vector3(7.39,7,-14.95).sub(origin).normalize())
  const {target,point}=city.trace(ray)
  assert.ok(target)
  assert.ok(Math.abs(point.x-7.3575)<.01)
  assert.ok(target.parts.some(p=>p.mesh.geometry.name==='window'))
  const sign=target.parts.find(p=>p.mesh.geometry.name==='sign' && p.matrix.elements[13]>5)
  assert.ok(sign)
  city.destroy(target,point)
  city.update(.2)
  assert.notEqual(city.trace(ray).target,target)
  city.reset()
  assert.equal(city.trace(ray).target,target)
  const actual=new T.Matrix4()
  sign.mesh.getMatrixAt(sign.i,actual)
  assert.deepEqual(actual.elements,sign.matrix.elements.map(Math.fround))
})
