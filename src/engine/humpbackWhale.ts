import * as THREE from 'three';
import { underwaterCaustic } from './oceanShaders';

// Cross sections from the rostrum to the base of the flukes, in meters.
const BODY = [
  [-6.1, 0.015, 0.02, 0.15], [-5.95, 0.41, 0.23, 0.14], [-5.56, 0.77, 0.40, 0.07],
  [-4.93, 1.03, 0.57, 0.03], [-4.18, 1.18, 0.78, 0.07], [-3.25, 1.28, 1.02, 0.12],
  [-2.1, 1.37, 1.24, 0.12], [-0.65, 1.31, 1.28, 0.15], [0.7, 1.09, 1.11, 0.18],
  [1.8, 0.83, 0.83, 0.21], [2.9, 0.58, 0.58, 0.21], [4.05, 0.34, 0.36, 0.19],
  [5.0, 0.23, 0.24, 0.16], [5.8, 0.18, 0.15, 0.13], [6.15, 0.03, 0.045, 0.13],
];
const TAU = Math.PI * 2;
const smooth = THREE.MathUtils.smoothstep;

function bodyPoint(z: number, angle: number) {
  const right = Math.max(1, BODY.findIndex((section) => section[0] >= z));
  const left = right - 1;
  const a = BODY[left];
  const b = BODY[right];
  const previous = BODY[Math.max(0, left - 1)];
  const next = BODY[Math.min(BODY.length - 1, right + 1)];
  const step = b[0] - a[0];
  const t = (z - a[0]) / step;
  const interpolate = (i: number) => {
    const rise = step * (b[i] - previous[i]) / (b[0] - previous[0]);
    const fall = step * (next[i] - a[i]) / (next[0] - a[0]);
    return a[i] * (1 + 2 * t) * (1 - t) ** 2 + rise * t * (1 - t) ** 2
      + b[i] * t ** 2 * (3 - 2 * t) + fall * t ** 2 * (t - 1);
  };
  const vertical = Math.cos(angle);
  const grooves = smooth(1.02 - Math.abs(angle - Math.PI), 0, 0.24)
    * smooth(z, -5.55, -4.64) * (1 - smooth(z, -0.05, 1.25));
  const throat = -0.029 * grooves * Math.pow(0.5 + 0.5 * Math.cos((angle - Math.PI) * 64 + z * 0.26), 3);
  const snout = 1 - 0.13 * (1 - smooth(z, -5.95, -3.8)) * vertical ** 2;
  return new THREE.Vector3((interpolate(1) + throat) * Math.sin(angle),
    interpolate(3) + (interpolate(2) + throat) * vertical * snout, z);
}

function surface(lengthSteps: number, ringSteps: number, point: (u: number, angle: number) => THREE.Vector3, flip = false) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= lengthSteps; i++) {
    for (let j = 0; j < ringSteps; j++) {
      const index = i * ringSteps + j;
      const next = i * ringSteps + (j + 1) % ringSteps;
      const p = point(i / lengthSteps, j / ringSteps * TAU);
      positions.push(p.x, p.y, p.z);
      if (i === lengthSteps) continue;
      if (flip) indices.push(index, next, index + ringSteps, index + ringSteps, next, next + ringSteps);
      else indices.push(index, index + ringSteps, next, index + ringSteps, next + ringSteps, next);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const tailBend = /* glsl */`
  float whaleBend(float z) {
    float q = clamp((z - 0.3) / 6.0, 0.0, 1.2);
    return uSwimPower * q * q * sin(uStroke - q * 1.8);
  }
`;

function whaleSkin(calf: boolean, clock: { value: number }, stroke: { value: number }, power: { value: number }) {
  const skin = new THREE.MeshPhysicalMaterial({ roughness: 0.60, clearcoat: 0.31, clearcoatRoughness: 0.38, envMapIntensity: 0.58 });
  skin.customProgramCacheKey = () => 'humpback-skin';
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.uWhaleTime = clock;
    shader.uniforms.uStroke = stroke;
    shader.uniforms.uSwimPower = power;
    shader.uniforms.uCalf = { value: calf ? 1 : 0 };
    shader.vertexShader = /* glsl */`
      varying vec3 vSkinPoint;
      varying vec3 vWhaleWorld;
      uniform float uStroke;
      uniform float uSwimPower;
      ${tailBend}
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', /* glsl */`
        #include <beginnormal_vertex>
        objectNormal.z -= objectNormal.y * (whaleBend(position.z + 0.05) - whaleBend(position.z - 0.05)) * 10.0;
      `)
      .replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        vSkinPoint = position;
        transformed.y += whaleBend(position.z);
        vWhaleWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `);
    shader.fragmentShader = /* glsl */`
      varying vec3 vSkinPoint;
      varying vec3 vWhaleWorld;
      uniform float uWhaleTime;
      uniform float uCalf;
      ${underwaterCaustic}

      float whaleHash(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1099, 0.1137));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }
      float whaleNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        vec2 a = mix(vec2(whaleHash(i), whaleHash(i + vec3(0,0,1))),
                     vec2(whaleHash(i + vec3(1,0,0)), whaleHash(i + vec3(1,0,1))), f.x);
        vec2 b = mix(vec2(whaleHash(i + vec3(0,1,0)), whaleHash(i + vec3(0,1,1))),
                     vec2(whaleHash(i + vec3(1,1,0)), whaleHash(i + vec3(1,1,1))), f.x);
        vec2 c = mix(a, b, f.y);
        return mix(c.x, c.y, f.z);
      }
      float rakeMarks(vec3 p) {
        float span = smoothstep(0.0, 0.19, p.z + 1.45) * (1.0 - smoothstep(0.7, 0.94, p.z + 1.45));
        float rake = sin((p.y + 0.12 * p.z + 0.07 * sin(5.0 * p.z)) * 145.0);
        return smoothstep(0.86, 0.99, rake) * span * exp(-abs(p.y - 0.27) * 10.0);
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        vec3 p = vSkinPoint;
        float mottling = whaleNoise(p * 2.3) * 0.62 + whaleNoise(p * 7.9) * 0.25 + whaleNoise(p * 24.0) * 0.13;
        float grainFade = 1.0 - smoothstep(0.86, 2.8, length(fwidth(p * 66.0)));
        float grain = mix(0.5, whaleNoise(p * 66.0), grainFade);
        float scuff = smoothstep(0.67, 0.81, whaleNoise(p * vec3(30.0, 39.0, 2.7) + mottling));
        float rim = smoothstep(0.70, 0.98, abs(p.x));
        float ventral = smoothstep(0.49, 0.65, -p.y + (mottling - 0.5) * 0.85 - rim * 0.23);
        float pectoral = smoothstep(1.37, 2.2, abs(p.x)) * (1.0 - smoothstep(1.2, 3.4, p.z));
        float fluke = smoothstep(5.0, 5.55, p.z) * smoothstep(0.35, 1.35, abs(p.x)) * 0.36;
        vec3 hide = mix(vec3(0.022, 0.025, 0.031), vec3(0.116, 0.128, 0.149), mottling * mottling * 1.49);
        hide *= 0.79 + grain * 0.42 + uCalf * 0.59;
        vec3 pale = vec3(0.43, 0.46, 0.49) * (0.60 + mottling * 0.53);
        hide = mix(hide, pale, max(ventral * 0.73, max(pectoral * (0.25 + ventral * 0.55), fluke)));
        float jawY = -0.02 - smoothstep(-5.85, -3.4, p.z) * 0.36;
        float jaw = exp(-abs(p.y - jawY) * 75.0) * (1.0 - smoothstep(-3.65, -3.08, p.z));
        hide *= 1.0 - 0.69 * jaw;
        float head = 1.0 - smoothstep(-4.1, -3.2, p.z);
        float speckle = smoothstep(0.73, 0.86, whaleNoise(p * 42.0)) * (0.3 + head * 0.7) * grainFade;
        float scratches = rakeMarks(p) * 0.10 * (1.0 - uCalf * 0.8);
        diffuseColor.rgb *= hide + (scuff * 0.093 + speckle * 0.19 + scratches) * vec3(0.81, 0.89, 0.98);
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.20 * (mottling - 0.5) + scuff * 0.11, 0.32, 0.74);
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #include <normal_fragment_maps>
        float skinHeight = 0.008 * mottling + 0.0011 * grain + 0.0017 * speckle;
        vec3 skinDx = dFdx(vViewPosition), skinDy = dFdy(vViewPosition);
        vec3 skinR1 = cross(skinDy, normal), skinR2 = cross(normal, skinDx);
        float skinDet = dot(skinDx, skinR1);
        vec3 skinGrad = sign(skinDet) * (dFdx(skinHeight) * skinR1 + dFdy(skinHeight) * skinR2);
        normal = normalize(max(abs(skinDet), 0.0000001) * normal + skinGrad);
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */`
        #include <emissivemap_fragment>
        float whaleLight = underwaterCaustic(vWhaleWorld, uWhaleTime, 11.0) * exp(min(0.0, vWhaleWorld.y) * 0.20);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.45, 0.77, 1.42) * whaleLight * 0.39;
      `);
  };
  return skin;
}

export function createHumpbackWhale(calf = false) {
  const root = new THREE.Group();
  root.name = calf ? 'Humpback calf' : 'Adult humpback';
  root.scale.setScalar(calf ? 0.42 : 1);
  const anatomy = new THREE.Group();
  root.add(anatomy);
  const clock = { value: 0 };
  const stroke = { value: 0 };
  const power = { value: 0.3 };
  const skin = whaleSkin(calf, clock, stroke, power);
  const details = new THREE.MeshStandardMaterial({ color: '#5c5e65', roughness: 0.61 });
  const eyeMaterial = new THREE.MeshPhysicalMaterial({ color: '#171417', roughness: 0.19, clearcoat: 0.55 });
  const slit = new THREE.MeshStandardMaterial({ color: '#131922', roughness: 0.63 });
  const geometries: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry, skin);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    anatomy.add(mesh);
    geometries.push(geometry);
    return mesh;
  };
  add(surface(150, 96, (u, angle) => {
    const point = bodyPoint(THREE.MathUtils.lerp(-6.1, 6.15, u), angle);
    if (calf) {
      const head = 1 - smooth(u, 0.13, 0.41);
      point.x *= 1 + 0.11 * head;
      point.y *= 1 + 0.10 * head;
    }
    return point;
  }));

  const pectorals = [-1, 1].map((side) => {
    const fin = add(surface(47, 24, (t, angle) => {
      const leadingBumps = 0.08 * Math.sin(t * 52) * Math.sin(Math.PI * t);
      const chord = Math.sin(Math.PI * (0.19 + t * 0.81)) ** 0.76;
      return new THREE.Vector3(side * (0.96 + t * (calf ? 3.08 : 3.45)),
        -0.34 - 0.68 * t - 0.61 * t * t + Math.sin(angle) * (0.019 + 0.14 * chord),
        -2.15 + t * 1.92 + t * t * 0.43 + Math.cos(angle) * (0.02 + chord * 0.69)
          - leadingBumps * Math.max(0, -Math.cos(angle)));
    }, side < 0));
    // Keep the vertices in rest coordinates so the skin markings continue across the shoulder.
    fin.matrixAutoUpdate = false;
    return { fin, side };
  });

  for (const side of [-1, 1]) {
    add(surface(51, 24, (t, angle) => {
      const width = (1 - t) ** 0.66;
      const rim = Math.cos(angle);
      const trailing = Math.max(0, rim) * Math.sin(t * 68) * Math.sin(Math.PI * t) * 0.037;
      return new THREE.Vector3(side * t * 2.48, 0.13 + t * t * 0.29 + Math.sin(angle) * (0.014 + width * 0.12),
        6.15 + t * t * 0.67 - t * 0.65 + rim * (0.02 + width * (0.31 + Math.sin(t * Math.PI) * 0.6)) + trailing);
    }, side < 0));
  }

  add(surface(29, 18, (t, angle) => new THREE.Vector3(
    Math.sin(angle) * (0.012 + (1 - t) * 0.28), 0.91 + t * 0.56,
    1.67 + t * 0.54 + Math.cos(angle) * (0.012 + (1 - t) ** 1.6 * 0.75),
  ), true));

  const nodulesGeometry = new THREE.SphereGeometry(1, 12, 8);
  geometries.push(nodulesGeometry);
  const nodules = new THREE.InstancedMesh(nodulesGeometry, details, 46);
  const shape = new THREE.Object3D();
  const color = new THREE.Color();
  let index = 0;
  for (const angle of [-1.35, -0.70, -0.32, 0.02, 0.34, 0.73, 1.32]) {
    const n = Math.abs(angle) < 0.1 ? 4 : 7;
    for (let i = 0; i < n; i++) {
      const azimuth = (angle + i * 0.032 * Math.sin(i * 2.9 + angle) + TAU) % TAU;
      const z = -5.93 + i * (Math.abs(angle) > 1 ? 0.34 : 0.23) + 0.12 * Math.abs(angle);
      const size = (0.069 + i * 0.003) * (0.82 + 0.30 * Math.sin(index * 4.6));
      shape.position.copy(bodyPoint(z, azimuth));
      shape.rotation.z = -azimuth;
      shape.scale.set(size * 1.22, size * 0.52, size * 1.18);
      shape.updateMatrix();
      nodules.setMatrixAt(index, shape.matrix);
      nodules.setColorAt(index, color.setScalar(0.76 + 0.23 * Math.abs(Math.sin(index * 3.13))));
      index++;
    }
  }
  nodules.count = index;
  anatomy.add(nodules);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(nodulesGeometry, eyeMaterial);
    eye.position.copy(bodyPoint(-3.45, side > 0 ? 1.91 : TAU - 1.91));
    eye.position.x += side * 0.018;
    eye.scale.set(0.057, 0.062, 0.088);
    anatomy.add(eye);
    const blowhole = new THREE.Mesh(nodulesGeometry, slit);
    blowhole.position.copy(bodyPoint(-4.18, side > 0 ? 0.18 : TAU - 0.18));
    blowhole.scale.set(0.056, 0.023, 0.12);
    blowhole.rotation.y = side * 0.15;
    anatomy.add(blowhole);
  }

  const rotation = new THREE.Matrix4();
  const pivot = new THREE.Vector3();
  const rotatedPivot = new THREE.Vector3();
  return {
    root,
    update(time: number, thrust: number) {
      clock.value = time;
      stroke.value = time * (calf ? 1.17 : 0.86);
      power.value = 0.24 + Math.min(1.6, Math.abs(thrust)) * 0.32;
      anatomy.rotation.x = -Math.sin(stroke.value - 0.55) * 0.027;
      for (const { fin, side } of pectorals) {
        pivot.set(side * 1.03, -0.36, -2.15);
        rotation.makeRotationZ(side * (-0.12 + Math.sin(stroke.value * 0.71 + side) * 0.115));
        rotatedPivot.copy(pivot).applyMatrix4(rotation);
        fin.matrix.copy(rotation).setPosition(pivot.sub(rotatedPivot));
        fin.matrixWorldNeedsUpdate = true;
      }
    },
    dispose() {
      nodules.dispose();
      geometries.forEach((geometry) => geometry.dispose());
      [skin, details, eyeMaterial, slit].forEach((material) => material.dispose());
    },
  };
}
