import {sevenPose} from './seven.mjs?v=9'
import {features,facePose,templeGesture} from './expressions.mjs?v=9'

export async function localTracker(){
  const {FaceLandmarker,HandLandmarker,FilesetResolver}=await import('./vision_bundle.mjs')
  const wasm=new URL('./wasm',import.meta.url).href
  const files=await FilesetResolver.forVisionTasks(wasm)
  const [model,hands]=await Promise.all([
    FaceLandmarker.createFromOptions(files,{
      baseOptions:{modelAssetPath:new URL('./face_landmarker.task',import.meta.url).href},
      runningMode:'VIDEO',numFaces:2,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true
    }),
    HandLandmarker.createFromOptions(files,{
      baseOptions:{modelAssetPath:new URL('./hand_landmarker.task',import.meta.url).href},
      runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.4,minHandPresenceConfidence:.38,minTrackingConfidence:.4
    })
  ])
  return (image,now)=>{
    const result=model.detectForVideo(image,now)
    const count=result.faceBlendshapes.length
    if(count!==1)return {count}
    // Only send the landmarks drawn on the preview across the worker boundary.
    const points={}
    for(const i of [33,133,362,263,70,105,107,336,334,300,61,291,13,14,1,468,473,127,356]){
      const {x,y}=result.faceLandmarks[0][i]
      points[i]={x,y}
    }
    const handResult=hands.detectForVideo(image,now)
    const w=image.videoWidth||image.width,h=image.videoHeight||image.height
    const poses=handResult.landmarks.map((hand,i)=>({
      ...sevenPose(hand,handResult.worldLandmarks[i],handResult.handedness[i]?.[0]?.categoryName,w,h,handResult.handedness[i]?.[0]?.score),
      temple:templeGesture(points,[hand],w,h)
    }))
    const gesture=poses.filter(p=>p.temple).sort((a,b)=>a.temple.distance-b.temple.distance)[0]?.temple
    return {count,points,gesture,poses,values:features(result.faceBlendshapes[0].categories),
      pose:facePose(result.facialTransformationMatrixes[0].data)}
  }
}

export async function createTracker(background){
  if(!background || !globalThis.Worker || !globalThis.OffscreenCanvas || !globalThis.createImageBitmap)return localTracker()
  let worker, fallback
  function request(message,transfer=[]){
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Face worker timeout')),message.image?2500:20000)
      worker.onmessage=({data})=>{
        clearTimeout(timeout)
        if(data.error)reject(Error(data.error))
        else resolve(data)
      }
      worker.onerror=e=>{
        clearTimeout(timeout)
        reject(Error(e.message))
      }
      worker.postMessage(message,transfer)
    })
  }
  async function recover(error){
    worker?.terminate()
    console.warn('Camera fallback',error)
    fallback=await localTracker()
    return fallback
  }
  try{
    worker=new Worker(new URL('./tracker-worker.js?v=9',import.meta.url))
    await request({init:true})
  }catch(error){return recover(error)}
  return async(video,now)=>{
    if(fallback)return fallback(video,now)
    let image
    try{
      image=await createImageBitmap(video)
      return await request({image,now},[image])
    }catch(error){
      image?.close()
      await recover(error)
      return {count:0}
    }
  }
}
