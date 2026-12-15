export function features(categories) {
  const scores = Object.fromEntries(categories.map(c => [c.categoryName, c.score]))
  const pair = name => (scores[name+'Left'] + scores[name+'Right']) / 2
  return [pair('browDown'), pair('eyeSquint'), pair('noseSneer'), scores.jawOpen,
    Math.min(scores.eyeWideLeft ?? 0, scores.eyeWideRight ?? 0), scores.mouthPucker ?? 0]
}

export class Expressions {
  constructor() {
    this.samples = []
    this.cooldown = 0
    this.lost()
  }

  lost() {
    this.samples.length = 0
    this.start = this.last = this.press = this.release = this.open = this.close = null
    this.pursed = null
    this.wind = this.beam = this.armed = false
    this.flash = 0
  }

  update(values, now, sensitivity, pose=[0,0]) {
    values = [...values.slice(0,4), values[4] ?? 0, values[5] ?? 0, ...pose]
    if (this.last != null && now - this.last > 250) this.lost()
    this.last = now
    if (!this.base) {
      this.start ??= now
      this.samples.push(values)
      const remaining = 2000 - (now - this.start)
      if (remaining > 0) return {remaining}
      this.base = values.map((_, i) => this.samples.map(s => s[i]).sort((a,b)=>a-b)[Math.floor(this.samples.length/2)])
      this.samples.length = 0
    }
    const [brow, squint, nose, jaw, wide=0, pucker=0] = values.map((v,i) => Math.max(0,v-this.base[i]) / Math.max(.25,1-this.base[i]))
    const factor = 1.6 - sensitivity * .012
    const eyes = Math.min(1, Math.max(wide/.21, Math.min(brow/.24, Math.max(squint/.135, nose/.09)))/factor)
    const mouth = Math.min(1, jaw/.43/factor)

    if (eyes >= 1) this.press ??= now
    else this.press = null
    if (eyes < .65) this.release ??= now
    else this.release = null
    if (this.press != null && now-this.press >= 150) this.beam = true
    if (this.release != null && now-this.release >= 100) this.beam = false

    const puff = Math.min(1,pucker/(.38*factor))
    if (puff>=1 && mouth<.85) this.pursed ??= now
    else this.pursed=null
    if (this.pursed!=null && now-this.pursed>=160) this.wind=true
    if (puff<.62 || mouth>=.95) this.wind=false

    if (mouth <= .45) this.close ??= now
    else this.close = null
    if (this.close != null && now-this.close >= 150) this.armed = true
    if (mouth >= 1 && this.armed) {
      if (now < this.cooldown) this.armed = false
      else this.open ??= now
    } else this.open = null
    if (this.open != null && now-this.open >= 200) {
      this.flash = now + 250
      this.cooldown = now + 2000
      this.armed = false
      this.open = null
    }
    // Calibration captures the neutral face rotation as well as the expression.
    const aim = pose.map((angle,i)=>{
      const delta = angle-this.base[6+i]
      const offset = Math.sign(delta)*Math.max(0,Math.abs(delta)-.025)
      return Math.max(-.91,Math.min(.91,offset*(i===0?2.5:3.1)))
    })
    return {aim, eyes, mouth, puff, wind:this.wind && now>=this.flash, beam:this.beam && now>=this.flash, blast:now<this.flash,
      cooldown:Math.max(0,this.cooldown-now), armed:this.armed}
  }
}

// MediaPipe's column-major transform maps the face normal to camera space.
// Mirror horizontal rotation to match the preview. Positive Y aims up.
export function facePose(matrix) {
  const x=matrix[8], y=matrix[9], z=matrix[10]
  return [Math.atan2(-x,z), Math.atan2(y,Math.hypot(x,z))]
}
