import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { MarineSpecies } from '../world/species';
import { underwaterCaustic } from './oceanShaders';

export type SwimStyle = 'lateral' | 'vertical' | 'wing' | 'ribbon' | 'scull';

interface ModelPose {
  file: string;
  heading?: number;
  pitch?: number;
  roll?: number;
}

const PLAYABLE_FISH: Record<string, ModelPose> = {
  sailfish: { file: 'sailfish' },
  mako: { file: 'shortfin-mako-shark' },
  tuna: { file: 'bluefin-tuna' },
  orca: { file: 'orca' },
  sperm_whale: { file: 'sperm-whale' },
  manta: { file: 'giant-manta-ray' },
  oarfish: { file: 'oarfish' },
  anglerfish: { file: 'anglerfish' },
  greenland_shark: { file: 'greenland-shark' },
};

export const PELAGIC_FISH_MODEL = { file: 'bluefin-tuna-school' };

export const REEF_FISH_MODELS: Record<string, ModelPose> = {
  tang: { file: 'blue-tang-fish' },
  butterfly: { file: 'longnose-butterflyfish' },
  clownfish: { file: 'clownfish' },
  lionfish: { file: 'lionfish' },
};

interface FishSurface {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export interface FishModel {
  surfaces: FishSurface[];
  size: THREE.Vector3;
}

interface SwimUniforms {
  phase: { value: number };
  strength: { value: number };
  time: { value: number };
}

const assets = import.meta.glob<string>('../assets/fish/*.glb', { eager: true, query: '?url', import: 'default' });
const modelCache = new Map<string, Promise<FishModel>>();

const warmHighlight = new THREE.Color('#c5dcee');

export function loadFishModel(pose: ModelPose): Promise<FishModel> {
  const cached = modelCache.get(pose.file);
  if (cached) return cached;
  const url = assets['../assets/fish/' + pose.file + '.glb'];
  if (!url) return Promise.reject(new Error('Unknown fish model ' + pose.file));

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const ready = loader.loadAsync(url).then(({ scene }) => {
    const angle = new THREE.Euler(pose.pitch ?? 0, pose.heading ?? Math.PI, pose.roll ?? 0, 'YXZ');
    const turn = new THREE.Matrix4().makeRotationFromEuler(angle);
    const bounds = new THREE.Box3();
    const surfaces: FishSurface[] = [];

    scene.updateMatrixWorld(true);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
      const geometry = object.geometry.clone();

      // Keep model-space deformation stable even when a glTF primitive uses mesh quantization.
      const positions = geometry.attributes.position;
      const floats = new Float32Array(positions.count * 3);
      const vertex = new THREE.Vector3();
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).toArray(floats, i * 3);
      }
      geometry.setAttribute('position', new THREE.BufferAttribute(floats, 3));
      geometry.applyMatrix4(object.matrixWorld).applyMatrix4(turn);
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox!);
      surfaces.push({ geometry, material: object.material });
    });
    if (surfaces.length === 0) throw new Error('The fish model contains no supported mesh');

    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const scale = 1 / Math.max(size.x, size.y, size.z);
    const originals = new Set<THREE.BufferGeometry>();
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) originals.add(object.geometry);
    });
    originals.forEach((geometry) => geometry.dispose());

    for (const { geometry, material } of surfaces) {
      const sourceNormals = geometry.attributes.normal;
      if (!sourceNormals) geometry.computeVertexNormals();
      geometry.translate(-center.x, -center.y, -center.z).scale(scale, scale, scale);
      geometry.computeBoundingSphere();
      if (material.map) material.map.anisotropy = 4;
    }
    return { surfaces, size: size.multiplyScalar(scale) };
  }).catch((error: unknown) => {
    modelCache.delete(pose.file);
    throw error;
  });
  modelCache.set(pose.file, ready);
  return ready;
}

export function makeFishMaterial(
  source: THREE.MeshStandardMaterial,
  animation: SwimUniforms,
  style: SwimStyle,
  extent: THREE.Vector3,
  instanced: boolean,
  surfaceStyle: 'scaled' | 'smooth' = 'scaled',
) {
  const material = new THREE.MeshPhysicalMaterial({
    map: source.map,
    color: source.color,
    normalMap: source.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.49,
    roughnessMap: source.roughnessMap,
    metalness: 0,
    aoMap: source.aoMap,
    aoMapIntensity: 0.58,
    clearcoat: style === 'vertical' ? 0.28 : 0.21,
    clearcoatRoughness: 0.30,
    sheen: 0.20,
    sheenColor: warmHighlight,
    sheenRoughness: 0.58,
    side: THREE.DoubleSide,
  });
  const scaled = surfaceStyle === 'scaled';
  material.roughness = scaled ? 0.44 : 0.54;
  material.clearcoatRoughness = scaled ? 0.24 : 0.34;
  const styleIndex = ['lateral', 'vertical', 'wing', 'ribbon', 'scull'].indexOf(style);
  material.customProgramCacheKey = () => 'fish-motion-' + style + '-' + instanced + '-' + surfaceStyle;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fishPhase = animation.phase;
    shader.uniforms.fishStrength = animation.strength;
    shader.uniforms.fishTime = animation.time;
    shader.uniforms.fishExtent = { value: extent };
    shader.vertexShader = `
      uniform vec3 fishExtent;
      uniform float fishPhase;
      uniform float fishStrength;
      varying vec3 skinSample;
      varying vec3 fishWorld;

      float phaseForFish() {
        #ifdef USE_INSTANCING
          float id = float(gl_InstanceID);
          return fishPhase * (0.88 + fract(id * 0.173) * 0.26) + id * 1.87;
        #else
          return fishPhase;
        #endif
      }

      vec3 swimPosition(vec3 inputPosition) {
        vec3 p = inputPosition;
        float span = max(0.018, fishExtent.z);
        float along = clamp(p.z / span + 0.5, 0.0, 1.0);
        float phase = phaseForFish();
        float tail = smoothstep(0.28, 1.0, along);
        float flick = sin(phase - along * 3.2);
        #if ${styleIndex} == 1
          p.y += flick * tail * fishStrength;
        #elif ${styleIndex} == 2
          float wing = pow(clamp(abs(p.x) * 2.0 / fishExtent.x, 0.0, 1.0), 1.7);
          p.y += wing * sin(phase - along * 2.3 - wing) * fishStrength;
          p.x *= 1.0 - wing * (1.0 - cos(phase - along * 2.3)) * 0.052;
        #elif ${styleIndex} == 3
          p.x += sin(phase - along * 10.3) * smoothstep(0.12, 0.90, along) * fishStrength;
        #elif ${styleIndex} == 4
          float fin = smoothstep(0.20, 0.49, abs(p.y) / fishExtent.y);
          p.x += sin(phase - abs(p.y) * 4.7) * fin * fishStrength;
        #else
          p.x += flick * tail * fishStrength;
          float flare = smoothstep(0.22, 0.49, abs(p.x) / max(0.02, fishExtent.x));
          float shoulder = smoothstep(0.14, 0.26, along) * (1.0 - smoothstep(0.44, 0.54, along));
          p.y += sin(phase * 0.76 - along * 5.3 - abs(p.x) * 2.5) * flare * shoulder * fishStrength * 0.22;
          p.x *= 1.0 + sin(phase * 0.43) * shoulder * (1.0 - flare) * 0.018;
        #endif
        return p;
      }

      vec3 swimNormal(vec3 p, vec3 n) {
        vec3 tangent = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
        vec3 bitangent = cross(n, tangent);
        float stepLength = 0.003;
        vec3 base = swimPosition(p);
        return normalize(cross(swimPosition(p + tangent * stepLength) - base, swimPosition(p + bitangent * stepLength) - base));
      }
    ` + shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\nobjectNormal = swimNormal(position, objectNormal);',
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       skinSample = position;
       transformed = swimPosition(transformed);
       vec4 fishPoint = vec4(transformed, 1.0);
       #ifdef USE_INSTANCING
         fishPoint = instanceMatrix * fishPoint;
       #endif
       fishWorld = (modelMatrix * fishPoint).xyz;`,
    );
    shader.fragmentShader = `varying vec3 skinSample; varying vec3 fishWorld; uniform float fishTime;\n${underwaterCaustic}` + shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       float flank = smoothstep(0.0, 0.12, abs(skinSample.x));
       vec3 grain = skinSample * ${scaled ? '236.0' : '91.0'};
       float filterWidth = max(length(fwidth(grain)), 0.01);
       float detail = sin(grain.z + sin(grain.y * 1.4)) * cos(grain.y + grain.x * 0.56);
       float textureFade = 1.0 - smoothstep(0.7, 3.2, filterWidth);
       roughnessFactor = clamp(roughnessFactor + detail * textureFade * 0.067 - flank * 0.075, 0.23, 0.94);`,
    ).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float fishDepth = max(0.0, -fishWorld.y);
      float waterLight = underwaterCaustic(fishWorld, fishTime, 9.0) * exp(-fishDepth * 0.13) * smoothstep(0.2, 2.0, fishDepth);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(0.18, 0.28, 0.44) * waterLight;
    `);
  };
  return material;
}

export function createInstancedFish(
  group: THREE.Object3D,
  fallback: THREE.InstancedMesh,
  pose: ModelPose,
  strength: number,
  receiveShadow = false,
) {
  const swimming = { phase: { value: 0 }, strength: { value: strength }, time: { value: 0 } };
  const meshes: THREE.InstancedMesh[] = [];
  let disposed = false;
  let started = false;
  let visible = false;

  return {
    update(active: boolean, phase: number, elapsed = 0) {
      visible = active;
      swimming.phase.value = phase;
      swimming.time.value = elapsed;
      fallback.visible = active && meshes.length === 0;
      meshes.forEach((mesh) => { mesh.visible = active; });
      if (!active || started) return;
      started = true;
      void loadFishModel(pose).then((model) => {
        if (disposed) return;
        for (const surface of model.surfaces) {
          const skin = makeFishMaterial(surface.material, swimming, 'lateral', model.size, true);
          const mesh = new THREE.InstancedMesh(surface.geometry, skin, fallback.count);
          mesh.instanceMatrix = fallback.instanceMatrix;
          mesh.frustumCulled = false;
          mesh.receiveShadow = receiveShadow;
          mesh.visible = visible;
          meshes.push(mesh);
          group.add(mesh);
        }
        fallback.visible = false;
      }).catch(() => {
        // The existing light school stays in place if an individual glTF asset cannot load.
      });
    },
    dispose() {
      disposed = true;
      meshes.forEach((mesh) => {
        (mesh.material as THREE.Material).dispose();
        mesh.dispose();
      });
    },
  };
}

export function createDetailedFish(species: MarineSpecies, dimensions: THREE.Vector3, center: THREE.Vector3, onReady: () => void) {
  const pose = PLAYABLE_FISH[species.id];
  if (!pose || species.tailMotion === 'swim') return;

  const group = new THREE.Group();
  group.name = species.name + ' textured model';
  group.position.copy(center);
  const materials: THREE.Material[] = [];
  const motion = { phase: { value: 0 }, strength: { value: 0 }, time: { value: 0 } };
  const scale = Math.max(dimensions.x, dimensions.y, dimensions.z);
  group.scale.setScalar(scale);
  let disposed = false;
  let lastElapsed = 0;
  let swimPhase = 0;

  void loadFishModel(pose).then((model) => {
    if (disposed) return;
    for (const surface of model.surfaces) {
      const surfaceStyle = ['orca', 'sperm_whale', 'manta', 'mako', 'greenland_shark'].includes(species.id) ? 'smooth' : 'scaled';
      const material = makeFishMaterial(surface.material, motion, species.tailMotion as SwimStyle, model.size, false, surfaceStyle);
      materials.push(material);
      const mesh = new THREE.Mesh(surface.geometry, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    onReady();
  }).catch(() => {
    // The procedural rig covers browsers or sessions where a texture or mesh cannot load.
  });

  return {
    group,
    update(elapsed: number, frequency: number, speed: number) {
      const dt = Math.min(0.10, Math.max(0, elapsed - lastElapsed));
      lastElapsed = elapsed;
      swimPhase = (swimPhase + dt * frequency * Math.PI * 0.65) % (Math.PI * 2);
      motion.phase.value = swimPhase;
      motion.time.value = elapsed;
      const base = species.tailMotion === 'wing' ? 0.18 : species.tailMotion === 'ribbon' ? 0.064 : 0.078;
      motion.strength.value = base * (0.59 + speed * 0.48);
    },
    dispose() {
      disposed = true;
      materials.forEach((material) => material.dispose());
    },
  };
}
