import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ============================================================================
// Mechanical Constants (matching otto/build_otto.py)
// ============================================================================
const TRACK_H = 0.034;               // sprocket half-spacing (m)
const TRACK_R = 0.0178;              // lug center radius (m)
const TRACK_S = 2.0 * TRACK_H;
const TRACK_A = Math.PI * TRACK_R;
const TRACK_PERIM = 2.0 * TRACK_S + 2.0 * TRACK_A;
const TRACK_GAUGE = 0.100;           // distance between left & right track centers (m)
const ROAD_WHEEL_R = 0.005;
const N_LUGS = 36;
const MAX_TREAD_SPEED = 0.18;        // m/s at 100% throttle
const ARENA_LIMIT = 0.56;            // keep Otto on the workbench surface

// ============================================================================
// Emotion Presets (morph targets + posture + glow mood)
// ============================================================================
const EMOTIONS = {
  happy: {
    label: 'Happy',
    key: '1',
    morphs: {}, // rest shape is Otto's iconic glowing ovals + smile!
    head: { yaw: 8, pitch: -4, roll: 6 },
    fork: null, // preserve current forklift height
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
    chassisBob: 2.8,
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
    chassisBob: 1.6,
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
    fork: -14,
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
    fork: -18,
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
    fork: -19,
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
scene.fog = new THREE.FogExp2(0x0b1018, 0.42);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.48;

const camera = new THREE.PerspectiveCamera(
  38,
  viewport.clientWidth / viewport.clientHeight,
  0.008,
  20
);
camera.position.set(0.24, 0.21, 0.34);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.12;
controls.maxDistance = 2.6;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 0.082, 0.02);
controls.update();

// Lighting (Lab Neon default + Studio toggle)
const hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x161b26, 0.55);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff1de, 2.35);
keyLight.position.set(1.15, 1.40, 0.72);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 4.0;
keyLight.shadow.camera.left = -0.85;
keyLight.shadow.camera.right = 0.85;
keyLight.shadow.camera.top = 0.85;
keyLight.shadow.camera.bottom = -0.85;
keyLight.shadow.bias = -0.0002;
keyLight.shadow.normalBias = 0.0018;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x66c4ff, 0.85);
fillLight.position.set(-0.9, 0.65, 0.55);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xa8c8ff, 0.65);
rimLight.position.set(-0.25, 0.85, -1.1);
scene.add(rimLight);

// Build workbench test arena with calibrated ESD cutting-mat texture so tread grip is crisp
function makeCuttingMatTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#121a26';
  ctx.fillRect(0, 0, size, size);

  // Subtle ESD mat grain
  const minorStep = size / 28; // 5 cm squares across 1.4 m mat
  ctx.strokeStyle = 'rgba(72, 132, 186, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 28; i++) {
    const p = i * minorStep;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }

  // Major 10 cm grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i <= 14; i++) {
    const p = i * (size / 14);
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }

  // Center crosshair & origin ring
  const mid = size * 0.5;
  ctx.strokeStyle = 'rgba(38, 220, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mid, mid, 58, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mid - 74, mid); ctx.lineTo(mid + 74, mid); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mid, mid - 74); ctx.lineTo(mid, mid + 74); ctx.stroke();

  // Subtle corner stencil text
  ctx.fillStyle = 'rgba(120, 180, 220, 0.42)';
  ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DF-07 // OTTO TEST BENCH  [50mm GRID]', 36, size - 34);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildArena() {
  const group = new THREE.Group();

  // Outer studio ground
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 12),
    new THREE.MeshStandardMaterial({ color: 0x0a0e15, roughness: 0.92, metalness: 0.05 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.004;
  floor.receiveShadow = true;
  group.add(floor);

  // Calibrated 1.40 m ESD workbench mat sitting cleanly at y = 0.000
  const matTex = makeCuttingMatTexture();
  const matSlab = new THREE.Mesh(
    new THREE.BoxGeometry(1.40, 0.004, 1.40),
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.72,
      metalness: 0.06,
    })
  );
  matSlab.position.y = -0.002;
  matSlab.receiveShadow = true;
  group.add(matSlab);

  // Thin glowing cyan perimeter frame
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x26dcff,
    emissive: 0x26dcff,
    emissiveIntensity: 0.9,
    roughness: 0.3,
  });
  const half = 0.702;
  for (const s of [-1, 1]) {
    const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, 1.408), edgeMat);
    barZ.position.set(s * half, 0.0, 0);
    group.add(barZ);
    const barX = new THREE.Mesh(new THREE.BoxGeometry(1.408, 0.003, 0.004), edgeMat);
    barX.position.set(0, 0.0, s * half);
    group.add(barX);
  }

  scene.add(group);
}

buildArena();

// ============================================================================
// Interactive Palletized Lab Cargo Crate (for Forklift Pickup Testing!)
// ============================================================================
function makeCrateLabelTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#202938';
  ctx.fillRect(0, 0, 256, 256);

  // Hazard stripe band along bottom
  ctx.fillStyle = '#e59224';
  ctx.fillRect(0, 212, 256, 44);
  ctx.fillStyle = '#181e28';
  for (let x = -40; x < 300; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 256);
    ctx.lineTo(x + 18, 256);
    ctx.lineTo(x + 36, 212);
    ctx.lineTo(x + 18, 212);
    ctx.closePath();
    ctx.fill();
  }

  // Cyan lab cell gauge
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

  // 4 glowing charge bars
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < 3 ? '#34d399' : '#1e293b';
    ctx.fillRect(46 + i * 44, 146, 32, 22);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CRATE_REST_POS = new THREE.Vector3(0.0, 0.0, 0.23);
const cargoCrate = new THREE.Group();
cargoCrate.name = 'Cargo_Crate';
{
  const crateTex = makeCrateLabelTexture();
  const bodyMat = new THREE.MeshStandardMaterial({
    map: crateTex,
    roughness: 0.42,
    metalness: 0.18,
  });
  const runnerMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.65,
    metalness: 0.35,
  });
  // Main cube elevated 6.5 mm on a central pallet skid so Otto's 3.5 mm fork tines at x=+-28 mm
  // straddle it cleanly and the 30 mm depth sits flush against the rubber fork pad with zero clipping!
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.030), bodyMat);
  box.position.y = 0.0065 + 0.018;
  box.castShadow = true;
  box.receiveShadow = true;
  cargoCrate.add(box);

  const centerSkid = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.0065, 0.030), runnerMat);
  centerSkid.position.set(0, 0.00325, 0);
  centerSkid.castShadow = true;
  centerSkid.receiveShadow = true;
  cargoCrate.add(centerSkid);

  // Overhanging pallet deck (72 mm wide x 32 mm deep) resting directly across both fork tines
  const palletDeck = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.003, 0.032), runnerMat);
  palletDeck.position.set(0, 0.0065 + 0.0015, 0);
  palletDeck.castShadow = true;
  palletDeck.receiveShadow = true;
  cargoCrate.add(palletDeck);
}
cargoCrate.position.copy(CRATE_REST_POS);
scene.add(cargoCrate);

// ============================================================================
// Actor State & Loaded GLB Handles
// ============================================================================
let ottoRoot = null;
let skeletonHelper = null;
let mixer = null;
let gltfClips = [];
let activeClipAction = null;
let activeClipName = null;
let clipPaused = false;
let clipSpeed = 1.0;

const bonesByName = new Map();
const boneRestPos = new Map();
const lugNodesL = [];
const lugNodesR = [];
const morphMeshes = [];         // { mesh, dict }
const morphSliders = new Map(); // name -> { input, valEl }

let matFaceGlow = null;
let matEarRings = null;
let matAntennaTip = null;
let matLedGreen = null;
let matLedAmber = null;
let matLedBlue = null;

// Live actor kinematic state
const state = {
  // World pose on workbench
  x: 0.0,
  z: 0.0,
  heading: 0.0,        // rad, 0 = facing +Z, + = left (+X)
  // Tank treads
  treadSliderL: 0,     // -100..100 (%)
  treadSliderR: 0,     // -100..100 (%)
  vL: 0.0,             // m/s (smoothed)
  vR: 0.0,             // m/s (smoothed)
  sL: 0.0,             // integrated distance left track (m)
  sR: 0.0,             // integrated distance right track (m)
  // Forklift
  forkLiftDeg: 0.0,    // -21..+70
  forkLiftTarget: 0.0,
  forkTiltDeg: 0.0,    // -18..+22
  // Head & gaze
  headYawDeg: 8.0,
  headPitchDeg: -4.0,
  headRollDeg: 6.0,
  gazeX: 0.0,          // -1..+1 (+ = look Otto's left)
  gazeY: 0.0,          // -1..+1 (+ = look up)
  // Emotion & secondary motion
  emotion: 'happy',
  emotionTint: true,
  idleLife: true,
  lookAtCam: false,
  manualMorphOverride: false,
  manualBoneMode: false,
  // Smooth current morph values & colors
  currMorphs: Object.fromEntries(ALL_MORPH_NAMES.map((n) => [n, 0.0])),
  targetMorphs: Object.fromEntries(ALL_MORPH_NAMES.map((n) => [n, 0.0])),
  currFaceColor: new THREE.Color(0x26dcff),
  currEarColor: new THREE.Color(0x1ab2ff),
  currEmissiveGain: 1.9,
  currToggleDeg: 0.0,
  // Springy antenna state (rad)
  antX: 0.0,
  antZ: 0.0,
  antVx: 0.0,
  antVz: 0.0,
  prevForwardV: 0.0,
  prevYawRate: 0.0,
  // Blink timer
  nextBlinkAt: 2.4,
  blinkStart: -10.0,
  // Demos & Cargo
  patrolOn: false,
  patrolTime: 0.0,
  pickupDemoOn: false,
  pickupDemoTime: 0.0,
  carryingCrate: false,
  // Camera & View toggles
  followOtto: true,
  showSkeleton: false,
  wireframe: false,
  studioLight: false,
};

// Bone inspector manual overrides (deg)
const manualBoneDeg = new Map();
let selectedBoneName = 'Head';

// Keyboard & D-pad held state
const keysHeld = new Set();
let dpadCmd = null; // 'fwd' | 'rev' | 'left' | 'right' | null

// ============================================================================
// Stadium Track Loop Kinematics (exact match to otto/build_otto.py)
// ============================================================================
const _tmpQuat = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);

function applyStadiumLugPose(node, distM) {
  let d = distM % TRACK_PERIM;
  if (d < 0) d += TRACK_PERIM;

  let y, z, rx;
  if (d < TRACK_S) {
    y = TRACK_R;
    z = -TRACK_H + d;
    rx = 0.0;
  } else if (d < TRACK_S + TRACK_A) {
    const phi = (d - TRACK_S) / TRACK_R;
    y = TRACK_R * Math.cos(phi);
    z = TRACK_H + TRACK_R * Math.sin(phi);
    rx = phi;
  } else if (d < 2.0 * TRACK_S + TRACK_A) {
    const t = d - (TRACK_S + TRACK_A);
    y = -TRACK_R;
    z = TRACK_H - t;
    rx = Math.PI;
  } else {
    const phi = Math.PI + (d - (2.0 * TRACK_S + TRACK_A)) / TRACK_R;
    y = TRACK_R * Math.cos(phi);
    z = -TRACK_H + TRACK_R * Math.sin(phi);
    rx = phi;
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
    const d0 = (i / N_LUGS) * TRACK_PERIM;
    applyStadiumLugPose(lugNodesL[i], d0 + sL);
  }
  for (let i = 0; i < lugNodesR.length; i++) {
    const d0 = (i / N_LUGS) * TRACK_PERIM;
    applyStadiumLugPose(lugNodesR[i], d0 + sR);
  }
}

// ============================================================================
// Forklift Kinematics (exact 4-bar parallelogram linkage)
// ============================================================================
function forkHeightMm(alphaDeg) {
  const a = THREE.MathUtils.degToRad(alphaDeg);
  const yPivot = 70.0 - 26.0 * Math.cos(a) + 62.0 * Math.sin(a);
  return 21.05 + (yPivot - 44.0);
}

function applyForklift(alphaDeg, tiltDeg) {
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
// Cargo Crate Grab / Release (attaches cleanly to Cargo_Anchor bone)
// ============================================================================
const btnCargo = document.getElementById('btn-cargo');

function attachCrate() {
  const anchor = bonesByName.get('Cargo_Anchor');
  if (!anchor) return;
  state.carryingCrate = true;
  anchor.add(cargoCrate);
  cargoCrate.position.set(0, -0.0065, 0.0115);
  cargoCrate.rotation.set(0, 0, 0);
  btnCargo.textContent = 'Drop Crate';
  btnCargo.classList.add('active');
}

function detachCrate() {
  if (!state.carryingCrate) return;
  const worldPos = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  cargoCrate.getWorldPosition(worldPos);
  cargoCrate.getWorldQuaternion(worldQuat);
  const euler = new THREE.Euler().setFromQuaternion(worldQuat, 'YXZ');

  scene.add(cargoCrate);
  cargoCrate.position.set(worldPos.x, 0.0, worldPos.z);
  cargoCrate.rotation.set(0, euler.y, 0);
  state.carryingCrate = false;
  btnCargo.textContent = 'Grab Crate';
  btnCargo.classList.remove('active');
}

function toggleCrate() {
  if (state.carryingCrate) {
    detachCrate();
  } else {
    attachCrate();
  }
}

// ============================================================================
// Morph Helpers & Emotion Switching
// ============================================================================
function setMeshMorph(name, value) {
  const v = THREE.MathUtils.clamp(value, 0, 1);
  for (const { mesh, dict } of morphMeshes) {
    const idx = dict[name];
    if (idx !== undefined) {
      mesh.morphTargetInfluences[idx] = v;
    }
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
  forkLiftInput.value = state.forkLiftDeg.toFixed(1);
  forkLiftVal.textContent = `${state.forkLiftDeg.toFixed(1)}°`;
  forkTiltInput.value = state.forkTiltDeg.toFixed(1);
  forkTiltVal.textContent = `${state.forkTiltDeg.toFixed(1)}°`;
}

function setEmotion(key, applyPosture = true) {
  const emo = EMOTIONS[key];
  if (!emo) return;
  stopClipPlayback();
  state.manualBoneMode = false;
  state.manualMorphOverride = false;
  state.emotion = key;

  for (const mn of ALL_MORPH_NAMES) {
    state.targetMorphs[mn] = emo.morphs[mn] || 0.0;
  }

  if (applyPosture) {
    state.headYawDeg = emo.head.yaw;
    state.headPitchDeg = emo.head.pitch;
    state.headRollDeg = emo.head.roll;
    syncHeadSliderUI();
    if (emo.fork !== null && !state.carryingCrate && !state.pickupDemoOn) {
      state.forkLiftTarget = emo.fork;
    }
  }

  emotionPillEl.textContent = emo.label;
  for (const btn of document.querySelectorAll('#emotion-grid button')) {
    btn.classList.toggle('active', btn.dataset.emotion === key);
  }
}

// ============================================================================
// Embedded glTF AnimationClip Player
// ============================================================================
function stopClipPlayback() {
  if (!activeClipAction) return;
  activeClipAction.stop();
  activeClipAction = null;
  activeClipName = null;
  clipPaused = false;
  document.getElementById('btn-clip-pause').textContent = 'Pause';
  for (const el of document.querySelectorAll('.clip-card')) {
    el.classList.remove('active');
  }
  // Restore clean live track lugs and bone rotations
  if (ottoRoot) {
    updateTrackVisuals(state.sL, state.sR);
  }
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
  activeClipName = name;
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
// Load Rigged Otto GLB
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

        // Grab key materials for emotion tinting & crisp glass sorting
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if (m.name === 'glow_cyan') matFaceGlow = m;
          if (m.name === 'led_blue') matEarRings = m;
          if (m.name === 'led_red') matAntennaTip = m;
          if (m.name === 'led_green') matLedGreen = m;
          if (m.name === 'led_amber') matLedAmber = m;
          if (m.name === 'led_blue' && obj.name === 'Otto_led_blue') matLedBlue = m;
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
        // Keep OLED eyes & mouth cleanly rendered behind glass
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
        boneRestPos.set(obj.name, obj.position.clone());
        manualBoneDeg.set(obj.name, { x: 0, y: 0, z: 0 });
      }
      if (obj.name.startsWith('TrackLug_L_')) lugNodesL.push(obj);
      if (obj.name.startsWith('TrackLug_R_')) lugNodesR.push(obj);
    });

    // Separate Otto_ear_rings material from Otto_led_blue so mood tinting can tint ear rings independently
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
    applyForklift(0, 0);

    statusEl.textContent = `${bonesByName.size} bones • ${lugNodesL.length + lugNodesR.length} lugs • ${gltfClips.length} clips`;
  },
  undefined,
  (err) => {
    console.error(err);
    statusEl.textContent = 'Failed to load otto.glb (serve via HTTP)';
  }
);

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
const btnPatrol = document.getElementById('btn-patrol');
const btnPickupDemo = document.getElementById('btn-pickup-demo');
const btnLookCam = document.getElementById('btn-look-cam');
const clipScrubInput = document.getElementById('clip-scrub');
const clipScrubVal = document.getElementById('clip-scrub-val');

// Sidebar tabs
for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tab-btn')) b.classList.remove('active');
    for (const p of document.querySelectorAll('.tab-panel')) p.classList.remove('active');
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
}

// Emotion preset buttons
const emotionGrid = document.getElementById('emotion-grid');
for (const [key, emo] of Object.entries(EMOTIONS)) {
  const btn = document.createElement('button');
  btn.dataset.emotion = key;
  btn.textContent = `${emo.key}. ${emo.label}`;
  if (key === 'happy') btn.classList.add('active');
  btn.addEventListener('click', () => setEmotion(key, true));
  emotionGrid.appendChild(btn);
}

// Individual OLED morph sliders
const morphSlidersEl = document.getElementById('morph-sliders');
for (const mname of ALL_MORPH_NAMES) {
  const row = document.createElement('div');
  row.className = 'slider-row';
  const label = document.createElement('label');
  label.textContent = mname;
  label.title = mname;
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.01';
  input.value = '0';
  const valEl = document.createElement('span');
  valEl.className = 'val';
  valEl.textContent = '0.00';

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

// D-pad buttons (pointer press & hold)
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
  state.treadSliderL = 0;
  state.treadSliderR = 0;
  treadLInput.value = '0';
  treadRInput.value = '0';
  treadLVal.textContent = '0%';
  treadRVal.textContent = '0%';
});

treadLInput.addEventListener('input', () => {
  stopClipPlayback();
  state.patrolOn = false;
  state.pickupDemoOn = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');
  state.treadSliderL = parseFloat(treadLInput.value);
  treadLVal.textContent = `${Math.round(state.treadSliderL)}%`;
});

treadRInput.addEventListener('input', () => {
  stopClipPlayback();
  state.patrolOn = false;
  state.pickupDemoOn = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');
  state.treadSliderR = parseFloat(treadRInput.value);
  treadRVal.textContent = `${Math.round(state.treadSliderR)}%`;
});

btnPatrol.addEventListener('click', () => {
  stopClipPlayback();
  state.pickupDemoOn = false;
  btnPickupDemo.classList.remove('active');
  state.patrolOn = !state.patrolOn;
  state.patrolTime = 0;
  btnPatrol.classList.toggle('active', state.patrolOn);
});

btnPickupDemo.addEventListener('click', () => {
  stopClipPlayback();
  state.patrolOn = false;
  btnPatrol.classList.remove('active');
  state.pickupDemoOn = !state.pickupDemoOn;
  btnPickupDemo.classList.toggle('active', state.pickupDemoOn);
  if (state.pickupDemoOn) {
    // Reset Otto & crate cleanly for the choreographed pickup demo!
    detachCrate();
    cargoCrate.position.copy(CRATE_REST_POS);
    cargoCrate.rotation.set(0, 0, 0);
    state.x = 0;
    state.z = 0;
    state.heading = 0;
    state.treadSliderL = 0;
    state.treadSliderR = 0;
    treadLInput.value = '0';
    treadRInput.value = '0';
    treadLVal.textContent = '0%';
    treadRVal.textContent = '0%';
    state.pickupDemoTime = 0;
    setEmotion('curious', false);
  }
});

btnCargo.addEventListener('click', toggleCrate);

forkLiftInput.addEventListener('input', () => {
  stopClipPlayback();
  state.manualBoneMode = false;
  state.forkLiftTarget = parseFloat(forkLiftInput.value);
  state.forkLiftDeg = state.forkLiftTarget;
  forkLiftVal.textContent = `${state.forkLiftDeg.toFixed(1)}°`;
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
  });
}

headYawInput.addEventListener('input', () => {
  stopClipPlayback();
  state.lookAtCam = false;
  btnLookCam.classList.remove('active');
  state.headYawDeg = parseFloat(headYawInput.value);
  headYawVal.textContent = `${Math.round(state.headYawDeg)}°`;
});
headPitchInput.addEventListener('input', () => {
  stopClipPlayback();
  state.lookAtCam = false;
  btnLookCam.classList.remove('active');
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
  state.x = 0;
  state.z = 0;
  state.heading = 0;
  state.vL = 0;
  state.vR = 0;
  state.treadSliderL = 0;
  state.treadSliderR = 0;
  treadLInput.value = '0';
  treadRInput.value = '0';
  treadLVal.textContent = '0%';
  treadRVal.textContent = '0%';
  if (!state.carryingCrate) {
    cargoCrate.position.copy(CRATE_REST_POS);
    cargoCrate.rotation.set(0, 0, 0);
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
  setEmotion(state.emotion, false);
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

// Camera Presets (relative to Otto's current world position!)
const CAM_OFFSETS = {
  hero:  { pos: [ 0.24, 0.20,  0.32], target: [0.00, 0.082,  0.02] },
  front: { pos: [ 0.00, 0.12,  0.34], target: [0.00, 0.092,  0.02] },
  side:  { pos: [ 0.31, 0.09,  0.02], target: [0.00, 0.055,  0.01] },
  fork:  { pos: [ 0.19, 0.11,  0.22], target: [0.00, 0.048,  0.055] },
  rear:  { pos: [-0.14, 0.16, -0.27], target: [0.00, 0.072, -0.01] },
  top:   { pos: [ 0.00, 0.56,  0.18], target: [0.00, 0.040,  0.02] },
};

function setCameraView(viewKey) {
  const v = CAM_OFFSETS[viewKey];
  if (!v) return;
  const cx = state.x;
  const cz = state.z;
  const ch = Math.cos(state.heading);
  const sh = Math.sin(state.heading);
  const rotLocal = ([lx, ly, lz]) => [
    cx + lx * ch + lz * sh,
    ly,
    cz - lx * sh + lz * ch,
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
    keyLight.color.setHex(0xfff8ee);
    keyLight.intensity = 2.6;
    fillLight.color.setHex(0xc8ddf6);
    fillLight.intensity = 1.15;
    rimLight.color.setHex(0xdbeafe);
    rimLight.intensity = 1.1;
    hemiLight.intensity = 0.78;
  } else {
    scene.background.setHex(0x0b1018);
    scene.fog.color.setHex(0x0b1018);
    keyLight.color.setHex(0xfff1de);
    keyLight.intensity = 2.35;
    fillLight.color.setHex(0x66c4ff);
    fillLight.intensity = 0.85;
    rimLight.color.setHex(0xa8c8ff);
    rimLight.intensity = 0.65;
    hemiLight.intensity = 0.55;
  }
});

// Footer Reset & Copy State
document.getElementById('btn-reset-all').addEventListener('click', () => {
  stopClipPlayback();
  state.patrolOn = false;
  state.pickupDemoOn = false;
  state.manualBoneMode = false;
  state.manualMorphOverride = false;
  state.lookAtCam = false;
  btnPatrol.classList.remove('active');
  btnPickupDemo.classList.remove('active');
  btnLookCam.classList.remove('active');
  detachCrate();
  resetOttoPosition();
  state.forkLiftTarget = 0;
  state.forkLiftDeg = 0;
  state.forkTiltDeg = 0;
  state.gazeX = 0;
  state.gazeY = 0;
  gazeXInput.value = '0'; gazeXVal.textContent = '0.00';
  gazeYInput.value = '0'; gazeYVal.textContent = '0.00';
  syncForkSliderUI();
  setEmotion('happy', true);
  setCameraView('hero');
});

document.getElementById('btn-copy-state').addEventListener('click', async (e) => {
  const payload = JSON.stringify({
    position: [Number(state.x.toFixed(4)), 0, Number(state.z.toFixed(4))],
    headingDeg: Number(THREE.MathUtils.radToDeg(state.heading).toFixed(1)),
    emotion: state.emotion,
    forkLiftDeg: Number(state.forkLiftDeg.toFixed(1)),
    forkTiltDeg: Number(state.forkTiltDeg.toFixed(1)),
    head: {
      yaw: Number(state.headYawDeg.toFixed(1)),
      pitch: Number(state.headPitchDeg.toFixed(1)),
      roll: Number(state.headRollDeg.toFixed(1)),
    },
    gaze: [Number(state.gazeX.toFixed(2)), Number(state.gazeY.toFixed(2))],
  }, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    const orig = e.target.textContent;
    e.target.textContent = 'Copied!';
    setTimeout(() => { e.target.textContent = orig; }, 1200);
  } catch {
    console.log(payload);
    statusEl.textContent = 'State JSON logged to console';
  }
});

// Keyboard Driving & Shortcuts
const EMO_KEYS = Object.entries(EMOTIONS).reduce((acc, [k, v]) => {
  acc[v.key] = k;
  return acc;
}, {});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'].includes(k)) {
    e.preventDefault();
    stopClipPlayback();
    state.patrolOn = false;
    state.pickupDemoOn = false;
    btnPatrol.classList.remove('active');
    btnPickupDemo.classList.remove('active');
    keysHeld.add(k);
  } else if (EMO_KEYS[k]) {
    setEmotion(EMO_KEYS[k], true);
  } else if (e.code === 'Space') {
    e.preventDefault();
    toggleCrate();
  } else if (k === 'r') {
    resetOttoPosition();
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.key.toLowerCase());
});

window.addEventListener('resize', () => {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

// ============================================================================
// Autonomous Choreography Helpers (Patrol & Forklift Pickup Demo)
// ============================================================================
function evaluatePatrol(t) {
  // Smooth figure-8 / workbench patrol: alternates gentle left & right turns
  const cycle = t % 12.0;
  let uL = 0.55;
  let uR = 0.55;
  if (cycle < 2.2) {
    uL = 0.65; uR = 0.65;
  } else if (cycle < 5.6) {
    uL = 0.15; uR = 0.85; // sweeping left curve
  } else if (cycle < 7.2) {
    uL = 0.65; uR = 0.65;
  } else if (cycle < 10.6) {
    uL = 0.85; uR = 0.15; // sweeping right curve
  } else {
    uL = -0.55; uR = 0.55; // jaunty tank spin
  }
  return [uL * MAX_TREAD_SPEED, uR * MAX_TREAD_SPEED];
}

function evaluatePickupDemo(t, dt) {
  // 14s looping forklift showcase:
  //   0.0 - 1.2s : Lower fork to desk pickup (-20.5°), look curiously at crate
  //   1.2 - 3.0s : Drive straight forward so tines slide under crate (z ~ 0.152 m)
  //   3.0 - 4.4s : Grab crate! Switch to Excited, lift high (+48°)
  //   4.4 - 7.6s : Proud 360° tank-tread spin carrying the crate!
  //   7.6 - 9.4s : Drive short arc forward & back, lower fork to desk (-20.5°)
  //   9.4 - 10.6s: Release crate cleanly on desk, switch to Happy
  //  10.6 - 12.6s: Reverse smoothly back to origin & return fork to rest level (0°)
  //  12.6 - 14.0s: Pause happily before stopping demo
  let vL = 0;
  let vR = 0;

  if (t < 1.2) {
    state.forkLiftTarget = -20.5;
    state.headPitchDeg = 8;
    state.headRollDeg = 12;
  } else if (t < 2.95) {
    state.forkLiftTarget = -20.5;
    const targetZ = CRATE_REST_POS.z - 0.080;
    if (state.z < targetZ) {
      const spd = Math.min(0.11, (targetZ - state.z) * 2.5 + 0.02);
      vL = spd; vR = spd;
    }
  } else if (t < 4.4) {
    if (!state.carryingCrate) {
      attachCrate();
      setEmotion('excited', false);
    }
    state.forkLiftTarget = 48.0;
    state.headPitchDeg = -12;
    state.headRollDeg = 6;
  } else if (t < 7.8) {
    // Full 360° differential spin in place (~1.85 rad/s -> v = 0.092 m/s)
    state.forkLiftTarget = 48.0;
    vL = -0.093;
    vR = +0.093;
  } else if (t < 9.5) {
    // Align heading smoothly back toward 0 while lowering fork
    const hErr = Math.atan2(Math.sin(-state.heading), Math.cos(-state.heading));
    if (Math.abs(hErr) > 0.03) {
      const w = THREE.MathUtils.clamp(hErr * 3.0, -1.6, 1.6);
      vL = -w * 0.05;
      vR = +w * 0.05;
    }
    state.forkLiftTarget = -20.5;
    state.headPitchDeg = 6;
    state.headRollDeg = 0;
  } else if (t < 10.5) {
    state.forkLiftTarget = -20.5;
    if (state.carryingCrate && Math.abs(state.forkLiftDeg - (-20.5)) < 1.5) {
      detachCrate();
      setEmotion('happy', false);
    }
  } else if (t < 12.6) {
    if (state.z > 0.005) {
      const spd = Math.min(0.11, state.z * 2.4 + 0.02);
      vL = -spd; vR = -spd;
    } else {
      state.forkLiftTarget = 0.0;
    }
  } else {
    state.forkLiftTarget = 0.0;
    if (t >= 13.4) {
      state.pickupDemoOn = false;
      btnPickupDemo.classList.remove('active');
      setEmotion('happy', true);
    }
  }
  return [vL, vR];
}

// ============================================================================
// Main Animation & Simulation Loop
// ============================================================================
const clock = new THREE.Clock();
let simTime = 0;
const _colorTmp = new THREE.Color();
const _worldTmp = new THREE.Vector3();

function computeDesiredTreadSpeeds(dt) {
  // 1. Autonomous demos
  if (state.pickupDemoOn) {
    state.pickupDemoTime += dt;
    return evaluatePickupDemo(state.pickupDemoTime, dt);
  }
  if (state.patrolOn) {
    state.patrolTime += dt;
    return evaluatePatrol(state.patrolTime);
  }

  // 2. Keyboard (WASD / Arrows) or On-screen D-Pad
  let fwd = 0;
  let turn = 0; // + = left, - = right
  if (keysHeld.has('w') || keysHeld.has('arrowup') || dpadCmd === 'fwd') fwd += 1;
  if (keysHeld.has('s') || keysHeld.has('arrowdown') || dpadCmd === 'rev') fwd -= 1;
  if (keysHeld.has('a') || keysHeld.has('arrowleft') || dpadCmd === 'left') turn += 1;
  if (keysHeld.has('d') || keysHeld.has('arrowright') || dpadCmd === 'right') turn -= 1;

  if (fwd !== 0 || turn !== 0) {
    // Differential steering: turning left (+turn) slows left tread, speeds right tread
    const uL = THREE.MathUtils.clamp(fwd - turn * 0.72, -1, 1);
    const uR = THREE.MathUtils.clamp(fwd + turn * 0.72, -1, 1);
    return [uL * MAX_TREAD_SPEED, uR * MAX_TREAD_SPEED];
  }

  // 3. Direct Left/Right tread throttle sliders
  return [
    (state.treadSliderL / 100.0) * MAX_TREAD_SPEED,
    (state.treadSliderR / 100.0) * MAX_TREAD_SPEED,
  ];
}

function stepLiveActor(dt) {
  if (!ottoRoot) return;

  // Keyboard forklift nudge (Q/E)
  if (keysHeld.has('q')) {
    state.forkLiftTarget = THREE.MathUtils.clamp(state.forkLiftTarget - 48 * dt, -21, 70);
  }
  if (keysHeld.has('e')) {
    state.forkLiftTarget = THREE.MathUtils.clamp(state.forkLiftTarget + 48 * dt, -21, 70);
  }

  // 1. Differential Tank Tread Integration
  const [desVL, desVR] = computeDesiredTreadSpeeds(dt);
  const accelLerp = 1.0 - Math.exp(-10.0 * dt);
  state.vL = THREE.MathUtils.lerp(state.vL, desVL, accelLerp);
  state.vR = THREE.MathUtils.lerp(state.vR, desVR, accelLerp);

  const forwardV = 0.5 * (state.vL + state.vR);
  const yawRate = (state.vR - state.vL) / TRACK_GAUGE;

  const prevX = state.x;
  const prevZ = state.z;

  state.heading += yawRate * dt;
  let nextX = state.x + Math.sin(state.heading) * forwardV * dt;
  let nextZ = state.z + Math.cos(state.heading) * forwardV * dt;

  // Keep Otto inside the ESD workbench mat cleanly
  const clampedX = THREE.MathUtils.clamp(nextX, -ARENA_LIMIT, ARENA_LIMIT);
  const clampedZ = THREE.MathUtils.clamp(nextZ, -ARENA_LIMIT, ARENA_LIMIT);
  const blocked = Math.abs(clampedX - nextX) > 1e-6 || Math.abs(clampedZ - nextZ) > 1e-6;
  state.x = clampedX;
  state.z = clampedZ;

  // Advance track lug distances matched to actual ground motion (zero slip!)
  const actualStep = blocked ? 0.0 : forwardV * dt;
  const diffHalf = 0.5 * yawRate * TRACK_GAUGE * dt;
  state.sL += actualStep - diffHalf;
  state.sR += actualStep + diffHalf;

  ottoRoot.position.set(state.x, 0, state.z);
  ottoRoot.rotation.set(0, state.heading, 0);

  // Follow camera gently tracks Otto's world displacement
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

  // If manual bone posing mode is active, keep user's bone edits untouched
  if (state.manualBoneMode) {
    updateTrackVisuals(state.sL, state.sR);
    return;
  }

  updateTrackVisuals(state.sL, state.sR);

  // 2. Smooth Forklift 4-Bar Motion
  const forkLerp = 1.0 - Math.exp(-8.5 * dt);
  state.forkLiftDeg = THREE.MathUtils.lerp(state.forkLiftDeg, state.forkLiftTarget, forkLerp);
  applyForklift(state.forkLiftDeg, state.forkTiltDeg);
  if (Math.abs(state.forkLiftDeg - parseFloat(forkLiftInput.value)) > 0.15) {
    syncForkSliderUI();
  }

  // 3. Chassis Suspension Pitch/Roll & Idle Life
  const emo = EMOTIONS[state.emotion] || EMOTIONS.happy;
  const accelFwd = (forwardV - state.prevForwardV) / Math.max(dt, 1e-3);
  const accelYaw = (yawRate - state.prevYawRate) / Math.max(dt, 1e-3);
  state.prevForwardV = forwardV;
  state.prevYawRate = yawRate;

  const life = state.idleLife ? 1.0 : 0.0;
  const breath = Math.sin(simTime * (emo.sleepyBreath ? 1.15 : 2.3));
  const chassis = bonesByName.get('Chassis');
  if (chassis) {
    // Pitch back slightly on acceleration, subtle happy rock/vibration when driving
    const drivePitch = THREE.MathUtils.clamp(-accelFwd * 0.14, -0.09, 0.09);
    const driveRumble = (Math.abs(forwardV) + Math.abs(yawRate) * 0.04) * 0.055 * Math.sin(simTime * 28.0);
    const emoRoll = life * THREE.MathUtils.degToRad(emo.chassisBob * Math.sin(simTime * emo.antennaFreq * 0.8));
    chassis.rotation.set(drivePitch + driveRumble, 0, emoRoll);
  }

  // 4. Neck, Head & Optional Camera Look-At
  let yawDeg = state.headYawDeg;
  let pitchDeg = state.headPitchDeg;
  let rollDeg = state.headRollDeg;
  let gazeX = state.gazeX;
  let gazeY = state.gazeY;

  if (state.lookAtCam) {
    const headPos = new THREE.Vector3(state.x, 0.115, state.z);
    const toCam = _worldTmp.copy(camera.position).sub(headPos);
    // Transform into Otto's heading-local frame
    const ch = Math.cos(-state.heading);
    const sh = Math.sin(-state.heading);
    const lx = toCam.x * ch + toCam.z * sh;
    const lz = -toCam.x * sh + toCam.z * ch;
    const ly = toCam.y;
    const angYaw = THREE.MathUtils.radToDeg(Math.atan2(lx, Math.max(0.05, lz)));
    const angPitch = THREE.MathUtils.radToDeg(-Math.atan2(ly, Math.hypot(lx, lz)));
    yawDeg = THREE.MathUtils.clamp(angYaw * 0.72, -62, 62);
    pitchDeg = THREE.MathUtils.clamp(angPitch * 0.72, -26, 26);
    gazeX = THREE.MathUtils.clamp((angYaw - yawDeg) / 28.0, -1, 1);
    gazeY = THREE.MathUtils.clamp((-angPitch + pitchDeg) / 22.0, -1, 1);
  } else if (Math.abs(yawRate) > 0.15) {
    // Lean head slightly into turns while steering!
    yawDeg = THREE.MathUtils.clamp(yawDeg + yawRate * 10.0, -65, 65);
  }

  const idleYaw = life * (state.emotion === 'curious' ? 9.0 * Math.sin(simTime * 1.4) : 2.2 * Math.sin(simTime * 0.9));
  const idlePitch = life * (emo.sleepyBreath ? 4.0 * breath : 1.5 * breath);
  const idleRoll = life * (state.emotion === 'excited' ? 5.0 * Math.sin(simTime * 4.2) : 1.6 * Math.cos(simTime * 1.1));

  const neckBone = bonesByName.get('Neck_Yaw');
  if (neckBone) {
    neckBone.rotation.set(0, THREE.MathUtils.degToRad(yawDeg + idleYaw), 0);
  }
  const headBone = bonesByName.get('Head');
  if (headBone) {
    headBone.rotation.set(
      THREE.MathUtils.degToRad(pitchDeg + idlePitch),
      0,
      THREE.MathUtils.degToRad(rollDeg + idleRoll)
    );
  }

  // Chest toggle switch (flips to standby when Sleepy!)
  state.currToggleDeg = THREE.MathUtils.lerp(state.currToggleDeg, emo.toggle || 0, 1.0 - Math.exp(-9 * dt));
  const toggleBone = bonesByName.get('Toggle_Lever');
  if (toggleBone) {
    toggleBone.rotation.set(THREE.MathUtils.degToRad(state.currToggleDeg), 0, 0);
  }

  // 5. Spring-Damper Whip Antenna Secondary Motion
  const kSpring = 46.0;
  const cDamp = 6.2;
  const targetAntX = THREE.MathUtils.clamp(-accelFwd * 0.35 - forwardV * 0.9, -0.35, 0.35);
  const targetAntZ = THREE.MathUtils.clamp(accelYaw * 0.04 + yawRate * 0.07, -0.38, 0.38)
    + life * THREE.MathUtils.degToRad(emo.antennaAmp * Math.sin(simTime * emo.antennaFreq));
  state.antVx += ((targetAntX - state.antX) * kSpring - state.antVx * cDamp) * dt;
  state.antVz += ((targetAntZ - state.antZ) * kSpring - state.antVz * cDamp) * dt;
  state.antX += state.antVx * dt;
  state.antZ += state.antVz * dt;
  const antBone = bonesByName.get('Antenna');
  if (antBone) {
    antBone.rotation.set(state.antX, 0, state.antZ);
  }

  // 6. Smooth OLED Face Morph Blending + Natural Blinks + Eye Gaze
  let blinkAdd = 0.0;
  if (state.idleLife && !state.manualMorphOverride && state.emotion !== 'sleepy' && state.emotion !== 'excited') {
    if (simTime >= state.nextBlinkAt) {
      state.blinkStart = simTime;
      state.nextBlinkAt = simTime + 2.4 + Math.random() * 2.8;
    }
    const bt = simTime - state.blinkStart;
    if (bt >= 0 && bt < 0.19) {
      blinkAdd = Math.sin((bt / 0.19) * Math.PI);
    }
  }

  const mLerp = 1.0 - Math.exp(-11.0 * dt);
  for (const mn of ALL_MORPH_NAMES) {
    state.currMorphs[mn] = THREE.MathUtils.lerp(state.currMorphs[mn], state.targetMorphs[mn], mLerp);
    let val = state.currMorphs[mn];
    if ((mn === 'eyeBlink_L' || mn === 'eyeBlink_R') && blinkAdd > 0) {
      val = Math.max(val, blinkAdd);
    }
    setMeshMorph(mn, val);
  }
  setMeshMorph('eyeLookLeft', Math.max(0, gazeX));
  setMeshMorph('eyeLookRight', Math.max(0, -gazeX));
  setMeshMorph('eyeLookUp', Math.max(0, gazeY));
  setMeshMorph('eyeLookDown', Math.max(0, -gazeY));

  if (!state.manualMorphOverride) {
    syncMorphSliderUI();
  }

  // 7. Dynamic OLED & LED Mood Tinting
  const tgtFaceHex = state.emotionTint ? emo.faceColor : 0x26dcff;
  const tgtEarHex = state.emotionTint ? emo.earColor : 0x1ab2ff;
  const tgtGain = state.emotionTint ? emo.emissiveGain : (state.emotion === 'sleepy' ? 0.75 : 1.95);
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
    matLedAmber.emissiveIntensity = (Math.abs(forwardV) > 0.01 || Math.abs(yawRate) > 0.1)
      ? 1.05 * (0.45 + 0.55 * Math.sin(simTime * 14.0))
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
      const t = activeClipAction.time;
      clipScrubInput.value = t.toFixed(2);
      clipScrubVal.textContent = `${t.toFixed(2)}s`;
    }
  } else {
    stepLiveActor(dt);
  }

  updateTelemetry();
  controls.update();
  renderer.render(scene, camera);
}

// Expose clean diagnostic/scripting hook for inspection & automation
window.__OTTO__ = {
  state,
  EMOTIONS,
  setEmotion,
  setCameraView,
  playGltfClip,
  stopClipPlayback,
  attachCrate,
  detachCrate,
  resetOttoPosition,
  setFork: (liftDeg, tiltDeg = 0) => {
    stopClipPlayback();
    state.forkLiftTarget = liftDeg;
    state.forkLiftDeg = liftDeg;
    state.forkTiltDeg = tiltDeg;
    applyForklift(liftDeg, tiltDeg);
    syncForkSliderUI();
  },
  setPose: (x, z, headingDeg, sL = null, sR = null) => {
    state.x = x;
    state.z = z;
    state.heading = THREE.MathUtils.degToRad(headingDeg);
    if (sL !== null) state.sL = sL;
    if (sR !== null) state.sR = sR;
    if (ottoRoot) {
      ottoRoot.position.set(x, 0, z);
      ottoRoot.rotation.set(0, state.heading, 0);
      updateTrackVisuals(state.sL, state.sR);
    }
  },
  snapEmotions: () => {
    // Instantly snap morphs & colors without waiting for lerp (useful for deterministic screenshots)
    const emo = EMOTIONS[state.emotion] || EMOTIONS.happy;
    for (const mn of ALL_MORPH_NAMES) {
      const v = emo.morphs[mn] || 0;
      state.targetMorphs[mn] = v;
      state.currMorphs[mn] = v;
      setMeshMorph(mn, v);
    }
    const fh = state.emotionTint ? emo.faceColor : 0x26dcff;
    const eh = state.emotionTint ? emo.earColor : 0x1ab2ff;
    state.currFaceColor.setHex(fh);
    state.currEarColor.setHex(eh);
    state.currEmissiveGain = emo.emissiveGain;
    state.currToggleDeg = emo.toggle || 0;
    stepLiveActor(0.016);
    renderer.render(scene, camera);
  },
  setSkeleton: (on) => {
    state.showSkeleton = Boolean(on);
    if (skeletonHelper) skeletonHelper.visible = state.showSkeleton;
  },
  isLoaded: () => Boolean(ottoRoot),
};

animate();
