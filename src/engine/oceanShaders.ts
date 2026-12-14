import * as THREE from 'three';

export function createOceanSurfaceMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.84, -0.32).normalize() },
      uCameraPos: { value: new THREE.Vector3() },
      uDeepColor: { value: new THREE.Color('#021e38') },
      uShallowColor: { value: new THREE.Color('#0b6e87') },
      uSkyColor: { value: new THREE.Color('#8cd7fb') },
      uWaterColor: { value: new THREE.Color('#236e7d') },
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
      uniform vec3 uCameraPos;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uWaterColor;

      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWaveCrest;

      // High-frequency liquid capillary wave normal detail
      vec3 microRippleNormal(vec2 p, float t) {
        float a = sin(p.x * 0.85 + t * 1.6 + sin(p.y * 0.65 - t));
        float b = cos(p.y * 0.92 - t * 1.4 + cos(p.x * 0.78 + t * 0.9));
        float c = sin((p.x + p.y) * 1.85 + t * 2.3) * 0.45;
        float dx = cos(p.x * 0.85 + t * 1.6) * 0.11 + cos((p.x + p.y) * 1.85 + t * 2.3) * 0.06;
        float dz = -sin(p.y * 0.92 - t * 1.4) * 0.11 + cos((p.x + p.y) * 1.85 + t * 2.3) * 0.06;
        return normalize(vec3(dx + a * 0.025, 1.0, dz + b * 0.025 + c * 0.02));
      }

      void main() {
        vec3 microN = microRippleNormal(vWorldPos.xz, uTime);
        vec3 N = normalize(vNormalW + vec3(microN.x, 0.0, microN.z) * 0.65);
        vec3 V = normalize(uCameraPos - vWorldPos);
        bool underwater = uCameraPos.y < vWorldPos.y;
        if (underwater) N = -N;

        float NdotV = max(dot(N, V), 0.0);
        // Physical water F0 ~ 0.02 Fresnel
        float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.2);

        vec3 H = normalize(uSunDir + V);
        float specTight = pow(max(dot(N, H), 0.0), 180.0);
        float specSoft = pow(max(dot(N, H), 0.0), 28.0);

        float dist = length(uCameraPos.xz - vWorldPos.xz);
        float edgeFade = 1.0 - smoothstep(145.0, 290.0, dist);

        if (underwater) {
          // Physical Snell's Window critical cone (~48.6 deg -> cos ~ 0.66)
          float snell = smoothstep(0.625, 0.707, NdotV);
          vec3 totalInternalRefl = mix(vec3(0.015, 0.16, 0.28), uShallowColor * 0.9, vWaveCrest * 0.65);
          vec3 skyTransmit = mix(vec3(0.18, 0.72, 0.92), uSkyColor * 1.32, smoothstep(0.55, 0.95, NdotV));
          vec3 causticEdge = vec3(0.45, 0.92, 1.0) * (4.0 * snell * (1.0 - snell)) * 0.13;
          vec3 col = mix(totalInternalRefl, skyTransmit, snell)
                   + causticEdge
                   + vec3(1.0, 0.98, 0.92) * specTight * 1.25
                   + vec3(0.32, 0.85, 1.0) * specSoft * 0.25;
          float pathLength = length(uCameraPos - vWorldPos);
          vec3 transparency = exp(-pathLength * vec3(0.054, 0.021, 0.011));
          col = mix(uWaterColor, col, transparency);
          float alpha = mix(0.82, 0.95, snell) * edgeFade * (1.0 - smoothstep(110.0, 245.0, -uCameraPos.y));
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
