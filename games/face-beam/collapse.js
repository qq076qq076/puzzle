import {moduleGeometry} from './models.js'
import {mobile} from './mobile.js'
import * as T from './three.mjs'
import R from './vendor/rapier.mjs'
await R.init()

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

// Assemble the Blender fracture tile into a hollow shell once at preload.
// The collision boxes leave clearance at each jagged seam. Only the hit
// building creates dynamic Rapier bodies, and resets reuse the same layout.
function fractureWall({bounds,color}){
  const panels=[]
  const extent=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3())
  const count=Math.min(mobile?4:9,Math.max(1,Math.round(extent.y/(mobile?4.2:3.2))))
  const step=extent.y/count
  for(let k=0;k<count;k++){
    const y=bounds.min.y+(k+.5)*step
    for(const sign of [-1,1])for(const axis of ['x','z']){
      const along=axis==='x'?'z':'x'
      const width=extent[along]-(axis==='x'?.65:0)
      const slices=Math.min(mobile?2:3,Math.ceil(width/(mobile?7.2:5)))
      for(let j=0;j<slices;j++){
        const pos=new T.Vector3(center.x,y,center.z)
        pos[axis]+=sign*(extent[axis]/2-.15)
        pos[along]+=width*((j+.5)/slices-.5)
        const dims=new T.Vector3(.27,step*.92,.27)
        dims[along]=width/slices*.96
        panels.push({pos,dims,color:color.clone().multiplyScalar(.72+.04*((k+2*j)%6))})
      }
    }
  }
  return panels
}

export function collapse(scene,objects,material){
  const world=new R.World({x:0,y:-9.81,z:0})
  const dtFixed=1/(mobile?40:60)
  world.timestep=dtFixed
  world.numSolverIterations=mobile?3:5
  world.createCollider(R.ColliderDesc.cuboid(160,1,160).setTranslation(0,-.76,0))
  const fragments=new Set()
  let accumulator=0
  const dust=dustClouds(scene)
  const active=new Set()
  const shard=moduleGeometry('Fracture')
  const finish=shard?material.clone():material
  if(shard)finish.vertexColors=true
  const rubble=new T.InstancedMesh(shard || new T.BoxGeometry(),finish,objects.length*56)
  const sideTurn=new T.Matrix4().makeRotationY(Math.PI/2)
  const roofTurn=new T.Matrix4().makeRotationX(Math.PI/2)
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
    const desc=mass?R.RigidBodyDesc.dynamic().setAngularDamping(.26).setLinearDamping(.08):R.RigidBodyDesc.fixed()
    const rigid=world.createRigidBody(desc.setTranslation(center.x,center.y,center.z))
    const shape=R.ColliderDesc.cuboid(size.x/2,size.y/2,size.z/2).setFriction(.62).setRestitution(.12)
    if(mass)shape.setMass(mass)
    world.createCollider(shape,rigid)
    if(!mass)return rigid
    const body={rigid,position:center.clone(),quaternion:new T.Quaternion(),
      velocity:new T.Vector3(),angularVelocity:new T.Vector3(),mass,volume:size.x*size.y*size.z}
    fragments.add(body)
    return body
  }
  // Broad collision volumes stay inexpensive even with hundreds of intact props.
  for(const obj of objects){
    const size=obj.box.getSize(new T.Vector3())
    obj.center=obj.box.getCenter(new T.Vector3())
    obj.collider=bodyAt(obj.center,size.multiplyScalar(.9),0)
    const masses=obj.parts.filter(p=>p.structure)
    if(masses.length)obj.fracture=masses.flatMap(fractureWall)
  }
  const rotation=new T.Quaternion(), pose=new T.Matrix4(), rendered=new T.Matrix4(), unit=new T.Vector3(1,1,1)
  function sync(body){
    pose.compose(body.position,rotation.copy(body.quaternion),unit)
    if(body.slot!==undefined){
      rendered.copy(pose).scale(body.dimensions)
      if(body.cut)rendered.multiply(body.cut)
      rubble.setMatrixAt(body.slot,rendered)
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
    obj.collider.setEnabled(false)
    const impact=point?.isVector3 ? point : obj.center
    const chunks=[]
    function piece(center,size,color){
      const volume=size.x*size.y*size.z
      const body=bodyAt(center,size,Math.max(.5,Math.min(16,volume)))
      body.attachments=[]
      body.dimensions=size
      body.age=0
      if(color){
        if(shard && size.x<size.z)body.cut=sideTurn
        if(shard && size.y<Math.min(size.x,size.z))body.cut=roofTurn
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
      chunks.push(body)
      active.add(body)
      return body
    }
    const size=obj.box.getSize(new T.Vector3())
    if(!obj.fracture){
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
      // Activate the prefabricated shell. Each panel carries its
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
      for(const {pos,dims,color} of obj.fracture)piece(pos,dims,color)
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
    for(const body of chunks){
      body.rigid.setRotation(body.quaternion,true)
      body.rigid.setLinvel(body.velocity,true)
      body.rigid.setAngvel(body.angularVelocity,true)
      sync(body)
    }
    dust.emit(obj.box.clampPoint(impact,new T.Vector3()),blast?6:3)
  }
  function update(dt){
    const moving=active.size>0
    if(moving){
      accumulator+=Math.min(dt,.15)
      const steps=Math.min(mobile?3:9,Math.floor(accumulator/dtFixed))
      accumulator%=dtFixed
      for(let i=0;i<steps;i++)world.step()
      if(steps)for(const body of active){
        const r=body.rigid
        body.age+=steps*dtFixed
        body.position.copy(r.translation())
        body.quaternion.copy(r.rotation())
        const falling=body.velocity.y
        body.velocity.copy(r.linvel())
        body.angularVelocity.copy(r.angvel())
        if(!body.dusted && falling < -3.2 && body.velocity.y-falling>2.5){
          body.dusted=true
          dust.emit(body.position,Math.min(5,1.5+body.volume*.42))
        }
        sync(body)
        if(r.isSleeping() || (body.age>9 && body.velocity.lengthSq()<.25)){
          r.setBodyType(R.RigidBodyType.Fixed,false)
          body.velocity.setScalar(0)
          body.angularVelocity.setScalar(0)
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
    for(const body of fragments){
      const force=pressure(body.position)
      if(!force)continue
      if(!active.has(body)){
        body.rigid.setBodyType(R.RigidBodyType.Dynamic,true)
        active.add(body)
      }
      body.age=0
      const speed=force*dt*55/Math.sqrt(Math.max(1,body.mass))
      body.velocity.x+=ray.direction.x*speed
      body.velocity.z+=ray.direction.z*speed
      body.velocity.y+=(.55+ray.direction.y*.5)*speed
      body.angularVelocity.z+=speed*.2
      body.velocity.clampLength(0,24)
      body.rigid.setLinvel(body.velocity,true)
      body.rigid.setAngvel(body.angularVelocity,true)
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
    accumulator=0
    for(const body of fragments)world.removeRigidBody(body.rigid)
    fragments.clear()
    for(const obj of objects)if(obj.broken){
      obj.collider.setEnabled(true)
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
  return {destroy,update,reset,blow,clearWind,dispose:()=>world.free()}
}
