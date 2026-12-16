import {observeCamera,startCamera,stop} from './app.js?v=8'

const $=s=>document.querySelector(s)
const start=$('#start'), notice=$('#notice'), setup=$('#setup')
const initialNotice=notice.textContent
let townReady=false, cameraReady=false, game, loadFailed=false
const stage=()=>document.body.dataset.stage

function show(next){
  if(stage()===next)return
  document.body.dataset.stage=next
  $('main').inert=next!=='play'
  $('#cover').hidden=next!=='home'
  setup.hidden=next==='home'
  game?.setPlaying(next==='play')
  if(next==='home')start.focus({preventScroll:true})
}

function enterWhenReady(){
  if(stage()==='setup' && townReady && cameraReady && !document.hidden)show('play')
}

function home(message){
  cameraReady=false
  notice.textContent=message || initialNotice
  notice.classList.toggle('error',!!message)
  start.textContent=loadFailed?'重新載入':message?'重新開始':'開始遊戲'
  show('home')
}

function prepare(){
  cameraReady=false
  $('#loading').hidden=townReady
  $('#progress').removeAttribute('value')
  show('setup')
}

observeCamera(({phase,message,remaining})=>{
  if(loadFailed)return
  if(phase==='stopped')return home(message)
  // Once in town, brief tracking loss only stops expressions. Resetting the
  // baseline explicitly returns to setup and locks the game until it is ready.
  if(stage()!=='setup')return
  cameraReady=phase==='ready'
  const titles={permission:'請允許使用鏡頭',model:'辨識模型載入中',waiting:'請將臉移到畫面中央',calibrating:'臉部校正中',ready:'校正完成'}
  if($('#step').textContent!==titles[phase])$('#step').textContent=titles[phase]
  if(phase==='calibrating' || cameraReady)$('#progress').value=2000-(remaining??0)
  else $('#progress').removeAttribute('value')
  const guide=cameraReady?'請保持在鏡頭前，準備進入小鎮。':message
  if($('#guide').textContent!==guide)$('#guide').textContent=guide
  enterWhenReady()
})

export function begin(){
  if(loadFailed)return location.reload()
  if(stage()!=='home')return
  prepare()
  // Keep the permission request in the click handler even if assets are pending.
  startCamera()
}
$('#reset').addEventListener('click',prepare,true)

async function preload(){
  try{
    game=await import('./game.js?v=8')
    await game.readyToPlay
    townReady=true
    $('#loading').hidden=true
    // Wait for the next face sample in case the first render stalled tracking.
  }catch(error){
    console.error(error)
    loadFailed=true
    stop()
    home(/WebGL/i.test(String(error))?'無法啟動 3D 畫面，請確認瀏覽器支援 WebGL。':'城鎮載入失敗，請檢查網路後重試。')
  }
}
preload()
