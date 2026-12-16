import {createCannon} from './cannon.mjs'
import {prepareModels} from './models.js'
import {mobile,mobileBatches} from './mobile.js'
import {graphics} from './graphics.js'
import {loadTownAssets,prepareTextures} from './surfaces.js'
import {windTrails} from './wind.js'
import * as T from './three.mjs'
import {createLasers} from './lasers.mjs'
import {town} from './town.js'
import {expression, suspendTracking, takeShot} from './app.js?v=8'

const $=s=>document.querySelector(s)
const world=$('#world'), fx=$('#fx'), ctx=fx.getContext('2d'), menu=$('dialog')
const scene=new T.Scene(), camera=new T.PerspectiveCamera(64,1,.1,300)
camera.position.y=12
let backend=await graphics(new URLSearchParams(location.search).get('renderer')==='webgl')
let {renderer}=backend
let draw
function mount(){
  renderer.shadowMap.enabled=!mobile
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.needsUpdate=true
  world.replaceChildren(renderer.domElement)
  world.dataset.renderer=renderer.isWebGPURenderer?'webgpu':'webgl'
  renderer.domElement.addEventListener('webglcontextrestored',()=>{dirty=true})
}
mount()
await Promise.all([prepareTextures(renderer),prepareModels().catch(error=>console.warn('Procedural model fallback',error))])
const city=town(scene)
const prepareView=mobileBatches(scene,city.objects)
const sun=scene.children.find(obj=>obj.isDirectionalLight)
sun.shadow.autoUpdate=false
function renderTown(){
  // Off-screen objects can still cast shadows into the view.
  const shadows=renderer.shadowMap.enabled && renderer.shadowMap.needsUpdate
  sun.shadow.needsUpdate=shadows
  prepareView(camera,shadows)
  draw()
  if(renderer.isWebGPURenderer)renderer.shadowMap.needsUpdate=false
  // Three's WebGL shadow pass caches the following frame's upload key.
  else if(shadows)renderer.info.render.frame++
}
let lastShadow=-1
let wasMoving=false, slowFrames=0, reduced=false
const lasers=createLasers(scene)
let dirty=true
let playing=false
const trails=windTrails(scene)
let blowing=false,windHeld=false
function resize(){
  dirty=true
  const {clientWidth:w,clientHeight:h}=world
  fx.width=w
  fx.height=h
  const shadowSize=reduced ? 512 : w<760 || h<500 ? 1024 : 2048
  if(sun.shadow.mapSize.x!==shadowSize){
    sun.shadow.map?.dispose()
    sun.shadow.map=null
    sun.shadow.mapSize.set(shadowSize,shadowSize)
  }
  renderer.shadowMap.needsUpdate=true
  const pixelBudget=mobile ? (reduced?220000:440000) : (reduced?900000:3600000)
  renderer.setPixelRatio(Math.min(devicePixelRatio,mobile?1.1:1.6,Math.sqrt(pixelBudget/(w*h))))
  renderer.setSize(w,h)
  camera.aspect=w/h
  camera.fov=w<h?78:64
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize',resize)

const deg=Math.PI/180, limit=85*deg
const aim=new T.Vector2()
const homePitch=-9*deg
let yaw=0,pitch=homePitch,lastPose,gyro=false,gyroTimer
const keys=new Set()
let manualShot=false
let drag,held=false,mouthHeld=false,tap=false
function rotate(dx,dy){
  yaw+=dx
  pitch=T.MathUtils.clamp(pitch+dy,-limit,limit)
}
function center(){
  yaw=0
  pitch=homePitch
  lastPose=null
}
$('#center').onclick=center
world.onpointerdown=e=>{
  world.setPointerCapture(e.pointerId)
  drag=e
}
world.onpointermove=e=>{
  if(drag?.pointerId!==e.pointerId)return
  rotate((drag.clientX-e.clientX)*.004,(e.clientY-drag.clientY)*.004)
  drag=e
}
world.onlostpointercapture=()=>drag=null
function disableMotion(message){
  clearTimeout(gyroTimer)
  gyro=false
  lastPose=null
  $('#gyro').classList.remove('on')
  $('#gyro').textContent='體感'
  if(message) $('#hint').textContent=message
}
$('#gyro').onclick=async()=>{
  if(gyro)return disableMotion()
  try{
    if(!window.DeviceOrientationEvent)throw Error()
    if(DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission()!=='granted')throw Error()
    gyro=true
    $('#gyro').textContent='等待中'
    gyroTimer=setTimeout(()=>disableMotion('沒有感測資料，請拖曳畫面轉向。'),3000)
  }catch{disableMotion('無法啟用體感，請拖曳畫面轉向。')}
}
window.addEventListener('deviceorientation',e=>{
  if(!playing || !gyro || menu.open || [e.alpha,e.beta,e.gamma].some(v=>v==null))return
  clearTimeout(gyroTimer)
  $('#gyro').classList.add('on')
  $('#gyro').textContent='體感中'
  // The viewing direction is the outward vector through the back of the phone.
  const v=new T.Vector3(0,0,-1).applyEuler(new T.Euler(e.beta*deg,e.gamma*deg,e.alpha*deg,'ZXY'))
  const pose={yaw:Math.atan2(v.x,v.y),pitch:Math.asin(T.MathUtils.clamp(v.z,-1,1))}
  if(lastPose){
    const delta=pose.yaw-lastPose.yaw
    rotate(Math.atan2(Math.sin(delta),Math.cos(delta)),pose.pitch-lastPose.pitch)
  }
  lastPose=pose
})

function release(){
  keys.clear()
  manualShot=false
  takeShot()
  drag=null
  held=mouthHeld=tap=windHeld=false
  pulseStart=null
  city.clearWind()
  lastPose=null
}
function pause(){
  if(!playing)return
  release()
  if(!menu.open){
    suspendTracking(true)
    menu.showModal()
  }
}
$('#pause').onclick=pause
$('#resume').onclick=()=>menu.close()
menu.onclose=()=>{
  release()
  suspendTracking(false)
  document.activeElement.blur()
}
window.addEventListener('blur',release)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
window.addEventListener('orientationchange',pause)
window.addEventListener('keydown',e=>{
  if(!playing || menu.open || e.altKey || e.ctrlKey || e.metaKey)return
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyW','KeyF','KeyG','KeyR','Escape'].includes(e.code))return
  e.preventDefault()
  if(e.repeat)return
  keys.add(e.code)
  if(e.code==='Escape')pause()
  if(e.code==='KeyR')center()
  if(e.code==='KeyF')tap=true
  if(e.code==='KeyG')manualShot=true
})
window.addEventListener('keyup',e=>keys.delete(e.code))
$('#eyes').onpointerdown=e=>{
  e.currentTarget.setPointerCapture(e.pointerId)
  held=true
}
$('#eyes').onlostpointercapture=()=>held=false
$('#wind').onpointerdown=e=>{
  e.currentTarget.setPointerCapture(e.pointerId)
  windHeld=true
}
$('#wind').onlostpointercapture=()=>windHeld=false
$('#cannon').onclick=()=>manualShot=true
$('#mouth').onpointerdown=e=>{
  e.currentTarget.setPointerCapture(e.pointerId)
  mouthHeld=tap=true
}
$('#mouth').onlostpointercapture=()=>mouthHeld=false
$('#mouth').onclick=e=>{if(e.detail===0)tap=true}

let time=0,last=performance.now(),hits=0,focus,damage=0,pulseStart=null
function demolish(obj,impact,blast=false){
  city.destroy(obj,impact,blast)
  renderer.shadowMap.needsUpdate=true
  dirty=true
  $('#hits').textContent=++hits
}
function explode(point){
  for(const obj of city.objects){
    if(!obj.broken && obj.box.distanceToPoint(point)<=8)demolish(obj,point,true)
  }
}
const cannon=createCannon(scene,explode)
$('#rebuild').onclick=()=>{
  cannon.reset()
  city.reset()
  dirty=true
  renderer.shadowMap.needsUpdate=true
  $('#hits').textContent=hits=damage=0
  pulseStart=null
  focus=null
  center()
  menu.close()
}

const pulsePeriod=.25
const farPoint=new T.Vector3()
let hadProgress=false
function effects(beam){
  if(!beam && !hadProgress)return
  hadProgress=!!beam
  const w=fx.width,h=fx.height
  ctx.clearRect(0,0,w,h)
  if(beam && focus && damage>0){
    ctx.beginPath()
    ctx.arc(w*(1+aim.x)/2,h*(1-aim.y)/2,23,-Math.PI/2,Math.PI*(2*Math.min(1,damage/focus.duration)-.5))
    ctx.lineWidth=5
    ctx.strokeStyle='#ffdc2d'
    ctx.stroke()
  }

}

const ray=new T.Raycaster(), delta=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
let lastAimX, lastAimY, previousHit
function update(now){
  const dt=T.MathUtils.clamp((now-last)/1000,0,.25)
  last=now
  if(!playing || menu.open)return
  if(!reduced && time>1){
    slowFrames=dt>(mobile ? .04 : .095)?slowFrames+1:Math.max(0,slowFrames-1)
    if(slowFrames>4){
      reduced=true
      resize()
    }
  }
  time+=dt
  rotate(delta('ArrowRight','ArrowLeft')*120*deg*dt,delta('ArrowUp','ArrowDown')*75*deg*dt)
  if(camera.rotation.x!==pitch || camera.rotation.y!==-yaw)dirty=true
  camera.rotation.set(pitch,-yaw,0,'YXZ')
  camera.updateMatrixWorld()
  const angle=(Math.round(yaw/deg)%360+360)%360
  const bearing=['北・車站','東・風車','南・港口','西・夜市'][Math.round(angle/90)%4]+'　'+angle+'°'
  if($('#bearing').textContent!==bearing)$('#bearing').textContent=bearing
  const moving=city.update(dt)
  if(moving || wasMoving){
    dirty=true
    if(!moving || time-lastShadow>(reduced ? .35 : .1)){
      renderer.shadowMap.needsUpdate=true
      lastShadow=time
    }
  }
  wasMoving=moving
  const [dx,dy]=expression.aim ?? [0,0]
  const smoothing=expression.aim ? 1-Math.exp(-dt*20) : 1
  aim.x+=(dx-aim.x)*smoothing
  aim.y+=(dy-aim.y)*smoothing
  if(!previousHit || dirty || previousHit.target?.broken || aim.x!==lastAimX || aim.y!==lastAimY){
    if(lastAimX!==aim.x || lastAimY!==aim.y){
      $('#aim').style.left=(1+aim.x)*50+'%'
      $('#aim').style.top=(1-aim.y)*50+'%'
      lastAimX=aim.x
      lastAimY=aim.y
    }
    ray.setFromCamera(aim,camera)
    previousHit=city.trace(ray)
  }
  const {target,point}=previousHit
  $('#aim').classList.toggle('lock',!!target)
  if(takeShot() || manualShot){
    cannon.launch(camera,point,ray.ray.direction,time)
    manualShot=false
  }
  if(cannon.update(camera,time))dirty=true
  $('#cannon').classList.toggle('on',expression.seven?.phase==='ready')
  // Retarget the beam every frame. Only area damage is rate limited.
  const blast=!!(expression.blast || mouthHeld || keys.has('KeyF') || tap)
  tap=false
  if(!blast)pulseStart=null
  else if(pulseStart==null || time-pulseStart>=pulsePeriod){
    pulseStart=time
    if(point)explode(point)
  }
  const beam=!blast && (held || keys.has('Space') || expression.beam)
  if(!beam || target!==focus)damage=0
  focus=target
  if(beam && target){
    damage+=dt
    if(damage>=target.duration)demolish(target,point)
  }
  const windy=!!(windHeld || keys.has('KeyW') || expression.wind) && !blast
  const range=Math.min(45,point?camera.position.distanceTo(point):45)
  if(windy){
    hits+=city.blow(ray.ray,range,dt)
    $('#hits').textContent=hits
  }else if(blowing)city.clearWind()
  blowing=windy
  if(trails(camera,ray.ray,time,range,windy))dirty=true
  $('#wind').classList.toggle('on',windy)
  $('#eyes').classList.toggle('on',!!beam)
  $('#mouth').classList.toggle('on',blast)
  const end=point ?? ray.ray.at(100,farPoint)
  const age=blast?(time-pulseStart)/pulsePeriod:0
  if(lasers(camera,end,time,beam,blast,!!point,age))dirty=true
  effects(beam)
  // Face tracking and overlays keep running when the 3D view is stationary.
  if(dirty){
    renderTown()
    dirty=false
  }
}
export function setPlaying(value){
  playing=value
  if(!value)cannon.reset()
  release()
  if(!value && menu.open)menu.close()
  last=performance.now()
  dirty=true
  renderer.setAnimationLoop(value?update:null)
}

// Finish the first render behind the cover, including initial shader compilation.
export const readyToPlay=loadTownAssets(scene).then(async()=>{
  camera.rotation.set(homePitch,0,0,'YXZ')
  camera.updateMatrixWorld()
  const originals=new Map()
  try{
    for(const obj of scene.children)if(obj.material?.userData.projection){
      originals.set(obj,obj.material)
      obj.material=backend.material(obj.material)
    }
    draw=backend.pipeline(scene,camera)
    renderTown()
  }catch(error){
    if(!renderer.isWebGPURenderer)throw error
    console.warn('Retrying with WebGL',error)
    for(const [obj,mat] of originals)obj.material=mat
    renderer.dispose()
    backend=await graphics(true)
    renderer=backend.renderer
    mount()
    resize()
    draw=backend.pipeline(scene,camera)
    renderTown()
  }
})
