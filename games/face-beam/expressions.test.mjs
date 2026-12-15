import test from 'node:test'
import assert from 'node:assert/strict'
import {Expressions} from './expressions.mjs'

const relaxed = [.1,.1,.01,.05]
const grimace = [.8,.6,.01,.05]
const open = [.1,.1,.01,.85]
function setup() {
  const model = new Expressions()
  let now = 0
  function hold(values,ms) {
    let result
    for (let i=0;i<=ms;i+=50) {
      result = model.update(values,now,50)
      now+=50
    }
    return result
  }
  assert.ok(hold(relaxed,1900).remaining)
  assert.ok(hold(relaxed,250).armed)
  return {hold,model}
}

test('單獨瞇眼或皺眉不發射，組合表情需保持，失去追蹤即停止',()=>{
  const {hold,model}=setup()
  assert.equal(hold([.1,.8,.01,.05],300).beam,false)
  assert.equal(hold([.8,.1,.01,.05],300).beam,false)
  assert.equal(hold(grimace,100).beam,false)
  assert.equal(hold(grimace,0).beam,true)
  model.lost()
  assert.equal(hold(relaxed,0).beam,false)
  assert.equal(hold([.8,.1,.5,.05],200).beam,true)
  assert.equal(hold(relaxed,100).beam,false)
})
test('短暫開口不發射，持續張嘴只發一炮，閉嘴後可再發',()=>{
  const {hold}=setup()
  assert.equal(hold(open,100).blast,false)
  hold(relaxed,200)
  assert.ok(hold(open,200).blast)
  assert.equal(hold(open,5000).cooldown,0)
  hold(relaxed,200)
  assert.ok(hold(open,200).blast)
})
test('口炮優先，冷卻中張嘴不預約下一炮',()=>{
  const {hold}=setup()
  const both=[.8,.6,.01,.85]
  const state=hold(both,200)
  assert.ok(state.blast && !state.beam)
  assert.ok(hold(both,300).beam)
  hold(relaxed,200)
  assert.equal(hold(open,1500).cooldown,0)
})

test('睜大雙眼可單獨觸發，單眼及短暫睜眼不觸發',async()=>{
  const {features}=await import('./expressions.mjs')
  const {hold}=setup()
  const wide=(left,right)=>[...relaxed,features([
    {categoryName:'eyeWideLeft',score:left},{categoryName:'eyeWideRight',score:right}
  ])[4]]
  assert.equal(hold(wide(.9,.01),300).beam,false)
  assert.equal(hold(wide(.8,.8),100).beam,false)
  assert.equal(hold(wide(.8,.8),50).beam,true)
  assert.equal(hold(relaxed,150).beam,false)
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

test('降低眼部強度門檻，維持 150 毫秒防誤觸與原口炮門檻',()=>{
  const {hold}=setup()
  assert.equal(hold([...relaxed,.19],250).beam,false)
  assert.equal(hold([...relaxed,.22],100).beam,false)
  assert.equal(hold([...relaxed,.22],0).beam,true)
  assert.equal(hold(relaxed,200).beam,false)
  assert.equal(hold([.33,.23,.01,.4],200).beam,true)
  assert.equal(hold([.33,.23,.01,.4],200).blast,false)
})

test('嘟嘴需持續，放鬆即停，張大嘴巴切換光炮',()=>{
  const {hold,model}=setup()
  const puff=[...relaxed,0,.75]
  assert.equal(hold(puff,100).wind,false)
  assert.equal(hold(puff,100).wind,true)
  assert.equal(hold(puff,500).blast,false)
  assert.equal(hold(relaxed,0).wind,false)
  assert.equal(hold(puff,200).wind,true)
  const state=hold([ ...open,0,.75 ],200)
  assert.ok(state.blast && !state.wind)
  model.lost()
  assert.equal(model.wind,false)
})
