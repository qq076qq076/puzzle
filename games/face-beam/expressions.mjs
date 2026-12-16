export function features(categories) {
  const scores = Object.fromEntries(categories.map(c => [c.categoryName, c.score]))
  return [scores.jawOpen ?? 0, scores.mouthPucker ?? 0]
}

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))

// Project each temple onto the tilted eye line. The face contour moves
// asymmetrically during a head turn, so fit the two sides independently.
export function templeZones(face,width,height){
  const a=face[33],b=face[263]
  const dx=(b.x-a.x)*width,dy=(b.y-a.y)*height
  const span=Math.hypot(dx,dy)
  if(!(span>1))return []
  const u=dx/span,v=dy/span
  return [a,b].map((eye,i)=>{
    const side=i?1:-1
    const edge=face[i?356:127]
    const lateral=edge ? side*((edge.x-eye.x)*width*u+(edge.y-eye.y)*height*v)/span : .18
    const offset=clamp(lateral,.09,.34)*.65+.07
    return {side,u,v,span,offset,
      x:eye.x+(side*offset*u+.035*v)*span/width,
      y:eye.y+(side*offset*v-.035*u)*span/height}
  })
}

export function templeGesture(face,hands,width,height){
  let closest=null
  for(const zone of templeZones(face,width,height)){
    const {side,u,v,span,offset}=zone
    for(const hand of hands){
      for(const index of [4,8,12,16,20,7,11,15,19,6,10]){
        const tip=hand[index]
        if(!tip)continue
        const x=(tip.x-zone.x)*width/span,y=(tip.y-zone.y)*height/span
        const along=side*(x*u+y*v),vertical=y*u-x*v
        // Never accept a finger across the nose, below the cheek or on the forehead.
        if(along+offset<-.12 || along+offset>.62 || Math.abs(vertical)>.38)continue
        const distance=Math.hypot(along/.32,vertical/.285)
        if(!closest || distance<closest.distance)closest={side,distance,x:tip.x,y:tip.y}
      }
    }
  }
  return closest
}

// Smooth the meter in real time, independent of camera FPS. A separate release
// threshold lets a held gesture survive noise without prolonging a clear stop.
class Trigger {
  constructor(hold,release){
    this.hold=hold
    this.release=release
    this.value=0
    this.active=false
  }
  sample(raw,now,dt){
    this.value+=(clamp(raw,0,1.25)-this.value)*(1-Math.exp(-dt/80))
    if(raw>=1)this.since??=now
    if(!this.active && raw<.8)this.since=null
    if(raw<.62)this.low??=now
    else this.low=null
    if(this.low!=null && now-this.low>=this.release){
      this.active=false
      this.since=null
    }
    if(this.since!=null && now-this.since>=this.hold && raw>=.83 && this.value>=.8)this.active=true
    return Math.min(1,this.value)
  }
}

export class Expressions {
  constructor() {
    this.samples = []
    this.lost()
  }

  lost() {
    this.samples.length = 0
    this.start=this.last=null
    this.eyeTrigger=new Trigger(150,130)
    this.mouthTrigger=new Trigger(200,100)
    this.windTrigger=new Trigger(160,100)
    this.eyeSide=null
  }

  update(values, now, sensitivity, pose=[0,0], gesture=null) {
    values = [...values, ...pose]
    if (this.last != null && now - this.last > 250) this.lost()
    const dt=this.last==null?0:now-this.last
    this.last = now
    if (!this.base) {
      this.start ??= now
      this.samples.push(values)
      const remaining = 2000 - (now - this.start)
      if (remaining > 0) return {remaining}
      this.base = values.map((_, i) => this.samples.map(s => s[i]).sort((a,b)=>a-b)[Math.floor(this.samples.length/2)])
      this.samples.length = 0
    }
    const [jaw,pucker] = values.map((v,i) => Math.max(0,v-this.base[i]) / Math.max(.25,1-this.base[i]))
    const factor = 1.6 - sensitivity * .012
    const radius=.8+sensitivity*.004
    const proximity=gesture ? Math.max(0,2-gesture.distance/radius) : 0
    if(proximity>=1 && gesture.side!==this.eyeSide){
      this.eyeTrigger=new Trigger(150,130)
      this.eyeSide=gesture.side
    }
    const eyes=this.eyeTrigger.sample(proximity,now,dt)
    const opening=jaw/.43/factor
    const mouth=this.mouthTrigger.sample(opening,now,dt)
    const puff=this.windTrigger.sample(opening<.9?pucker/.38/factor:0,now,dt)
    const blast=this.mouthTrigger.active
    const beam=!blast && this.eyeTrigger.active
    const wind=!blast && this.windTrigger.active
    // Calibration captures the neutral face rotation as well as the expression.
    const aim = pose.map((angle,i)=>{
      const delta = angle-this.base[2+i]
      const offset = Math.sign(delta)*Math.max(0,Math.abs(delta)-.025)
      return Math.max(-.91,Math.min(.91,offset*(i===0?2.5:3.1)))
    })
    return {aim,eyes,mouth,puff,wind,beam,blast,radius,eyeSide:this.eyeSide}
  }
}

// MediaPipe's column-major transform maps the face normal to camera space.
// Mirror horizontal rotation to match the preview. Positive Y aims up.
export function facePose(matrix) {
  const x=matrix[8], y=matrix[9], z=matrix[10]
  return [Math.atan2(-x,z), Math.atan2(y,Math.hypot(x,z))]
}
