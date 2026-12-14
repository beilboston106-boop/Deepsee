import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createReefSchools } from './reefSchools';
import type { SharedProceduralTextures } from './proceduralTextures';
import { CORAL_REEF_SITE } from '../world/earthOcean';
import { SwimObstacles } from '../world/swimCollision';

export function reefBedHeight(x: number, z: number): number {
  const channel = Math.sin(z * 0.035) * 5.4 + Math.sin(z * 0.012) * 5;
  const edge = Math.abs(x - channel);
  const bank = THREE.MathUtils.smoothstep(edge, 3.9, 11.3);
  const outer = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 106, 163);
  const shelf = 10.1 + 2.9 * Math.sin(x * 0.083 + z * 0.075) + 1.55 * Math.cos(z * 0.18 - x * 0.11);
  const ripples = Math.sin(z * 0.83 + Math.sin(x * 0.51)) * 0.12;
  return -CORAL_REEF_SITE.seafloorDepthM + outer * (bank * shelf + ripples);
}

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

interface Placement {
  position: THREE.Vector3;
  scale: THREE.Vector3;
  rotation: THREE.Quaternion;
  tint: THREE.Color;
}

const placementMatrix = new THREE.Matrix4();

function scatter(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, placements: Placement[]) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  placements.forEach(({ position, rotation, scale, tint }, index) => {
    mesh.setMatrixAt(index, placementMatrix.compose(position, rotation, scale));
    mesh.setColorAt(index, tint);
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

interface ReefCover {
  texture: { value: THREE.Texture };
  amount: { value: number };
  mode: number;
}

function lightCaustics(material: THREE.MeshStandardMaterial, time: { value: number }, strength: number, cover?: ReefCover) {
  material.customProgramCacheKey = () => 'reef-caustics-' + (cover?.mode ?? 0);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.reefTime = time;
    shader.uniforms.reefStrength = { value: strength };
    let coverUniforms = '';
    let coverShader = '';
    if (cover) {
      shader.uniforms.reefCoverMap = cover.texture;
      shader.uniforms.reefCoverAmount = cover.amount;
      shader.uniforms.reefCoverMode = { value: cover.mode };
      coverUniforms = 'uniform sampler2D reefCoverMap; uniform float reefCoverAmount; uniform float reefCoverMode;';
      coverShader = `
        vec3 blendAxis = abs(normalize(cross(dFdx(reefPosition), dFdy(reefPosition))));
        blendAxis = pow(blendAxis, vec3(3.0));
        blendAxis /= max(0.001, dot(blendAxis, vec3(1.0)));
        vec3 uvw = reefPosition * 0.39;
        vec3 coralCover = texture2D(reefCoverMap, uvw.zy).rgb * blendAxis.x
          + texture2D(reefCoverMap, uvw.xz).rgb * blendAxis.y
          + texture2D(reefCoverMap, uvw.xy).rgb * blendAxis.z;
        float channel = sin(reefPosition.z * 0.035) * 5.4 + sin(reefPosition.z * 0.012) * 5.0;
        float bedRecovery = sin(reefPosition.z * 0.54 + reefPosition.x * 0.63) * 1.15;
        float reefMargin = smoothstep(3.7, 8.2, abs(reefPosition.x - channel) + bedRecovery);
        float terrace = smoothstep(-20.5, -17.3, reefPosition.y) * reefMargin;
        float coverage = mix(terrace * 0.97, 0.93, step(1.5, reefCoverMode));
        diffuseColor.rgb = mix(diffuseColor.rgb, coralCover * (0.6 + diffuseColor.rgb * 0.5), reefCoverAmount * coverage);
      `;
    }
    shader.vertexShader = 'varying vec3 reefPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec4 instancePosition = vec4(transformed, 1.0);
       #ifdef USE_INSTANCING
         instancePosition = instanceMatrix * instancePosition;
       #endif
       reefPosition = (modelMatrix * instancePosition).xyz;`,
    );
    shader.fragmentShader = 'uniform float reefTime; uniform float reefStrength; varying vec3 reefPosition;\n' + coverUniforms + '\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         ${coverShader}
         vec2 refractUV = reefPosition.xz * 1.7 + vec2(reefPosition.y * 0.86, reefPosition.y * 0.42);
         vec2 wave = sin(refractUV.yx * 0.82 + vec2(reefTime * 0.88, -reefTime * 0.68));
         float crossWave = abs(sin(refractUV.x + wave.x * 1.37) + cos(refractUV.y + wave.y * 1.46));
         float caustic = pow(1.0 - min(1.0, crossWave), 4.6);
         float attenuation = exp(min(0.0, reefPosition.y) * 0.049);
         diffuseColor.rgb *= 0.94 + vec3(1.06, 1.03, 0.93) * caustic * reefStrength * attenuation;`,
      );
  };
}

function rockGeometry(seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, 8);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    normal.fromBufferAttribute(position, i);
    const { x, y, z } = normal;
    const broad = Math.sin(x * 5 + z * 3 + seed) * Math.cos(y * 6 - z * 3);
    const micro = Math.sin(x * 19 - y * 17 + seed) * Math.sin(z * 16 + y * 21);
    const shape = 0.94 + broad * 0.15 + micro * 0.054;
    position.setXYZ(i, x * shape, y * shape, z * shape);
    const shade = THREE.MathUtils.clamp(0.87 + y * 0.19 + broad * 0.16 + micro * 0.18, 0.44, 1);
    const growth = THREE.MathUtils.smoothstep(broad * 0.51 + micro * 0.38 + y * 0.39, 0.04, 0.68);
    color.setRGB(shade * (1 - 0.34 * growth), shade * (0.96 - 0.19 * growth), shade * (0.75 - 0.22 * growth));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute('normal');
  const indexed = mergeVertices(geometry);
  geometry.dispose();
  indexed.computeVertexNormals();
  return indexed;
}

function createBranchingCoral(seed: number) {
  const random = seededRandom(seed);
  const branches: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tip = new THREE.Color();
  const origin = new THREE.Vector3();
  const key = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const shade = new THREE.Color();
  const paleTip = new THREE.Color('#fff2d1');
  const segments = 9;
  const sides = 7;

  function branch(start: THREE.Vector3, direction: THREE.Vector3, reach: number, width: number, split: boolean) {
    const end = start.clone().addScaledVector(direction, reach);
    const middle = start.clone().lerp(end, 0.45).addScaledVector(up, reach * 0.12);
    const curve = new THREE.CatmullRomCurve3([start, middle, end]);
    const tube = new THREE.TubeGeometry(curve, segments, width, sides);
    const points = tube.attributes.position;
    const colors = new Float32Array(points.count * 3);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      curve.getPointAt(t, key);
      const taper = 1 - Math.pow(t, 2.4) * 0.84;
      for (let j = 0; j <= sides; j++) {
        const index = i * (sides + 1) + j;
        normal.fromBufferAttribute(points, index).sub(key);
        const pores = Math.sin((j % sides) * 7.2 + i * 3.1) * 0.084;
        normal.multiplyScalar(taper * (1 + pores));
        points.setXYZ(index, key.x + normal.x, key.y + normal.y, key.z + normal.z);
        shade.copy(tip).multiplyScalar(0.58 + t * 0.37 + pores * 0.86);
        shade.lerp(paleTip, t ** 7 * 0.43);
        shade.toArray(colors, index * 3);
      }
    }
    tube.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    tube.computeVertexNormals();
    branches.push(tube);

    if (split) {
      for (let k = 0; k < 4; k++) {
        const side = random() * Math.PI * 2;
        const connection = curve.getPoint(0.23 + k * 0.15);
        bend.set(Math.cos(side) * 0.51, 0.66, Math.sin(side) * 0.51).addScaledVector(direction, 0.42).normalize();
        branch(connection, bend.clone(), reach * (0.34 + random() * 0.27), width * (0.41 + random() * 0.2), false);
      }
    }
  }

  tip.set(['#d8847d', '#e8be73', '#b094b3'][seed % 3]);
  for (let stem = 0; stem < 10; stem++) {
    const heading = stem * 2.399963;
    const spread = 0.08 + random() * 0.30;
    const direction = new THREE.Vector3(Math.cos(heading) * spread, 0.35 + random() * 0.48, Math.sin(heading) * spread).normalize();
    origin.set(Math.cos(heading) * spread * 0.53, 0, Math.sin(heading) * spread * 0.53);
    branch(origin.clone(), direction, 0.45 + random() * 0.62, 0.026 + random() * 0.018, true);
  }
  const coral = mergeGeometries(branches)!;
  branches.forEach((geometry) => geometry.dispose());
  return coral;
}

const SCANS = [
  {
    url: new URL('../assets/reef/branching-coral.glb', import.meta.url).href,
    tints: ['#e4a48e', '#e9bd88', '#dc989c', '#9b90bd', '#ddc9a1'],
    scale: [1.8, 3.75],
  },
  {
    url: new URL('../assets/reef/plate-coral.glb', import.meta.url).href,
    tints: ['#91a481', '#c7a779', '#dfb881', '#bd9070', '#d7ce8c'],
    scale: [1.5, 3.4],
  },
  {
    url: new URL('../assets/reef/column-coral.glb', import.meta.url).href,
    tints: ['#e7c786', '#b9ad68', '#b4a8b5', '#e5bfa5', '#da9f95'],
    scale: [1.4, 3.1],
  },
  {
    url: new URL('../assets/reef/sea-star.glb', import.meta.url).href,
    tints: ['#d77980', '#dc785b', '#b07c9d', '#9e8fc2'],
    scale: [0.46, 0.84],
  },
];

export function createSunlitReef(textures: SharedProceduralTextures, reducedDetail: boolean) {
  const group = new THREE.Group();
  group.name = 'Sunlit reef';
  group.visible = false;
  const random = seededRandom(28060);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const scanTextures = new Set<THREE.Texture>();
  let disposed = false;
  const patches: THREE.InstancedMesh[] = [];
  const obstacles = new SwimObstacles();
  const causticTime = { value: 0 };
  const coverTexture = { value: textures.seabedAlbedoMap };
  const coverAmount = { value: 0 };
  let started = false;

  const bed = new THREE.PlaneGeometry(332, 332, 136, 136).rotateX(-Math.PI / 2);
  const bedPositions = bed.attributes.position;
  for (let i = 0; i < bedPositions.count; i++) {
    bedPositions.setY(i, reefBedHeight(bedPositions.getX(i), bedPositions.getZ(i)));
  }
  bed.computeVertexNormals();
  const sand = new THREE.MeshStandardMaterial({
    color: '#c2bba0',
    map: textures.seabedAlbedoMap,
    normalMap: textures.seabedNormalMap,
    normalScale: new THREE.Vector2(0.33, 0.33),
    roughness: 0.96,
  });
  lightCaustics(sand, causticTime, 0.96, { texture: coverTexture, amount: coverAmount, mode: 1 });
  const bedMesh = new THREE.Mesh(bed, sand);
  bedMesh.receiveShadow = true;
  group.add(bedMesh);
  geometries.push(bed);
  materials.push(sand);

  const rockMaterial = new THREE.MeshStandardMaterial({
    map: textures.seabedAlbedoMap,
    normalMap: textures.seabedNormalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.97,
    vertexColors: true,
  });
  materials.push(rockMaterial);
  lightCaustics(rockMaterial, causticTime, 0.68, { texture: coverTexture, amount: coverAmount, mode: 2 });
  const rockColors = ['#b9ae86', '#d6c29f', '#afac83', '#d0c3a2', '#b3b283', '#c3b998'];
  const colonySites: Array<{ x: number; y: number; z: number; radius: number }> = [];
  for (let variant = 0; variant < 3; variant++) {
    const geometry = rockGeometry(variant * 1.7);
    geometries.push(geometry);
    const placements: Placement[] = [];
    for (let i = 0; i < (reducedDetail ? 70 : 142); i++) {
      const z = i < 62 ? 15 - random() * 63 : 22 - random() * 159;
      const side = random() < 0.5 ? -1 : 1;
      const bend = Math.sin(z * 0.035) * 5.4 + Math.sin(z * 0.012) * 5;
      const x = bend + side * (4.8 + random() ** 2.1 * (i < 62 ? 21 : 64));
      const radius = 0.33 + (random() ** 2.03) * (i < 62 ? 3.45 : 4.1);
      const height = radius * (0.46 + random() * 0.65);
      const y = reefBedHeight(x, z) - height * 0.16;
      const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        (random() - 0.5) * 0.46, random() * Math.PI * 2, (random() - 0.5) * 0.52,
      ));
      const rock = {
        position: new THREE.Vector3(x, y, z),
        scale: new THREE.Vector3(radius, height, radius * (0.68 + random() * 0.64)),
        rotation,
        tint: new THREE.Color(rockColors[i % rockColors.length]),
      };
      placements.push(rock);
      if (radius > 0.45) obstacles.add(rock.position, rock.scale.clone().multiplyScalar(0.94), rotation);
      if (radius > 0.9) colonySites.push({ x, y: y + height * 0.76, z, radius });
    }
    const rocks = scatter(geometry, rockMaterial, placements);
    rocks.castShadow = !reducedDetail;
    patches.push(rocks);
    group.add(rocks);
  }
  colonySites.sort((a, b) => Math.hypot(a.x, a.z + 5) - Math.hypot(b.x, b.z + 5));

  const coralMaterial = new THREE.MeshStandardMaterial({
    normalMap: textures.mammalSkinNormalMap,
    normalScale: new THREE.Vector2(0.33, 0.33),
    vertexColors: true,
    roughness: 0.89,
  });
  materials.push(coralMaterial);
  lightCaustics(coralMaterial, causticTime, 0.6);
  for (let variant = 0; variant < 3; variant++) {
    const coralGeometry = createBranchingCoral(249 + variant);
    geometries.push(coralGeometry);
    const placements: Placement[] = [];
    for (let i = 0; i < (reducedDetail ? 16 : 27); i++) {
      const site = colonySites[variant * 2 + i * 3];
      if (!site) continue;
      const angle = random() * Math.PI * 2;
      const x = site.x + Math.cos(angle) * site.radius * 0.36;
      const z = site.z + Math.sin(angle) * site.radius * 0.36;
      const size = 0.65 + random() * 0.86;
      const coral = {
        position: new THREE.Vector3(x, site.y - 0.23, z),
        scale: new THREE.Vector3(size, size * (0.68 + random() * 0.34), size),
        rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
        tint: new THREE.Color().setScalar(0.88 + random() * 0.12),
      };
      placements.push(coral);
      const core = new THREE.Vector3(0, 0.41, 0).multiply(coral.scale).add(coral.position);
      obstacles.add(core, new THREE.Vector3(0.28, 0.41, 0.28).multiply(coral.scale), coral.rotation);
    }
    const coral = scatter(coralGeometry, coralMaterial, placements);
    patches.push(coral);
    group.add(coral);
  }

  const schools = createReefSchools(reducedDetail);
  group.add(schools.group);

  async function loadCorals() {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    await Promise.allSettled(SCANS.map(async (scan, type) => {
      const gltf = await loader.loadAsync(scan.url);
      const parts: THREE.BufferGeometry[] = [];
      let inputMaterial: THREE.MeshStandardMaterial | undefined;
      const sourceMaterials = new Set<THREE.Material>();
      const sourceGeometries = new Set<THREE.BufferGeometry>();
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        sourceGeometries.add(object.geometry);
        const surface = Array.isArray(object.material) ? object.material : [object.material];
        surface.forEach((material) => {
          sourceMaterials.add(material);
          if (material instanceof THREE.MeshStandardMaterial) {
            inputMaterial ??= material;
            if (material.map) scanTextures.add(material.map);
            if (material.normalMap) scanTextures.add(material.normalMap);
          }
        });
        if (!disposed) parts.push(object.geometry.clone().applyMatrix4(object.matrixWorld));
      });

      sourceGeometries.forEach((geometry) => geometry.dispose());
      if (disposed) {
        scanTextures.forEach((texture) => texture.dispose());
        sourceMaterials.forEach((material) => material.dispose());
        return;
      }
      const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
      if (geometry !== parts[0]) parts.forEach((part) => part.dispose());
      if (!geometry) {
        sourceMaterials.forEach((material) => material.dispose());
        return;
      }
      if (type === 3) geometry.rotateX(-Math.PI / 2);
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox!;
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      geometry.translate(-center.x, -bounds.min.y, -center.z);
      const span = Math.max(size.x, size.y, size.z);
      geometry.scale(1 / span, 1 / span, 1 / span);
      const material = new THREE.MeshStandardMaterial({
        map: inputMaterial?.map,
        normalMap: inputMaterial?.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.91,
      });
      sourceMaterials.forEach((entry) => entry.dispose());
      lightCaustics(material, causticTime, 0.54);
      geometries.push(geometry);
      materials.push(material);

      const rng = seededRandom(11797 + type * 231);
      const count = type === 3 ? 35 : reducedDetail ? 66 : 132;
      const placements: Placement[] = [];
      for (let i = 0; i < count; i++) {
        const nearCount = Math.min(colonySites.length, i < count * 0.68 ? 73 : colonySites.length);
        const site = colonySites[(i * (type + 3) + type * 7) % nearCount];
        const angle = rng() * Math.PI * 2;
        const offset = site.radius * (0.20 + rng() * 0.5);
        const x = site.x + Math.cos(angle) * offset;
        const z = site.z + Math.sin(angle) * offset;
        const y = Math.max(reefBedHeight(x, z), site.y - offset * 0.24);
        const scale = THREE.MathUtils.lerp(scan.scale[0], scan.scale[1], rng()) * (0.92 + site.radius * 0.11);
        const colony = {
          position: new THREE.Vector3(x, y - scale * 0.16, z),
          scale: new THREE.Vector3(scale, scale * (0.86 + rng() * 0.35), scale),
          rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(
            (rng() - 0.5) * 0.38, rng() * Math.PI * 2, (rng() - 0.5) * 0.36,
          )),
          tint: new THREE.Color(scan.tints[i % scan.tints.length]),
        };
        placements.push(colony);
        if (type !== 3 && scale > 0.8) {
          const radii = size.clone().multiply(colony.scale).multiplyScalar(0.36 / span);
          const core = new THREE.Vector3(0, radii.y, 0).applyQuaternion(colony.rotation).add(colony.position);
          obstacles.add(core, radii, colony.rotation);
        }
      }
      const colonies = scatter(geometry, material, placements);
      patches.push(colonies);
      group.add(colonies);
    }));
  }

  return {
    group,
    obstacles,
    update(elapsed: number, visible: boolean) {
      group.visible = visible;
      if (!visible) return;
      if (!started) {
        started = true;
        void loadCorals();
        new THREE.TextureLoader().load(new URL('../assets/reef/coral-cover.jpg', import.meta.url).href, (texture) => {
          if (disposed) {
            texture.dispose();
            return;
          }
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = reducedDetail ? 1 : 8;
          scanTextures.add(texture);
          coverTexture.value = texture;
          coverAmount.value = 1;
        });
      }
      causticTime.value = elapsed;
      schools.update(elapsed);
    },
    dispose() {
      disposed = true;
      patches.forEach((mesh) => mesh.dispose());
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      scanTextures.forEach((texture) => texture.dispose());
      schools.dispose();
    },
  };
}
