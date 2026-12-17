// MediaPipe's WASM loader uses importScripts, so this is a classic worker.
let detect
self.onmessage=async({data})=>{
  try{
    if(data.init){
      const {localTracker}=await import('./tracker.mjs?v=9')
      detect=await localTracker()
      self.postMessage({ready:true})
    }else{
      self.postMessage(detect(data.image,data.now))
    }
  }catch(error){
    self.postMessage({error:String(error)})
  }finally{
    data.image?.close()
  }
}
