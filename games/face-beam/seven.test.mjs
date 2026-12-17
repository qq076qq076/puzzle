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
    if(action==='lost')m.update([],480)
    const front=hand('forward',action==='switch'?-1:1)
    const t=action==='lost'?500:230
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

test('快速比七及拇指被遮住時仍能發射，維持前指不重複',()=>{
  const m=new SevenMotion(),up=hand('up'),front=hand('forward',1,false)
  m.update([up],0)
  assert.equal(m.update([up],66).phase,'ready')
  assert.equal(m.update([front],125).shot,false)
  assert.equal(m.update([front],158).shot,true)
  for(let t=200;t<3000;t+=50)assert.equal(m.update([front],t).shot,false)
})

test('轉動中短暫漏抓、同一手低信心標籤翻轉和深度低估可恢復',()=>{
  const m=new SevenMotion()
  const up=hand('up')
  const angled={...hand('forward',-1,false),confidence:.6,forward:false,depth:.35,lift:.42,reach:.52}
  m.update([up],0)
  m.update([up],80)
  m.update([],250)
  assert.equal(m.update([angled],345).phase,'ready')
  m.update([],405)
  assert.ok(m.update([angled],475).shot)
})

test('靈敏度改變前指門檻，停在同一角度及向旁邊轉不發射',()=>{
  const up=hand('up')
  function fire(front,sensitivity){
    const m=new SevenMotion()
    m.update([up],0,sensitivity)
    m.update([up],120,sensitivity)
    m.update([front],210,sensitivity)
    return m.update([front],270,sensitivity).shot
  }
  const shallow={...hand('forward'),forward:false,depth:.26,lift:.44,reach:.56}
  assert.ok(fire(shallow,90))
  assert.equal(fire(shallow,10),false)
  assert.equal(fire({...shallow,depth:0},100),false)
  assert.equal(fire(up,100),false)
  assert.equal(fire({...shallow,x:.95},100),false)
})

test('超過轉向時限要重新比七，單幀起手不能發射',()=>{
  for(const late of [true,false]){
    const m=new SevenMotion()
    m.update([hand('up')],0)
    if(late){
      m.update([hand('up')],100)
      for(let t=200;t<=2400;t+=100)m.update([{...hand('up'),up:false}],t)
    }
    const t=late?2500:100
    m.update([hand('forward')],t)
    assert.equal(m.update([hand('forward')],t+70).shot,false)
  }
})
