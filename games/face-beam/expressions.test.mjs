import test from 'node:test'
import assert from 'node:assert/strict'
import {Expressions,features,templeGesture} from './expressions.mjs'

const relaxed=[.05,0]
const open=[.85,0]
const near={distance:.5}
function setup() {
  const model = new Expressions()
  let now = 0
  function hold(values,ms,gesture=null) {
    let result
    for (let i=0;i<=ms;i+=50) {
      result = model.update(values,now,50,[0,0],gesture)
      now+=50
    }
    return result
  }
  assert.ok(hold(relaxed,1900).remaining)
  assert.equal(hold(relaxed,250).blast,false)
  return {hold,model}
}

test('手勢穩定 150 毫秒才發射，短暫抖動不打斷，放下或失去追蹤會停火',()=>{
  const {hold,model}=setup()
  assert.equal(hold(relaxed,100,near).beam,false)
  assert.equal(hold(relaxed,0,near).beam,true)
  assert.equal(hold(relaxed,50).beam,true)
  assert.equal(hold(relaxed,50).beam,false)
  assert.equal(hold(relaxed,200,near).beam,true)
  model.lost()
  assert.equal(hold(relaxed,0,near).beam,false)
})
test('短暫開口不發射，持續張嘴跟隨轉頭，閉嘴停火，可立即再次蓄力',()=>{
  const {hold}=setup()
  assert.equal(hold(open,100).blast,false)
  assert.equal(hold(relaxed,200).blast,false)
  assert.ok(hold(open,200).blast)
  assert.ok(hold(open,5000).blast)
  assert.ok(hold(relaxed,50).blast)
  assert.equal(hold(relaxed,0).blast,false)
  assert.ok(hold(open,200).blast)
  const m=new Expressions()
  for(let t=0;t<=2000;t+=100)m.update(relaxed,t,50)
  for(let t=2100;t<=2300;t+=100)m.update(open,t,50)
  for(const yaw of [-.2,.2]){
    const s=m.update(open,yaw<0?2400:2500,50,[yaw,0])
    assert.ok(s.blast && s.aim[0]*yaw>0)
  }
})
test('持續光炮優先，閉嘴後恢復仍保持的眼角手勢',()=>{
  const {hold}=setup()
  const state=hold(open,200,near)
  assert.ok(state.blast && !state.beam)
  assert.equal(hold(open,300,near).beam,false)
  assert.ok(hold(relaxed,150,near).beam)
})
test('抑制讀值跳動，容許漏抓一幀，切換左右手勢需重新保持',()=>{
  const {hold}=setup()
  const left={side:-1,distance:.5},right={side:1,distance:.5}
  const first=hold(relaxed,0,left)
  assert.ok(first.eyes>0 && first.eyes<1)
  assert.ok(hold(relaxed,150,left).beam)
  assert.ok(hold(relaxed,0).beam)
  assert.ok(hold(relaxed,0,left).beam)
  assert.equal(hold(relaxed,0,right).beam,false)
  assert.ok(hold(relaxed,150,right).beam)
  const initial=hold(open,0).mouth
  assert.ok(initial>0 && initial<1)
  const next=hold(relaxed,0).mouth
  assert.ok(next>0 && next<initial)
})
test('單靠睜眼、皺眉、瞇眼或皺鼻不再發射',()=>{
  const {hold}=setup()
  const names=['eyeWide','browDown','eyeSquint','noseSneer']
  const values=features(names.flatMap(name=>['Left','Right'].map(side=>({categoryName:name+side,score:1}))))
  assert.equal(hold(values,500).beam,false)
})
test('左右眼外側、歪頭與直式鏡頭均可觸發，鼻樑、臉頰、無手不觸發',()=>{
  const face={33:{x:.4,y:.3},263:{x:.6,y:.3}}
  const finger=(x,y)=>({8:{x,y}})
  const check=(...hands)=>templeGesture(face,hands,480,640)
  assert.ok(check(finger(.36,.3)).distance<1)
  assert.ok(check(finger(.5,.3),finger(.64,.3)).distance<1)
  assert.equal(check(),null)
  assert.equal(check(finger(.5,.3)),null)
  assert.equal(check(finger(.4,.4)),null)
  assert.equal(check(finger(.8,.3)),null)
  const tilted={33:{x:.4,y:.3},263:{x:.6,y:.45}}
  assert.ok(templeGesture(tilted,[finger(.64,.48)],480,640).distance<1)
})

test('以校正時的臉部角度為準，轉頭、抬頭改變瞄準位置',async()=>{
  const {facePose}=await import('./expressions.mjs')
  const model=new Expressions()
  for(let t=0;t<=2000;t+=100)model.update(relaxed,t,50,[.1,.1])
  const pose=facePose({8:-.3,9:.25,10:.9})
  const {aim}=model.update(relaxed,2100,50,pose)
  assert.ok(aim[0]>.4 && aim[1]>.3)
  assert.deepEqual(model.update(relaxed,2200,50,[.1,.1]).aim,[0,0])
})

test('嘟嘴需持續，放鬆即停，張大嘴巴切換光炮',()=>{
  const {hold,model}=setup()
  const puff=[.05,.75]
  assert.equal(hold(puff,100).wind,false)
  assert.equal(hold(puff,100).wind,true)
  assert.equal(hold(puff,500).blast,false)
  assert.equal(hold(relaxed,100).wind,false)
  assert.equal(hold(puff,200).wind,true)
  const state=hold([.85,.75],200)
  assert.ok(state.blast && !state.wind)
  model.lost()
  assert.equal(model.windTrigger.active,false)
})

test('張嘴及吹風在啟動門檻附近波動時不連續開關，追蹤中斷後立即清除',()=>{
  for(const [key,high,low] of [['blast',[.5,0],[.42,0]],['wind',[.05,.42],[.05,.34]]]){
    const {hold,model}=setup()
    assert.ok(hold(high,250)[key])
    for(let i=0;i<12;i++)assert.ok(hold(i%2?high:low,0)[key])
    model.lost()
    assert.equal(hold(high,0)[key],false)
  }
})
