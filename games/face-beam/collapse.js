import {mobile} from './mobile.js'
import * as T from './three.mjs'
import * as C from './cannon-es.mjs'

function dustClouds(scene){
  const pixels=new Uint8Array(64*64*4)
  for(let i=0;i<4096;i++){
    const r=Math.hypot(i%64-32,Math.floor(i/64)-32)/32
    pixels.set([255,255,255,Math.max(0,1-r*r)**3*(160+Math.random()*90)],i*4)
  }
  const map=new T.DataTexture(pixels,64,64)
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  const puffs=[]
  function emit(point,size){
    if(puffs.length>=(mobile?18:90))return
    const sprite=new T.Sprite(new T.SpriteMaterial({map,color:0xc6b49e,transparent:true,depthWrite:false}))
    sprite.position.copy(point)
    scene.add(sprite)
    puffs.push({sprite,size,age:0,life:1.2+Math.random(),drift:Math.random()-.5})
  }
  function update(dt){
    for(let i=puffs.length-1;i>=0;i--){
      const p=puffs[i], t=(p.age+=dt)/p.life
      if(t>=1){
        scene.remove(p.sprite)
        p.sprite.material.dispose()
        puffs.splice(i,1)
        continue
      }
      p.sprite.position.y+=dt*.95
      p.sprite.position.x+=dt*(.6+p.drift)
      p.sprite.scale.setScalar(p.size*(.45+Math.sqrt(t)*1.6))
      p.sprite.material.opacity=.65*(1-t)**2
    }
    return puffs.length>0
  }
  return {emit,update}
}

export function collapse(scene,objects,material){
  const world=new C.World({gravity:new C.Vec3(0,-9.81,0),allowSleep:true})
  world.broadphase=new C.SAPBroadphase(world)
  world.solver.iterations=mobile?5:8
  world.defaultContactMaterial.friction=.62
  world.defaultContactMaterial.restitution=.12
  const ground=new C.Body({shape:new C.Plane()})
  ground.position.y=.24
  ground.quaternion.setFromEuler(-Math.PI/2,0,0)
  world.addBody(ground)
  const dust=dustClouds(scene)
  const active=new Set()
  const rubble=new T.InstancedMesh(new T.BoxGeometry(),material,objects.length*56)
  rubble.name="fallen-panels"
  rubble.count=0
  rubble.frustumCulled=false
  rubble.castShadow=rubble.receiveShadow=true
  scene.add(rubble)
  const hidden=new T.Matrix4().makeTranslation(0,-200,0)
  function setPart(part,matrix){
    part.mesh.setMatrixAt(part.i,matrix)
    part.mesh.instanceMatrix.needsUpdate=true
  }
  function bodyAt(center,size,mass){
    const body=new C.Body({
      mass,position:new C.Vec3(center.x,center.y,center.z),
      shape:new C.Box(new C.Vec3(size.x/2,size.y/2,size.z/2)),
      angularDamping:.26,linearDamping:.08,sleepSpeedLimit:.33,sleepTimeLimit:.55
    })
    world.addBody(body)
    return body
  }
  // Broad collision volumes stay inexpensive even with hundreds of intact props.
  for(const obj of objects){
    const size=obj.box.getSize(new T.Vector3())
    obj.center=obj.box.getCenter(new T.Vector3())
    obj.collider=bodyAt(obj.center,size.multiplyScalar(.9),0)
  }
  const rotation=new T.Quaternion(), pose=new T.Matrix4(), rendered=new T.Matrix4(), unit=new T.Vector3(1,1,1)
  function sync(body){
    pose.compose(body.position,rotation.copy(body.quaternion),unit)
    if(body.slot!==undefined){
      rubble.setMatrixAt(body.slot,rendered.copy(pose).scale(body.dimensions))
      rubble.instanceMatrix.needsUpdate=true
    }
    for(const [part,local] of body.attachments)setPart(part,rendered.multiplyMatrices(pose,local))
  }
  function attach(body,part){
    const local=new T.Matrix4().makeTranslation(-body.position.x,-body.position.y,-body.position.z)
    body.attachments.push([part,local.multiply(part.matrix)])
  }
  function destroy(obj,point,blast=false){
    if(obj.broken)return
    obj.broken=true
    world.removeBody(obj.collider)
    const impact=point?.isVector3 ? point : obj.center
    const chunks=[]
    function piece(center,size,color){
      const volume=size.x*size.y*size.z
      const body=bodyAt(center,size,Math.max(.5,Math.min(16,volume)))
      body.attachments=[]
      body.originalMass=body.mass
      body.dimensions=size
      body.age=0
      if(color){
        body.slot=rubble.count++
        rubble.setColorAt(body.slot,color)
        rubble.instanceColor.needsUpdate=true
      }
      const away=center.clone().sub(impact)
      const force=(blast?11:3)/(1+away.length()*.24)
      away.y*=.3
      away.normalize().multiplyScalar(force)
      body.velocity.set(away.x+Math.random()-.5,Math.max(-2,away.y)+(blast?1.8:.15),away.z+Math.random()-.5)
      const spin=(blast?3:1.4)/Math.sqrt(Math.max(1,size.y*.4))
      body.angularVelocity.set((Math.random()-.5)*spin,.35*spin*(Math.random()-.5),(Math.random()-.5)*spin)
      body.addEventListener('collide',event=>{
        if(body.dusted || Math.abs(event.contact.getImpactVelocityAlongNormal())<3.2)return
        body.dusted=true
        dust.emit(body.position,Math.min(5,1.5+volume*.42))
      })
      chunks.push(body)
      active.add(body)
      return body
    }
    const size=obj.box.getSize(new T.Vector3())
    const masses=obj.parts.filter(p=>p.structure)
    if(!masses.length){
      const prop=piece(obj.center,size.multiplyScalar(.85))
      // Tip tall street furniture about a horizontal axis.
      if(size.y>size.x*1.4)prop.angularVelocity.z=prop.velocity.x<0?1.7:-1.7
      if(obj.car){
        prop.angularVelocity.z=blast?4:2
        for(const part of obj.parts){
          part.mesh.setColorAt(part.i,part.color.clone().multiplyScalar(.26))
          part.mesh.instanceColor.needsUpdate=true
        }
      }
      for(const part of obj.parts)attach(prop,part)
    }else{
      // Split structural masses into hollow storeys. Each panel carries its
      // original trim and windows in the panel's local coordinate system.
      const trim=[], assemblies=new Map()
      for(const part of obj.parts){
        setPart(part,hidden)
        if(part.structure)continue
        if(part.assembly){
          if(!assemblies.has(part.assembly))assemblies.set(part.assembly,[])
          assemblies.get(part.assembly).push(part)
        }else trim.push(part)
      }
      for(const mass of masses){
        const box=mass.mesh.geometry.boundingBox.clone().applyMatrix4(mass.matrix)
        const extent=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3())
        const count=Math.min(mobile?4:9,Math.max(1,Math.round(extent.y/(mobile?4.2:3.2))))
        const step=extent.y/count
        for(let k=0;k<count;k++){
          const y=box.min.y+(k+.5)*step
          for(const sign of [-1,1]){
            const color=mass.color.clone().multiplyScalar(.7+Math.random()*.28)
            for(const axis of ['x','z']){
              const along=axis==='x'?'z':'x'
              const width=extent[along]-(axis==='x'?.65:0)
              const slices=Math.min(mobile?2:3,Math.ceil(width/(mobile?7.2:5)))
              for(let j=0;j<slices;j++){
                const pos=new T.Vector3(center.x,y,center.z)
                pos[axis]+=sign*(extent[axis]/2-.15)
                pos[along]+=width*((j+.5)/slices-.5)
                const dims=new T.Vector3(.27,step*.92,.27)
                dims[along]=width/slices*.96
                piece(pos,dims,color)
              }
            }
          }
        }
      }
      const panels=chunks.slice()
      const v=new T.Vector3()
      for(const part of trim){
        const dims=new T.Vector3().setFromMatrixScale(part.matrix)
        v.setFromMatrixPosition(part.matrix)
        if(part.mesh.geometry.name==='roof' || (dims.y<.7 && Math.min(dims.x,dims.z)>5)){
          // Cut the roof in its own coordinate system to preserve the slope.
          const q=new T.Quaternion()
          part.matrix.decompose(v,q,dims)
          const nx=Math.ceil(dims.x/(mobile?6:4)), nz=Math.ceil(dims.z/(mobile?6:4))
          const tile=new T.Vector3(dims.x/nx*.95,dims.y*.8,dims.z/nz*.95)
          for(let x=0;x<nx;x++)for(let z=0;z<nz;z++){
            const pos=new T.Vector3(((x+.5)/nx-.5)*dims.x,0,((z+.5)/nz-.5)*dims.z)
            pos.applyQuaternion(q).add(v)
            const body=piece(pos,tile,part.color)
            body.quaternion.copy(q)
          }
          continue
        }
        // Broad glazing bands break apart with the facade.
        if(Math.min(dims.x,dims.z)>4 || Math.max(dims.x,dims.z)>8)continue
        let closest,dist=Infinity
        for(const body of panels){
          const d=v.distanceToSquared(body.position)
          if(d<dist){closest=body;dist=d}
        }
        attach(closest,part)
      }
      for(const parts of assemblies.values()){
        const bounds=new T.Box3()
        for(const p of parts)bounds.union(p.mesh.geometry.boundingBox.clone().applyMatrix4(p.matrix))
        const dims=bounds.getSize(new T.Vector3())
        if(parts[0].assembly==='spire'){dims.x*=.61;dims.z*=.61}
        const body=piece(bounds.getCenter(new T.Vector3()),dims)
        for(const p of parts)attach(body,p)
      }
    }
    for(const body of chunks)sync(body)
    dust.emit(obj.box.clampPoint(impact,new T.Vector3()),blast?6:3)
  }
  function update(dt){
    const moving=active.size>0
    if(moving){
      const startStep=world.stepnumber
      const hz=mobile?40:60
      world.step(1/hz,Math.min(dt,.15),mobile?3:9)
      const simulated=(world.stepnumber-startStep)/hz
      for(const body of active){
        body.age+=simulated
        sync(body)
        if(body.sleepState===C.Body.SLEEPING || (body.age>9 && body.velocity.lengthSquared()<.25)){
          // Keep settled piles collidable without paying for more integration.
          body.mass=0
          body.type=C.Body.STATIC
          body.velocity.setZero()
          body.angularVelocity.setZero()
          body.updateMassProperties()
          active.delete(body)
        }
      }
    }
    return dust.update(dt)||moving
  }
  const offset=new T.Vector3()
  function blow(ray,range,dt){
    function pressure(position){
      offset.subVectors(position,ray.origin)
      const depth=offset.dot(ray.direction)
      if(depth<0 || depth>range+1)return 0
      const radius=1.25+depth*.26
      const lateral=offset.addScaledVector(ray.direction,-depth).length()
      return Math.max(0,1-(lateral/radius)**2)*(1-depth/80)
    }
    let count=0
    for(const obj of objects){
      if(obj.broken || obj.duration>.35)continue
      const force=pressure(obj.center)
      obj.strain=force ? (obj.strain||0)+force*dt : 0
      if(obj.strain>(obj.car?.36:.14)){
        destroy(obj,ray.origin)
        count++
      }
    }
    for(const body of world.bodies){
      if(!body.attachments)continue
      const force=pressure(body.position)
      if(!force)continue
      if(body.type===C.Body.STATIC){
        body.mass=body.originalMass
        body.type=C.Body.DYNAMIC
        body.updateMassProperties()
        body.wakeUp()
        active.add(body)
      }
      body.age=0
      const speed=force*dt*55/Math.sqrt(Math.max(1,body.mass))
      body.velocity.x+=ray.direction.x*speed
      body.velocity.z+=ray.direction.z*speed
      body.velocity.y+=(.55+ray.direction.y*.5)*speed
      body.angularVelocity.z+=speed*.2
      if(body.velocity.length()>24)body.velocity.scale(24/body.velocity.length(),body.velocity)
    }
    return count
  }
  function clearWind(){
    for(const obj of objects)obj.strain=0
  }
  function reset(){
    clearWind()
    active.clear()
    dust.update(5)
    rubble.count=0
    for(const body of [...world.bodies])if(body.attachments)world.removeBody(body)
    for(const obj of objects)if(obj.broken){
      world.addBody(obj.collider)
      for(const part of obj.parts){
        setPart(part,part.matrix)
        if(obj.car){
          part.mesh.setColorAt(part.i,part.color)
          part.mesh.instanceColor.needsUpdate=true
        }
      }
      obj.broken=false
    }
  }
  return {destroy,update,reset,blow,clearWind}
}
