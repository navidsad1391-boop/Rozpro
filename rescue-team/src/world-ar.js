import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// WebXR hit-test placement is per-device. It is not a shared world anchor.
export async function startWorldAR(markers, onEnd=()=>{}) {
  if(!navigator.xr || !(await navigator.xr.isSessionSupported('immersive-ar'))) throw new Error('AR فضایی در این دستگاه یا مرورگر پشتیبانی نمی‌شود. نمای سه‌بعدی دوربین همچنان در دسترس است.');
  const session=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['hit-test']});
  let renderer,hitSource,stopped=false;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  scene.add(new THREE.HemisphereLight('#ffffff','#667788',2.5));const sun=new THREE.DirectionalLight('#ffffff',2);sun.position.set(2,6,4);scene.add(sun);
  const root=new THREE.Group();root.visible=false;scene.add(root);
  const reticle=new THREE.Mesh(new THREE.RingGeometry(.12,.17,32).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:'#69dff5'}));reticle.matrixAutoUpdate=false;reticle.visible=false;scene.add(reticle);
  const loader=new GLTFLoader(),cache=new Map(),sources={house:'house',tree:'tree',rock:'rock',vehicle:'truck'};
  const mat=color=>new THREE.MeshStandardMaterial({color,roughness:.65});
  function placeholder(type){const g=new THREE.Group();if(type==='fire'){const flame=new THREE.Mesh(new THREE.ConeGeometry(.16,.45,8),mat('#f45b26'));flame.position.y=.22;g.add(flame)}else if(type==='person'){const body=new THREE.Mesh(new THREE.CapsuleGeometry(.09,.24,4,8),mat('#ffb73e'));body.position.y=.25;g.add(body)}else{const obj=new THREE.Mesh(new THREE.BoxGeometry(.25,.3,.25),mat(type==='water'?'#52ccff':'#dca76b'));obj.position.y=.15;g.add(obj)}return g}
  try{
    renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(window.innerWidth,window.innerHeight);renderer.xr.enabled=true;renderer.xr.setReferenceSpaceType('local');renderer.domElement.className='xr-output';document.body.appendChild(renderer.domElement);await renderer.xr.setSession(session);
    for(const m of markers){const wrapper=new THREE.Group();wrapper.position.set((m.x-.5)*1.8,0,(m.y-.5)*1.5);wrapper.add(placeholder(m.icon));root.add(wrapper);const name=sources[m.icon];if(name){if(!cache.has(name))cache.set(name,loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`));cache.get(name).then(gltf=>{if(stopped)return;const model=gltf.scene.clone(true),box=new THREE.Box3().setFromObject(model),size=new THREE.Vector3();box.getSize(size);const scale=.55/(Math.max(size.x,size.y,size.z)||1);model.scale.setScalar(scale);model.position.y=-box.min.y*scale;wrapper.clear();wrapper.add(model)}).catch(()=>{})}}
    const viewer=await session.requestReferenceSpace('viewer');hitSource=await session.requestHitTestSource({space:viewer});
    session.addEventListener('select',()=>{if(reticle.visible){root.visible=true;root.position.setFromMatrixPosition(reticle.matrix);root.quaternion.setFromRotationMatrix(reticle.matrix)}});
    const end=()=>{if(stopped)return;stopped=true;renderer.setAnimationLoop(null);hitSource?.cancel();scene.traverse(o=>{o.geometry?.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];for(const m of mats){m?.map?.dispose();m?.dispose()}});renderer.dispose();renderer.domElement.remove();onEnd()};session.addEventListener('end',end,{once:true});
    renderer.setAnimationLoop((_time,frame)=>{if(frame){const hits=frame.getHitTestResults(hitSource),reference=renderer.xr.getReferenceSpace();if(hits.length&&reference){const pose=hits[0].getPose(reference);reticle.visible=!!pose;if(pose)reticle.matrix.fromArray(pose.transform.matrix)}else reticle.visible=false}renderer.render(scene,camera)});
    return {end:()=>session.end()};
  }catch(error){stopped=true;hitSource?.cancel();renderer?.dispose();renderer?.domElement.remove();await session.end().catch(()=>{});throw error}
}
