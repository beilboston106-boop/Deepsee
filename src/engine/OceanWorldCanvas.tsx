import { createInstancedFish, PELAGIC_FISH_MODEL } from './fishModels';
import { useEffect, useRef } from 'react';
import { createSunlitReef, reefBedHeight } from './sunlitReef';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';
import {
  getOceanInfo,
  haversineDistanceKm,
  OCEAN_LANDMARKS,
  isSunlitReefSite,
} from '../world/earthOcean';
import { kmhToKnots, MarineSpecies } from '../world/species';
import {
  CameraMode,
  GameMode,
  GamePhase,
  getWaypointNav,
  PlayerSimState,
  stepPlayerSimulation,
} from '../world/simulation';
import { animateFishRig, buildProceduralFish, FishRig } from './fishBuilder';
import {
  createCausticsSeabedMaterial,
  createGodRayMaterial,
  createOceanSurfaceMaterial,
} from './oceanShaders';
import { getSharedProceduralTextures } from './proceduralTextures';
import { OceanAudioEngine } from './oceanAudio';

export interface HudTelemetry {
  speciesId: string;
  speciesName: string;
  lat: number;
  lon: number;
  depthM: number;
  seafloorDepthM: number;
  oceanName: string;
  currentName: string;
  zoneLabel: string;
  temperatureC: number;
  speedKmh: number;
  speedKnots: number;
  headingDeg: number;
  stamina: number;
  pressureIntegrity: number;
  hasBreached: boolean;
  elapsedRunSec: number;
  distanceSwumKm: number;
  topSpeedKmh: number;
  timeScale: number;
  waypointName: string | null;
  waypointDistanceKm: number | null;
  waypointBearingDeg: number | null;
  hitLandWarning: boolean;
  nearbyLandmark: string | null;
  outcome: 'none' | 'escaped' | 'crushed';
  boostActive: boolean;
}

export interface WorldEngineHandle {
  resetRun: (species: MarineSpecies, lat: number, lon: number, depthM: number, mode: GameMode) => void;
  switchSpecies: (species: MarineSpecies) => void;
  setWaypoint: (id: string | null, lat: number | null, lon: number | null, name: string | null) => void;
  teleportTo: (lat: number, lon: number, depthM: number) => void;
  setTimeScale: (scale: number) => void;
  triggerSonarPing: () => void;
  triggerSwimStroke: () => void;
  toggleVR: () => Promise<boolean>;
}

interface OceanWorldCanvasProps {
  phase: GamePhase;
  cameraMode: CameraMode;
  initialSim: PlayerSimState;
  muted: boolean;
  musicVolume: number;
  effectsVolume: number;
  pickerOpen: boolean;
  onTelemetry: (data: HudTelemetry) => void;
  onBreachEvent: (snapshot: HudTelemetry) => void;
  onCrushedEvent: (snapshot: HudTelemetry) => void;
  onLandmarkDiscovered: (name: string) => void;
  onVRStatusChange?: (supported: boolean, active: boolean) => void;
  engineRef: React.MutableRefObject<WorldEngineHandle | null>;
}

// Pre-allocated zero-GC scratch objects
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _eulerA = new THREE.Euler(0, 0, 0, 'YXZ');
const _mat4 = new THREE.Matrix4();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _colorShallow = new THREE.Color('#236e7d');
const _colorReef = new THREE.Color('#155f97');
const _reefLight = new THREE.Color('#d7f2fc');
const _openWaterLight = new THREE.Color('#5eead4');
const _colorTwilight = new THREE.Color('#0d253c');
const _colorAbyss = new THREE.Color('#040a14');
const _colorSurfaceSky = new THREE.Color('#6ec6f5');

export function OceanWorldCanvas({
  phase,
  cameraMode,
  initialSim,
  muted,
  musicVolume,
  effectsVolume,
  pickerOpen,
  onTelemetry,
  onBreachEvent,
  onCrushedEvent,
  onLandmarkDiscovered,
  onVRStatusChange,
  engineRef,
}: OceanWorldCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const pickerOpenRef = useRef(pickerOpen);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const callbacksRef = useRef({
    onTelemetry,
    onBreachEvent,
    onCrushedEvent,
    onLandmarkDiscovered,
    onVRStatusChange,
  });

  phaseRef.current = phase;
  pickerOpenRef.current = pickerOpen;
  cameraModeRef.current = cameraMode;
  callbacksRef.current = {
    onTelemetry,
    onBreachEvent,
    onCrushedEvent,
    onLandmarkDiscovered,
    onVRStatusChange,
  };

  const audioRef = useRef<OceanAudioEngine | null>(null);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
    audioRef.current?.setLevels(musicVolume, effectsVolume);
  }, [muted, musicVolume, effectsVolume]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new OceanAudioEngine();
    audio.setMuted(muted);
    audio.setLevels(musicVolume, effectsVolume);
    audioRef.current = audio;

    // Software WebGL probe (rendering cost only — identical scene content)
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      // Renderer restores automatically once default prevented
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = getSharedProceduralTextures(maxAniso);

    // Scene & Studio Environment
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#020a18');
    scene.fog = new THREE.FogExp2('#020a18', 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSkyGeo = new THREE.SphereGeometry(20, 24, 16);
    const envPos = envSkyGeo.attributes.position;
    const envColors = new Float32Array(envPos.count * 3);
    const _envZenith = new THREE.Color('#67e8f9');
    const _envHorizon = new THREE.Color('#0c4a6e');
    const _envNadir = new THREE.Color('#020a18');
    const _envTmp = new THREE.Color();
    for (let i = 0; i < envPos.count; i++) {
      const ny = envPos.getY(i) / 20;
      if (ny >= 0) {
        _envTmp.copy(_envHorizon).lerp(_envZenith, Math.pow(ny, 0.7));
      } else {
        _envTmp.copy(_envHorizon).lerp(_envNadir, Math.pow(-ny, 0.65));
      }
      envColors[i * 3] = _envTmp.r;
      envColors[i * 3 + 1] = _envTmp.g;
      envColors[i * 3 + 2] = _envTmp.b;
    }
    envSkyGeo.setAttribute('color', new THREE.BufferAttribute(envColors, 3));
    const envSkyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
    envScene.add(new THREE.Mesh(envSkyGeo, envSkyMat));
    scene.environment = pmremGenerator.fromScene(envScene, 0.03).texture;
    envSkyGeo.dispose();
    envSkyMat.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.15,
      900,
    );
    // Rig parent allows seamless 6DoF WebXR headset swimming without fighting lookAt on desktop
    const playerCamRig = new THREE.Group();
    scene.add(playerCamRig);
    playerCamRig.add(camera);

    // WebXR hand controllers for natural VR breaststroke swimming
    const xrCtrl0 = renderer.xr.getController(0);
    const xrCtrl1 = renderer.xr.getController(1);
    playerCamRig.add(xrCtrl0, xrCtrl1);
    const prevCtrl0Pos = new THREE.Vector3();
    const prevCtrl1Pos = new THREE.Vector3();
    let vrSupported = false;
    let vrSessionActive = false;

    const xrNav = (navigator as Navigator & {
      xr?: {
        isSessionSupported: (mode: string) => Promise<boolean>;
        requestSession: (mode: string, opts?: Record<string, unknown>) => Promise<XRSession>;
      };
    }).xr;

    if (xrNav) {
      xrNav
        .isSessionSupported('immersive-vr')
        .then((supported) => {
          vrSupported = supported;
          callbacksRef.current.onVRStatusChange?.(supported, vrSessionActive);
        })
        .catch(() => {
          vrSupported = false;
        });
    }

    const onXRSessionStart = () => {
      vrSessionActive = true;
      prevCtrl0Pos.copy(xrCtrl0.position);
      prevCtrl1Pos.copy(xrCtrl1.position);
      callbacksRef.current.onVRStatusChange?.(vrSupported, true);
    };
    const onXRSessionEnd = () => {
      vrSessionActive = false;
      playerCamRig.position.set(0, 0, 0);
      playerCamRig.quaternion.identity();
      callbacksRef.current.onVRStatusChange?.(vrSupported, false);
    };
    renderer.xr.addEventListener('sessionstart', onXRSessionStart);
    renderer.xr.addEventListener('sessionend', onXRSessionEnd);

    // Warm Sun + Cool Ocean Hemisphere Lighting
    const hemiLight = new THREE.HemisphereLight('#5eead4', '#041224', 0.9);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#fff2d6', 2.4);
    sunLight.position.set(60, 140, -50);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 260;
    sunLight.shadow.camera.left = -45;
    sunLight.shadow.camera.right = 45;
    sunLight.shadow.camera.top = 45;
    sunLight.shadow.camera.bottom = -45;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Tuned underwater key & cool cyan rim fill so dark cetaceans keep natural contrast
    const heroLight = new THREE.PointLight('#bae6fd', 2.4, 26, 1.4);
    scene.add(heroLight);
    const heroRimLight = new THREE.PointLight('#0ea5e9', 3.4, 22, 1.4);
    scene.add(heroRimLight);

    // Above-water atmospheric sky dome (visible upon breaching surface)
    const sky = new Sky();
    sky.scale.setScalar(1200);
    const skyUniforms = sky.material.uniforms;
    skyUniforms['turbidity'].value = 4.5;
    skyUniforms['rayleigh'].value = 1.8;
    skyUniforms['mieCoefficient'].value = 0.005;
    skyUniforms['mieDirectionalG'].value = 0.82;
    skyUniforms['sunPosition'].value.set(0.45, 0.35, -0.35).normalize();
    sky.visible = false;
    scene.add(sky);

    const waterBackdrop = new THREE.Mesh(
      new THREE.SphereGeometry(550, 16, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { waterColor: { value: _colorA }, surfaceLight: { value: 0 } },
        vertexShader: `
          varying vec3 ray;
          void main() {
            ray = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 waterColor;
          uniform float surfaceLight;
          varying vec3 ray;
          void main() {
            float direction = normalize(ray).y;
            float glow = pow(max(0.0, direction), 2.6) * surfaceLight;
            vec3 water = waterColor * (1.0 - max(0.0, -direction) * 0.48);
            gl_FragColor = vec4(water + vec3(0.038, 0.145, 0.18) * glow, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    waterBackdrop.renderOrder = -10;
    waterBackdrop.frustumCulled = false;
    scene.add(waterBackdrop);

    // Animated Ocean Surface at Y = 0
    const surfaceGeo = new THREE.PlaneGeometry(600, 600, 96, 96);
    surfaceGeo.rotateX(-Math.PI / 2);
    const surfaceMat = createOceanSurfaceMaterial();
    const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
    surfaceMesh.position.y = 0;
    scene.add(surfaceMesh);

    // Volumetric Sun God-Rays descending from Y = 0
    const godRayMat = createGodRayMaterial();
    const godRayGeo = new THREE.CylinderGeometry(3.2, 16, 175, 16, 1, true);
    const godRayGroup = new THREE.Group();
    for (let i = 0; i < 12; i++) {
      const ray = new THREE.Mesh(godRayGeo, godRayMat);
      const angle = (i / 12) * Math.PI * 2;
      const dist = 16 + (i % 3) * 22;
      ray.position.set(Math.cos(angle) * dist, -86, Math.sin(angle) * dist);
      ray.rotation.z = 0.14;
      ray.rotation.x = -0.08;
      godRayGroup.add(ray);
    }
    scene.add(godRayGroup);

    // Seabed Terrain Plane (follows player XZ, stays at -seafloorDepthM)
    const seabedGeo = new THREE.PlaneGeometry(520, 520, 86, 86);
    seabedGeo.rotateX(-Math.PI / 2);
    const posAttr = seabedGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const broadShelf = 4.5 * Math.sin(x * 0.046 + Math.sin(z * 0.029)) * Math.cos(z * 0.037);
      const sandWaves = 1.32 * Math.sin(x * 0.15 + z * 0.09 + Math.cos(z * 0.1))
        + 0.35 * Math.cos(z * 0.24 - x * 0.18);
      posAttr.setY(i, broadShelf + sandWaves);
    }
    seabedGeo.computeVertexNormals();
    seabedGeo.computeTangents();
    const seabedMat = createCausticsSeabedMaterial(
      textures.seabedAlbedoMap,
      textures.seabedNormalMap,
    );
    const seabedMesh = new THREE.Mesh(seabedGeo, seabedMat);
    seabedMesh.receiveShadow = true;
    scene.add(seabedMesh);
    const reef = createSunlitReef(textures, isSoftwareGl);
    scene.add(reef.group);

    // Hydrothermal Vents & Sculpted Craggy Basalt Rock Formations
    const spireCount = 34;
    const spireGeo = new THREE.CylinderGeometry(1.1, 6.8, 26, 16, 6);
    const spirePos = spireGeo.attributes.position;
    for (let i = 0; i < spirePos.count; i++) {
      const vx = spirePos.getX(i);
      const vy = spirePos.getY(i);
      const vz = spirePos.getZ(i);
      const crag =
        1.0 +
        Math.sin(vy * 0.45 + vx * 0.7) * 0.24 +
        Math.cos(vy * 0.85 - vz * 0.6) * 0.16;
      spirePos.setXYZ(i, vx * crag, vy, vz * crag);
    }
    spireGeo.computeVertexNormals();
    spireGeo.computeTangents();
    const spireMat = new THREE.MeshStandardMaterial({
      color: '#7a8a99',
      map: textures.basaltAlbedoMap,
      normalMap: textures.seabedNormalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.92,
      metalness: 0.08,
    });
    const spires = new THREE.InstancedMesh(spireGeo, spireMat, spireCount);
    const spireOffsets: Array<{ x: number; y: number; z: number; sx: number; sy: number; rotY: number }> = [];
    for (let i = 0; i < spireCount; i++) {
      const ang = (i / spireCount) * Math.PI * 2 + (i % 5) * 0.35;
      const rad = 46 + ((i * 37) % 105);
      spireOffsets.push({
        x: Math.cos(ang) * rad,
        y: 0,
        z: Math.sin(ang) * rad,
        sx: 0.9 + (i % 4) * 0.55,
        sy: 0.85 + (i % 5) * 0.5,
        rotY: (i * 1.1) % (Math.PI * 2),
      });
      _colorB.setHSL(0.58, 0.12, 0.48 + (i % 4) * 0.1);
      spires.setColorAt(i, _colorB);
    }
    if (spires.instanceColor) spires.instanceColor.needsUpdate = true;
    spires.frustumCulled = false;
    scene.add(spires);

    // Translucent gelatinous animals, with faint light visible in deep water.
    const jellyCount = 22;
    const jellyGeo = new THREE.SphereGeometry(0.85, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const jellyMat = new THREE.MeshPhysicalMaterial({
      color: '#b9d4d5',
      emissive: '#16668a',
      emissiveIntensity: 0,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const jellyMesh = new THREE.InstancedMesh(jellyGeo, jellyMat, jellyCount);
    jellyMesh.frustumCulled = false;
    scene.add(jellyMesh);

    const tentaclesPerJelly = 4;
    const tentacleCount = jellyCount * tentaclesPerJelly;
    const tentacleGeo = new THREE.CylinderGeometry(0.022, 0.004, 2.4, 5);
    tentacleGeo.translate(0, -1.2, 0);
    const tentacleMat = new THREE.MeshBasicMaterial({
      color: '#b9d4d5',
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
    });
    const tentacleMesh = new THREE.InstancedMesh(tentacleGeo, tentacleMat, tentacleCount);
    tentacleMesh.frustumCulled = false;
    scene.add(tentacleMesh);

    // Deep-Sea Trench Canyon Walls (flanking volcanic cliff buttresses visible during deep ascents)
    const canyonCount = 16;
    const canyonMesh = new THREE.InstancedMesh(spireGeo, spireMat, canyonCount);
    const canyonOffsets: Array<{ side: number; zOff: number; yBand: number; sx: number; sy: number; rotY: number }> = [];
    for (let i = 0; i < canyonCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      canyonOffsets.push({
        side,
        zOff: ((i * 29) % 130) - 65,
        yBand: ((i % 4) - 1.5) * 10,
        sx: 2.2 + (i % 4) * 0.65,
        sy: 8.5 + (i % 3) * 2.2,
        rotY: (i * 1.4) % (Math.PI * 2),
      });
      _colorB.setHSL(0.59, 0.14, 0.26 + (i % 3) * 0.07);
      canyonMesh.setColorAt(i, _colorB);
    }
    if (canyonMesh.instanceColor) canyonMesh.instanceColor.needsUpdate = true;
    canyonMesh.frustumCulled = false;
    scene.add(canyonMesh);

    // Translucent Bioluminescent Comb-Jelly / Oxygen Clusters
    const pickupCount = 18;
    const pickupGeo = new THREE.SphereGeometry(0.82, 16, 12);
    const pickupMat = new THREE.MeshPhysicalMaterial({
      color: '#67e8f9',
      emissive: '#0891b2',
      emissiveIntensity: 1.4,
      roughness: 0.12,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      fog: false,
    });
    const pickupsMesh = new THREE.InstancedMesh(pickupGeo, pickupMat, pickupCount);
    pickupsMesh.frustumCulled = false;
    scene.add(pickupsMesh);

    const pickupPositions: Array<{ x: number; y: number; z: number; cooldown: number }> = [];
    for (let i = 0; i < pickupCount; i++) {
      const ang = (i / pickupCount) * Math.PI * 2;
      const r = 14 + (i % 4) * 12;
      pickupPositions.push({
        x: Math.cos(ang) * r,
        y: -initialSim.depthM + 10 + i * 16,
        z: Math.sin(ang) * r - 18,
        cooldown: 0,
      });
    }

    // Translucent Hydrothermal Plume Columns (boost vertical ascent!)
    const updraftCount = 8;
    const updraftGeo = new THREE.CylinderGeometry(2.6, 4.6, 18, 20, 1, true);
    const updraftMat = new THREE.MeshBasicMaterial({
      color: '#fb923c',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const updraftMesh = new THREE.InstancedMesh(updraftGeo, updraftMat, updraftCount);
    updraftMesh.frustumCulled = false;
    scene.add(updraftMesh);

    const updraftOffsets: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < updraftCount; i++) {
      const a = (i / updraftCount) * Math.PI * 2;
      updraftOffsets.push({
        x: Math.cos(a) * 26,
        y: -initialSim.depthM + 25 + i * 32,
        z: Math.sin(a) * 26 - 20,
      });
    }

    // Ambient Pelagic Fish School (InstancedMesh with streamlined fusiform silhouette)
    const schoolCount = 44;
    const schoolPts: THREE.Vector2[] = [
      new THREE.Vector2(0.01, -0.78),
      new THREE.Vector2(0.14, -0.58),
      new THREE.Vector2(0.07, -0.45),
      new THREE.Vector2(0.22, -0.1),
      new THREE.Vector2(0.24, 0.25),
      new THREE.Vector2(0.14, 0.56),
      new THREE.Vector2(0.01, 0.76),
    ];
    const schoolGeo = new THREE.LatheGeometry(schoolPts, 12);
    schoolGeo.rotateX(Math.PI / 2);
    schoolGeo.scale(0.62, 1.0, 1.0);
    const schoolMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.26,
      metalness: 0.48,
      clearcoat: 0.85,
    });
    const schoolMesh = new THREE.InstancedMesh(schoolGeo, schoolMat, schoolCount);
    for (let i = 0; i < schoolCount; i++) {
      _colorB.setHSL(0.55 + (i % 4) * 0.02, 0.55, 0.58 + (i % 3) * 0.08);
      schoolMesh.setColorAt(i, _colorB);
    }
    if (schoolMesh.instanceColor) schoolMesh.instanceColor.needsUpdate = true;
    schoolMesh.frustumCulled = false;
    scene.add(schoolMesh);
    const pelagicSchool = createInstancedFish(scene, schoolMesh, PELAGIC_FISH_MODEL, 0.058);

    // Abyssal Stalker Predators (composite body + dorsal fin + tail fin + pectoral fins + glowing eyes)
    const stalkerCount = 4;
    const stalkers: Array<{
      group: THREE.Group;
      lightMat: THREE.MeshStandardMaterial;
      x: number;
      y: number;
      z: number;
      phase: number;
      telegraphTimer: number;
      lungeDir: THREE.Vector3;
    }> = [];
    const stalkerLathePts: THREE.Vector2[] = [
      new THREE.Vector2(0.01, -2.15),
      new THREE.Vector2(0.18, -1.6),
      new THREE.Vector2(0.45, -0.8),
      new THREE.Vector2(0.76, 0.25),
      new THREE.Vector2(0.84, 1.05),
      new THREE.Vector2(0.56, 1.75),
      new THREE.Vector2(0.02, 2.28),
    ];
    const stalkerBodyGeo = new THREE.LatheGeometry(stalkerLathePts, 16);
    stalkerBodyGeo.rotateX(Math.PI / 2);
    stalkerBodyGeo.scale(0.82, 1.08, 1.0);
    stalkerBodyGeo.computeTangents();

    const stalkerDorsalShape = new THREE.Shape();
    stalkerDorsalShape.moveTo(0, 0);
    stalkerDorsalShape.lineTo(-0.9, 1.05);
    stalkerDorsalShape.lineTo(-1.4, 0.75);
    stalkerDorsalShape.lineTo(-1.2, 0);
    stalkerDorsalShape.closePath();
    const stalkerDorsalGeo = new THREE.ExtrudeGeometry(stalkerDorsalShape, {
      depth: 0.08,
      bevelEnabled: false,
    });
    stalkerDorsalGeo.rotateY(-Math.PI / 2);

    const stalkerTailShape = new THREE.Shape();
    stalkerTailShape.moveTo(0, 0.14);
    stalkerTailShape.lineTo(-1.15, 1.15);
    stalkerTailShape.lineTo(-0.72, 0);
    stalkerTailShape.lineTo(-1.1, -0.95);
    stalkerTailShape.lineTo(0, -0.14);
    stalkerTailShape.closePath();
    const stalkerTailGeo = new THREE.ExtrudeGeometry(stalkerTailShape, {
      depth: 0.06,
      bevelEnabled: false,
    });
    stalkerTailGeo.rotateY(-Math.PI / 2);

    const stalkerPecShape = new THREE.Shape();
    stalkerPecShape.moveTo(0, 0.16);
    stalkerPecShape.lineTo(0.88, -0.32);
    stalkerPecShape.lineTo(0.62, -0.48);
    stalkerPecShape.lineTo(0, -0.18);
    stalkerPecShape.closePath();
    const stalkerPecGeo = new THREE.ExtrudeGeometry(stalkerPecShape, {
      depth: 0.04,
      bevelEnabled: false,
    });
    stalkerPecGeo.rotateX(Math.PI / 2);

    const stalkerBodyMat = new THREE.MeshPhysicalMaterial({
      color: '#1b2434',
      roughness: 0.38,
      metalness: 0.18,
      clearcoat: 0.85,
      normalMap: textures.scaleNormalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    const stalkerFinMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      roughness: 0.45,
      metalness: 0.12,
      clearcoat: 0.65,
    });
    const stalkerEyeGeo = new THREE.SphereGeometry(0.16, 12, 12);
    for (let i = 0; i < stalkerCount; i++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(stalkerBodyGeo, stalkerBodyMat);
      const dorsal = new THREE.Mesh(stalkerDorsalGeo, stalkerFinMat);
      dorsal.position.set(0.04, 0.72, 0.65);
      const tail = new THREE.Mesh(stalkerTailGeo, stalkerFinMat);
      tail.position.set(0.03, 0, -2.0);
      const pecL = new THREE.Mesh(stalkerPecGeo, stalkerFinMat);
      pecL.position.set(0.42, -0.25, 0.65);
      pecL.rotation.z = -0.28;
      const pecR = new THREE.Mesh(stalkerPecGeo, stalkerFinMat);
      pecR.scale.x = -1;
      pecR.position.set(-0.42, -0.25, 0.65);
      pecR.rotation.z = 0.28;
      const lm = new THREE.MeshStandardMaterial({
        color: '#67e8f9',
        emissive: '#06b6d4',
        emissiveIntensity: 1.4,
      });
      const eL = new THREE.Mesh(stalkerEyeGeo, lm);
      const eR = new THREE.Mesh(stalkerEyeGeo, lm);
      eL.position.set(0.46, 0.22, 1.38);
      eR.position.set(-0.46, 0.22, 1.38);
      g.add(b, dorsal, tail, pecL, pecR, eL, eR);
      scene.add(g);
      stalkers.push({
        group: g,
        lightMat: lm,
        x: (i % 2 === 0 ? 1 : -1) * (20 + i * 8),
        y: -Math.max(30, initialSim.depthM - 10 - i * 25),
        z: -24 - i * 18,
        phase: i * 1.7,
        telegraphTimer: 0,
        lungeDir: new THREE.Vector3(0, 0, 1),
      });
    }

    // Marine Snow & Bioluminescent Plankton Volume (1,200 particles wrapped around camera)
    const snowCount = 1200;
    const snowPositions = new Float32Array(snowCount * 3);
    const snowColors = new Float32Array(snowCount * 3);
    const snowBox = 110;
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * snowBox;
      snowPositions[i * 3 + 1] = (Math.random() - 0.5) * snowBox;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * snowBox;
      const isBio = i % 5 === 0;
      snowColors[i * 3] = isBio ? 0.22 : 0.72;
      snowColors[i * 3 + 1] = isBio ? 0.92 : 0.88;
      snowColors[i * 3 + 2] = 1.0;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    snowGeo.setAttribute('color', new THREE.BufferAttribute(snowColors, 3));
    const snowMat = new THREE.PointsMaterial({
      size: 0.24,
      map: textures.glowSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    snowPoints.frustumCulled = false;
    scene.add(snowPoints);

    // Pooled Bubble Wake Trail (160 bubbles)
    const bubbleCount = 160;
    const bubblePos = new Float32Array(bubbleCount * 3);
    const bubbleLife = new Float32Array(bubbleCount);
    let bubbleCursor = 0;
    for (let i = 0; i < bubbleCount; i++) {
      bubbleLife[i] = 0;
      bubblePos[i * 3 + 1] = -99999;
    }
    const bubbleGeo = new THREE.BufferGeometry();
    bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bubblePos, 3));
    const bubbleMat = new THREE.PointsMaterial({
      size: 0.16,
      map: textures.bubbleSprite,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const bubblePoints = new THREE.Points(bubbleGeo, bubbleMat);
    bubblePoints.frustumCulled = false;
    scene.add(bubblePoints);

    // In-World Waypoint Beacon Pillar
    const beaconGeo = new THREE.CylinderGeometry(0.6, 1.4, 240, 12, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    beaconMesh.visible = false;
    scene.add(beaconMesh);

    // Sonar Pulse Expanding Ring
    const sonarGeo = new THREE.RingGeometry(0.8, 1.35, 36);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    scene.add(sonarRing);
    let sonarTimer = -1;

    // Player Simulation State & 3D Fish Rig
    let sim: PlayerSimState = { ...initialSim };
    let fishRig: FishRig = buildProceduralFish(sim.species, maxAniso);
    scene.add(fishRig.root);

    // Local 3D world position (y = -sim.depthM)
    const playerWorldPos = new THREE.Vector3(0, -sim.depthM, 0);
    let trauma = 0;
    let timeSinceHudEmit = 0;
    let elapsed = 0;
    let introElapsed = 0;
    let prevPhase: GamePhase = phaseRef.current;
    let swimStrokeImpulse = 0;

    // Unified Input State
    const keys = new Set<string>();
    let pointerDown = false;
    let yawDeltaQueue = 0;
    let pitchDeltaQueue = 0;
    let lastPointerX = 0;
    let lastPointerY = 0;

    const clearInputs = () => {
      keys.clear();
      pointerDown = false;
    };

    const unlockAudio = () => audio.unlock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (pickerOpenRef.current || e.defaultPrevented || (e.target instanceof HTMLElement && e.target.closest('button, input, select, summary, dialog'))) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        if (phaseRef.current === 'playing') e.preventDefault();
      }
      keys.add(e.code);
      audio.unlock();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== canvas) return;
      audio.unlock();
      pointerDown = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown || phaseRef.current !== 'playing') return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      yawDeltaQueue += dx * 0.0045;
      pitchDeltaQueue -= dy * 0.0038;
    };
    const onPointerUp = () => {
      pointerDown = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const buildTelemetrySnapshot = (): HudTelemetry => {
      const info = getOceanInfo(sim.lat, sim.lon, sim.depthM);
      const nav = getWaypointNav(sim);
      let nearbyLandmark: string | null = null;
      for (const lm of OCEAN_LANDMARKS) {
        const d = haversineDistanceKm(sim.lat, sim.lon, lm.lat, lm.lon);
        if (d < 65) {
          nearbyLandmark = lm.name;
          if (!sim.discoveredLandmarks.includes(lm.id)) {
            sim.discoveredLandmarks.push(lm.id);
            callbacksRef.current.onLandmarkDiscovered(lm.name);
          }
          break;
        }
      }
      const speedKmh = Math.hypot(sim.speedMps, sim.verticalVelMps) * 3.6;
      return {
        speciesId: sim.species.id,
        speciesName: sim.species.name,
        lat: sim.lat,
        lon: sim.lon,
        depthM: sim.depthM,
        seafloorDepthM: info.seafloorDepthM,
        oceanName: info.oceanName,
        currentName: info.currentName,
        zoneLabel: info.zoneLabel,
        temperatureC: info.temperatureC,
        speedKmh,
        speedKnots: kmhToKnots(speedKmh),
        headingDeg: ((sim.headingRad * 180) / Math.PI) % 360,
        stamina: sim.stamina,
        pressureIntegrity: sim.pressureIntegrity,
        hasBreached: sim.hasBreached,
        elapsedRunSec: sim.elapsedRunSec,
        distanceSwumKm: sim.distanceSwumKm,
        topSpeedKmh: sim.topSpeedKmh,
        timeScale: sim.timeScale,
        waypointName: sim.waypointName,
        waypointDistanceKm: nav ? nav.distanceKm : null,
        waypointBearingDeg: nav ? nav.bearingDeg : null,
        hitLandWarning: sim.hitLandWarning,
        nearbyLandmark,
        outcome: sim.outcome,
        boostActive: sim.boostActive,
      };
    };

    const swapFishRig = (newSpecies: MarineSpecies) => {
      scene.remove(fishRig.root);
      fishRig.dispose();
      fishRig = buildProceduralFish(newSpecies, maxAniso);
      scene.add(fishRig.root);
    };

    engineRef.current = {
      resetRun: (species, lat, lon, depthM, mode) => {
        sim = {
          mode,
          species,
          lat,
          lon,
          depthM,
          headingRad: 0,
          pitchRad: mode === 'escape' ? 0.25 : 0,
          rollRad: 0,
          speedMps: 0,
          verticalVelMps: 0,
          stamina: 100,
          pressureIntegrity: 100,
          boostActive: false,
          hasBreached: mode === 'voyage' || depthM <= 2,
          elapsedRunSec: 0,
          distanceSwumKm: 0,
          maxDepthEscapedM: depthM,
          topSpeedKmh: 0,
          timeScale: 1,
          waypointId: sim.waypointId,
          waypointLat: sim.waypointLat,
          waypointLon: sim.waypointLon,
          waypointName: sim.waypointName,
          hitLandWarning: false,
          discoveredLandmarks: [...sim.discoveredLandmarks],
          outcome: 'none',
        };
        playerWorldPos.set(0, -depthM, 0);
        // Reset pickups and updrafts around new depth
        for (let i = 0; i < pickupCount; i++) {
          const ang = (i / pickupCount) * Math.PI * 2;
          const r = 14 + (i % 4) * 12;
          pickupPositions[i] = {
            x: playerWorldPos.x + Math.cos(ang) * r,
            y: -depthM + 10 + i * 16,
            z: playerWorldPos.z + Math.sin(ang) * r - 18,
            cooldown: 0,
          };
        }
        for (let i = 0; i < updraftCount; i++) {
          const a = (i / updraftCount) * Math.PI * 2;
          updraftOffsets[i] = {
            x: playerWorldPos.x + Math.cos(a) * 26,
            y: -depthM + 25 + i * 32,
            z: playerWorldPos.z + Math.sin(a) * 26 - 20,
          };
        }
        swapFishRig(species);
        clearInputs();
        callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
      },
      switchSpecies: (species) => {
        sim.species = species;
        swapFishRig(species);
        callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
      },
      setWaypoint: (id, lat, lon, name) => {
        sim.waypointId = id;
        sim.waypointLat = lat;
        sim.waypointLon = lon;
        sim.waypointName = name;
        callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
      },
      teleportTo: (lat, lon, depthM) => {
        sim.lat = lat;
        sim.lon = lon;
        sim.depthM = depthM;
        sim.pressureIntegrity = 100;
        sim.stamina = 100;
        sim.mode = 'voyage';
        sim.hasBreached = true;
        sim.outcome = 'none';
        playerWorldPos.y = -depthM;
        callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
      },
      setTimeScale: (scale) => {
        sim.timeScale = scale;
        callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
      },
      triggerSonarPing: () => {
        sonarTimer = 0;
        audio.playSonarPing();
      },
      triggerSwimStroke: () => {
        swimStrokeImpulse = 1.0;
        audio.unlock();
        audio.playSwimStroke();
      },
      toggleVR: async () => {
        const currentSession = renderer.xr.getSession();
        if (currentSession) {
          await currentSession.end();
          return false;
        }
        if (!xrNav) return false;
        try {
          const supported = await xrNav.isSessionSupported('immersive-vr');
          if (!supported) return false;
          const session = await xrNav.requestSession('immersive-vr', {
            optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
          });
          await renderer.xr.setSession(session);
          return true;
        } catch {
          return false;
        }
      },
    };

    // Camera tracking state
    const camPos = new THREE.Vector3(0, -sim.depthM + 3, 11);
    const camLook = new THREE.Vector3(0, -sim.depthM, 0);

    // GPU Post-Processing Composer (Bloom + Underwater Vignette — skipped on Software WebGL)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let vignettePass: ShaderPass | null = null;
    let outputPass: OutputPass | null = null;
    if (!isSoftwareGl) {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.55, 0.84);
      composer.addPass(bloomPass);
      vignettePass = new ShaderPass(VignetteShader);
      vignettePass.uniforms['offset'].value = 0.94;
      vignettePass.uniforms['darkness'].value = 1.0;
      composer.addPass(vignettePass);
      outputPass = new OutputPass();
      composer.addPass(outputPass);
    }

    // Resize handling
    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) {
        composer.setSize(w, h);
      }
      if (bloomPass) {
        bloomPass.resolution.set(w, h);
      }
    };
    window.addEventListener('resize', handleResize);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let lastTime = performance.now();
    let wasShowcase = true;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const currentPhase = phaseRef.current;
      if (pickerOpenRef.current && !renderer.xr.isPresenting) {
        clearInputs();
        audio.updateAmbience(currentPhase === 'title' ? 28 : sim.depthM, 0, false, currentPhase === 'title');
        if (isSoftwareGl) frameId = window.setTimeout(tick, 80);
        return;
      }
      if (currentPhase === 'loading' && prevPhase !== 'loading') {
        introElapsed = 0;
      }
      prevPhase = currentPhase;

      const showcaseMode = currentPhase === 'title' || currentPhase === 'loading';
      const reefSite = isSunlitReefSite(sim.lat, sim.lon);
      const reefVisible = reefSite && Math.hypot(playerWorldPos.x, playerWorldPos.z) < 147;
      const displayY = currentPhase === 'title' ? (reefVisible ? -7.8 : -28)
        : currentPhase === 'loading' ? (reefVisible ? -8 : -22)
        : playerWorldPos.y;

      if (currentPhase === 'title') {
        fishRig.root.visible = true;
        elapsed += dt;
        // Hero 3/4 side-profile showcase in sunlit-twilight reef shelf (title configurator sits on left)
        animateFishRig(fishRig, sim.species, elapsed, 4.5, false);
        fishRig.root.position.set(playerWorldPos.x, displayY, playerWorldPos.z);
        fishRig.root.rotation.set(0.05, -Math.PI * 0.36 + Math.sin(elapsed * 0.35) * 0.14, 0.04);

        const viewDist = 7.4 + Math.min(3.0, sim.species.lengthM * 0.28);
        camPos.set(
          playerWorldPos.x + 2.0 + Math.sin(elapsed * 0.3) * 0.65,
          displayY + 2.1 + Math.sin(elapsed * 0.5) * 0.28,
          playerWorldPos.z + viewDist,
        );
        camera.position.copy(camPos);
        if (reefVisible) {
          camera.position.set(1.3 + Math.sin(elapsed * 0.32) * 0.7, -6.7, 7.7);
          camera.lookAt(-1.8, -12.7, -18);
        } else {
          camera.lookAt(playerWorldPos.x - 1.75, displayY - 0.45, playerWorldPos.z);
        }

        for (let i = 0; i < pickupCount; i++) {
          const p = pickupPositions[i];
          _vec3A.set(p.x, displayY - 4 + (i % 5) * 4 + Math.sin(elapsed * 2 + i) * 0.4, p.z);
          _quatA.identity();
          _vec3B.set(0.75, 0.75, 0.75);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          pickupsMesh.setMatrixAt(i, _mat4);
        }
        pickupsMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < updraftCount; i++) {
          const u = updraftOffsets[i];
          _vec3A.set(u.x, displayY - 120, u.z);
          _quatA.identity();
          _vec3B.set(0.001, 0.001, 0.001);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          updraftMesh.setMatrixAt(i, _mat4);
        }
        updraftMesh.instanceMatrix.needsUpdate = true;
        audio.updateAmbience(28, 3.0, false, true);
        wasShowcase = true;
      } else if (currentPhase === 'loading') {
        fishRig.root.visible = true;
        // FIFA-Style Live 3D Walkout / Flyover Introduction across sunlit ocean & escort pod
        elapsed += dt;
        introElapsed += dt;

        const swimX = playerWorldPos.x + Math.sin(introElapsed * 0.35) * 5.0;
        const swimZ = playerWorldPos.z - introElapsed * 3.8;
        const swimY = displayY + Math.sin(introElapsed * 0.85) * 1.1;

        animateFishRig(fishRig, sim.species, elapsed, 8.2, true);
        fishRig.root.position.set(swimX, swimY, swimZ);
        const swimYaw = -Math.cos(introElapsed * 0.35) * 0.32;
        fishRig.root.rotation.set(Math.cos(introElapsed * 0.85) * 0.08, swimYaw, Math.sin(introElapsed * 0.35) * 0.14);

        if (sim.species.id === 'diver' && Math.random() < dt * 3) {
          const idx = bubbleCursor % bubbleCount;
          bubbleCursor++;
          bubblePos[idx * 3] = swimX + (Math.random() - 0.5) * 0.55;
          bubblePos[idx * 3 + 1] = swimY - 0.1;
          bubblePos[idx * 3 + 2] = swimZ + 1.2;
          bubbleLife[idx] = 1.0;
        }

        // Gentle escort leviathans gliding alongside in formation
        for (let i = 0; i < stalkerCount; i++) {
          const st = stalkers[i];
          const side = i % 2 === 0 ? 1 : -1;
          st.x = swimX + side * (16 + i * 4.5);
          st.y = swimY + (i - 1.5) * 3.2 + Math.sin(elapsed + i) * 1.1;
          st.z = swimZ - 10 + i * 6;
          st.group.position.set(st.x, st.y, st.z);
          st.group.lookAt(st.x, st.y, st.z - 12);
          st.lightMat.emissiveIntensity = 1.5 + Math.sin(elapsed * 2 + i) * 0.35;
        }

        // 3 Dynamic FIFA Broadcast Camera Cuts (intimate, rock-free hero framing)
        const viewDist = 5.2 + Math.min(2.8, sim.species.lengthM * 0.25);
        if (introElapsed < 3.4) {
          // Cut 1: Sweeping sunlit wide crane gliding down into the swimming escort pod
          const t1 = introElapsed / 3.4;
          camPos.set(
            swimX + THREE.MathUtils.lerp(8.2, 4.4, t1),
            swimY + THREE.MathUtils.lerp(4.2, 1.5, t1),
            swimZ - THREE.MathUtils.lerp(9.5, 3.6, t1),
          );
          camera.position.copy(camPos);
          camera.lookAt(swimX, swimY + 0.15, swimZ - 1.2);
        } else if (introElapsed < 6.8) {
          // Cut 2: Tight low lateral hero tracking shot gliding right beside creature mid-stroke
          const t2 = (introElapsed - 3.4) / 3.4;
          camPos.set(
            swimX - THREE.MathUtils.lerp(4.4, 3.6, t2),
            swimY - 0.35 + t2 * 0.85,
            swimZ - THREE.MathUtils.lerp(2.6, -1.6, t2),
          );
          camera.position.copy(camPos);
          camera.lookAt(swimX, swimY + 0.1, swimZ - 0.6);
        } else {
          // Cut 3: Heroic 3/4 orbital sweep settling smoothly behind player ready for handoff
          const t3 = Math.min(1, (introElapsed - 6.8) / 3.2);
          const orbitAngle = THREE.MathUtils.lerp(-Math.PI * 0.52, 0, t3);
          camPos.set(
            swimX + Math.sin(orbitAngle) * viewDist,
            swimY + THREE.MathUtils.lerp(0.65, 1.35, t3),
            swimZ + Math.cos(orbitAngle) * viewDist,
          );
          camera.position.copy(camPos);
          camera.lookAt(swimX, swimY + 0.25, swimZ - 3.5);
        }

        for (let i = 0; i < pickupCount; i++) {
          const p = pickupPositions[i];
          _vec3A.set(swimX + p.x, swimY - 4 + (i % 5) * 4 + Math.sin(elapsed * 2 + i) * 0.4, swimZ + (i - 9) * 9);
          _quatA.identity();
          _vec3B.set(0.75, 0.75, 0.75);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          pickupsMesh.setMatrixAt(i, _mat4);
        }
        pickupsMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < updraftCount; i++) {
          const u = updraftOffsets[i];
          _vec3A.set(u.x, displayY - 120, u.z);
          _quatA.identity();
          _vec3B.set(0.001, 0.001, 0.001);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          updraftMesh.setMatrixAt(i, _mat4);
        }
        updraftMesh.instanceMatrix.needsUpdate = true;

        audio.updateAmbience(22, 6.5, true);
        wasShowcase = true;
      } else if (currentPhase === 'playing') {
        const justEnteredPlay = wasShowcase;
        wasShowcase = false;
        elapsed += dt;

        // Read keyboard, pointer, and WebXR controller swimming inputs
        let forward = 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;

        let strafe = 0;
        if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;

        let ascend = 0;
        if (keys.has('Space') || keys.has('KeyE')) ascend += 1;
        if (keys.has('KeyC') || keys.has('ControlLeft') || keys.has('KeyQ')) ascend -= 1;

        const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');

        // Decay natural swim stroke surge & check WebXR breaststroke motion / thumbsticks
        swimStrokeImpulse = Math.max(0, swimStrokeImpulse - dt * 1.45);
        if (renderer.xr.isPresenting) {
          const d0 = xrCtrl0.position.distanceTo(prevCtrl0Pos);
          const d1 = xrCtrl1.position.distanceTo(prevCtrl1Pos);
          const ctrlStrokeSpeed = (d0 + d1) / Math.max(0.001, dt);
          if (ctrlStrokeSpeed > 0.35) {
            swimStrokeImpulse = Math.min(1, swimStrokeImpulse + ctrlStrokeSpeed * 0.25);
          }
          prevCtrl0Pos.copy(xrCtrl0.position);
          prevCtrl1Pos.copy(xrCtrl1.position);

          const session = renderer.xr.getSession();
          if (session) {
            for (const src of session.inputSources) {
              const gp = src.gamepad;
              if (!gp || gp.axes.length < 4) continue;
              const axX = gp.axes[2] || 0;
              const axY = gp.axes[3] || 0;
              if (Math.abs(axX) > 0.18) strafe += axX;
              if (Math.abs(axY) > 0.18) forward -= axY;
              if (gp.buttons[0]?.pressed) swimStrokeImpulse = Math.max(swimStrokeImpulse, 0.85);
            }
          }
        }

        const yawDelta = yawDeltaQueue;
        const pitchDelta = pitchDeltaQueue;
        yawDeltaQueue = 0;
        pitchDeltaQueue = 0;

        // Check hydrothermal updraft rings
        let updraftLift = 0;
        for (let i = 0; i < updraftCount; i++) {
          const u = updraftOffsets[i];
          const dx = playerWorldPos.x - u.x;
          const dy = playerWorldPos.y - u.y;
          const dz = playerWorldPos.z - u.z;
          if (dx * dx + dz * dz < 36 && Math.abs(dy) < 9) {
            updraftLift = 14.0;
            sim.stamina = Math.min(100, sim.stamina + 35 * dt);
            sim.pressureIntegrity = Math.min(100, sim.pressureIntegrity + 25 * dt);
          }
          // Recycle updrafts far below/behind player
          if (u.y < playerWorldPos.y - 90) {
            u.y = playerWorldPos.y + 70 + Math.random() * 60;
            u.x = playerWorldPos.x + (Math.random() - 0.5) * 65;
            u.z = playerWorldPos.z + (Math.random() - 0.5) * 65;
          }
        }

        const stepOut = stepPlayerSimulation(
          sim,
          { forward, strafe, ascend, boost, yawDelta, pitchDelta, swimStrokeBoost: swimStrokeImpulse },
          dt,
          updraftLift,
        );

        playerWorldPos.x += stepOut.localDeltaX;
        playerWorldPos.z += stepOut.localDeltaZ;
        if (reefVisible) {
          const bottomDepth = -reefBedHeight(playerWorldPos.x, playerWorldPos.z) - 0.8;
          if (sim.depthM > bottomDepth) {
            sim.depthM = bottomDepth;
            sim.verticalVelMps = Math.max(0, sim.verticalVelMps);
          }
        }
        playerWorldPos.y = -sim.depthM;

        if (stepOut.justBreached) {
          audio.playSurfaceBreach();
          trauma = Math.min(1, trauma + 0.25);
          callbacksRef.current.onBreachEvent(buildTelemetrySnapshot());
        }

        // Update pickups (bioluminescent light clusters)
        for (let i = 0; i < pickupCount; i++) {
          const p = pickupPositions[i];
          if (p.cooldown > 0) {
            p.cooldown -= dt;
          } else {
            const dx = playerWorldPos.x - p.x;
            const dy = playerWorldPos.y - p.y;
            const dz = playerWorldPos.z - p.z;
            if (dx * dx + dy * dy + dz * dz < 14) {
              sim.stamina = Math.min(100, sim.stamina + 38);
              p.cooldown = 8;
              p.x = playerWorldPos.x + (Math.random() - 0.5) * 70;
              p.y = Math.min(-6, playerWorldPos.y + 18 + Math.random() * 55);
              p.z = playerWorldPos.z + (Math.random() - 0.5) * 70;
              audio.playPickupChime();
            } else if (
              Math.abs(dx) > 95 ||
              Math.abs(dz) > 95 ||
              p.y < playerWorldPos.y - 80
            ) {
              p.x = playerWorldPos.x + (Math.random() - 0.5) * 75;
              p.y = Math.min(-6, playerWorldPos.y + 10 + Math.random() * 65);
              p.z = playerWorldPos.z + (Math.random() - 0.5) * 75;
            }
          }
          const bob = Math.sin(elapsed * 2.4 + i) * 0.45;
          const sc = p.cooldown > 0 ? 0.001 : 1.0 + Math.sin(elapsed * 3.5 + i) * 0.14;
          _vec3A.set(p.x, p.y + bob, p.z);
          _quatA.identity();
          _vec3B.set(sc, sc, sc);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          pickupsMesh.setMatrixAt(i, _mat4);
        }
        pickupsMesh.instanceMatrix.needsUpdate = true;

        // Update hydrothermal updraft rings
        for (let i = 0; i < updraftCount; i++) {
          const u = updraftOffsets[i];
          const pulse = 0.92 + Math.sin(elapsed * 3.2 + i) * 0.12;
          _vec3A.set(u.x, u.y + Math.sin(elapsed * 2 + i) * 1.2, u.z);
          _quatA.identity();
          _vec3B.set(pulse, pulse, pulse);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          updraftMesh.setMatrixAt(i, _mat4);
        }
        updraftMesh.instanceMatrix.needsUpdate = true;

        // Peaceful Ocean Companions & Bioluminescent Giants gliding alongside
        for (let i = 0; i < stalkerCount; i++) {
          const st = stalkers[i];
          const distSq =
            (playerWorldPos.x - st.x) ** 2 +
            (playerWorldPos.y - st.y) ** 2 +
            (playerWorldPos.z - st.z) ** 2;

          if (distSq > 140 * 140) {
            st.x = playerWorldPos.x + (Math.random() - 0.5) * 90;
            st.y = Math.min(-18, playerWorldPos.y + (Math.random() - 0.4) * 50);
            st.z = playerWorldPos.z + (Math.random() - 0.5) * 90;
          }

          st.lightMat.emissiveIntensity = 1.4 + Math.sin(elapsed * 2.1 + i) * 0.35;
          st.phase += dt * 0.55;
          st.x += Math.cos(st.phase) * 5.2 * dt;
          st.z += Math.sin(st.phase) * 5.2 * dt;

          st.group.position.set(st.x, st.y, st.z);
          st.group.lookAt(
            st.x - Math.sin(st.phase),
            st.y,
            st.z + Math.cos(st.phase),
          );
        }

        // Position & animate Hero Fish / Swimmer Rig
        fishRig.root.position.copy(playerWorldPos);
        _eulerA.set(sim.pitchRad, -sim.headingRad, sim.rollRad, 'YXZ');
        fishRig.root.quaternion.setFromEuler(_eulerA);
        animateFishRig(fishRig, sim.species, elapsed, sim.speedMps, sim.boostActive);

        if (sim.species.id === 'diver' && sim.depthM < 4 && sim.depthM > 0.3 && Math.random() < dt * 3) {
          const spawnCount = sim.boostActive ? 2 : 1;
          for (let b = 0; b < spawnCount; b++) {
            const idx = bubbleCursor % bubbleCount;
            bubbleCursor++;
            bubblePos[idx * 3] = playerWorldPos.x + (Math.random() - 0.5) * 0.65;
            bubblePos[idx * 3 + 1] = playerWorldPos.y - 0.15 + (Math.random() - 0.5) * 0.4;
            bubblePos[idx * 3 + 2] = playerWorldPos.z + (Math.random() - 0.5) * 0.65;
            bubbleLife[idx] = 1.0;
          }
        }

        // Camera Tracking: WebXR VR 6DoF Rig vs First-Person View vs Third-Person Chase Cam
        if (renderer.xr.isPresenting) {
          fishRig.root.visible = cameraModeRef.current !== 'first';
          playerCamRig.position.copy(playerWorldPos);
          if (cameraModeRef.current === 'third') {
            _vec3A.set(0, 1.1, 4.2).applyQuaternion(fishRig.root.quaternion);
            playerCamRig.position.add(_vec3A);
          }
          _eulerA.set(0, -sim.headingRad, 0, 'YXZ');
          playerCamRig.quaternion.setFromEuler(_eulerA);
        } else {
          fishRig.root.visible = cameraModeRef.current !== 'first' || !reefVisible;
          playerCamRig.position.set(0, 0, 0);
          playerCamRig.quaternion.identity();

          if (cameraModeRef.current === 'first') {
            _vec3A
              .copy(fishRig.fpvLocalOffset)
              .multiply(fishRig.root.scale)
              .applyQuaternion(fishRig.root.quaternion)
              .add(playerWorldPos);
            _vec3A.y += Math.sin(elapsed * 5.2) * 0.03 * Math.min(1, sim.speedMps / 8);
            camPos.copy(_vec3A);

            if (trauma > 0) {
              trauma = Math.max(0, trauma - dt * 1.4);
              const shake = trauma * trauma * 0.25;
              camera.position.set(
                camPos.x + (Math.random() - 0.5) * shake,
                camPos.y + (Math.random() - 0.5) * shake,
                camPos.z + (Math.random() - 0.5) * shake,
              );
            } else {
              camera.position.copy(camPos);
            }
            const fpvSlerp = justEnteredPlay ? 1 : 1 - Math.exp(-18 * dt);
            camera.quaternion.slerp(fishRig.root.quaternion, fpvSlerp);

            const targetFov = sim.boostActive ? 80 : 70 + Math.min(6, sim.speedMps * 0.2);
            camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
            camera.updateProjectionMatrix();
          } else {
            const baseCamDist = 4.6 + Math.min(2.5, sim.species.lengthM * 0.22);
            _vec3A.set(baseCamDist * 0.24, 1.55, baseCamDist).applyQuaternion(fishRig.root.quaternion).add(playerWorldPos);
            const dampK = justEnteredPlay ? 1 : 1 - Math.exp(-12 * dt);
            camPos.lerp(_vec3A, dampK);

            _vec3B.set(0, 0.25, -4.5).applyQuaternion(fishRig.root.quaternion).add(playerWorldPos);
            camLook.lerp(_vec3B, dampK);

            if (trauma > 0) {
              trauma = Math.max(0, trauma - dt * 1.4);
              const shake = trauma * trauma * 0.45;
              camera.position.set(
                camPos.x + (Math.random() - 0.5) * shake,
                camPos.y + (Math.random() - 0.5) * shake,
                camPos.z + (Math.random() - 0.5) * shake,
              );
            } else {
              camera.position.copy(camPos);
            }
            camera.lookAt(camLook);

            const targetFov = sim.boostActive ? 68 : 60 + Math.min(5, sim.speedMps * 0.18);
            camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
            camera.updateProjectionMatrix();
          }
        }

        audio.updateAmbience(sim.depthM, sim.speedMps, true);

        // Emit throttled HUD telemetry (~10 Hz)
        timeSinceHudEmit += dt;
        if (timeSinceHudEmit >= 0.09) {
          timeSinceHudEmit = 0;
          callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
        }
      } else {
        audio.updateAmbience(sim.depthM, 0, false);
      }

      // === Update Shared World Visuals (Depth Lighting, Surface, Seabed, Particles, Beacon) ===
      const depth = showcaseMode ? -displayY : Math.max(0, sim.depthM);
      const aboveWater = camera.position.y > 0.1 && !renderer.xr.isPresenting;
      const waterDepth = renderer.xr.isPresenting ? depth : Math.max(0, -camera.position.y);
      waterBackdrop.visible = !aboveWater;
      waterBackdrop.position.copy(renderer.xr.isPresenting ? playerCamRig.position : camera.position);
      waterBackdrop.material.uniforms.surfaceLight.value = Math.exp(-waterDepth / 65);
      jellyMesh.visible = !reefVisible;
      tentacleMesh.visible = !reefVisible;
      pickupsMesh.visible = !reefVisible;
      updraftMesh.visible = !reefVisible;
      jellyMat.emissiveIntensity = THREE.MathUtils.smoothstep(depth, 150, 700) * 0.38;
      const deepFauna = !showcaseMode && depth >= 185;
      for (const stalker of stalkers) stalker.group.visible = deepFauna;
      const redLight = Math.exp(-depth / 23);
      const greenLight = Math.exp(-depth / 125);
      const blueLight = Math.exp(-depth / 230) * (1 - THREE.MathUtils.smoothstep(depth, 680, 1000));

      if (aboveWater) {
        sky.visible = true;
        scene.background = _colorSurfaceSky;
        (scene.fog as THREE.FogExp2).color.copy(_colorSurfaceSky);
        (scene.fog as THREE.FogExp2).density = 0.0018;
        hemiLight.color.copy(_openWaterLight);
        hemiLight.intensity = 1.4;
        sunLight.color.set('#fff2d6');
        sunLight.intensity = 3.0;
        scene.environmentIntensity = 1;
        heroLight.intensity = 1.5;
        heroRimLight.intensity = 1.2;
      } else {
        sky.visible = false;
        const twilight = 1 - Math.exp(-waterDepth / 105);
        const midnight = THREE.MathUtils.smoothstep(waterDepth, 215, 1050);
        _colorA.copy(reefVisible ? _colorReef : _colorShallow).lerp(_colorTwilight, twilight).lerp(_colorAbyss, midnight);
        scene.background = _colorA;
        (scene.fog as THREE.FogExp2).color.copy(_colorA);
        (scene.fog as THREE.FogExp2).density = (reefVisible ? 0.016 : 0.009) + midnight * 0.004;

        // Approximate wavelength-dependent attenuation, with local fill for visibility below the photic zone.
        sunLight.color.setRGB(0.22 + redLight * 0.78, 0.53 + greenLight * 0.38, 0.91);
        sunLight.intensity = blueLight * (reefVisible ? 3.4 : 2.7);
        hemiLight.color.copy(reefVisible ? _reefLight : _openWaterLight);
        hemiLight.intensity = 0.08 + blueLight * (reefVisible ? 1.55 : 1.1);
        scene.environmentIntensity = 0.1 + blueLight * 0.78;
        heroLight.intensity = 1.9 + midnight * 1.7;
        heroRimLight.intensity = 1.5 + midnight * 0.65;
      }

      const activeFocusX = currentPhase === 'loading' ? fishRig.root.position.x : playerWorldPos.x;
      const activeFocusZ = currentPhase === 'loading' ? fishRig.root.position.z : playerWorldPos.z;
      heroLight.position.set(activeFocusX + 4.5, displayY + 4.5, activeFocusZ + 5.0);
      heroRimLight.position.set(activeFocusX - 5.2, displayY + 1.5, activeFocusZ - 5.5);

      // Keep sun, surface, god-rays, and seabed centered under focus XZ
      surfaceMesh.position.set(activeFocusX, 0, activeFocusZ);
      surfaceMat.uniforms.uTime.value = elapsed;
      surfaceMat.uniforms.uCameraPos.value.copy(camera.position);
      surfaceMat.uniforms.uWaterColor.value.copy(_colorA);
      surfaceMesh.visible = aboveWater || waterDepth < 245;

      godRayGroup.position.set(activeFocusX, 0, activeFocusZ);
      godRayMat.uniforms.uTime.value = elapsed;
      godRayMat.uniforms.uIntensity.value = Math.exp(-waterDepth / 33) * 0.62;
      godRayGroup.visible = waterDepth < 145;

      const info = getOceanInfo(sim.lat, sim.lon, sim.depthM);
      const floorY = showcaseMode ? -41 : -Math.max(24, info.seafloorDepthM);
      if (vignettePass) vignettePass.enabled = !reefVisible;
      reef.update(elapsed, reefVisible);
      seabedMesh.visible = !reefVisible;
      seabedMesh.position.set(activeFocusX, floorY, activeFocusZ);
      if (seabedMat.userData.shader) {
        seabedMat.userData.shader.uniforms.uTime.value = elapsed;
        seabedMat.userData.shader.uniforms.uCausticStrength.value = showcaseMode
          ? 0.75
          : Math.exp(-info.seafloorDepthM / 38);
      }

      sunLight.position.set(activeFocusX + 55, 140, activeFocusZ - 45);
      sunLight.target.position.set(activeFocusX, displayY, activeFocusZ);

      // Update Bioluminescent Jellyfish Bells & Trailing Tentacles
      for (let i = 0; i < jellyCount; i++) {
        const ang = (i / jellyCount) * Math.PI * 2 + elapsed * 0.04;
        const rad = 14 + (i % 5) * 9;
        const yOff = ((i * 11 + elapsed * 1.4) % 70) - 35;
        const pulseXZ = 0.9 + Math.sin(elapsed * 3.2 + i) * 0.16;
        const pulseY = 1.05 - Math.sin(elapsed * 3.2 + i) * 0.14;
        const jx = activeFocusX + Math.cos(ang) * rad;
        const jy = Math.min(-4, displayY + yOff);
        const jz = activeFocusZ + Math.sin(ang) * rad;
        _vec3A.set(jx, jy, jz);
        _quatA.identity();
        _vec3B.set(pulseXZ, pulseY, pulseXZ);
        _mat4.compose(_vec3A, _quatA, _vec3B);
        jellyMesh.setMatrixAt(i, _mat4);

        for (let t = 0; t < tentaclesPerJelly; t++) {
          const ta = (t / tentaclesPerJelly) * Math.PI * 2 + i * 0.4;
          const sway = Math.sin(elapsed * 2.5 + i + t) * 0.14;
          _vec3A.set(jx + Math.cos(ta) * 0.34, jy + 0.12, jz + Math.sin(ta) * 0.34);
          _eulerA.set(sway, ta, Math.cos(elapsed * 2.2 + t) * 0.12);
          _quatA.setFromEuler(_eulerA);
          _vec3B.set(1, 0.85 + (t % 2) * 0.3, 1);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          tentacleMesh.setMatrixAt(i * tentaclesPerJelly + t, _mat4);
        }
      }
      jellyMesh.instanceMatrix.needsUpdate = true;
      tentacleMesh.instanceMatrix.needsUpdate = true;

      // Basalt spires strictly anchored on the seafloor when near the seabed
      const nearSeafloor = Math.abs(displayY - floorY) < 190;
      spires.visible = nearSeafloor && !reefVisible;
      if (spires.visible) {
        for (let i = 0; i < spireCount; i++) {
          const sp = spireOffsets[i];
          const spireHeight = 26 * sp.sy;
          const worldY = floorY + spireHeight * 0.42;
          _vec3A.set(activeFocusX + sp.x, worldY, activeFocusZ + sp.z);
          _eulerA.set(0, sp.rotY, 0);
          _quatA.setFromEuler(_eulerA);
          _vec3B.set(sp.sx, sp.sy, sp.sx);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          spires.setMatrixAt(i, _mat4);
        }
        spires.instanceMatrix.needsUpdate = true;
      }

      // Flanking abyssal trench canyon walls during deep escapes
      canyonMesh.visible = !showcaseMode && depth > 220;
      if (canyonMesh.visible) {
        const bandStep = 64;
        const baseBandY = Math.round(displayY / bandStep) * bandStep;
        for (let i = 0; i < canyonCount; i++) {
          const cw = canyonOffsets[i];
          _vec3A.set(
            activeFocusX + cw.side * (36 + (i % 3) * 10),
            baseBandY + cw.yBand,
            activeFocusZ + cw.zOff,
          );
          _eulerA.set(0, cw.rotY, cw.side * -0.08);
          _quatA.setFromEuler(_eulerA);
          _vec3B.set(cw.sx, cw.sy, cw.sx);
          _mat4.compose(_vec3A, _quatA, _vec3B);
          canyonMesh.setMatrixAt(i, _mat4);
        }
        canyonMesh.instanceMatrix.needsUpdate = true;
      }

      // Ambient pelagic fish school (swims dynamically in formation during FIFA intro!)
      const schoolVisible = depth < 500 && !reefVisible;
      pelagicSchool.update(schoolVisible, elapsed * 7.8);
      if (schoolVisible) {
        for (let i = 0; i < schoolCount; i++) {
          if (currentPhase === 'loading') {
            const lane = (i % 8) - 3.5;
            const row = Math.floor(i / 8);
            const sx = activeFocusX + lane * 3.1 + Math.sin(elapsed * 2.2 + i) * 0.9;
            const sy = displayY + ((i % 5) - 2) * 1.9 + Math.cos(elapsed * 1.8 + i) * 0.6;
            const sz = activeFocusZ - 14 + row * 4.2 + Math.sin(i * 1.3) * 1.4;
            const sc = 0.85 + (i % 4) * 0.1;
            _vec3A.set(sx, sy, sz);
            _eulerA.set(0, Math.sin(elapsed * 1.5 + i) * 0.08, 0);
            _quatA.setFromEuler(_eulerA);
            _vec3B.set(sc, sc, sc);
            _mat4.compose(_vec3A, _quatA, _vec3B);
          } else {
            const ang = elapsed * 0.45 + (i / schoolCount) * Math.PI * 2;
            const r = 20 + (i % 6) * 4.5;
            const sy = Math.min(-4, displayY + ((i % 7) - 3) * 3.5);
            const sc = 0.82 + (i % 5) * 0.1;
            _vec3A.set(
              activeFocusX + Math.cos(ang) * r,
              sy + Math.sin(elapsed * 2 + i) * 0.6,
              activeFocusZ + Math.sin(ang) * r,
            );
            _eulerA.set(0, -ang + Math.PI, 0);
            _quatA.setFromEuler(_eulerA);
            _vec3B.set(sc, sc, sc);
            _mat4.compose(_vec3A, _quatA, _vec3B);
          }
          schoolMesh.setMatrixAt(i, _mat4);
        }
        schoolMesh.instanceMatrix.needsUpdate = true;
      }

      // Wrap marine snow volume around camera (zero GC!)
      const halfBox = snowBox * 0.5;
      const snowArr = snowGeo.attributes.position.array as Float32Array;
      const snowRefX = activeFocusX;
      const snowRefY = displayY;
      const snowRefZ = activeFocusZ;
      for (let i = 0; i < snowCount; i++) {
        const ix = i * 3;
        let sx = snowArr[ix];
        let sy = snowArr[ix + 1];
        let sz = snowArr[ix + 2];
        sy += dt * 0.35;
        if (sx - snowRefX > halfBox) sx -= snowBox;
        else if (sx - snowRefX < -halfBox) sx += snowBox;
        if (sy - snowRefY > halfBox) sy -= snowBox;
        else if (sy - snowRefY < -halfBox) sy += snowBox;
        if (sz - snowRefZ > halfBox) sz -= snowBox;
        else if (sz - snowRefZ < -halfBox) sz += snowBox;
        snowArr[ix] = sx;
        snowArr[ix + 1] = sy;
        snowArr[ix + 2] = sz;
      }
      snowGeo.attributes.position.needsUpdate = true;

      // Update pooled bubbles rising toward surface
      const bArr = bubbleGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < bubbleCount; i++) {
        if (bubbleLife[i] > 0) {
          bubbleLife[i] -= dt * 0.45;
          bArr[i * 3 + 1] += dt * 4.8;
          if (bArr[i * 3 + 1] > 0 || bubbleLife[i] <= 0) {
            bubbleLife[i] = 0;
            bArr[i * 3 + 1] = -99999;
          }
        }
      }
      bubbleGeo.attributes.position.needsUpdate = true;

      // Waypoint 3D Beacon
      const nav = getWaypointNav(sim);
      if (nav && nav.distanceKm > 0.5 && !showcaseMode) {
        beaconMesh.visible = true;
        const brngRad = (nav.bearingDeg * Math.PI) / 180;
        const beaconDist = 115;
        beaconMesh.position.set(
          playerWorldPos.x + Math.sin(brngRad) * beaconDist,
          playerWorldPos.y,
          playerWorldPos.z - Math.cos(brngRad) * beaconDist,
        );
      } else {
        beaconMesh.visible = false;
      }

      // Sonar ring pulse
      if (sonarTimer >= 0) {
        sonarTimer += dt * 2.2;
        if (sonarTimer > 1.8) {
          sonarTimer = -1;
          sonarMat.opacity = 0;
        } else {
          sonarRing.position.copy(playerWorldPos);
          sonarRing.scale.setScalar(1 + sonarTimer * 48);
          sonarMat.opacity = (1 - sonarTimer / 1.8) * 0.75;
        }
      }

      if (composer && !renderer.xr.isPresenting) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      }
    }

    // Emit initial snapshot and start paced loop (setAnimationLoop powers both GPU & WebXR)
    callbacksRef.current.onTelemetry(buildTelemetrySnapshot());
    if (isSoftwareGl) {
      tick();
    } else {
      renderer.setAnimationLoop(tick);
    }

    return () => {
      renderer.setAnimationLoop(null);
      clearTimeout(frameId);
      renderer.xr.removeEventListener('sessionstart', onXRSessionStart);
      renderer.xr.removeEventListener('sessionend', onXRSessionEnd);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', handleResize);
      fishRig.dispose();
      surfaceGeo.dispose();
      surfaceMat.dispose();
      waterBackdrop.geometry.dispose();
      waterBackdrop.material.dispose();
      godRayGeo.dispose();
      godRayMat.dispose();
      seabedGeo.dispose();
      seabedMat.dispose();
      reef.dispose();
      spireGeo.dispose();
      spireMat.dispose();
      jellyGeo.dispose();
      jellyMat.dispose();
      tentacleGeo.dispose();
      tentacleMat.dispose();
      pickupGeo.dispose();
      pickupMat.dispose();
      updraftGeo.dispose();
      updraftMat.dispose();
      pelagicSchool.dispose();
      schoolMesh.dispose();
      schoolGeo.dispose();
      schoolMat.dispose();
      stalkerBodyGeo.dispose();
      stalkerDorsalGeo.dispose();
      stalkerTailGeo.dispose();
      stalkerPecGeo.dispose();
      stalkerBodyMat.dispose();
      stalkerFinMat.dispose();
      stalkerEyeGeo.dispose();
      for (const st of stalkers) {
        st.lightMat.dispose();
      }
      snowGeo.dispose();
      snowMat.dispose();
      bubbleGeo.dispose();
      bubbleMat.dispose();
      beaconGeo.dispose();
      beaconMat.dispose();
      sonarGeo.dispose();
      sonarMat.dispose();
      if (composer) {
        outputPass?.dispose();
        vignettePass?.dispose();
        composer.dispose();
      }
      renderer.dispose();
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
      audio.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="ocean-viewport"
      className="fixed inset-0 w-full h-full overflow-hidden"
    />
  );
}
