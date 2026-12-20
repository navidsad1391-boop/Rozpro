import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Cesium Man: Cesium, CC BY 4.0. See public/characters/LICENSE.md and README.
export async function loadCharacter() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(256, 256, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.3));
  const light = new THREE.DirectionalLight(0xffffff, 2.4); light.position.set(2, 5, 4); scene.add(light);
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 100);
  camera.position.set(0, 1.05, 4.6); camera.lookAt(0, 1, 0);
  let gltf;
  try { gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}characters/cesium-man.glb`); }
  catch (error) { renderer.dispose(); throw error; }
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3(); box.getSize(size);
  if (!size.y) { renderer.dispose(); throw new Error('Invalid 3D character'); }
  const scale = 1.8 / size.y; model.scale.setScalar(scale);
  model.position.set(-((box.min.x + box.max.x) / 2) * scale, -box.min.y * scale, 0);
  const pivot = new THREE.Group(); pivot.add(model); scene.add(pivot);
  const mixer = new THREE.AnimationMixer(model);
  if (gltf.animations[0]) mixer.clipAction(gltf.animations[0]).play();
  let lastTime=performance.now();
  return {
    draw(ctx, x, y, size, dive = 0, facingAway = false) {
      const now=performance.now();mixer.update(Math.min((now-lastTime)/1000,.05));lastTime=now;
      pivot.rotation.z=-dive * .9; pivot.rotation.y=facingAway?Math.PI:0;
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, x-size/2, y-size*.78, size, size);
    },
    dispose() { mixer.stopAllAction();gltf.scene.traverse(obj=>{obj.geometry?.dispose();const materials=Array.isArray(obj.material)?obj.material:[obj.material];for(const m of materials){m?.map?.dispose();m?.dispose();}});renderer.dispose();renderer.forceContextLoss(); }
  };
}
