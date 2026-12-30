import * as THREE from 'three';

export const underwaterCaustic = /* glsl */`
  float underwaterCaustic(vec3 point, float time, float sharpness) {
    vec2 p = (point.xz + point.y * vec2(0.48, -0.31)) * 1.29;
    float wave = sin(p.x * 2.4 + p.y + time * 0.78 + 0.6 * sin(p.y * 2.7))
      + sin(p.y * 2.9 - p.x * 0.7 - time * 0.93)
      + 0.57 * sin(p.x * 3.1 - p.y * 2.4 + time * 0.48);
    return exp(-abs(wave) * sharpness);
  }
`;

export function createOceanSurfaceMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.84, -0.32).normalize() },
      uDeepColor: { value: new THREE.Color('#021e38') },
      uShallowColor: { value: new THREE.Color('#0b6e87') },
      uSkyColor: { value: new THREE.Color('#8cd7fb') },
      uWaterColor: { value: new THREE.Color('#236e7d') },
      uReflection: { value: null },
      uReflectionMatrix: { value: new THREE.Matrix4() },
      uHasReflection: { value: false },
    },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWaveCrest;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float t = uTime * 1.25;
        float w1 = sin(worldPos.x * 0.075 + t) * cos(worldPos.z * 0.068 + t * 0.82) * 0.72;
        float w2 = sin(worldPos.x * 0.19 - t * 1.35 + worldPos.z * 0.14) * 0.31;
        float w3 = cos(worldPos.x * 0.41 + worldPos.z * 0.37 + t * 1.95) * 0.11;
        float h = w1 + w2 + w3;
        worldPos.y += h;

        float dx = 0.075 * cos(worldPos.x * 0.075 + t) * cos(worldPos.z * 0.068 + t * 0.82) * 0.72
                 + 0.19 * cos(worldPos.x * 0.19 - t * 1.35 + worldPos.z * 0.14) * 0.31;
        float dz = -0.068 * sin(worldPos.x * 0.075 + t) * sin(worldPos.z * 0.068 + t * 0.82) * 0.72
                 + 0.14 * cos(worldPos.x * 0.19 - t * 1.35 + worldPos.z * 0.14) * 0.31;
        vNormalW = normalize(vec3(-dx, 1.0, -dz));
        vWorldPos = worldPos.xyz;
        vWaveCrest = clamp((h + 0.6) * 0.55, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uWaterColor;
      uniform sampler2D uReflection;
      uniform mat4 uReflectionMatrix;
      uniform bool uHasReflection;

      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWaveCrest;

      vec2 rippleSlope(vec2 p, float t, float distanceToEye) {
        vec2 slope = vec2(0.0);
        vec2 a = vec2(0.78, 0.22);
        vec2 b = vec2(-0.48, 0.98);
        vec2 c = vec2(1.65, -1.18);
        vec2 d = vec2(2.46, 3.03);
        float chop = 0.56 + 0.44 * cos(p.x * 0.29 - p.y * 0.22 + t * 0.43);
        slope += a * cos(dot(a,p) + t * 1.35 + sin(p.y * 0.45 - t * 0.64)) * 0.22;
        slope += b * cos(dot(b,p) - t * 1.53 + sin(p.x * 0.74 + t * 0.66)) * 0.124;
        slope += c * cos(dot(c,p) + t * 2.22) * chop * 0.058;
        slope += d * cos(dot(d,p) - t * 2.79 + sin(p.y * 1.1)) * chop * 0.033 * exp(-distanceToEye * 0.028);
        vec2 e = vec2(7.0, -3.8);
        float fine = 1.0 - smoothstep(0.3, 1.7, length(fwidth(p * 6.1)));
        slope += e * cos(dot(e,p) + t * 3.59 + sin(p.x * 2.8 + p.y)) * chop * 0.009 * fine;
        return slope;
      }

      void main() {
        float pathLength = length(cameraPosition - vWorldPos);
        vec2 slope = rippleSlope(vWorldPos.xz, uTime, pathLength);
        vec3 N = normalize(vNormalW - vec3(slope.x, 0.0, slope.y));
        vec3 V = normalize(cameraPosition - vWorldPos);
        bool underwater = cameraPosition.y < vWorldPos.y;
        if (underwater) N = -N;

        float NdotV = max(dot(N, V), 0.0);
        // Physical water F0 ~ 0.02 Fresnel
        float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.2);

        vec3 H = normalize(uSunDir + V);
        float specTight = pow(max(dot(N, H), 0.0), 180.0);
        float specSoft = pow(max(dot(N, H), 0.0), 28.0);

        float dist = length(cameraPosition.xz - vWorldPos.xz);
        float edgeFade = 1.0 - smoothstep(145.0, 290.0, dist);

        if (underwater) {
          // The critical angle makes the surface a mirror outside Snell's window.
          float snell = smoothstep(0.642, 0.706, NdotV);
          vec2 p = vWorldPos.xz;
          float fold = sin(p.x * 1.93 + p.y * 0.61 + uTime * 1.04 + sin(p.y * 0.95 - uTime * 1.18));
          float waveLight = smoothstep(-0.23, 0.27, slope.x - slope.y + 0.10 * vWaveCrest + 0.095 * fold);
          vec3 reflectedWater = mix(uWaterColor * 0.32, uWaterColor * 1.94 + vec3(0.006, 0.023, 0.077), waveLight);
          if (uHasReflection) {
            vec4 projected = uReflectionMatrix * vec4(vWorldPos.x, vWorldPos.z, 0.0, 1.0);
            vec2 coord = projected.xy / max(0.001, projected.w);
            coord += slope * vec2(0.19, 0.26) * (0.48 + 0.52 * exp(-pathLength * 0.055));
            vec2 edge = smoothstep(vec2(0.0), vec2(0.055), coord) * (1.0 - smoothstep(vec2(0.945), vec2(1.0), coord));
            vec3 reflection = texture2D(uReflection, clamp(coord, 0.0, 1.0)).rgb;
            reflectedWater = mix(reflectedWater, reflection * vec3(0.63, 0.80, 1.19) * mix(0.53, 1.13, waveLight),
              (0.39 + 0.29 * waveLight) * edge.x * edge.y);
          }
          vec3 refracted = refract(-V, N, 1.333);
          float sunPatch = pow(max(0.0, dot(normalize(refracted + vec3(0.0, 0.001, 0.0)), uSunDir)), 9.0);
          vec3 skyTransmit = mix(vec3(0.025, 0.19, 0.50), uSkyColor * 0.84, 0.30 + waveLight * 0.55);
          skyTransmit += vec3(0.25, 0.41, 0.54) * sunPatch;
          vec3 glint = vec3(0.09, 0.22, 0.49) * pow(waveLight, 6.0) * (0.20 + 0.80 * snell) * exp(-pathLength * 0.035);
          vec3 col = mix(reflectedWater, skyTransmit, snell * 0.95) + glint;
          vec3 transparency = exp(-pathLength * vec3(0.095, 0.041, 0.016));
          col = mix(uWaterColor, col, transparency);
          float alpha = mix(0.87, 0.97, snell) * edgeFade * (1.0 - smoothstep(105.0, 235.0, -cameraPosition.y));
          gl_FragColor = vec4(col, alpha);
        } else {
          // Above-water sunlit surface
          vec3 waterCol = mix(uDeepColor, uShallowColor, vWaveCrest * 0.72);
          vec3 skyRefl = mix(waterCol, uSkyColor * 0.95, fresnel);
          float foamNoise = sin(vWorldPos.x * 1.4 + uTime) * cos(vWorldPos.z * 1.3 - uTime);
          vec3 foam = vec3(0.92, 0.97, 1.0) * smoothstep(0.76, 0.98, vWaveCrest + foamNoise * 0.08) * 0.42;
          vec3 col = skyRefl + vec3(1.0, 0.97, 0.88) * specTight * 1.8 + vec3(0.75, 0.92, 1.0) * specSoft * 0.25 + foam;
          float alpha = mix(0.84, 0.98, fresnel) * edgeFade;
          gl_FragColor = vec4(col, alpha);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createGodRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uColor: { value: new THREE.Color('#7ee8fa') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;

      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;

      void main() {
        float edge = pow(abs(dot(vNormalV, vViewDir)), 2.1);
        float verticalFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float band1 = 0.55 + 0.45 * sin(vUv.x * 22.0 + uTime * 1.05);
        float band2 = 0.65 + 0.35 * cos(vUv.x * 13.0 - uTime * 0.75 + vUv.y * 2.0);
        float shimmer = band1 * band2;
        vec3 rayCol = mix(uColor, vec3(0.95, 0.99, 1.0), vUv.y * 0.45);
        float alpha = edge * verticalFade * shimmer * 0.19 * uIntensity;
        gl_FragColor = vec4(rayCol, alpha);
      }
    `,
  });
}

export function createCausticsSeabedMaterial(
  albedoMap: THREE.Texture,
  normalMap: THREE.CanvasTexture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    map: albedoMap,
    normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.92,
    metalness: 0.04,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uCausticStrength = { value: 0.85 };
    mat.userData.shader = shader;

    shader.vertexShader =
      `varying vec3 vWorldPosCaustic;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vWorldPosCaustic = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `,
      );

    shader.fragmentShader =
      `
      uniform float uTime;
      uniform float uCausticStrength;
      varying vec3 vWorldPosCaustic;

      float causticLayer(vec2 p, float t) {
        vec2 uv = p * 0.16;
        float c1 = sin(uv.x * 3.1 + t + sin(uv.y * 2.7 - t * 0.8));
        float c2 = cos(uv.y * 3.5 - t * 1.1 + cos(uv.x * 2.9 + t * 0.7));
        float ridge = 1.0 - abs(c1 + c2) * 0.5;
        return pow(clamp(ridge, 0.0, 1.0), 4.5);
      }
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Tint natural sand with deep oceanic blue-teal absorption & crisp dual-layer sun caustics
        diffuseColor.rgb *= vec3(0.78, 0.88, 0.92);
        float cA = causticLayer(vWorldPosCaustic.xz, uTime * 1.35);
        float cB = causticLayer(vWorldPosCaustic.xz * 1.45 + vec2(3.7, -2.1), -uTime * 1.05);
        float cVal = (cA * 0.65 + cB * 0.45);
        diffuseColor.rgb *= 1.0 + vec3(0.48, 0.8, 0.76) * cVal * uCausticStrength;
        `,
      );
  };

  return mat;
}
