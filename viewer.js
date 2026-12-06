import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import RAPIER from '@dimforge/rapier3d-compat';

// ============================================================================
// Mechanical & Physics Constants
// ============================================================================
const TRACK_H = 0.034;               // sprocket half-spacing (m)
const TRACK_R = 0.0178;              // lug center radius (m)
const TRACK_S = 2.0 * TRACK_H;
const TRACK_A = Math.PI * TRACK_R;
const TRACK_PERIM = 2.0 * TRACK_S + 2.0 * TRACK_A;
const TRACK_GAUGE = 0.100;           // distance between left & right track centers (m)
const ROAD_WHEEL_R = 0.005;
const N_LUGS = 36;
const MAX_TREAD_SPEED = 0.24;        // m/s at 100% throttle
const ARENA_HALF = 0.70;             // 1.40 m x 1.40 m workbench mat

// Physics scaling: simulate at 10x scale (1 physics unit = 10 cm) so 3.5 mm fork
// tines and ~38 mm dodecahedrons sit squarely in Rapier's optimal solver tolerances.
const PHYS_SCALE = 10.0;
const INV_SCALE = 1.0 / PHYS_SCALE;
const FIXED_DT = 1.0 / 120.0;

// 16-bit membership << 16 | 16-bit filter collision masks
const GRP_WORLD = 0x0001;
const GRP_OTTO_BODY = 0x0002;
const GRP_OTTO_FORK = 0x0004;
const GRP_PROPS = 0x0008;
const makeGroups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);

const MASS_PRESETS = {
  light: 0.025,   // 25 g
  normal: 0.065,  // 65 g
  heavy: 0.260,   // 260 g (strains Otto's forklift & tilts his nose!)
};

const DODEC_PALETTE = [
  0x22d3ee, // lab cyan
  0xf97316, // safety orange
  0x34d399, // mint green
  0xfacc15, // gold
  0xa78bfa, // violet
  0xf43f5e, // coral rose
  0x38bdf8, // sky blue
];

// ============================================================================
// Emotion Presets (morph targets + posture + glow mood)
// ============================================================================
const EMOTIONS = {
  happy: {
    label: 'Happy',
    key: '1',
    morphs: {},
    head: { yaw: 8, pitch: -4, roll: 6 },
    fork: null,
    toggle: 0,
    faceColor: 0x16e0ff,
    earColor: 0x0caeff,
    emissiveGain: 2.5,
    antennaFreq: 1.6,
    antennaAmp: 3.0,
    chassisBob: 1.0,
  },
  excited: {
    label: 'Excited',
    key: '2',
    morphs: { eyeHappy_L: 1.0, eyeHappy_R: 1.0, mouthBigSmile: 1.0 },
    head: { yaw: 0, pitch: -11, roll: 5 },
    fork: 34,
    toggle: 0,
    faceColor: 0x1affc6,
    earColor: 0x10f0b4,
    emissiveGain: 2.6,
    antennaFreq: 7.5,
    antennaAmp: 14.0,
    chassisBob: 2.4,
  },
  curious: {
    label: 'Curious',
    key: '3',
    morphs: { eyeWide_L: 0.58, eyeSquint_R: 0.25, mouthOpenO: 0.42, mouthNeutral: 0.35 },
    head: { yaw: 16, pitch: -7, roll: 18 },
    fork: null,
    toggle: 0,
    faceColor: 0x18d8ff,
    earColor: 0x20b8ff,
    emissiveGain: 2.5,
    antennaFreq: 2.2,
    antennaAmp: 5.5,
    chassisBob: 0.7,
  },
  love: {
    label: 'Love',
    key: '4',
    morphs: { eyeHeart_L: 1.0, eyeHeart_R: 1.0, mouthBigSmile: 0.65 },
    head: { yaw: -6, pitch: -5, roll: -12 },
    fork: 12,
    toggle: 0,
    faceColor: 0xff2e88,
    earColor: 0xff247a,
    emissiveGain: 2.5,
    antennaFreq: 3.2,
    antennaAmp: 7.5,
    chassisBob: 1.4,
  },
  surprised: {
    label: 'Surprised',
    key: '5',
    morphs: { eyeWide_L: 1.0, eyeWide_R: 1.0, mouthOpenO: 1.0 },
    head: { yaw: 0, pitch: -14, roll: 0 },
    fork: 22,
    toggle: 0,
    faceColor: 0x48eaff,
    earColor: 0xffdf38,
    emissiveGain: 2.8,
    antennaFreq: 12.0,
    antennaAmp: 3.5,
    chassisBob: 0.4,
    beaconAlert: true,
  },
  grumpy: {
    label: 'Grumpy',
    key: '6',
    morphs: { eyeAngry_L: 1.0, eyeAngry_R: 1.0, mouthFrown: 1.0 },
    head: { yaw: 0, pitch: 10, roll: -3 },
    fork: -12,
    toggle: 0,
    faceColor: 0xff3b14,
    earColor: 0xff240a,
    emissiveGain: 2.5,
    antennaFreq: 0.8,
    antennaAmp: 1.2,
    chassisBob: 0.4,
  },
  sad: {
    label: 'Sad',
    key: '7',
    morphs: { eyeSad_L: 1.0, eyeSad_R: 1.0, mouthFrown: 0.85 },
    head: { yaw: -4, pitch: 18, roll: -10 },
    fork: -14,
    toggle: 0,
    faceColor: 0x267aff,
    earColor: 0x1c52d4,
    emissiveGain: 1.7,
    antennaFreq: 0.7,
    antennaAmp: 1.5,
    chassisBob: 0.3,
  },
  sleepy: {
    label: 'Sleepy',
    key: '8',
    morphs: { eyeBlink_L: 0.92, eyeBlink_R: 0.92, mouthHide: 1.0 },
    head: { yaw: 4, pitch: 22, roll: 8 },
    fork: -15,
    toggle: -28,
    faceColor: 0x1565a8,
    earColor: 0x0f3b6b,
    emissiveGain: 0.95,
    antennaFreq: 0.6,
    antennaAmp: 1.0,
    chassisBob: 0.25,
    sleepyBreath: true,
  },
};

const ALL_MORPH_NAMES = [
  'eyeBlink_L', 'eyeBlink_R',
  'eyeHappy_L', 'eyeHappy_R',
  'eyeSad_L', 'eyeSad_R',
  'eyeAngry_L', 'eyeAngry_R',
  'eyeWide_L', 'eyeWide_R',
  'eyeSquint_L', 'eyeSquint_R',
  'eyeHeart_L', 'eyeHeart_R',
  'eyeStar_L', 'eyeStar_R',
  'mouthBigSmile', 'mouthNeutral', 'mouthFrown', 'mouthOpenO', 'mouthWavy', 'mouthHide',
];

// ============================================================================
// Renderer, Scene, Camera & Workbench Arena
// ============================================================================
const viewport = document.getElementById('viewport');
const statusEl = document.getElementById('status');
const emotionPillEl = document.getElementById('emotion-pill');
const telPosEl = document.getElementById('tel-pos');
const telHdgEl = document.getElementById('tel-hdg');
const telTreadEl = document.getElementById('tel-tread');
const telForkEl = document.getElementById('tel-fork');
const telPropsEl = document.getElementById('tel-props');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(viewport.clientWidth, viewport.clientHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1018);
scene.fog = new THREE.FogExp2(0x0b1018, 0.38);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.48;

const camera = new THREE.PerspectiveCamera(
  38,
  viewport.clientWidth / viewport.clientHeight,
  0.008,
  20
);
camera.position.set(0.34, 0.28, 0.50);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.12;
controls.maxDistance = 2.8;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 0.06, 0.14);
controls.update();

// Lighting
const hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x161b26, 0.55);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff1de, 2.35);
keyLight.position.set(1.15, 1.40, 0.72);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 4.5;
keyLight.shadow.camera.left = -0.95;
keyLight.shadow.camera.right = 0.95;
keyLight.shadow.camera.top = 0.95;
keyLight.shadow.camera.bottom = -0.95;
keyLight.shadow.bias = -0.0002;
keyLight.shadow.normalBias = 0.0018;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x66c4ff, 0.85);
fillLight.position.set(-0.9, 0.65, 0.55);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xa8c8ff, 0.65);
rimLight.position.set(-0.25, 0.85, -1.1);
scene.add(rimLight);

function makeCuttingMatTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#121a26';
  ctx.fillRect(0, 0, size, size);

  const minorStep = size / 28;
  ctx.strokeStyle = 'rgba(72, 132, 186, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 28; i++) {
    const p = i * minorStep;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i <= 14; i++) {
    const p = i * (size / 14);
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }

  const mid = size * 0.5;
  ctx.strokeStyle = 'rgba(38, 220, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mid, mid, 58, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mid - 74, mid); ctx.lineTo(mid + 74, mid); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mid, mid - 74); ctx.lineTo(mid, mid + 74); ctx.stroke();

  ctx.fillStyle = 'rgba(120, 180, 220, 0.42)';
  ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DF-07 // OTTO RAPIER3D SANDBOX  [50mm GRID]', 36, size - 34);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildArenaVisuals() {
  const group = new THREE.Group();

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 12),
    new THREE.MeshStandardMaterial({ color: 0x0a0e15, roughness: 0.92, metalness: 0.05 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.004;
  floor.receiveShadow = true;
  group.add(floor);

  const matTex = makeCuttingMatTexture();
  const matSlab = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF * 2, 0.004, ARENA_HALF * 2),
    new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.72, metalness: 0.06 })
  );
  matSlab.position.y = -0.002;
  matSlab.receiveShadow = true;
  group.add(matSlab);

  // Raised anodized bumper curbs around the arena so dodecahedrons bounce back onto the desk!
  const railH = 0.028;
  const railT = 0.014;
  const railMat = new THREE.MeshStandardMaterial({ color: 0x1b2434, roughness: 0.45, metalness: 0.55 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x26dcff,
    emissive: 0x26dcff,
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });
  const span = ARENA_HALF * 2 + railT * 2;
  const offset = ARENA_HALF + railT * 0.5;
  for (const s of [-1, 1]) {
    const wallX = new THREE.Mesh(new THREE.BoxGeometry(railT, railH, span), railMat);
    wallX.position.set(s * offset, railH * 0.5, 0);
    wallX.castShadow = true;
    wallX.receiveShadow = true;
    group.add(wallX);

    const stripX = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.002, span - 0.004), glowMat);
    stripX.position.set(s * offset, railH + 0.001, 0);
    group.add(stripX);

    const wallZ = new THREE.Mesh(new THREE.BoxGeometry(span, railH, railT), railMat);
    wallZ.position.set(0, railH * 0.5, s * offset);
    wallZ.castShadow = true;
    wallZ.receiveShadow = true;
    group.add(wallZ);

    const stripZ = new THREE.Mesh(new THREE.BoxGeometry(span - 0.004, 0.002, 0.004), glowMat);
    stripZ.position.set(0, railH + 0.001, s * offset);
    group.add(stripZ);
  }

  scene.add(group);
}

buildArenaVisuals();

// ============================================================================
// Rapier3D Debug Collider Renderer (live wireframe overlay)
// ============================================================================
const debugLinesGeo = new THREE.BufferGeometry();
const debugLinesMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 });
const debugLinesMesh = new THREE.LineSegments(debugLinesGeo, debugLinesMat);
debugLinesMesh.visible = false;
debugLinesMesh.frustumCulled = false;
debugLinesMesh.renderOrder = 10;
scene.add(debugLinesMesh);

// ============================================================================
// Prop Visual Builders (Dodecahedrons + Palletized CELL-07 Crate)
// ============================================================================
function makeCrateLabelTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#202938';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#e59224';
  ctx.fillRect(0, 212, 256, 44);
  ctx.fillStyle = '#181e28';
  for (let x = -40; x < 300; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 256); ctx.lineTo(x + 18, 256);
    ctx.lineTo(x + 36, 212); ctx.lineTo(x + 18, 212);
    ctx.closePath(); ctx.fill();
  }

  ctx.strokeStyle = '#26dcff';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 26, 208, 162);
  ctx.fillStyle = '#26dcff';
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CELL-07', 128, 86);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('C8H11NO2', 128, 124);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < 3 ? '#34d399' : '#1e293b';
    ctx.fillRect(46 + i * 44, 146, 32, 22);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const crateTexShared = makeCrateLabelTexture();

function createCrateVisual() {
  const grp = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ map: crateTexShared, roughness: 0.42, metalness: 0.18 });
  const runnerMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 });

  // Centered around local y=0 (pallet skid bottom at y = -0.022, box top at y = +0.0205)
  const yOff = -0.021;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.030), bodyMat);
  box.position.y = yOff + 0.0065 + 0.018;
  box.castShadow = true;
  box.receiveShadow = true;
  grp.add(box);

  const skid = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.0065, 0.030), runnerMat);
  skid.position.set(0, yOff + 0.00325, 0);
  skid.castShadow = true;
  skid.receiveShadow = true;
  grp.add(skid);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.003, 0.032), runnerMat);
  deck.position.set(0, yOff + 0.0065 + 0.0015, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  grp.add(deck);

  return grp;
}

function createDodecahedronVisual(radius, colorHex) {
  const geo = new THREE.DodecahedronGeometry(radius, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.38,
    metalness: 0.14,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // Crisp subtle edge lines so every pentagonal face reads cleanly while tumbling!
  const edges = new THREE.EdgesGeometry(geo, 12);
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.28,
  });
  const wire = new THREE.LineSegments(edges, lineMat);
  mesh.add(wire);

  return { mesh, geo };
}

// ============================================================================
// Physics World (Rapier3D — Option B: Fully Dynamic Otto + Jointed Forklift!)
// ============================================================================
let world = null;
let physicsReady = false;
let physicsAccum = 0.0;

let ottoBody = null;
let armLinkBody = null;
let forkBody = null;
let shoulderJoint = null;
let wristJoint = null;
let trackColliderL = null;
let trackColliderR = null;

// Dynamic props list: { kind: 'dodec'|'crate', body, mesh, radius, baseMass }
const dynamicProps = [];
let dodecColorIdx = 0;

function removeAllProps() {
  for (const pr of dynamicProps) {
    scene.remove(pr.mesh);
    if (world && pr.body) {
      world.removeRigidBody(pr.body);
    }
  }
  dynamicProps.length = 0;
  telPropsEl.textContent = '0';
}

function spawnDodecahedron(x, y, z, radius = 0.019, colorHex = null) {
  if (!world) return null;
  const col = colorHex ?? DODEC_PALETTE[dodecColorIdx++ % DODEC_PALETTE.length];
  const { mesh, geo } = createDodecahedronVisual(radius, col);
  mesh.position.set(x, y, z);
  scene.add(mesh);

  // Extract scaled convex hull points directly from Three.js DodecahedronGeometry
  const posAttr = geo.attributes.position;
  const pts = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    pts[i * 3 + 0] = posAttr.getX(i) * PHYS_SCALE;
    pts[i * 3 + 1] = posAttr.getY(i) * PHYS_SCALE;
    pts[i * 3 + 2] = posAttr.getZ(i) * PHYS_SCALE;
  }

  const massKg = MASS_PRESETS[state.massPreset] * Math.pow(radius / 0.019, 3);
  const rbDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(x * PHYS_SCALE, y * PHYS_SCALE, z * PHYS_SCALE)
    .setLinearDamping(0.28)
    .setAngularDamping(0.38)
    .setCcdEnabled(true);
  const body = world.createRigidBody(rbDesc);

  const colDesc = RAPIER.ColliderDesc.convexHull(pts)
    .setMass(massKg)
    .setFriction(0.68)
    .setRestitution(0.22)
    .setCollisionGroups(makeGroups(GRP_PROPS, GRP_WORLD | GRP_OTTO_BODY | GRP_OTTO_FORK | GRP_PROPS));
  world.createCollider(colDesc, body);

  const entry = { kind: 'dodec', body, mesh, radius, scaleMassFactor: Math.pow(radius / 0.019, 3) };
  dynamicProps.push(entry);
  telPropsEl.textContent = String(dynamicProps.length);
  return entry;
}

function spawnDynamicCrate(x, y, z, yawRad = 0) {
  if (!world) return null;
  const mesh = createCrateVisual();
  mesh.position.set(x, y, z);
  mesh.rotation.y = yawRad;
  scene.add(mesh);

  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
  const rbDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(x * PHYS_SCALE, y * PHYS_SCALE, z * PHYS_SCALE)
    .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    .setLinearDamping(0.30)
    .setAngularDamping(0.45)
    .setCcdEnabled(true);
  const body = world.createRigidBody(rbDesc);

  const grp = makeGroups(GRP_PROPS, GRP_WORLD | GRP_OTTO_BODY | GRP_OTTO_FORK | GRP_PROPS);
  const yOff = -0.021;
  const m = MASS_PRESETS[state.massPreset] * 1.35;

  // Main cube
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.022 * PHYS_SCALE, 0.018 * PHYS_SCALE, 0.015 * PHYS_SCALE)
      .setTranslation(0, (yOff + 0.0245) * PHYS_SCALE, 0)
      .setMass(m * 0.72)
      .setFriction(0.68)
      .setRestitution(0.14)
      .setCollisionGroups(grp),
    body
  );
  // Center pallet skid (straddled by Otto's tines at x = +-28 mm!)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.009 * PHYS_SCALE, 0.00325 * PHYS_SCALE, 0.015 * PHYS_SCALE)
      .setTranslation(0, (yOff + 0.00325) * PHYS_SCALE, 0)
      .setMass(m * 0.14)
      .setFriction(0.60)
      .setRestitution(0.10)
      .setCollisionGroups(grp),
    body
  );
  // Wide pallet overhang deck (rests directly on top of Otto's fork tines!)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.036 * PHYS_SCALE, 0.0015 * PHYS_SCALE, 0.016 * PHYS_SCALE)
      .setTranslation(0, (yOff + 0.008) * PHYS_SCALE, 0)
      .setMass(m * 0.14)
      .setFriction(0.85)
      .setRestitution(0.08)
      .setCollisionGroups(grp),
    body
  );

  const entry = { kind: 'crate', body, mesh, radius: 0.024, scaleMassFactor: 1.35 };
  dynamicProps.push(entry);
  telPropsEl.textContent = String(dynamicProps.length);
  return entry;
}

function updatePropMasses() {
  const baseM = MASS_PRESETS[state.massPreset];
  for (const pr of dynamicProps) {
    const nCol = pr.body.numColliders();
    if (nCol === 1) {
      pr.body.collider(0).setMass(baseM * pr.scaleMassFactor);
    } else if (nCol === 3) {
      const m = baseM * pr.scaleMassFactor;
      pr.body.collider(0).setMass(m * 0.72);
      pr.body.collider(1).setMass(m * 0.14);
      pr.body.collider(2).setMass(m * 0.14);
    }
    pr.body.wakeUp();
  }
}

function spawnStarterArenaProps() {
  removeAllProps();
  dodecColorIdx = 0;

  // 1. Hero cyan dodecahedron directly in front of Otto's fork for instant scoop testing!
  spawnDodecahedron(0.0, 0.021, 0.175, 0.020, 0x22d3ee);

  // 2. Triangular bowling cluster of 6 colorful small dodecahedrons ahead-right/left
  const cluster = [
    [-0.060, 0.019, 0.255, 0.018],
    [ 0.000, 0.019, 0.255, 0.018],
    [ 0.060, 0.019, 0.255, 0.018],
    [-0.032, 0.019, 0.312, 0.019],
    [ 0.032, 0.019, 0.312, 0.019],
    [ 0.000, 0.056, 0.275, 0.017], // perched lightly on top!
  ];
  for (const [x, y, z, r] of cluster) {
    spawnDodecahedron(x, y, z, r);
  }

  // 3. A couple extra scattered dodecahedrons on the right flank
  spawnDodecahedron(0.18, 0.022, 0.14, 0.021);
  spawnDodecahedron(0.22, 0.018, 0.20, 0.016);

  // 4. Dynamic palletized CELL-07 crate on the left flank (scoopable with pure physics!)
  spawnDynamicCrate(-0.18, 0.022, 0.21, -0.35);
}

function spawnDodecPyramidInFront() {
  if (!ottoBody) return;
  const p = ottoBody.translation();
  const q = ottoBody.rotation();
  const qThree = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(qThree);
  fwd.y = 0;
  if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1);
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();

  const cx = p.x * INV_SCALE + fwd.x * 0.24;
  const cz = p.z * INV_SCALE + fwd.z * 0.24;
  const r = 0.019;
  const offsets = [
    [-1, 0, 0], [0, 0, 0], [1, 0, 0],
    [-0.5, 1, 0], [0.5, 1, 0],
    [0, 2, 0],
  ];
  for (const [ox, oy, oz] of offsets) {
    const px = THREE.MathUtils.clamp(cx + right.x * ox * 0.042 + fwd.x * oz * 0.042, -0.58, 0.58);
    const pz = THREE.MathUtils.clamp(cz + right.z * ox * 0.042 + fwd.z * oz * 0.042, -0.58, 0.58);
    const py = r + oy * (r * 1.92) + 0.008;
    spawnDodecahedron(px, py, pz, r);
  }
}

function buildOttoPhysicsAssembly(x = 0, z = 0, headingRad = 0) {
  if (!world) return;
  if (shoulderJoint) { world.removeImpulseJoint(shoulderJoint, true); shoulderJoint = null; }
  if (wristJoint) { world.removeImpulseJoint(wristJoint, true); wristJoint = null; }
  if (forkBody) { world.removeRigidBody(forkBody); forkBody = null; }
  if (armLinkBody) { world.removeRigidBody(armLinkBody); armLinkBody = null; }
  if (ottoBody) { world.removeRigidBody(ottoBody); ottoBody = null; }

  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
  const ch = Math.cos(headingRad);
  const sh = Math.sin(headingRad);
  const toWorld = (lx, ly, lz) => ({
    x: (x + lx * ch + lz * sh) * PHYS_SCALE,
    y: ly * PHYS_SCALE,
    z: (z - lx * sh + lz * ch) * PHYS_SCALE,
  });

  // ---- Body 1: Fully Dynamic Otto Chassis + Treads + Head ----
  const bodyGrp = makeGroups(GRP_OTTO_BODY, GRP_WORLD | GRP_PROPS);
  ottoBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x * PHYS_SCALE, 0.001 * PHYS_SCALE, z * PHYS_SCALE)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.30)
      .setAngularDamping(1.35)
      .setCanSleep(false)
      .setCcdEnabled(true)
  );

  // Smooth low-friction tank skid colliders (lateral grip & traction applied by our motor controller)
  trackColliderL = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.011 * PHYS_SCALE, 0.018 * PHYS_SCALE, 0.051 * PHYS_SCALE)
      .setTranslation(0.050 * PHYS_SCALE, 0.018 * PHYS_SCALE, 0)
      .setMass(0.24)
      .setFriction(0.04)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.04)
      .setCollisionGroups(bodyGrp),
    ottoBody
  );
  trackColliderR = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.011 * PHYS_SCALE, 0.018 * PHYS_SCALE, 0.051 * PHYS_SCALE)
      .setTranslation(-0.050 * PHYS_SCALE, 0.018 * PHYS_SCALE, 0)
      .setMass(0.24)
      .setFriction(0.04)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.04)
      .setCollisionGroups(bodyGrp),
    ottoBody
  );
  // Heavy low battery tub (keeps CoM low & planted, realistically tips if overloaded!)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.038 * PHYS_SCALE, 0.022 * PHYS_SCALE, 0.042 * PHYS_SCALE)
      .setTranslation(0, 0.033 * PHYS_SCALE, -0.002 * PHYS_SCALE)
      .setMass(0.36)
      .setFriction(0.35)
      .setRestitution(0.12)
      .setCollisionGroups(bodyGrp),
    ottoBody
  );
  // Light upper head enclosure
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.041 * PHYS_SCALE, 0.028 * PHYS_SCALE, 0.032 * PHYS_SCALE)
      .setTranslation(0, 0.112 * PHYS_SCALE, 0.004 * PHYS_SCALE)
      .setMass(0.06)
      .setFriction(0.30)
      .setRestitution(0.15)
      .setCollisionGroups(bodyGrp),
    ottoBody
  );

  // ---- Body 2: Internal Arm Linkage Body (well-conditioned inertia for crisp joint solver!) ----
  const shPos = toWorld(0, 0.070, 0.004);
  armLinkBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(shPos.x, shPos.y, shPos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setAngularDamping(1.5)
      .setCanSleep(false)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.045 * PHYS_SCALE, 0.012 * PHYS_SCALE, 0.035 * PHYS_SCALE)
      .setTranslation(0, -0.013 * PHYS_SCALE, 0.031 * PHYS_SCALE)
      .setMass(0.08)
      .setCollisionGroups(makeGroups(0, 0)),
    armLinkBody
  );

  // ---- Body 3: Dynamic Forklift Carriage (132 mm outboard blade + 25 mm tines) ----
  const fkPos = toWorld(0, 0.044, 0.066);
  const forkWorldGrp = makeGroups(GRP_OTTO_FORK, GRP_WORLD | GRP_PROPS);
  const forkPropsOnlyGrp = makeGroups(GRP_OTTO_FORK, GRP_PROPS);
  forkBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(fkPos.x, fkPos.y, fkPos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.25)
      .setAngularDamping(1.2)
      .setCanSleep(false)
      .setCcdEnabled(true)
  );
  // Wide vertical fork plate (132 mm spanning outboard tracks) — low floor friction so it never snags
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.066 * PHYS_SCALE, 0.0145 * PHYS_SCALE, 0.0045 * PHYS_SCALE)
      .setTranslation(0, -0.0075 * PHYS_SCALE, 0.0025 * PHYS_SCALE)
      .setMass(0.050)
      .setFriction(0.05)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.10)
      .setCollisionGroups(forkWorldGrp),
    forkBody
  );
  // Left & Right 25 mm fork tines:
  //   1) Smooth low-friction rounded sled underside (glides freely if lowered/tilted near the mat!)
  //   2) High-grip top pad (collides ONLY with props, never the floor!)
  for (const sx of [1, -1]) {
    world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(0.0036 * PHYS_SCALE, 0.0012 * PHYS_SCALE, 0.0120 * PHYS_SCALE, 0.0005 * PHYS_SCALE)
        .setTranslation(sx * 0.028 * PHYS_SCALE, -0.0211 * PHYS_SCALE, 0.0155 * PHYS_SCALE)
        .setMass(0.012)
        .setFriction(0.04)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.04)
        .setCollisionGroups(forkWorldGrp),
      forkBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.0040 * PHYS_SCALE, 0.0008 * PHYS_SCALE, 0.0122 * PHYS_SCALE)
        .setTranslation(sx * 0.028 * PHYS_SCALE, -0.0200 * PHYS_SCALE, 0.0155 * PHYS_SCALE)
        .setMass(0.002)
        .setFriction(0.82)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setRestitution(0.04)
        .setCollisionGroups(forkPropsOnlyGrp),
      forkBody
    );
  }

  // ---- Revolute Joint 1: Chassis -> Arm Link (shoulder pitch around +X) ----
  const shJointData = RAPIER.JointData.revolute(
    { x: 0, y: 0.070 * PHYS_SCALE, z: 0.004 * PHYS_SCALE },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  );
  shJointData.limitsEnabled = true;
  shJointData.limits = [-1.26, 0.295]; // -72 deg (high lift) to +16.9 deg (mechanical bottom stop ~4 mm clear of desk)
  shoulderJoint = world.createImpulseJoint(shJointData, ottoBody, armLinkBody, true);
  shoulderJoint.setLimits(-1.26, 0.295);
  shoulderJoint.configureMotorModel(RAPIER.MotorModel.AccelerationBased);

  // ---- Revolute Joint 2: Arm Link -> Fork Carriage (parallel counter-rotation + tilt) ----
  const wrJointData = RAPIER.JointData.revolute(
    { x: 0, y: -0.026 * PHYS_SCALE, z: 0.062 * PHYS_SCALE },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  );
  wrJointData.limitsEnabled = true;
  wrJointData.limits = [-0.80, 1.65];
  wristJoint = world.createImpulseJoint(wrJointData, armLinkBody, forkBody, true);
  wristJoint.setLimits(-0.80, 1.65);
  wristJoint.configureMotorModel(RAPIER.MotorModel.AccelerationBased);
}

async function initPhysicsWorld() {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0.0, y: -9.81 * PHYS_SCALE, z: 0.0 });
  world.timestep = FIXED_DT;
  world.numSolverIterations = 12;

  const worldGrp = makeGroups(GRP_WORLD, GRP_OTTO_BODY | GRP_OTTO_FORK | GRP_PROPS);

  // Static workbench floor (top surface cleanly at y = 0.000)
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(ARENA_HALF * PHYS_SCALE, 0.05 * PHYS_SCALE, ARENA_HALF * PHYS_SCALE)
      .setTranslation(0, -0.05 * PHYS_SCALE, 0)
      .setFriction(0.42)
      .setRestitution(0.15)
      .setCollisionGroups(worldGrp),
    floorBody
  );

  // Perimeter bumper rails (matching visual rails, plus slightly taller invisible catch lip for bouncy props)
  const railH = 0.045;
  const railT = 0.014;
  const span = ARENA_HALF * 2 + railT * 2;
  const offset = ARENA_HALF + railT * 0.5;
  for (const s of [-1, 1]) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(railT * 0.5 * PHYS_SCALE, railH * 0.5 * PHYS_SCALE, span * 0.5 * PHYS_SCALE)
        .setTranslation(s * offset * PHYS_SCALE, railH * 0.5 * PHYS_SCALE, 0)
        .setFriction(0.35)
        .setRestitution(0.30)
        .setCollisionGroups(worldGrp),
      floorBody
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(span * 0.5 * PHYS_SCALE, railH * 0.5 * PHYS_SCALE, railT * 0.5 * PHYS_SCALE)
        .setTranslation(0, railH * 0.5 * PHYS_SCALE, s * offset * PHYS_SCALE)
        .setFriction(0.35)
        .setRestitution(0.30)
        .setCollisionGroups(worldGrp),
      floorBody
    );
  }

  buildOttoPhysicsAssembly(0, 0, 0);
  spawnStarterArenaProps();
  physicsReady = true;
  updateStatusBanner();
}

// ============================================================================
// Actor State & Loaded GLB Handles
// ============================================================================
let ottoRoot = null;
let skeletonHelper = null;
let mixer = null;
let gltfClips = [];
let activeClipAction = null;
let clipPaused = false;
let clipSpeed = 1.0;

const bonesByName = new Map();
const lugNodesL = [];
const lugNodesR = [];
const morphMeshes = [];
const morphSliders = new Map();

let matFaceGlow = null;
let matEarRings = null;
let matAntennaTip = null;
let matLedGreen = null;
let matLedAmber = null;

const state = {
  // Synced from Rapier dynamic Otto body (meters & radians)
  x: 0.0,
  y: 0.0,
  z: 0.0,
  heading: 0.0,
  // Tank treads
  treadSliderL: 0,
  treadSliderR: 0,
  vL: 0.0,
  vR: 0.0,
  sL: 0.0,
  sR: 0.0,
  // Forklift
  forkLiftDeg: 0.0,      // actual simulated angle read back from shoulderJoint
  forkLiftTarget: 0.0,   // commanded target (-21..+70)
  forkTiltDeg: 0.0,      // commanded tilt (-18..+22)
  forkTiltActual: 0.0,   // actual simulated carriage tilt relative to chassis
  // Physics tuning knobs
  motorPower: 1.0,       // 0.25..2.5
  forkPower: 1.0,        // 0.25..2.5
  massPreset: 'normal',  // 'light' | 'normal' | 'heavy'
  autoReact: true,
  showColliders: false,
  // Auto-reaction cooldowns
  reactTimer: 0.0,
  baseEmotion: 'happy',
  pushStrainTime: 0.0,
  // Head & gaze
  headYawDeg: 8.0,
  headPitchDeg: -4.0,
  headRollDeg: 6.0,
  gazeX: 0.0,
  gazeY: 0.0,
  // Emotion & secondary motion
  emotion: 'happy',
  emotionTint: true,
  idleLife: true,
  lookAtCam: false,
  manualMorphOverride: false,
  manualBoneMode: false,
  currMorphs: Object.fromEntries(ALL_MORPH_NAMES.map((n) => [n, 0.0])),
  targetMorphs: Object.fromEntries(ALL_MORPH_NAMES.map((n) => [n, 0.0])),
  currFaceColor: new THREE.Color(0x16e0ff),
  currEarColor: new THREE.Color(0x0caeff),
  currEmissiveGain: 2.5,
  currToggleDeg: 0.0,
  // Springy antenna state
  antX: 0.0,
  antZ: 0.0,
  antVx: 0.0,
  antVz: 0.0,
  prevVelLocal: new THREE.Vector3(),
  prevYawRate: 0.0,
  // Blink timer
  nextBlinkAt: 2.4,
  blinkStart: -10.0,
  // Demos
  patrolOn: false,
  patrolTime: 0.0,
  pickupDemoOn: false,
  pickupDemoTime: 0.0,
  // Camera & View toggles
  followOtto: true,
  showSkeleton: false,
  wireframe: false,
  studioLight: false,
};

const manualBoneDeg = new Map();
let selectedBoneName = 'Head';
const keysHeld = new Set();
let dpadCmd = null;

function updateStatusBanner() {
  if (ottoRoot && physicsReady) {
    statusEl.textContent = `Rapier3D Option B • ${bonesByName.size} bones • 120 Hz`;
  } else if (ottoRoot) {
    statusEl.textContent = 'GLB loaded, initializing Rapier3D…';
  }
}

// ============================================================================
// Stadium Track Loop & Forklift Visual Sync
// ============================================================================
const _tmpQuat = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);

function applyStadiumLugPose(node, distM) {
  let d = distM % TRACK_PERIM;
  if (d < 0) d += TRACK_PERIM;

  let y, z, rx;
  if (d < TRACK_S) {
    y = TRACK_R; z = -TRACK_H + d; rx = 0.0;
  } else if (d < TRACK_S + TRACK_A) {
    const phi = (d - TRACK_S) / TRACK_R;
    y = TRACK_R * Math.cos(phi); z = TRACK_H + TRACK_R * Math.sin(phi); rx = phi;
  } else if (d < 2.0 * TRACK_S + TRACK_A) {
    const t = d - (TRACK_S + TRACK_A);
    y = -TRACK_R; z = TRACK_H - t; rx = Math.PI;
  } else {
    const phi = Math.PI + (d - (2.0 * TRACK_S + TRACK_A)) / TRACK_R;
    y = TRACK_R * Math.cos(phi); z = -TRACK_H + TRACK_R * Math.sin(phi); rx = phi;
  }
  node.position.set(0, y, z);
  _tmpQuat.setFromAxisAngle(_axisX, rx);
  node.quaternion.copy(_tmpQuat);
}

function updateTrackVisuals(sL, sR) {
  const spL = sL / TRACK_R;
  const spR = sR / TRACK_R;
  const rwL = sL / ROAD_WHEEL_R;
  const rwR = sR / ROAD_WHEEL_R;

  for (const name of ['Sprocket_FL', 'Sprocket_RL']) {
    const b = bonesByName.get(name);
    if (b) b.rotation.set(spL, 0, 0);
  }
  for (const name of ['Sprocket_FR', 'Sprocket_RR']) {
    const b = bonesByName.get(name);
    if (b) b.rotation.set(spR, 0, 0);
  }
  for (const name of ['RoadWheel_L1', 'RoadWheel_L2', 'RoadWheel_L3']) {
    const b = bonesByName.get(name);
    if (b) b.rotation.set(rwL, 0, 0);
  }
  for (const name of ['RoadWheel_R1', 'RoadWheel_R2', 'RoadWheel_R3']) {
    const b = bonesByName.get(name);
    if (b) b.rotation.set(rwR, 0, 0);
  }
  for (let i = 0; i < lugNodesL.length; i++) {
    applyStadiumLugPose(lugNodesL[i], (i / N_LUGS) * TRACK_PERIM + sL);
  }
  for (let i = 0; i < lugNodesR.length; i++) {
    applyStadiumLugPose(lugNodesR[i], (i / N_LUGS) * TRACK_PERIM + sR);
  }
}

function forkHeightMm(alphaDeg) {
  const a = THREE.MathUtils.degToRad(alphaDeg);
  const yPivot = 70.0 - 26.0 * Math.cos(a) + 62.0 * Math.sin(a);
  return 21.05 + (yPivot - 44.0);
}

function applyForkliftBones(alphaDeg, tiltDeg) {
  const armRad = -THREE.MathUtils.degToRad(alphaDeg);
  const forkRad = THREE.MathUtils.degToRad(alphaDeg + tiltDeg);
  for (const name of ['Arm_Upper_L', 'Arm_Lower_L', 'Arm_Upper_R', 'Arm_Lower_R']) {
    const b = bonesByName.get(name);
    if (b) b.rotation.set(armRad, 0, 0);
  }
  const fc = bonesByName.get('Fork_Carriage');
  if (fc) fc.rotation.set(forkRad, 0, 0);
}

// ============================================================================
// Morph & Emotion Helpers
// ============================================================================
function setMeshMorph(name, value) {
  const v = THREE.MathUtils.clamp(value, 0, 1);
  for (const { mesh, dict } of morphMeshes) {
    const idx = dict[name];
    if (idx !== undefined) mesh.morphTargetInfluences[idx] = v;
  }
}

function syncMorphSliderUI() {
  for (const [name, ui] of morphSliders.entries()) {
    const v = state.currMorphs[name] || 0;
    ui.input.value = v.toFixed(2);
    ui.valEl.textContent = v.toFixed(2);
  }
}

function syncHeadSliderUI() {
  headYawInput.value = Math.round(state.headYawDeg);
  headYawVal.textContent = `${Math.round(state.headYawDeg)}°`;
  headPitchInput.value = Math.round(state.headPitchDeg);
  headPitchVal.textContent = `${Math.round(state.headPitchDeg)}°`;
  headRollInput.value = Math.round(state.headRollDeg);
  headRollVal.textContent = `${Math.round(state.headRollDeg)}°`;
}

function syncForkSliderUI() {
  forkLiftInput.value = state.forkLiftTarget.toFixed(1);
  forkLiftVal.textContent = `${state.forkLiftTarget.toFixed(1)}°`;
  forkTiltInput.value = state.forkTiltDeg.toFixed(1);
  forkTiltVal.textContent = `${state.forkTiltDeg.toFixed(1)}°`;
}

function setEmotion(key, applyPosture = true, isAutoReaction = false) {
  const emo = EMOTIONS[key];
  if (!emo) return;
  stopClipPlayback();
  state.manualBoneMode = false;
  state.manualMorphOverride = false;
  state.emotion = key;
  if (!isAutoReaction) {
    state.baseEmotion = key;
    state.reactTimer = 0;
  }

  for (const mn of ALL_MORPH_NAMES) {
    state.targetMorphs[mn] = emo.morphs[mn] || 0.0;
  }

  if (applyPosture) {
    state.headYawDeg = emo.head.yaw;
    state.headPitchDeg = emo.head.pitch;
    state.headRollDeg = emo.head.roll;
    syncHeadSliderUI();
    if (emo.fork !== null && !state.pickupDemoOn && !isAutoReaction) {
      state.forkLiftTarget = emo.fork;
      syncForkSliderUI();
    }
  }

  emotionPillEl.textContent = emo.label;
  for (const btn of document.querySelectorAll('#emotion-grid button')) {
    btn.classList.toggle('active', btn.dataset.emotion === key);
  }
}

function triggerAutoReaction(emoKey, durationSec = 1.1) {
  if (!state.autoReact || state.manualMorphOverride || state.pickupDemoOn) return;
  if (state.emotion !== emoKey) {
    setEmotion(emoKey, false, true);
  }
  state.reactTimer = Math.max(state.reactTimer, durationSec);
}

// ============================================================================
// Embedded glTF AnimationClip Player
// ============================================================================
function stopClipPlayback() {
  if (!activeClipAction) return;
  activeClipAction.stop();
  activeClipAction = null;
  clipPaused = false;
  document.getElementById('btn-clip-pause').textContent = 'Pause';
  for (const el of document.querySelectorAll('.clip-card')) el.classList.remove('active');
  if (ottoRoot) updateTrackVisuals(state.sL, state.sR);
}

function playGltfClip(name) {
  if (!mixer) return;
  const clip = gltfClips.find((c) => c.name === name);
  if (!clip) return;
  stopClipPlayback();
  state.patrolOn = false;
  state.pickupDemoOn = false;
  state.manualBoneMode = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');

  activeClipAction = mixer.clipAction(clip);
  activeClipAction.reset();
  activeClipAction.setLoop(THREE.LoopRepeat, Infinity);
  activeClipAction.timeScale = clipSpeed;
  activeClipAction.play();
  clipPaused = false;

  clipScrubInput.max = clip.duration.toFixed(2);
  clipScrubInput.value = '0';
  clipScrubVal.textContent = '0.00s';
  emotionPillEl.textContent = `Clip: ${name}`;
  for (const el of document.querySelectorAll('.clip-card')) {
    el.classList.toggle('active', el.dataset.clip === name);
  }
}

// ============================================================================
// Load Rigged Otto GLB + Initialize Rapier3D in Parallel
// ============================================================================
const loader = new GLTFLoader();
loader.load(
  './otto.glb',
  (gltf) => {
    ottoRoot = gltf.scene;
    scene.add(ottoRoot);

    ottoRoot.updateMatrixWorld(true);
    ottoRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if (m.name === 'glow_cyan') matFaceGlow = m;
          if (m.name === 'led_blue') matEarRings = m;
          if (m.name === 'led_red') matAntennaTip = m;
          if (m.name === 'led_green') matLedGreen = m;
          if (m.name === 'led_amber') matLedAmber = m;
          if (m.name === 'glass_smoke' || m.name === 'lens_clear') {
            m.depthWrite = false;
            m.roughness = 0.04;
            m.envMapIntensity = 0.16;
            obj.renderOrder = 4;
            obj.castShadow = false;
          }
          if (m.name === 'screen_off') {
            m.color.setHex(0x030508);
            m.roughness = 0.88;
            m.envMapIntensity = 0.08;
          }
          if (m.name === 'glow_cyan' || m.name.startsWith('led_')) {
            m.toneMapped = false;
          }
        }
        if (obj.name.startsWith('Otto_Eye') || obj.name === 'Otto_Mouth') {
          obj.renderOrder = 2;
          obj.castShadow = false;
        }
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          morphMeshes.push({ mesh: obj, dict: obj.morphTargetDictionary });
        }
      }
      if (obj.isBone) {
        bonesByName.set(obj.name, obj);
        manualBoneDeg.set(obj.name, { x: 0, y: 0, z: 0 });
      }
      if (obj.name.startsWith('TrackLug_L_')) lugNodesL.push(obj);
      if (obj.name.startsWith('TrackLug_R_')) lugNodesR.push(obj);
    });

    ottoRoot.traverse((obj) => {
      if (obj.isMesh && obj.name === 'Otto_ear_rings' && obj.material) {
        obj.material = obj.material.clone();
        matEarRings = obj.material;
      }
      if (obj.isMesh && obj.name === 'Otto_antenna_tip' && obj.material) {
        obj.material = obj.material.clone();
        matAntennaTip = obj.material;
      }
    });

    lugNodesL.sort((a, b) => a.name.localeCompare(b.name));
    lugNodesR.sort((a, b) => a.name.localeCompare(b.name));

    skeletonHelper = new THREE.SkeletonHelper(ottoRoot);
    skeletonHelper.visible = state.showSkeleton;
    scene.add(skeletonHelper);

    mixer = new THREE.AnimationMixer(ottoRoot);
    gltfClips = gltf.animations || [];

    buildClipListUI();
    buildBoneListUI();
    selectBone('Head');
    setEmotion('happy', true);
    updateTrackVisuals(0, 0);
    applyForkliftBones(0, 0);
    updateStatusBanner();
  },
  undefined,
  (err) => {
    console.error(err);
    statusEl.textContent = 'Failed to load otto.glb (serve via HTTP)';
  }
);

initPhysicsWorld().catch((err) => {
  console.error('Rapier3D init failed:', err);
  statusEl.textContent = 'Rapier3D failed to initialize';
});

// ============================================================================
// UI Construction & Event Listeners
// ============================================================================
const treadLInput = document.getElementById('tread-L');
const treadRInput = document.getElementById('tread-R');
const treadLVal = document.getElementById('tread-L-val');
const treadRVal = document.getElementById('tread-R-val');
const forkLiftInput = document.getElementById('fork-lift');
const forkLiftVal = document.getElementById('fork-lift-val');
const forkTiltInput = document.getElementById('fork-tilt');
const forkTiltVal = document.getElementById('fork-tilt-val');
const headYawInput = document.getElementById('head-yaw');
const headYawVal = document.getElementById('head-yaw-val');
const headPitchInput = document.getElementById('head-pitch');
const headPitchVal = document.getElementById('head-pitch-val');
const headRollInput = document.getElementById('head-roll');
const headRollVal = document.getElementById('head-roll-val');
const gazeXInput = document.getElementById('gaze-x');
const gazeXVal = document.getElementById('gaze-x-val');
const gazeYInput = document.getElementById('gaze-y');
const gazeYVal = document.getElementById('gaze-y-val');
const motorPowerInput = document.getElementById('motor-power');
const motorPowerVal = document.getElementById('motor-power-val');
const forkPowerInput = document.getElementById('fork-power');
const forkPowerVal = document.getElementById('fork-power-val');
const btnPatrol = document.getElementById('btn-patrol');
const btnPickupDemo = document.getElementById('btn-pickup-demo');
const btnLookCam = document.getElementById('btn-look-cam');
const clipScrubInput = document.getElementById('clip-scrub');
const clipScrubVal = document.getElementById('clip-scrub-val');

for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tab-btn')) b.classList.remove('active');
    for (const p of document.querySelectorAll('.tab-panel')) p.classList.remove('active');
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
}

const emotionGrid = document.getElementById('emotion-grid');
for (const [key, emo] of Object.entries(EMOTIONS)) {
  const btn = document.createElement('button');
  btn.dataset.emotion = key;
  btn.textContent = `${emo.key}. ${emo.label}`;
  if (key === 'happy') btn.classList.add('active');
  btn.addEventListener('click', () => setEmotion(key, true));
  emotionGrid.appendChild(btn);
}

const morphSlidersEl = document.getElementById('morph-sliders');
for (const mname of ALL_MORPH_NAMES) {
  const row = document.createElement('div');
  row.className = 'slider-row';
  const label = document.createElement('label');
  label.textContent = mname;
  label.title = mname;
  const input = document.createElement('input');
  input.type = 'range'; input.min = '0'; input.max = '1'; input.step = '0.01'; input.value = '0';
  const valEl = document.createElement('span');
  valEl.className = 'val'; valEl.textContent = '0.00';

  input.addEventListener('input', () => {
    stopClipPlayback();
    state.manualMorphOverride = true;
    const v = parseFloat(input.value);
    state.targetMorphs[mname] = v;
    state.currMorphs[mname] = v;
    valEl.textContent = v.toFixed(2);
    emotionPillEl.textContent = 'Custom Face';
  });

  row.append(label, input, valEl);
  morphSlidersEl.appendChild(row);
  morphSliders.set(mname, { input, valEl });
}

document.getElementById('btn-reset-morphs').addEventListener('click', () => {
  state.manualMorphOverride = false;
  setEmotion('happy', false);
});

document.getElementById('btn-tint').addEventListener('click', (e) => {
  state.emotionTint = !state.emotionTint;
  e.target.textContent = `LED Tint: ${state.emotionTint ? 'Mood' : 'Classic Cyan'}`;
  e.target.classList.toggle('active', state.emotionTint);
});

document.getElementById('btn-idle-life').addEventListener('click', (e) => {
  state.idleLife = !state.idleLife;
  e.target.textContent = `Idle Life: ${state.idleLife ? 'On' : 'Off'}`;
  e.target.classList.toggle('active', state.idleLife);
});

function bindPad(id, cmd) {
  const el = document.getElementById(id);
  const start = (e) => {
    e.preventDefault();
    stopClipPlayback();
    state.patrolOn = false;
    state.pickupDemoOn = false;
    btnPatrol.classList.remove('active');
    btnPickupDemo.classList.remove('active');
    dpadCmd = cmd;
    el.classList.add('active');
  };
  const end = () => {
    if (dpadCmd === cmd) dpadCmd = null;
    el.classList.remove('active');
  };
  el.addEventListener('pointerdown', start);
  window.addEventListener('pointerup', end);
  el.addEventListener('pointerleave', end);
}
bindPad('pad-fwd', 'fwd');
bindPad('pad-rev', 'rev');
bindPad('pad-left', 'left');
bindPad('pad-right', 'right');

document.getElementById('pad-stop').addEventListener('click', () => {
  dpadCmd = null;
  state.patrolOn = false;
  state.pickupDemoOn = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');
  state.treadSliderL = 0; state.treadSliderR = 0;
  treadLInput.value = '0'; treadRInput.value = '0';
  treadLVal.textContent = '0%'; treadRVal.textContent = '0%';
});

treadLInput.addEventListener('input', () => {
  stopClipPlayback();
  state.patrolOn = false; state.pickupDemoOn = false;
  btnPatrol.classList.remove('active'); btnPickupDemo.classList.remove('active');
  state.treadSliderL = parseFloat(treadLInput.value);
  treadLVal.textContent = `${Math.round(state.treadSliderL)}%`;
});

treadRInput.addEventListener('input', () => {
  stopClipPlayback();
  state.patrolOn = false; state.pickupDemoOn = false;
  btnPatrol.classList.remove('active'); btnPickupDemo.classList.remove('active');
  state.treadSliderR = parseFloat(treadRInput.value);
  treadRVal.textContent = `${Math.round(state.treadSliderR)}%`;
});

btnPatrol.addEventListener('click', () => {
  stopClipPlayback();
  state.pickupDemoOn = false; btnPickupDemo.classList.remove('active');
  state.patrolOn = !state.patrolOn;
  state.patrolTime = 0;
  btnPatrol.classList.toggle('active', state.patrolOn);
});

btnPickupDemo.addEventListener('click', () => {
  stopClipPlayback();
  state.patrolOn = false; btnPatrol.classList.remove('active');
  state.pickupDemoOn = !state.pickupDemoOn;
  btnPickupDemo.classList.toggle('active', state.pickupDemoOn);
  if (state.pickupDemoOn) {
    resetOttoPosition();
    spawnStarterArenaProps();
    state.pickupDemoTime = 0;
    setEmotion('curious', false);
  }
});

forkLiftInput.addEventListener('input', () => {
  stopClipPlayback();
  state.manualBoneMode = false;
  state.forkLiftTarget = parseFloat(forkLiftInput.value);
  forkLiftVal.textContent = `${state.forkLiftTarget.toFixed(1)}°`;
});

forkTiltInput.addEventListener('input', () => {
  stopClipPlayback();
  state.manualBoneMode = false;
  state.forkTiltDeg = parseFloat(forkTiltInput.value);
  forkTiltVal.textContent = `${state.forkTiltDeg.toFixed(1)}°`;
});

for (const btn of document.querySelectorAll('button[data-fork]')) {
  btn.addEventListener('click', () => {
    stopClipPlayback();
    state.manualBoneMode = false;
    state.forkLiftTarget = parseFloat(btn.dataset.fork);
    syncForkSliderUI();
  });
}

// Physics Sandbox Controls
document.getElementById('btn-right-otto').addEventListener('click', () => {
  if (!ottoBody) return;
  const p = ottoBody.translation();
  buildOttoPhysicsAssembly(
    THREE.MathUtils.clamp(p.x * INV_SCALE, -0.58, 0.58),
    THREE.MathUtils.clamp(p.z * INV_SCALE, -0.58, 0.58),
    state.heading
  );
  setEmotion('happy', false);
});

document.getElementById('btn-reset-arena').addEventListener('click', () => {
  resetOttoPosition();
  spawnStarterArenaProps();
});

function dropRandomDodecahedronNearOtto() {
  const rx = THREE.MathUtils.clamp(state.x + (Math.random() - 0.5) * 0.24, -0.56, 0.56);
  const rz = THREE.MathUtils.clamp(state.z + 0.14 + (Math.random() - 0.5) * 0.14, -0.56, 0.56);
  const rad = 0.016 + Math.random() * 0.007;
  spawnDodecahedron(rx, 0.18 + Math.random() * 0.08, rz, rad);
}

document.getElementById('btn-spawn-one').addEventListener('click', dropRandomDodecahedronNearOtto);
document.getElementById('btn-spawn-five').addEventListener('click', () => {
  for (let i = 0; i < 5; i++) dropRandomDodecahedronNearOtto();
});
document.getElementById('btn-spawn-pyramid').addEventListener('click', spawnDodecPyramidInFront);

document.getElementById('btn-auto-react').addEventListener('click', (e) => {
  state.autoReact = !state.autoReact;
  e.target.textContent = `Auto Mood: ${state.autoReact ? 'On' : 'Off'}`;
  e.target.classList.toggle('active', state.autoReact);
});

motorPowerInput.addEventListener('input', () => {
  const pct = parseFloat(motorPowerInput.value);
  state.motorPower = pct / 100.0;
  motorPowerVal.textContent = `${Math.round(pct)}%`;
});

forkPowerInput.addEventListener('input', () => {
  const pct = parseFloat(forkPowerInput.value);
  state.forkPower = pct / 100.0;
  forkPowerVal.textContent = `${Math.round(pct)}%`;
});

for (const btn of document.querySelectorAll('button[data-mass]')) {
  btn.addEventListener('click', () => {
    state.massPreset = btn.dataset.mass;
    for (const b of document.querySelectorAll('button[data-mass]')) {
      b.classList.toggle('active', b.dataset.mass === state.massPreset);
    }
    updatePropMasses();
  });
}

headYawInput.addEventListener('input', () => {
  stopClipPlayback();
  state.lookAtCam = false; btnLookCam.classList.remove('active');
  state.headYawDeg = parseFloat(headYawInput.value);
  headYawVal.textContent = `${Math.round(state.headYawDeg)}°`;
});
headPitchInput.addEventListener('input', () => {
  stopClipPlayback();
  state.lookAtCam = false; btnLookCam.classList.remove('active');
  state.headPitchDeg = parseFloat(headPitchInput.value);
  headPitchVal.textContent = `${Math.round(state.headPitchDeg)}°`;
});
headRollInput.addEventListener('input', () => {
  stopClipPlayback();
  state.headRollDeg = parseFloat(headRollInput.value);
  headRollVal.textContent = `${Math.round(state.headRollDeg)}°`;
});
gazeXInput.addEventListener('input', () => {
  state.gazeX = parseFloat(gazeXInput.value);
  gazeXVal.textContent = state.gazeX.toFixed(2);
});
gazeYInput.addEventListener('input', () => {
  state.gazeY = parseFloat(gazeYInput.value);
  gazeYVal.textContent = state.gazeY.toFixed(2);
});
btnLookCam.addEventListener('click', () => {
  state.lookAtCam = !state.lookAtCam;
  btnLookCam.classList.toggle('active', state.lookAtCam);
});

document.getElementById('btn-reset-pos').addEventListener('click', resetOttoPosition);

function resetOttoPosition() {
  state.x = 0; state.y = 0; state.z = 0; state.heading = 0;
  state.vL = 0; state.vR = 0;
  state.treadSliderL = 0; state.treadSliderR = 0;
  treadLInput.value = '0'; treadRInput.value = '0';
  treadLVal.textContent = '0%'; treadRVal.textContent = '0%';
  state.forkLiftTarget = 0;
  state.forkTiltDeg = 0;
  syncForkSliderUI();
  if (physicsReady) {
    buildOttoPhysicsAssembly(0, 0, 0);
  }
}

// Clips UI
function buildClipListUI() {
  const el = document.getElementById('clip-list');
  el.innerHTML = '';
  for (const clip of gltfClips) {
    const card = document.createElement('div');
    card.className = 'clip-card';
    card.dataset.clip = clip.name;
    card.innerHTML = `<span>${clip.name}</span><span class="meta">${clip.duration.toFixed(1)}s • ${clip.tracks.length} trk</span>`;
    card.addEventListener('click', () => playGltfClip(clip.name));
    el.appendChild(card);
  }
}

document.getElementById('btn-clip-stop').addEventListener('click', () => {
  stopClipPlayback();
  setEmotion(state.baseEmotion, false);
});
document.getElementById('btn-clip-pause').addEventListener('click', (e) => {
  if (!activeClipAction) return;
  clipPaused = !clipPaused;
  activeClipAction.paused = clipPaused;
  e.target.textContent = clipPaused ? 'Resume' : 'Pause';
});
for (const btn of document.querySelectorAll('button[data-clip-speed]')) {
  btn.addEventListener('click', () => {
    clipSpeed = parseFloat(btn.dataset.clipSpeed);
    if (activeClipAction) activeClipAction.timeScale = clipSpeed;
    for (const b of document.querySelectorAll('button[data-clip-speed]')) b.classList.remove('active');
    btn.classList.add('active');
  });
}
clipScrubInput.addEventListener('input', () => {
  if (!activeClipAction) return;
  const t = parseFloat(clipScrubInput.value);
  activeClipAction.time = t;
  clipScrubVal.textContent = `${t.toFixed(2)}s`;
  mixer.update(0);
});

// Bone Inspector UI
const boneListEl = document.getElementById('bone-list');
const boneFilterEl = document.getElementById('bone-filter');
const selectedBoneLabel = document.getElementById('selected-bone-label');
const boneRx = document.getElementById('bone-rx');
const boneRy = document.getElementById('bone-ry');
const boneRz = document.getElementById('bone-rz');
const boneRxVal = document.getElementById('bone-rx-val');
const boneRyVal = document.getElementById('bone-ry-val');
const boneRzVal = document.getElementById('bone-rz-val');

function buildBoneListUI() {
  document.getElementById('bone-count').textContent = bonesByName.size;
  const filter = boneFilterEl.value.trim().toLowerCase();
  boneListEl.innerHTML = '';
  for (const name of bonesByName.keys()) {
    if (filter && !name.toLowerCase().includes(filter)) continue;
    const item = document.createElement('div');
    item.className = 'bone-item' + (name === selectedBoneName ? ' active' : '');
    item.dataset.bone = name;
    const span = document.createElement('span');
    span.textContent = name;
    const badge = document.createElement('span');
    badge.className = 'dirty';
    item.append(span, badge);
    item.addEventListener('click', () => selectBone(name));
    boneListEl.appendChild(item);
    updateBoneDirty(name);
  }
}

function updateBoneDirty(name) {
  const item = boneListEl.querySelector(`.bone-item[data-bone="${CSS.escape(name)}"]`);
  if (!item) return;
  const d = manualBoneDeg.get(name);
  const dirty = d && (Math.abs(d.x) > 0.5 || Math.abs(d.y) > 0.5 || Math.abs(d.z) > 0.5);
  const badge = item.querySelector('.dirty');
  if (badge) badge.textContent = dirty ? '●' : '';
}

function selectBone(name) {
  if (!bonesByName.has(name)) return;
  selectedBoneName = name;
  selectedBoneLabel.textContent = name;
  for (const item of boneListEl.querySelectorAll('.bone-item')) {
    item.classList.toggle('active', item.dataset.bone === name);
  }
  const d = manualBoneDeg.get(name) || { x: 0, y: 0, z: 0 };
  boneRx.value = Math.round(d.x); boneRxVal.textContent = `${Math.round(d.x)}°`;
  boneRy.value = Math.round(d.y); boneRyVal.textContent = `${Math.round(d.y)}°`;
  boneRz.value = Math.round(d.z); boneRzVal.textContent = `${Math.round(d.z)}°`;
}

boneFilterEl.addEventListener('input', buildBoneListUI);
for (const sl of [boneRx, boneRy, boneRz]) {
  sl.addEventListener('input', () => {
    stopClipPlayback();
    state.manualBoneMode = true;
    const dx = parseFloat(boneRx.value);
    const dy = parseFloat(boneRy.value);
    const dz = parseFloat(boneRz.value);
    boneRxVal.textContent = `${Math.round(dx)}°`;
    boneRyVal.textContent = `${Math.round(dy)}°`;
    boneRzVal.textContent = `${Math.round(dz)}°`;
    manualBoneDeg.set(selectedBoneName, { x: dx, y: dy, z: dz });
    const b = bonesByName.get(selectedBoneName);
    if (b) {
      b.rotation.set(
        THREE.MathUtils.degToRad(dx),
        THREE.MathUtils.degToRad(dy),
        THREE.MathUtils.degToRad(dz)
      );
    }
    updateBoneDirty(selectedBoneName);
  });
}

document.getElementById('btn-reset-one-bone').addEventListener('click', () => {
  manualBoneDeg.set(selectedBoneName, { x: 0, y: 0, z: 0 });
  const b = bonesByName.get(selectedBoneName);
  if (b) b.rotation.set(0, 0, 0);
  selectBone(selectedBoneName);
  updateBoneDirty(selectedBoneName);
});

document.getElementById('btn-reset-bones').addEventListener('click', () => {
  state.manualBoneMode = false;
  for (const [name, b] of bonesByName.entries()) {
    manualBoneDeg.set(name, { x: 0, y: 0, z: 0 });
    b.rotation.set(0, 0, 0);
    updateBoneDirty(name);
  }
  selectBone(selectedBoneName);
});

// Camera Presets
const CAM_OFFSETS = {
  hero:  { pos: [ 0.34, 0.28,  0.50], target: [0.00, 0.060,  0.14] },
  front: { pos: [ 0.00, 0.12,  0.34], target: [0.00, 0.092,  0.02] },
  side:  { pos: [ 0.32, 0.10,  0.02], target: [0.00, 0.055,  0.02] },
  fork:  { pos: [ 0.20, 0.12,  0.24], target: [0.00, 0.045,  0.07] },
  rear:  { pos: [-0.15, 0.17, -0.28], target: [0.00, 0.072, -0.01] },
  top:   { pos: [ 0.00, 0.72,  0.20], target: [0.00, 0.040,  0.08] },
};

function setCameraView(viewKey) {
  const v = CAM_OFFSETS[viewKey];
  if (!v) return;
  const ch = Math.cos(state.heading);
  const sh = Math.sin(state.heading);
  const rotLocal = ([lx, ly, lz]) => [
    state.x + lx * ch + lz * sh,
    ly,
    state.z - lx * sh + lz * ch,
  ];
  camera.position.set(...rotLocal(v.pos));
  controls.target.set(...rotLocal(v.target));
  controls.update();
  for (const b of document.querySelectorAll('#cam-bar button[data-cam]')) {
    b.classList.toggle('active', b.dataset.cam === viewKey);
  }
}

for (const btn of document.querySelectorAll('#cam-bar button[data-cam]')) {
  btn.addEventListener('click', () => setCameraView(btn.dataset.cam));
}

document.getElementById('btn-follow').addEventListener('click', (e) => {
  state.followOtto = !state.followOtto;
  e.target.textContent = `Follow: ${state.followOtto ? 'On' : 'Off'}`;
  e.target.classList.toggle('active', state.followOtto);
});

document.getElementById('btn-colliders').addEventListener('click', (e) => {
  state.showColliders = !state.showColliders;
  debugLinesMesh.visible = state.showColliders;
  e.target.textContent = `Colliders: ${state.showColliders ? 'On' : 'Off'}`;
  e.target.classList.toggle('active', state.showColliders);
});

document.getElementById('btn-skeleton').addEventListener('click', (e) => {
  state.showSkeleton = !state.showSkeleton;
  if (skeletonHelper) skeletonHelper.visible = state.showSkeleton;
  e.target.textContent = `Skeleton: ${state.showSkeleton ? 'On' : 'Off'}`;
  e.target.classList.toggle('active', state.showSkeleton);
});

document.getElementById('btn-wireframe').addEventListener('click', (e) => {
  state.wireframe = !state.wireframe;
  e.target.classList.toggle('active', state.wireframe);
  if (ottoRoot) {
    ottoRoot.traverse((o) => {
      if (o.isMesh && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.wireframe = state.wireframe;
      }
    });
  }
});

document.getElementById('btn-light').addEventListener('click', (e) => {
  state.studioLight = !state.studioLight;
  e.target.textContent = `Light: ${state.studioLight ? 'Studio' : 'Lab'}`;
  e.target.classList.toggle('active', state.studioLight);
  if (state.studioLight) {
    scene.background.setHex(0x1b222d);
    scene.fog.color.setHex(0x1b222d);
    keyLight.color.setHex(0xfff8ee); keyLight.intensity = 2.6;
    fillLight.color.setHex(0xc8ddf6); fillLight.intensity = 1.15;
    rimLight.color.setHex(0xdbeafe); rimLight.intensity = 1.1;
    hemiLight.intensity = 0.78;
  } else {
    scene.background.setHex(0x0b1018);
    scene.fog.color.setHex(0x0b1018);
    keyLight.color.setHex(0xfff1de); keyLight.intensity = 2.35;
    fillLight.color.setHex(0x66c4ff); fillLight.intensity = 0.85;
    rimLight.color.setHex(0xa8c8ff); rimLight.intensity = 0.65;
    hemiLight.intensity = 0.55;
  }
});

document.getElementById('btn-reset-all').addEventListener('click', () => {
  stopClipPlayback();
  state.patrolOn = false; state.pickupDemoOn = false;
  state.manualBoneMode = false; state.manualMorphOverride = false;
  state.lookAtCam = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');
  btnLookCam.classList.remove('active');
  state.gazeX = 0; state.gazeY = 0;
  gazeXInput.value = '0'; gazeXVal.textContent = '0.00';
  gazeYInput.value = '0'; gazeYVal.textContent = '0.00';
  resetOttoPosition();
  spawnStarterArenaProps();
  setEmotion('happy', true);
  setCameraView('hero');
});

document.getElementById('btn-copy-state').addEventListener('click', async (e) => {
  const payload = JSON.stringify({
    position: [Number(state.x.toFixed(4)), Number(state.y.toFixed(4)), Number(state.z.toFixed(4))],
    headingDeg: Number(THREE.MathUtils.radToDeg(state.heading).toFixed(1)),
    emotion: state.emotion,
    forkLiftDeg: Number(state.forkLiftDeg.toFixed(1)),
    forkTiltDeg: Number(state.forkTiltDeg.toFixed(1)),
    props: dynamicProps.length,
    massPreset: state.massPreset,
  }, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    const orig = e.target.textContent;
    e.target.textContent = 'Copied!';
    setTimeout(() => { e.target.textContent = orig; }, 1200);
  } catch {
    console.log(payload);
  }
});

// Keyboard Controls
const EMO_KEYS = Object.entries(EMOTIONS).reduce((acc, [k, v]) => { acc[v.key] = k; return acc; }, {});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k)) {
    e.preventDefault();
    stopClipPlayback();
    state.patrolOn = false; state.pickupDemoOn = false;
    btnPatrol.classList.remove('active'); btnPickupDemo.classList.remove('active');
    keysHeld.add(k);
  } else if (EMO_KEYS[k]) {
    setEmotion(EMO_KEYS[k], true);
  } else if (e.code === 'Space') {
    e.preventDefault();
    dropRandomDodecahedronNearOtto();
  } else if (k === 'r') {
    resetOttoPosition();
  }
});
window.addEventListener('keyup', (e) => keysHeld.delete(e.key.toLowerCase()));

window.addEventListener('resize', () => {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

// ============================================================================
// Autonomous Demos (running 100% through Option B Rapier Physics!)
// ============================================================================
function evaluatePatrol(t) {
  const cycle = t % 12.0;
  let uL = 0.58, uR = 0.58;
  if (cycle < 2.2) { uL = 0.65; uR = 0.65; }
  else if (cycle < 5.6) { uL = 0.15; uR = 0.85; }
  else if (cycle < 7.2) { uL = 0.65; uR = 0.65; }
  else if (cycle < 10.6) { uL = 0.85; uR = 0.15; }
  else { uL = -0.55; uR = 0.55; }
  return [uL * MAX_TREAD_SPEED, uR * MAX_TREAD_SPEED];
}

function evaluatePickupDemo(t) {
  // Real physics push & scoop showcase!
  //   0.0 - 1.0s : Lower fork to floor (-20 deg), look curiously
  //   1.0 - 3.6s : Drive forward bulldozing & scooping the dodecahedron cluster!
  //   3.6 - 5.2s : Cradle fork back (-12 deg) & lift high (+48 deg) -> Excited!
  //   5.2 - 7.8s : Proud spin on treads!
  //   7.8 - 9.2s : Tip fork forward (+18 deg) to dump cargo!
  //   9.2 - 11.0s: Reverse back & settle to Happy!
  let vL = 0, vR = 0;
  if (t < 1.0) {
    state.forkLiftTarget = -15.5;
    state.forkTiltDeg = 0;
    state.headPitchDeg = 8;
    state.headRollDeg = 12;
  } else if (t < 3.4) {
    state.forkLiftTarget = -15.5;
    state.forkTiltDeg = -2;
    vL = 0.14; vR = 0.14;
    if (t > 1.7 && state.emotion !== 'grumpy') setEmotion('grumpy', false);
  } else if (t < 5.2) {
    state.forkLiftTarget = 50.0;
    state.forkTiltDeg = -14;
    if (state.emotion !== 'excited') setEmotion('excited', false);
    state.headPitchDeg = -10;
  } else if (t < 7.8) {
    state.forkLiftTarget = 50.0;
    state.forkTiltDeg = -14;
    vL = -0.10; vR = 0.10;
  } else if (t < 9.2) {
    state.forkLiftTarget = 30.0;
    state.forkTiltDeg = 20;
    state.headPitchDeg = 10;
  } else if (t < 10.8) {
    state.forkLiftTarget = 0.0;
    state.forkTiltDeg = 0;
    vL = -0.12; vR = -0.12;
    if (state.emotion !== 'happy') setEmotion('happy', false);
  } else {
    state.pickupDemoOn = false;
    btnPickupDemo.classList.remove('active');
    setEmotion('happy', true);
  }
  syncForkSliderUI();
  return [vL, vR];
}

function computeDesiredTreadSpeeds(dt) {
  if (state.pickupDemoOn) {
    state.pickupDemoTime += dt;
    return evaluatePickupDemo(state.pickupDemoTime);
  }
  if (state.patrolOn) {
    state.patrolTime += dt;
    return evaluatePatrol(state.patrolTime);
  }

  let fwd = 0, turn = 0;
  if (keysHeld.has('w') || keysHeld.has('arrowup') || dpadCmd === 'fwd') fwd += 1;
  if (keysHeld.has('s') || keysHeld.has('arrowdown') || dpadCmd === 'rev') fwd -= 1;
  if (keysHeld.has('a') || keysHeld.has('arrowleft') || dpadCmd === 'left') turn += 1;
  if (keysHeld.has('d') || keysHeld.has('arrowright') || dpadCmd === 'right') turn -= 1;

  if (fwd !== 0 || turn !== 0) {
    const uL = THREE.MathUtils.clamp(fwd - turn * 0.72, -1, 1);
    const uR = THREE.MathUtils.clamp(fwd + turn * 0.72, -1, 1);
    return [uL * MAX_TREAD_SPEED, uR * MAX_TREAD_SPEED];
  }
  return [
    (state.treadSliderL / 100.0) * MAX_TREAD_SPEED,
    (state.treadSliderR / 100.0) * MAX_TREAD_SPEED,
  ];
}

// ============================================================================
// Option B Physics Substep (120 Hz)
// ============================================================================
const _qOtto = new THREE.Quaternion();
const _qArm = new THREE.Quaternion();
const _qFork = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _linvel = new THREE.Vector3();
const _angvel = new THREE.Vector3();

function signedAngleX(qParent, qChild) {
  _qRel.copy(qParent).invert().multiply(qChild).normalize();
  return 2.0 * Math.atan2(_qRel.x, _qRel.w);
}

function stepPhysicsOnce(desVL, desVR) {
  if (!world || !ottoBody || !armLinkBody || !forkBody) return;

  const r = ottoBody.rotation();
  _qOtto.set(r.x, r.y, r.z, r.w);
  _fwd.set(0, 0, 1).applyQuaternion(_qOtto);
  _right.set(1, 0, 0).applyQuaternion(_qOtto);
  _up.set(0, 1, 0).applyQuaternion(_qOtto);

  const lv = ottoBody.linvel();
  const av = ottoBody.angvel();
  _linvel.set(lv.x, lv.y, lv.z);
  _angvel.set(av.x, av.y, av.z);

  // Per-track ground contact detection via short downward rays under each track
  const op = ottoBody.translation();
  const rayDir = { x: -_up.x, y: -_up.y, z: -_up.z };
  const trackRayMask = makeGroups(GRP_OTTO_BODY, GRP_WORLD | GRP_PROPS);
  let groundedL = false;
  let groundedR = false;
  if (_up.y > 0.55) {
    for (const side of [1, -1]) {
      const origin = new THREE.Vector3(side * 0.050, 0.020, 0).applyQuaternion(_qOtto);
      const ray = new RAPIER.Ray(
        { x: op.x + origin.x * PHYS_SCALE, y: op.y + origin.y * PHYS_SCALE, z: op.z + origin.z * PHYS_SCALE },
        rayDir
      );
      const hit = world.castRay(ray, 0.028 * PHYS_SCALE, true, undefined, trackRayMask);
      if (hit !== null) {
        if (side > 0) groundedL = true;
        else groundedR = true;
      }
    }
  }
  const tractionFrac = (groundedL ? 0.5 : 0.0) + (groundedR ? 0.5 : 0.0);

  // Differential Tank Drive Motor Forces & Torques (Option B!)
  const vFwd = _linvel.dot(_fwd);
  const vLat = _linvel.dot(_right);
  const wYaw = _angvel.dot(_up);

  const vCmd = 0.5 * (desVL + desVR) * PHYS_SCALE;
  const wCmd = (desVR - desVL) / TRACK_GAUGE;

  if (tractionFrac > 0.0) {
    const mass = ottoBody.mass();
    const fMax = 115.0 * state.motorPower * tractionFrac;
    const fFwd = THREE.MathUtils.clamp((vCmd - vFwd) * mass * 52.0, -fMax, fMax);

    // Lateral track grip (prevents sideways skid like real rubber treads)
    const fLatMax = 110.0 * state.motorPower * tractionFrac;
    const fLat = THREE.MathUtils.clamp(-vLat * mass * 36.0, -fLatMax, fLatMax);

    const impX = (_fwd.x * fFwd + _right.x * fLat) * FIXED_DT;
    const impY = (_fwd.y * fFwd + _right.y * fLat) * FIXED_DT;
    const impZ = (_fwd.z * fFwd + _right.z * fLat) * FIXED_DT;
    ottoBody.applyImpulse({ x: impX, y: impY, z: impZ }, true);

    // Differential steering yaw torque
    const tauMax = 58.0 * state.motorPower * tractionFrac;
    const tauYaw = THREE.MathUtils.clamp((wCmd - wYaw) * 6.5, -tauMax, tauMax);
    ottoBody.applyTorqueImpulse(
      { x: _up.x * tauYaw * FIXED_DT, y: _up.y * tauYaw * FIXED_DT, z: _up.z * tauYaw * FIXED_DT },
      true
    );
  }

  // Motorized Parallel-Link Forklift Joints (transmits real load weight & push forces back into Otto!)
  const ar = armLinkBody.rotation();
  _qArm.set(ar.x, ar.y, ar.z, ar.w);
  const actualShoulderRad = signedAngleX(_qOtto, _qArm); // = -alpha_actual

  const targetShoulderRad = -THREE.MathUtils.degToRad(state.forkLiftTarget);
  const targetWristRad = -actualShoulderRad + THREE.MathUtils.degToRad(state.forkTiltDeg);

  // AccelerationBased implicit spring-damper servo motors scaled by Fork Strength slider
  // (Crisp ~1.5 deg empty precision while heavy 260g loads visibly flex/dip Otto's nose!)
  shoulderJoint.configureMotorPosition(targetShoulderRad, 44000.0 * state.forkPower, 560.0 * state.forkPower);
  wristJoint.configureMotorPosition(targetWristRad, 12000.0 * state.forkPower, 220.0 * state.forkPower);

  world.step();

  // Read back real motion to drive zero-slip track lugs (+ slight slip when pushing hard!)
  const lvAfter = ottoBody.linvel();
  const avAfter = ottoBody.angvel();
  const rAfter = ottoBody.rotation();
  _qOtto.set(rAfter.x, rAfter.y, rAfter.z, rAfter.w);
  _fwd.set(0, 0, 1).applyQuaternion(_qOtto);
  _up.set(0, 1, 0).applyQuaternion(_qOtto);
  const vFwdReal = (lvAfter.x * _fwd.x + lvAfter.y * _fwd.y + lvAfter.z * _fwd.z) * INV_SCALE;
  const wYawReal = avAfter.x * _up.x + avAfter.y * _up.y + avAfter.z * _up.z;

  const actualVL = vFwdReal - 0.5 * wYawReal * TRACK_GAUGE;
  const actualVR = vFwdReal + 0.5 * wYawReal * TRACK_GAUGE;

  // Blend 15% commanded wheel-slip when pushing hard so treads visibly churn against heavy piles
  state.vL = actualVL + 0.15 * (desVL - actualVL);
  state.vR = actualVR + 0.15 * (desVR - actualVR);
  state.sL += state.vL * FIXED_DT;
  state.sR += state.vR * FIXED_DT;
}

// ============================================================================
// Main Frame Update (Sync Physics -> Rig + Secondary Motion + Reactions)
// ============================================================================
const clock = new THREE.Clock();
let simTime = 0;
const _colorTmp = new THREE.Color();
const _worldTmp = new THREE.Vector3();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');

function updatePhysicsDebugLines() {
  if (!state.showColliders || !world) return;
  const { vertices, colors } = world.debugRender();
  const scaled = new Float32Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) {
    scaled[i] = vertices[i] * INV_SCALE;
  }
  debugLinesGeo.setAttribute('position', new THREE.BufferAttribute(scaled, 3));
  debugLinesGeo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  debugLinesGeo.computeBoundingSphere();
}

function stepLiveActor(dt) {
  if (!ottoRoot || !physicsReady || !ottoBody) return;

  if (keysHeld.has('q')) {
    state.forkLiftTarget = THREE.MathUtils.clamp(state.forkLiftTarget - 48 * dt, -16, 70);
    syncForkSliderUI();
  }
  if (keysHeld.has('e')) {
    state.forkLiftTarget = THREE.MathUtils.clamp(state.forkLiftTarget + 48 * dt, -21, 70);
    syncForkSliderUI();
  }

  const [desVL, desVR] = computeDesiredTreadSpeeds(dt);
  const prevX = state.x;
  const prevZ = state.z;

  // Step Rapier at fixed 120 Hz
  physicsAccum = Math.min(physicsAccum + dt, 0.05);
  while (physicsAccum >= FIXED_DT) {
    stepPhysicsOnce(desVL, desVR);
    physicsAccum -= FIXED_DT;
  }

  // Sync Otto's dynamic root transform (full 3D position + real pitch/roll/yaw!)
  const op = ottoBody.translation();
  const or = ottoBody.rotation();
  state.x = op.x * INV_SCALE;
  state.y = op.y * INV_SCALE;
  state.z = op.z * INV_SCALE;
  _qOtto.set(or.x, or.y, or.z, or.w);
  _eulerTmp.setFromQuaternion(_qOtto, 'YXZ');
  state.heading = _eulerTmp.y;

  ottoRoot.position.set(state.x, state.y, state.z);
  ottoRoot.quaternion.copy(_qOtto);

  // Sync every dynamic dodecahedron & crate mesh from Rapier!
  for (const pr of dynamicProps) {
    const t = pr.body.translation();
    const rq = pr.body.rotation();
    pr.mesh.position.set(t.x * INV_SCALE, t.y * INV_SCALE, t.z * INV_SCALE);
    pr.mesh.quaternion.set(rq.x, rq.y, rq.z, rq.w);
  }

  updatePhysicsDebugLines();

  // Follow camera tracks Otto's X/Z travel smoothly
  if (state.followOtto) {
    const dx = state.x - prevX;
    const dz = state.z - prevZ;
    if (Math.abs(dx) > 1e-7 || Math.abs(dz) > 1e-7) {
      camera.position.x += dx;
      camera.position.z += dz;
      controls.target.x += dx;
      controls.target.z += dz;
    }
  }

  if (state.manualBoneMode) {
    updateTrackVisuals(state.sL, state.sR);
    return;
  }

  updateTrackVisuals(state.sL, state.sR);

  // Sync visual 4-bar forklift bones from ACTUAL simulated joint angles!
  const ar = armLinkBody.rotation();
  const fr = forkBody.rotation();
  _qArm.set(ar.x, ar.y, ar.z, ar.w);
  _qFork.set(fr.x, fr.y, fr.z, fr.w);
  const actualAlphaDeg = -THREE.MathUtils.radToDeg(signedAngleX(_qOtto, _qArm));
  const actualCarriageTiltDeg = THREE.MathUtils.radToDeg(signedAngleX(_qOtto, _qFork));
  state.forkLiftDeg = actualAlphaDeg;
  state.forkTiltActual = actualCarriageTiltDeg;
  applyForkliftBones(actualAlphaDeg, actualCarriageTiltDeg);

  // Compute real local velocity & impact acceleration for antenna whip + auto mood reactions!
  const lv = ottoBody.linvel();
  const av = ottoBody.angvel();
  const invQ = _qRel.copy(_qOtto).invert();
  const velLocal = _worldTmp.set(lv.x * INV_SCALE, lv.y * INV_SCALE, lv.z * INV_SCALE).applyQuaternion(invQ);
  const accelZ = (velLocal.z - state.prevVelLocal.z) / Math.max(dt, 1e-3);
  const accelX = (velLocal.x - state.prevVelLocal.x) / Math.max(dt, 1e-3);
  state.prevVelLocal.copy(velLocal);

  const yawRate = av.y;
  const accelYaw = (yawRate - state.prevYawRate) / Math.max(dt, 1e-3);
  state.prevYawRate = yawRate;

  // Auto emotional reactions to real physics events!
  const impactMag = Math.hypot(accelX, accelZ);
  const cmdFwd = 0.5 * (desVL + desVR);
  const pushingHard = Math.abs(cmdFwd) > 0.08 && Math.abs(velLocal.z) < Math.abs(cmdFwd) * 0.45;
  if (pushingHard) state.pushStrainTime += dt;
  else state.pushStrainTime = Math.max(0, state.pushStrainTime - dt * 2.0);

  if (state.autoReact && !state.pickupDemoOn && !state.manualMorphOverride) {
    if (impactMag > 4.2) {
      triggerAutoReaction('surprised', 0.9);
    } else if (state.pushStrainTime > 0.45) {
      triggerAutoReaction('grumpy', 0.55);
    }
    if (state.reactTimer > 0) {
      state.reactTimer -= dt;
      if (state.reactTimer <= 0 && state.emotion !== state.baseEmotion) {
        setEmotion(state.baseEmotion, false, true);
      }
    }
  }

  // Chassis subtle idle breathing (pure physics handles real pitch/roll on the root!)
  const emo = EMOTIONS[state.emotion] || EMOTIONS.happy;
  const life = state.idleLife ? 1.0 : 0.0;
  const breath = Math.sin(simTime * (emo.sleepyBreath ? 1.15 : 2.3));
  const chassis = bonesByName.get('Chassis');
  if (chassis) {
    const emoRoll = life * THREE.MathUtils.degToRad(emo.chassisBob * 0.5 * Math.sin(simTime * emo.antennaFreq * 0.8));
    chassis.rotation.set(0, 0, emoRoll);
  }

  // Neck, Head & Gaze
  let yawDeg = state.headYawDeg;
  let pitchDeg = state.headPitchDeg;
  let rollDeg = state.headRollDeg;
  let gazeX = state.gazeX;
  let gazeY = state.gazeY;

  if (state.lookAtCam) {
    const headPos = new THREE.Vector3(state.x, state.y + 0.115, state.z);
    const toCam = _worldTmp.copy(camera.position).sub(headPos).applyQuaternion(invQ);
    const angYaw = THREE.MathUtils.radToDeg(Math.atan2(toCam.x, Math.max(0.05, toCam.z)));
    const angPitch = THREE.MathUtils.radToDeg(-Math.atan2(toCam.y, Math.hypot(toCam.x, toCam.z)));
    yawDeg = THREE.MathUtils.clamp(angYaw * 0.72, -62, 62);
    pitchDeg = THREE.MathUtils.clamp(angPitch * 0.72, -26, 26);
    gazeX = THREE.MathUtils.clamp((angYaw - yawDeg) / 28.0, -1, 1);
    gazeY = THREE.MathUtils.clamp((-angPitch + pitchDeg) / 22.0, -1, 1);
  } else if (Math.abs(yawRate) > 0.15) {
    yawDeg = THREE.MathUtils.clamp(yawDeg + yawRate * 10.0, -65, 65);
  }

  const idleYaw = life * (state.emotion === 'curious' ? 9.0 * Math.sin(simTime * 1.4) : 2.2 * Math.sin(simTime * 0.9));
  const idlePitch = life * (emo.sleepyBreath ? 4.0 * breath : 1.5 * breath);
  const idleRoll = life * (state.emotion === 'excited' ? 5.0 * Math.sin(simTime * 4.2) : 1.6 * Math.cos(simTime * 1.1));

  const neckBone = bonesByName.get('Neck_Yaw');
  if (neckBone) neckBone.rotation.set(0, THREE.MathUtils.degToRad(yawDeg + idleYaw), 0);
  const headBone = bonesByName.get('Head');
  if (headBone) {
    headBone.rotation.set(
      THREE.MathUtils.degToRad(pitchDeg + idlePitch),
      0,
      THREE.MathUtils.degToRad(rollDeg + idleRoll)
    );
  }

  state.currToggleDeg = THREE.MathUtils.lerp(state.currToggleDeg, emo.toggle || 0, 1.0 - Math.exp(-9 * dt));
  const toggleBone = bonesByName.get('Toggle_Lever');
  if (toggleBone) toggleBone.rotation.set(THREE.MathUtils.degToRad(state.currToggleDeg), 0, 0);

  // Spring-Damper Antenna driven by REAL physics impacts & acceleration!
  const kSpring = 48.0;
  const cDamp = 6.0;
  const targetAntX = THREE.MathUtils.clamp(-accelZ * 0.16 - velLocal.z * 0.7, -0.45, 0.45);
  const targetAntZ = THREE.MathUtils.clamp(accelX * 0.14 + accelYaw * 0.03 + yawRate * 0.06, -0.45, 0.45)
    + life * THREE.MathUtils.degToRad(emo.antennaAmp * Math.sin(simTime * emo.antennaFreq));
  state.antVx += ((targetAntX - state.antX) * kSpring - state.antVx * cDamp) * dt;
  state.antVz += ((targetAntZ - state.antZ) * kSpring - state.antVz * cDamp) * dt;
  state.antX += state.antVx * dt;
  state.antZ += state.antVz * dt;
  const antBone = bonesByName.get('Antenna');
  if (antBone) antBone.rotation.set(state.antX, 0, state.antZ);

  // Smooth OLED Face Morph Blending + Natural Blinks + Eye Gaze
  let blinkAdd = 0.0;
  if (state.idleLife && !state.manualMorphOverride && state.emotion !== 'sleepy' && state.emotion !== 'excited') {
    if (simTime >= state.nextBlinkAt) {
      state.blinkStart = simTime;
      state.nextBlinkAt = simTime + 2.4 + Math.random() * 2.8;
    }
    const bt = simTime - state.blinkStart;
    if (bt >= 0 && bt < 0.19) blinkAdd = Math.sin((bt / 0.19) * Math.PI);
  }

  const mLerp = 1.0 - Math.exp(-11.0 * dt);
  for (const mn of ALL_MORPH_NAMES) {
    state.currMorphs[mn] = THREE.MathUtils.lerp(state.currMorphs[mn], state.targetMorphs[mn], mLerp);
    let val = state.currMorphs[mn];
    if ((mn === 'eyeBlink_L' || mn === 'eyeBlink_R') && blinkAdd > 0) val = Math.max(val, blinkAdd);
    setMeshMorph(mn, val);
  }
  setMeshMorph('eyeLookLeft', Math.max(0, gazeX));
  setMeshMorph('eyeLookRight', Math.max(0, -gazeX));
  setMeshMorph('eyeLookUp', Math.max(0, gazeY));
  setMeshMorph('eyeLookDown', Math.max(0, -gazeY));
  if (!state.manualMorphOverride) syncMorphSliderUI();

  // Dynamic OLED & LED Mood Tinting
  const tgtFaceHex = state.emotionTint ? emo.faceColor : 0x16e0ff;
  const tgtEarHex = state.emotionTint ? emo.earColor : 0x0caeff;
  const tgtGain = state.emotionTint ? emo.emissiveGain : (state.emotion === 'sleepy' ? 0.95 : 2.5);
  const cLerp = 1.0 - Math.exp(-7.0 * dt);
  state.currFaceColor.lerp(_colorTmp.setHex(tgtFaceHex), cLerp);
  state.currEarColor.lerp(_colorTmp.setHex(tgtEarHex), cLerp);
  state.currEmissiveGain = THREE.MathUtils.lerp(state.currEmissiveGain, tgtGain, cLerp);

  const pulse = emo.sleepyBreath
    ? (0.65 + 0.35 * Math.sin(simTime * 1.4))
    : (state.emotion === 'curious' ? (0.85 + 0.30 * Math.sin(simTime * 5.0)) : 1.0);

  if (matFaceGlow) {
    const fg = THREE.MathUtils.clamp(state.currEmissiveGain * 0.42 * pulse, 0.25, 1.15);
    matFaceGlow.color.copy(state.currFaceColor).multiplyScalar(fg);
    matFaceGlow.emissive.copy(state.currFaceColor);
    matFaceGlow.emissiveIntensity = fg;
  }
  if (matEarRings) {
    const eg = THREE.MathUtils.clamp(state.currEmissiveGain * 0.44 * pulse, 0.25, 1.15);
    matEarRings.color.copy(state.currEarColor).multiplyScalar(eg);
    matEarRings.emissive.copy(state.currEarColor);
    matEarRings.emissiveIntensity = eg;
  }
  if (matAntennaTip) {
    const antPulse = emo.beaconAlert
      ? (0.45 + 0.75 * Math.abs(Math.sin(simTime * 8.5)))
      : (emo.sleepyBreath ? 0.30 + 0.25 * Math.sin(simTime * 1.4) : 1.0);
    matAntennaTip.color.setHex(0xff2414).multiplyScalar(antPulse);
    matAntennaTip.emissive.setHex(0xff1e0e);
    matAntennaTip.emissiveIntensity = antPulse;
  }
  if (matLedGreen && matLedAmber) {
    const dim = emo.sleepyBreath ? 0.25 : 0.95;
    matLedGreen.emissiveIntensity = dim;
    matLedAmber.emissiveIntensity = (pushingHard || Math.abs(velLocal.z) > 0.015 || Math.abs(yawRate) > 0.15)
      ? 1.05 * (0.45 + 0.55 * Math.sin(simTime * (pushingHard ? 24.0 : 14.0)))
      : dim * 0.8;
  }
}

function updateTelemetry() {
  telPosEl.textContent = `${state.x.toFixed(2)}, ${state.z.toFixed(2)}m`;
  const hdgDeg = ((THREE.MathUtils.radToDeg(state.heading) % 360) + 540) % 360 - 180;
  telHdgEl.textContent = `${Math.round(hdgDeg)}°`;
  const pL = Math.round((state.vL / MAX_TREAD_SPEED) * 100);
  const pR = Math.round((state.vR / MAX_TREAD_SPEED) * 100);
  telTreadEl.textContent = `${pL >= 0 ? '+' : ''}${pL} / ${pR >= 0 ? '+' : ''}${pR}%`;
  telForkEl.textContent = `${Math.round(forkHeightMm(state.forkLiftDeg))} mm`;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  simTime += dt;

  if (activeClipAction && mixer) {
    if (!clipPaused) {
      mixer.update(dt);
      clipScrubInput.value = activeClipAction.time.toFixed(2);
      clipScrubVal.textContent = `${activeClipAction.time.toFixed(2)}s`;
    }
  } else {
    stepLiveActor(dt);
  }

  updateTelemetry();
  controls.update();
  renderer.render(scene, camera);
}

// Clean diagnostic hook
window.__OTTO__ = {
  state,
  EMOTIONS,
  setEmotion,
  setCameraView,
  playGltfClip,
  stopClipPlayback,
  resetOttoPosition,
  spawnStarterArenaProps,
  spawnDodecahedron,
  spawnDodecPyramidInFront,
  setColliders: (on) => {
    state.showColliders = Boolean(on);
    debugLinesMesh.visible = state.showColliders;
    const b = document.getElementById('btn-colliders');
    b.textContent = `Colliders: ${state.showColliders ? 'On' : 'Off'}`;
    b.classList.toggle('active', state.showColliders);
  },
  stepN: (n, vL = 0, vR = 0) => {
    for (let i = 0; i < n; i++) stepPhysicsOnce(vL, vR);
    stepLiveActor(FIXED_DT);
    renderer.render(scene, camera);
  },
  getPropPositions: () => dynamicProps.map((p) => {
    const t = p.body.translation();
    return { kind: p.kind, x: t.x * INV_SCALE, y: t.y * INV_SCALE, z: t.z * INV_SCALE };
  }),
  isLoaded: () => Boolean(ottoRoot && physicsReady),
};

animate();
