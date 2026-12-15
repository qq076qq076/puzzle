import {features,facePose} from './expressions.mjs'

export async function localTracker(){
  const {FaceLandmarker,FilesetResolver}=await import('./vision_bundle.mjs')
  const wasm=new URL('./wasm',import.meta.url).href
  const model=await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(wasm),{
    baseOptions:{modelAssetPath:new URL('./face_landmarker.task',import.meta.url).href},
    runningMode:'VIDEO',numFaces:2,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true
  })
  return (image,now)=>{
    const result=model.detectForVideo(image,now)
    const count=result.faceBlendshapes.length
    if(count!==1)return {count}
    // Only send the landmarks drawn on the preview across the worker boundary.
    const points={}
    for(const i of [33,133,362,263,70,105,107,336,334,300,61,291,13,14,1,468,473]){
      const {x,y}=result.faceLandmarks[0][i]
      points[i]={x,y}
    }
    return {count,points,values:features(result.faceBlendshapes[0].categories),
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
    worker=new Worker(new URL('./tracker-worker.js',import.meta.url))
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
