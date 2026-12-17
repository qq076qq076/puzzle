import {SevenMotion} from './seven.mjs?v=9'
import {Expressions,templeZones} from './expressions.mjs?v=9'
import {createTracker} from './tracker.mjs?v=9'
import {mobile} from './device.js'

export let expression = {}
const seven=new SevenMotion()
let shotPending=false,firedUntil=0
export function takeShot(){
  const shot=shotPending
  shotPending=false
  return shot
}
let onCamera=()=>{}
export function observeCamera(handler){onCamera=handler}
const $ = selector => document.querySelector(selector)
const video = $('video'), canvas = $('#screen canvas'), ctx = canvas.getContext('2d')
const toggle = $('#toggle'), reset = $('#reset'), hint = $('#hint')
let suspended = false, generation=0, pending=false
export function suspendTracking(value) {
  suspended = value
  generation++
  clearTimeout(watchdog)
  if (active) clear(value ? '辨識已暫停' : '請面向鏡頭。')
}

let detector, session = 0, active = false, input, frame, watchdog

function meter(id,value=0,status='') {
  const bar=$(id+' meter'), output=$(id+' output')
  const text=status || Math.round(value*100)+'%'
  if(bar.value!==value)bar.value=value
  if(output.textContent!==text)output.textContent=text
}

function clear(message) {
  expression = {}
  input?.lost()
  seven.reset()
  shotPending=false
  firedUntil=0
  meter('#cannon')
  ctx.clearRect(0,0,canvas.width,canvas.height)
  meter('#eyes')
  meter('#mouth')
  meter('#wind')
  hint.textContent = message
  $('#badge').textContent = active ? '等待辨識' : '鏡頭未開啟'
  onCamera({phase:active?'waiting':'stopped',message})
}

export function stop(message='鏡頭已關閉。再次開啟即可重新校正。') {
  active = false
  suspended=false
  session++
  cancelAnimationFrame(frame)
  clearTimeout(watchdog)
  video.srcObject?.getTracks().forEach(t=>t.stop())
  video.srcObject = null
  input = null
  $('#screen').classList.remove('live')
  if(toggle)toggle.hidden=false
  reset.disabled = true
  clear(message)
}

function draw(points,state,gesture) {
  const w = video.videoWidth, h = video.videoHeight
  if (canvas.width!==w || canvas.height!==h) {
    canvas.width=w
    canvas.height=h
  }
  ctx.clearRect(0,0,w,h)
  ctx.save()
  ctx.scale(w,h)
  ctx.fillStyle='#83ffde'
  for (const i of [33,133,362,263,70,105,107,336,334,300,61,291,13,14,1]) {
    const {x,y}=points[i]
    ctx.beginPath()
    ctx.arc(x,y,.003,0,2*Math.PI)
    ctx.fill()
  }
  if(!state.remaining){
    ctx.save()
    ctx.setTransform(1,0,0,1,0,0)
    for(const z of templeZones(points,w,h)){
      const active=z.side===state.eyeSide && state.beam
      ctx.strokeStyle=active?'#ff304e':'#83ffdebb'
      ctx.lineWidth=Math.max(2,w*.004)
      ctx.beginPath()
      ctx.ellipse(z.x*w,z.y*h,z.span*.32*state.radius,z.span*.285*state.radius,Math.atan2(z.v,z.u),0,Math.PI*2)
      ctx.stroke()
    }
    ctx.restore()
  }
  if(gesture && !state.remaining){
    ctx.beginPath()
    ctx.arc(gesture.x,gesture.y,.012,0,2*Math.PI)
    ctx.fillStyle=state.beam?'#ff304e':'#ffda52'
    ctx.fill()
  }
  if(state.seven?.tip){
    const {x,y}=state.seven.tip
    ctx.beginPath()
    ctx.arc(x,y,.021,0,Math.PI*2)
    ctx.strokeStyle='#ff9b29'
    ctx.lineWidth=.006
    ctx.stroke()
  }
  function ray(x,y,end,color,size) {
    ctx.shadowColor=color
    ctx.shadowBlur=18
    ctx.lineCap='round'
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.lineTo(end,endY)
    ctx.lineWidth=size
    ctx.strokeStyle=color
    ctx.stroke()
    ctx.lineWidth=size*.38
    ctx.strokeStyle='white'
    ctx.stroke()
  }
  const [dx,dy]=state.aim ?? [0,0]
  const endX=.5-dx*.55, endY=.5-dy*.55
  if (state.beam) {
    for (const i of [468,473]) ray(points[i].x,points[i].y,endX,'#ff173d',.018)
  }
  if (state.blast) ray((points[13].x+points[14].x)/2,(points[13].y+points[14].y)/2,endX,'#00caff',.085)
  if(state.wind){
    const x=(points[13].x+points[14].x)/2, y=(points[13].y+points[14].y)/2
    ctx.strokeStyle='#a5ffe8'
    ctx.lineWidth=.006
    for(let i=0;i<3;i++){
      ctx.beginPath()
      ctx.arc(x,y+.035+i*.035,.018+.023*i,-.3,Math.PI+.3)
      ctx.stroke()
    }
  }
  ctx.restore()
}

function applySample(result,now) {
  clearTimeout(watchdog)
  watchdog = setTimeout(()=>clear('影像中斷，請確認鏡頭。'),250)
  if (result.count !== 1) {
    clear(result.count ? '畫面中請只留一個人。' : '請將整張臉移到畫面中央，並保持光線充足。')
    return
  }
  const hands=result.poses || []
  const sensitivity=$('input').valueAsNumber
  const motion=input.base ? seven.update(hands,now,sensitivity) : {phase:'idle'}
  // A hand performing the seven gesture cannot also trigger an eye beam.
  const gesture=hands.filter(h=>!h.up && !h.forward && h!==seven.track && h.temple)
    .sort((a,b)=>a.temple.distance-b.temple.distance)[0]?.temple
  const state=input.update(result.values,now,sensitivity,result.pose,gesture)
  if(motion.shot){
    shotPending=true
    firedUntil=now+320
  }
  state.seven=motion
  expression=state
  draw(result.points,state,gesture)
  $('#badge').textContent = state.remaining ? '校正中' : '追蹤中'
  if (state.remaining) {
    hint.textContent = '請正視前方、放鬆並閉嘴，保持 '+Math.ceil(state.remaining/1000)+' 秒'
    onCamera({phase:'calibrating',message:hint.textContent,remaining:state.remaining})
    return
  }
  onCamera({phase:'ready'})
  meter('#eyes',state.eyes,state.beam?'發射中':'')
  meter('#mouth',state.mouth,state.blast?'發射中':'')
  meter('#wind',state.puff,state.wind?'吹風中':'')
  const ready=motion.phase==='ready',raising=motion.phase==='raising'
  const fired=now<firedUntil
  meter('#cannon',fired||ready?1:raising?.5:0,fired?'發射！':ready?'向前指':raising?'保持':'比七')
  const message = ready?'食指往鏡頭方向轉，拇指可以放鬆。':fired?'火砲發射！再比一次「七」可重新發射。':state.wind ? '持續嘟嘴，轉頭把街景和瓦礫吹走！' : state.blast ? '轉頭掃射，閉嘴停火。' : state.beam ? '雙眼雷射發射中！' :
    '手指放進眼角光圈、張嘴掃射、嘟嘴吹風。'
  if (hint.textContent!==message) hint.textContent=message
}

function calibrate() {
  generation++
  clearTimeout(watchdog)
  input=new Expressions()
  clear('請正對鏡頭，放鬆眉毛並閉嘴。')
}
reset.onclick=calibrate
if(toggle)toggle.onclick=startCamera
export async function startCamera(){
  if(active)return
  if (!navigator.mediaDevices?.getUserMedia) return stop('請用 HTTPS 或 localhost 在支援攝影機的瀏覽器開啟。')
  const token=++session
  active=true
  if(toggle)toggle.hidden=true
  hint.textContent='請允許使用鏡頭，接著會載入本機辨識模型。'
  onCamera({phase:'permission',message:hint.textContent})
  try {
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:mobile?480:640},frameRate:{ideal:mobile?20:30}},audio:false})
    if (token!==session) return stream.getTracks().forEach(t=>t.stop())
    stream.getVideoTracks()[0].onended=()=>{if(token===session) stop('鏡頭連線中斷，請重新開啟。')}
    video.srcObject=stream
    $('#screen').classList.add('live')
    hint.textContent='正在載入臉部與手勢辨識模型…'
    onCamera({phase:'model',message:hint.textContent})
    await video.play()
    if (token!==session) return
    detector ??= createTracker(true).catch(error=>{detector=null;throw error})
    const sample=await detector
    if(token!==session)return
    reset.disabled=false
    calibrate()
    let lastTime=-1, lastSample=-Infinity
    const period=mobile?65:30
    async function capture(now,version){
      pending=true
      try{
        const result=await sample(video,now)
        if(token===session && version===generation && !suspended && performance.now()-now<250){
          applySample(result,now)
        }
      }catch(error){
        if(token!==session)return
        console.error(error)
        stop('辨識中斷，請重新開啟鏡頭。')
      }finally{
        pending=false
      }
    }
    // Never enqueue work behind a slow inference. Sample the newest frame only.
    function loop(){
      frame=requestAnimationFrame(loop)
      const now=performance.now()
      if(pending || suspended || now-lastSample<period || video.readyState<2 || video.currentTime===lastTime)return
      lastTime=video.currentTime
      lastSample=now
      capture(now,generation)
    }
    loop()
  } catch(error) {
    if (token!==session) return
    console.error(error)
    stop(({NotAllowedError:'未取得鏡頭權限，請在瀏覽器網站設定中允許攝影機。',NotFoundError:'找不到攝影機，請確認裝置已連接。',NotReadableError:'鏡頭可能被其他程式占用，請關閉後重試。'})[error.name] || '無法啟動辨識，請重新整理並確認模型檔案可用。')
  }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden && active) stop('已暫停遊戲，請重新開啟鏡頭並校正。')})
window.addEventListener('pagehide',()=>{if(active)stop()})
