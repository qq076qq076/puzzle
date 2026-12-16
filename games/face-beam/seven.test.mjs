import test from 'node:test'
import assert from 'node:assert/strict'
import {SevenMotion,sevenPose} from './seven.mjs'
import * as T from './three.mjs'
import {createCannon} from './cannon.mjs'

function hand(direction,side=1,thumb=true){
  const p=Array.from({length:21},()=>({x:0,y:0,z:0}))
  for(let i=1;i<=4;i++)p[i]={x:i*(thumb?.22:.06),y:-.13*i,z:0}
  for(const i of [5,9,13,17]){
    const x=.25-(i-5)*.05
    p[i]={x,y:-1,z:0}
    p[i+1]={x,y:-1.32,z:0}
    p[i+2]={x,y:-1.24,z:-.18}
    p[i+3]={x,y:-1.03,z:-.18}
  }
  for(let i=1;i<=3;i++){
    p[5+i]={x:.25,y:-1-(direction==='up'?.32:.04)*i,z:direction==='forward'?-.31*i:0}
  }
  const image=p.map(v=>({x:.5+v.x*side*.2,y:.65+v.y*.15,z:v.z*.2}))
  return sevenPose(image,p,side===1?'Right':'Left',480,640)
}

test('七的朝上及前指看三維方向，收起拇指不啟動',()=>{
  assert.ok(hand('up').up && !hand('up').forward)
  assert.ok(hand('forward').forward && !hand('forward').up)
  assert.equal(hand('up',1,false).up,false)
})
test('左右手都能完成上到前，一次一炮，持續前指不連發',()=>{
  for(const side of [-1,1]){
    const m=new SevenMotion()
    const tick=(dir,t)=>m.update([hand(dir,side)],t)
    assert.ok(!tick('forward',0).shot)
    for(let i=0;i<2;i++){
      const t=100+i*900
      assert.equal(tick('up',t).phase,'raising')
      assert.equal(tick('up',t+130).phase,'ready')
      assert.ok(!tick('forward',t+220).shot)
      assert.ok(tick('forward',t+290).shot)
      for(let j=350;j<900;j+=65)assert.ok(!tick('forward',t+j).shot)
    }
  }
})
test('換手、手消失、重設或短暫前指都不發射',()=>{
  for(const action of ['switch','lost','reset','jitter']){
    const m=new SevenMotion()
    m.update([hand('up')],0)
    m.update([hand('up')],150)
    if(action==='reset')m.reset()
    if(action==='lost')m.update([],380)
    const front=hand('forward',action==='switch'?-1:1)
    const t=action==='lost'?400:230
    assert.ok(!m.update([front],t).shot)
    assert.ok(!m.update(action==='jitter'?[]:[front],t+80).shot)
  }
})
test('火球飛行後在原落點爆發一次，重建會清除飛行中效果',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),hits=[]
  const cannon=createCannon(scene,p=>hits.push(p.clone()))
  const point=new T.Vector3(0,0,-25)
  cannon.launch(camera,point,null,0)
  point.x=10
  cannon.update(camera,.1)
  assert.equal(hits.length,0)
  cannon.update(camera,.35)
  cannon.update(camera,.5)
  assert.deepEqual(hits.map(p=>p.toArray()),[[0,0,-25]])
  cannon.launch(camera,point,null,1)
  cannon.reset()
  assert.equal(cannon.update(camera,2),false)
  assert.equal(hits.length,1)
})
