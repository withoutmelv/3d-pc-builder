import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFinalAssetLoader } from './final-texture-loader.js';

const HELPER_NAME_RE = /bounding|buonding|buongding|bouding|bbox|^bb$/i;
const GLASS_PANE_RE = /^case_Side_Glass_Pane$|^SIDE_PANEL_WINDOW/i;

function isHelperMesh(object) {
  if (!object.isMesh) return false;
  const mat = Array.isArray(object.material) ? object.material[0] : object.material;
  const matName = mat?.name || '';
  const nodeName = object.name || '';
  if (HELPER_NAME_RE.test(matName) || HELPER_NAME_RE.test(nodeName)) return true;
  if (mat && mat.transparent && mat.opacity <= 0.001) return true;
  return false;
}

function disposeObjectResources(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (!obj.material) return;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!mat) continue;
      materials.add(mat);
      for (const val of Object.values(mat)) {
        if (val?.isTexture) textures.add(val);
      }
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

function inspectAndPrepareRoot(root, wireframe) {
  let totalMeshes = 0;
  let visibleMeshes = 0;
  const helpers = [];

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    totalMeshes += 1;
    if (isHelperMesh(obj)) {
      helpers.push(obj);
      obj.visible = false;
    } else {
      visibleMeshes += 1;
    }
  });

  // Fallback if every mesh matched a helper heuristic
  if (visibleMeshes === 0 && helpers.length > 0) {
    for (const h of helpers) h.visible = true;
    visibleMeshes = totalMeshes;
  }

  let triangles = 0;
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    const mat0 = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const matName = mat0?.name || '';
    const isGlassPane =
      obj.name === 'case_Side_Glass_Pane' ||
      (GLASS_PANE_RE.test(matName) && !/pad|frame/i.test(matName));
    if (isGlassPane) {
      for (const oldMat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (!oldMat) continue;
        Object.values(oldMat).forEach((v) => v?.isTexture && v.dispose());
        oldMat.dispose();
      }
      obj.material = new THREE.MeshPhysicalMaterial({
        color: '#a8b8c6',
        transparent: true,
        opacity: 0.18,
        roughness: 0.06,
        metalness: 0.12,
        reflectivity: 0.9,
        depthWrite: false,
        wireframe,
      });
      obj.castShadow = false;
      obj.receiveShadow = false;
    } else {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
    const geo = obj.geometry;
    if (geo) {
      if (geo.index) triangles += Math.floor(geo.index.count / 3);
      else if (geo.attributes?.position) triangles += Math.floor(geo.attributes.position.count / 3);
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      materials.add(mat);
      if ('wireframe' in mat) mat.wireframe = wireframe;
      for (const val of Object.values(mat)) {
        if (val?.isTexture) textures.add(val);
      }
    }
  });

  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3();
  const tempBox = new THREE.Box3();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    tempBox.setFromObject(obj);
    if (!tempBox.isEmpty()) rawBox.union(tempBox);
  });

  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 1e-4);

  // Convert metres -> mm when model bounds are in glTF metric range (< 10 m)
  const mmFactor = maxDim < 10 ? 1000 : 1;
  const dimensionsMm = [rawSize.x * mmFactor, rawSize.y * mmFactor, rawSize.z * mmFactor];

  // Normalize display scale so any model (CPU to Desk) sits cleanly on the studio turntable
  const targetExtent = 2.15;
  const displayScale = targetExtent / maxDim;

  const pivot = new THREE.Group();
  root.scale.multiplyScalar(displayScale);
  root.position.set(
    -rawCenter.x * displayScale,
    -rawBox.min.y * displayScale,
    -rawCenter.z * displayScale,
  );
  pivot.add(root);
  pivot.updateMatrixWorld(true);

  const normalizedBox = new THREE.Box3().setFromObject(pivot);
  const normalizedSize = normalizedBox.getSize(new THREE.Vector3());
  const normalizedSphere = normalizedBox.getBoundingSphere(new THREE.Sphere());

  return {
    pivot,
    normalizedSize,
    normalizedSphere,
    stats: {
      triangles,
      meshes: visibleMeshes,
      materials: materials.size,
      textures: textures.size,
      dimensionsMm,
    },
  };
}

export function createAssetViewer(element, { onStatus } = {}) {
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.style.touchAction = 'none';
  element.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.72;
  roomEnv.dispose();
  pmrem.dispose();

  const { loader, textures: ktx2Loader } = createFinalAssetLoader(renderer);

  // Studio lights
  const hemi = new THREE.HemisphereLight('#f6f4ef', '#b8b2a8', 0.55);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fffbf3', 2.05);
  keyLight.position.set(3.8, 6.2, 4.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 18;
  keyLight.shadow.camera.left = -2.6;
  keyLight.shadow.camera.right = 2.6;
  keyLight.shadow.camera.top = 2.6;
  keyLight.shadow.camera.bottom = -2.6;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.012;
  keyLight.shadow.radius = 3.5;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#dce8f8', 0.78);
  fillLight.position.set(-4.6, 2.8, -2.4);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#ffffff', 0.72);
  rimLight.position.set(0.8, 3.6, -5.4);
  scene.add(rimLight);

  // Soft shadow pedestal
  const shadowGeo = new THREE.CircleGeometry(3.8, 64);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.17 });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.002;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  const ringGeo = new THREE.RingGeometry(1.42, 1.435, 96);
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#8a867e',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const pedestalRing = new THREE.Mesh(ringGeo, ringMat);
  pedestalRing.rotation.x = -Math.PI / 2;
  pedestalRing.position.y = -0.001;
  scene.add(pedestalRing);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.02, 80);
  camera.position.set(2.4, 1.55, 2.9);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 1.45;
  controls.minDistance = 0.35;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.96;
  controls.target.set(0, 0.55, 0);

  let darkMode = false;
  let wireframe = false;
  let currentPivot = null;
  let homeCameraPos = new THREE.Vector3(2.4, 1.55, 2.9);
  let homeTarget = new THREE.Vector3(0, 0.55, 0);
  let loadToken = 0;
  let activeAbort = null;
  let disposed = false;
  let rafId = 0;

  function applyTheme(isDark) {
    darkMode = Boolean(isDark);
    if (darkMode) {
      scene.background = new THREE.Color('#0a0c13');
      scene.environmentIntensity = 0.86;
      hemi.color.set('#dce4f4');
      hemi.groundColor.set('#1a1f2a');
      hemi.intensity = 0.48;
      keyLight.intensity = 2.15;
      fillLight.intensity = 0.92;
      rimLight.intensity = 1.05;
      shadowMat.opacity = 0.44;
      ringMat.color.set('#64748b');
      ringMat.opacity = 0.24;
    } else {
      scene.background = new THREE.Color('#ddd8cf');
      scene.environmentIntensity = 0.72;
      hemi.color.set('#faf7f1');
      hemi.groundColor.set('#bfb8ac');
      hemi.intensity = 0.58;
      keyLight.intensity = 2.0;
      fillLight.intensity = 0.75;
      rimLight.intensity = 0.65;
      shadowMat.opacity = 0.17;
      ringMat.color.set('#7a756c');
      ringMat.opacity = 0.2;
    }
  }
  applyTheme(false);

  function frameModel(normalizedSize, normalizedSphere) {
    const radius = Math.max(normalizedSphere.radius, 0.25);
    const halfFov = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const aspect = Math.max(camera.aspect || 1, 0.4);
    const hFov = Math.atan(Math.tan(halfFov) * aspect);
    const limitingHalfFov = Math.min(halfFov, hFov);
    const dist = (radius / Math.sin(limitingHalfFov)) * 1.18;

    const targetY = normalizedSize.y * 0.48;
    homeTarget.set(0, targetY, 0);

    // Gently elevate more for flat/horizontal objects (motherboards, mousepads, keyboards, CPUs)
    const flatness = normalizedSize.y / Math.max(normalizedSize.x, normalizedSize.z, 1e-4);
    const elevation = flatness < 0.22 ? 0.68 : flatness < 0.45 ? 0.44 : 0.3;
    const azimuth = 0.62;
    const horiz = Math.cos(elevation) * dist;

    homeCameraPos.set(
      Math.sin(azimuth) * horiz,
      targetY + Math.sin(elevation) * dist,
      Math.cos(azimuth) * horiz,
    );

    camera.near = Math.max(0.01, radius * 0.02);
    camera.far = Math.max(40, dist * 12);
    camera.updateProjectionMatrix();

    controls.minDistance = Math.max(0.2, radius * 0.55);
    controls.maxDistance = Math.max(6, dist * 3.6);
    controls.target.copy(homeTarget);
    camera.position.copy(homeCameraPos);
    controls.update();

    const ringScale = Math.max(0.55, Math.hypot(normalizedSize.x, normalizedSize.z) * 0.46);
    pedestalRing.scale.setScalar(ringScale);
  }

  function clearCurrentModel() {
    if (!currentPivot) return;
    scene.remove(currentPivot);
    disposeObjectResources(currentPivot);
    currentPivot = null;
  }

  async function loadAsset(asset, { quality = 'low' } = {}) {
    if (disposed) return;
    const token = ++loadToken;
    activeAbort?.abort();
    activeAbort = null;

    if (!asset) {
      clearCurrentModel();
      onStatus?.({ loading: false, error: '', stats: null });
      return;
    }

    onStatus?.({ loading: true, error: '', stats: null });

    try {
      const controller = new AbortController();
      activeAbort = controller;
      const chosenQuality = quality === 'high' && asset.hasHigh ? 'high' : 'low';
      const version = chosenQuality === 'high' ? asset.highBytes : asset.lowBytes;
      const url = `/api/assets/${encodeURIComponent(asset.id)}/model?quality=${encodeURIComponent(
        chosenQuality,
      )}${version ? `&v=${encodeURIComponent(version)}` : ''}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`模型下载失败 (${response.status})`);
      }
      const buffer = await response.arrayBuffer();
      if (token !== loadToken || disposed) return;

      const gltf = await loader.parseAsync(buffer, '');
      if (token !== loadToken || disposed) {
        disposeObjectResources(gltf.scene);
        return;
      }
      const root = gltf.scene;

      const prepared = inspectAndPrepareRoot(root, wireframe);
      clearCurrentModel();
      currentPivot = prepared.pivot;
      scene.add(currentPivot);
      frameModel(prepared.normalizedSize, prepared.normalizedSphere);
      onStatus?.({ loading: false, error: '', stats: prepared.stats });
    } catch (err) {
      if (err?.name === 'AbortError' || token !== loadToken || disposed) return;
      console.error(err);
      clearCurrentModel();
      onStatus?.({ loading: false, error: err?.message || '3D 模型加载失败', stats: null });
    }
  }

  function setWireframe(enabled) {
    wireframe = Boolean(enabled);
    if (!currentPivot) return;
    currentPivot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (mat && 'wireframe' in mat) mat.wireframe = wireframe;
      }
    });
  }

  function setAutoRotate(enabled) {
    controls.autoRotate = Boolean(enabled);
  }

  function resetCamera() {
    controls.target.copy(homeTarget);
    camera.position.copy(homeCameraPos);
    controls.update();
  }

  function resize() {
    if (disposed) return;
    const width = Math.max(1, element.clientWidth);
    const height = Math.max(1, element.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(element);
  resize();

  function tick() {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    controls.update();
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(tick);

  function dispose() {
    disposed = true;
    loadToken += 1;
    activeAbort?.abort();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    clearCurrentModel();
    controls.dispose();
    ktx2Loader.dispose();
    envTarget.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    ringGeo.dispose();
    ringMat.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  return {
    loadAsset,
    setDarkMode: applyTheme,
    setWireframe,
    setAutoRotate,
    resetCamera,
    dispose,
  };
}
