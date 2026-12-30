import * as THREE from 'three';
import { createInstancedFish, REEF_FISH_MODELS } from './fishModels';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type FishFamily = 'tang' | 'butterfly' | 'clownfish' | 'lionfish';

const FAMILIES = [
  { type: 'tang', count: 48, length: 0.53, body: '#1d65d9', belly: '#8cd7e3', fin: '#edc036', speed: 1.10 },
  { type: 'butterfly', count: 35, length: 0.45, body: '#edb325', belly: '#ffe392', fin: '#f2b00d', speed: 0.78 },
  { type: 'clownfish', count: 37, length: 0.32, body: '#f06f27', belly: '#fdbc73', fin: '#e56739', speed: 1.28 },
  { type: 'lionfish', count: 10, length: 0.72, body: '#eee6cf', belly: '#f6ead6', fin: '#f3c63f', speed: 0.42 },
] as const;

function addColor(geometry: THREE.BufferGeometry, tint: THREE.Color) {
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}

function fin(points: Array<[number, number]>, lateral: number, tint: THREE.Color) {
  const outline = points.map(([z, y]) => new THREE.Vector2(z, y));
  const vertices = THREE.ShapeUtils.triangulateShape(outline, []).flatMap((triangle) =>
    triangle.flatMap((index) => [lateral * (index === 0 || index === points.length - 1 ? 0.22 : 1), outline[index].y, outline[index].x]),
  );
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const colored = addColor(geometry, tint);
  const colors = colored.attributes.color;
  for (let i = 0; i < colors.count; i++) {
    const y = geometry.attributes.position.getY(i);
    const brightness = 0.72 + 0.28 * Math.min(1, Math.abs(y) / 0.28);
    colors.setXYZ(i, tint.r * brightness, tint.g * brightness, tint.b * brightness);
  }
  return colored;
}

function makeFish(family: typeof FAMILIES[number], detail: number) {
  const type: FishFamily = family.type;
  const bodyColor = new THREE.Color(family.body);
  const bellyColor = new THREE.Color(family.belly);
  const finColor = new THREE.Color(family.fin);
  const ink = new THREE.Color('#14232d');
  const color = new THREE.Color();

  const bodyHeight = type === 'lionfish' ? 0.255 : type === 'butterfly' ? 0.235 : type === 'tang' ? 0.187 : 0.117;
  const profile = Array.from({ length: detail * 2 + 1 }, (_, i) => {
    const t = i / (detail * 2);
    const shape = Math.sin(Math.PI * t ** (type === 'clownfish' ? 0.68 : 0.63));
    const peduncle = 0.025 * THREE.MathUtils.smoothstep(t, 0.77, 1);
    return new THREE.Vector2(Math.max(0.012, shape * bodyHeight + peduncle), 0.5 - t * 0.88);
  });
  const shell = new THREE.LatheGeometry(profile, detail + 2);
  shell.rotateX(-Math.PI / 2);
  shell.scale(type === 'clownfish' ? 0.61 : 0.45, 1, 1);
  const shellPosition = shell.attributes.position;
  const pigments = new Float32Array(shellPosition.count * 3);
  for (let i = 0; i < shellPosition.count; i++) {
    const x = shellPosition.getX(i);
    const y = shellPosition.getY(i);
    const z = shellPosition.getZ(i);
    const t = (z + 0.5) / 0.88;
    const underside = THREE.MathUtils.smoothstep(-y / bodyHeight, 0.02, 0.76);
    color.copy(bodyColor).lerp(bellyColor, underside * 0.82);
    if (type === 'butterfly') {
      const contour = t + y * 0.51;
      const eyeBar = 1 - THREE.MathUtils.smoothstep(Math.abs(contour - 0.135), 0.036, 0.063);
      const chevrons = Math.max(0, Math.sin(contour * 63 + Math.abs(x * 8))) ** 6;
      color.lerp(ink, Math.max(eyeBar * 0.92, chevrons * 0.64));
    } else if (type === 'lionfish') {
      const stripe = t - y * (t < 0.45 ? 0.9 : -0.76);
      const bars = Math.min(Math.abs(stripe - 0.23), Math.abs(stripe - 0.6));
      color.lerp(ink, (1 - THREE.MathUtils.smoothstep(bars, 0.07, 0.13)) * 0.95);
      color.lerp(finColor, THREE.MathUtils.smoothstep(t, 0.72, 0.92));
    } else if (type === 'tang') {
      const marking = 1 - THREE.MathUtils.smoothstep(Math.abs(y - bodyHeight * (0.46 - 0.28 * Math.sin(t * 8))), 0.022, 0.051);
      const endMask = THREE.MathUtils.smoothstep(t, 0.18, 0.32) * (1 - THREE.MathUtils.smoothstep(t, 0.77, 0.95));
      color.lerp(ink, marking * endMask * 0.94);
    }
    color.multiplyScalar(0.92 + 0.08 * Math.sin(t * 125 + y * 90) * Math.cos(y * 150) + 0.07 * Math.abs(x) / bodyHeight);
    color.toArray(pigments, i * 3);
  }
  shell.setAttribute('color', new THREE.BufferAttribute(pigments, 3));
  shell.deleteAttribute('uv');
  const body = shell.toNonIndexed();
  shell.dispose();

  const tailHeight = type === 'clownfish' ? 0.155 : 0.17;
  const tail = fin([[0.34, 0.028], [0.55, tailHeight], [0.60, tailHeight * 0.89], [0.51, 0.018], [0.60, -tailHeight * 0.79], [0.56, -tailHeight * 0.87], [0.34, -0.028]], 0, finColor);
  const dorsal = type === 'lionfish'
    ? fin([[-0.27, 0.125], [-0.15, 0.31], [0.24, 0.59], [0.14, 0.36], [0.23, 0.19], [0.34, 0.06]], 0, new THREE.Color('#ece2c9'))
    : fin([[-0.22, bodyHeight * 0.64], [-0.16, bodyHeight * 1.18], [0.09, bodyHeight * 1.24], [0.3, bodyHeight * 0.78], [0.33, 0.024]], 0, type === 'tang' ? bodyColor : finColor);
  const anal = fin([[-0.09, -bodyHeight * 0.86], [0.02, -bodyHeight * 1.21], [0.20, -bodyHeight * 1.08], [0.32, -0.03]], 0, finColor);
  const left = fin([[-0.21, -0.01], [0.02, -bodyHeight * 0.81], [-0.02, -bodyHeight * 0.94], [-0.17, -0.046]], bodyHeight * 0.99, bodyColor);
  const right = fin([[-0.21, -0.01], [0.02, -bodyHeight * 0.81], [-0.02, -bodyHeight * 0.94], [-0.17, -0.046]], -bodyHeight * 0.99, bodyColor);
  const eyeRadius = type === 'clownfish' ? 0.019 : 0.024;
  const eyes = [-1, 1].map((side) => {
    const sphere = new THREE.SphereGeometry(eyeRadius, 7, 5);
    sphere.scale(0.6, 1, 1);
    const x = bodyHeight * (type === 'clownfish' ? 0.33 : 0.29);
    sphere.translate(side * x, bodyHeight * 0.20, -0.367);
    const eye = addColor(sphere.toNonIndexed(), new THREE.Color('#0a1218'));
    sphere.dispose();
    return eye;
  });

  const parts = [body, tail, dorsal, anal, left, right, ...eyes];
  const geometry = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  return geometry;
}

export function createReefSchools(reducedDetail: boolean) {
  const group = new THREE.Group();
  const time = { value: 0 };

  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.57,
    metalness: 0.07,
    clearcoat: 0.30,
    clearcoatRoughness: 0.3,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.reefTime = time;
    shader.vertexShader = 'uniform float reefTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float tail = smoothstep(-0.08, 0.57, position.z);
       float individuality = float(gl_InstanceID) * 1.79;
       transformed.x += sin(reefTime * (9.0 + mod(individuality, 5.0)) - position.z * 6.0 + individuality) * 0.14 * tail;`,
    );
  };
  const schools = FAMILIES.map((family, index) => {
    const count = reducedDetail ? Math.ceil(family.count * 0.65) : family.count;
    const geometry = makeFish(family, reducedDetail ? 8 : 12);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);

    return {
      family,
      mesh,
      geometry,
      detail: createInstancedFish(group, mesh, REEF_FISH_MODELS[family.type], family.type === 'lionfish' ? 0.038 : 0.075, !reducedDetail),
      clusters: Array.from({ length: family.type === 'clownfish' ? 8 : family.type === 'lionfish' ? 10 : 6 }, (_, i) => (
        i === 0 ? {
          x: [-1.85, 2.2, -3.6, 4.4][index],
          y: [-8.4, -7.6, -9.1, -8.9][index],
          z: [-4.5, -5.3, -5.1, -6.1][index],
          orbit: [1.55, 1.35, 0.62, 0.72][index],
        } : {
          x: (i % 2 === 0 ? -1 : 1) * (3.0 + ((i * 13 + index * 7) % 16)),
          y: -6.8 - ((i * 11 + index * 3) % 7) * 0.64,
          z: 1.1 - (i * 6.5 + index * 1.2),
          orbit: family.type === 'clownfish' || family.type === 'lionfish' ? 0.92 + (i % 3) * 0.68 : 2.9 + (i % 3) * 1.35,
        }
      )),
      fish: Array.from({ length: count }, (_, i) => ({
        phase: i * 2.399963,
        offset: 0.3 + ((i * 19) % 43) * 0.072,
        scale: family.length * (0.73 + ((i * 31) % 19) * 0.027),
      })),
    };
  });
  const marker = new THREE.Object3D();

  return {
    group,
    update(elapsed: number) {
      time.value = elapsed;
      schools.forEach(({ mesh, family, clusters, fish, detail }, familyIndex) => {
        detail.update(true, elapsed * (4.6 + family.speed * 4.1), elapsed);
        fish.forEach(({ phase, offset, scale }, i) => {
          const clusterIndex = i % clusters.length;
          const center = clusters[clusterIndex];
          const angle = elapsed * family.speed * 0.13 + clusterIndex * 2.18 + familyIndex * 1.46;
          const sway = Math.sin(elapsed * 0.63 + phase);
          const schoolX = Math.cos(angle) * center.orbit;
          const schoolZ = Math.sin(angle) * center.orbit;
          const spacing = clusterIndex === 0 ? offset * 0.54 : offset;
          marker.position.set(
            center.x + schoolX + Math.cos(phase + elapsed * 0.21) * spacing,
            center.y + Math.sin(angle * 1.4 + phase * 0.08) * 0.76 + sway * 0.47,
            center.z + schoolZ + Math.sin(phase + elapsed * 0.18) * spacing * 1.32,
          );
          marker.rotation.set(sway * 0.12, Math.atan2(Math.sin(angle), -Math.cos(angle)) + sway * 0.17, sway * 0.16);
          marker.scale.setScalar(scale);
          marker.updateMatrix();
          mesh.setMatrixAt(i, marker.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      });
    },
    dispose() {
      material.dispose();
      schools.forEach(({ geometry, mesh, detail }) => {
        detail.dispose();
        geometry.dispose();
        mesh.dispose();
      });
    },
  };
}
