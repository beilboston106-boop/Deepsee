import * as THREE from 'three';

export interface SharedProceduralTextures {
  scaleNormalMap: THREE.CanvasTexture;
  mammalSkinNormalMap: THREE.CanvasTexture;
  scaleRoughnessMap: THREE.CanvasTexture;
  seabedNormalMap: THREE.CanvasTexture;
  finRayMap: THREE.CanvasTexture;
  seabedAlbedoMap: THREE.Texture;
  basaltAlbedoMap: THREE.Texture;
  glowSprite: THREE.CanvasTexture;
  bubbleSprite: THREE.CanvasTexture;
}

let cachedTextures: SharedProceduralTextures | null = null;

function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = heights[y * size + xm];
      const hR = heights[y * size + xp];
      const hD = heights[ym * size + x];
      const hU = heights[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((dx * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function loadTileablePbrAlbedo(
  url: string,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.Texture {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function getSharedProceduralTextures(maxAnisotropy = 4): SharedProceduralTextures {
  if (cachedTextures) return cachedTextures;

  // 1. Overlapping cycloid fish scale heightfield -> tangent-space normal map + wet roughness map
  const scaleSize = 256;
  const scaleHeights = new Float32Array(scaleSize * scaleSize);
  const mammalHeights = new Float32Array(scaleSize * scaleSize);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = scaleSize;
  roughCanvas.height = scaleSize;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(scaleSize, scaleSize);

  const cols = 18;
  const rows = 14;
  for (let y = 0; y < scaleSize; y++) {
    for (let x = 0; x < scaleSize; x++) {
      const u = (x / scaleSize) * cols;
      const v = (y / scaleSize) * rows;
      const rowIdx = Math.floor(v);
      const fu = ((u + (rowIdx % 2) * 0.5) % 1 + 1) % 1 - 0.5;
      const fv = ((v % 1) + 1) % 1 - 0.5;
      const dist = Math.hypot(fu * 1.15, fv * 1.05);
      const scaleDome = Math.max(0, 1 - dist * dist * 2.2);
      const microNoise = Math.sin(x * 0.91 + y * 0.63) * Math.cos(x * 0.47 - y * 0.89) * 0.08;
      scaleHeights[y * scaleSize + x] = scaleDome * 0.85 + microNoise;

      // Subtle organic marine mammal & shark dermal skin micro-folds
      const crease = Math.sin((y / scaleSize) * Math.PI * 2 * 10 + Math.sin(x * 0.08) * 1.4) * 0.14;
      const pore = Math.sin(x * 0.55 + y * 0.77) * Math.cos(x * 0.37 - y * 0.61) * 0.06;
      mammalHeights[y * scaleSize + x] = crease + pore;

      const rVal = Math.round((0.44 - scaleDome * 0.24) * 255);
      const pIdx = (y * scaleSize + x) * 4;
      rImg.data[pIdx] = rVal;
      rImg.data[pIdx + 1] = rVal;
      rImg.data[pIdx + 2] = rVal;
      rImg.data[pIdx + 3] = 255;
    }
  }
  rctx.putImageData(rImg, 0, 0);

  const scaleNormalMap = heightToNormalTexture(scaleHeights, scaleSize, 2.5, 4, 3, maxAnisotropy);
  const mammalSkinNormalMap = heightToNormalTexture(mammalHeights, scaleSize, 1.4, 3, 3, maxAnisotropy);
  const scaleRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  scaleRoughnessMap.wrapS = THREE.RepeatWrapping;
  scaleRoughnessMap.wrapT = THREE.RepeatWrapping;
  scaleRoughnessMap.repeat.set(4, 3);
  scaleRoughnessMap.anisotropy = maxAnisotropy;

  // 2. Seabed sand ripple & volcanic grain tangent-space normal map
  const bedSize = 256;
  const bedHeights = new Float32Array(bedSize * bedSize);
  for (let y = 0; y < bedSize; y++) {
    for (let x = 0; x < bedSize; x++) {
      const rx = (x / bedSize) * Math.PI * 2 * 6;
      const ry = (y / bedSize) * Math.PI * 2 * 6;
      const ripple = Math.sin(rx + Math.sin(ry * 0.5) * 1.6) * 0.5 + 0.5;
      const dune = Math.sin(rx * 0.33 - ry * 0.5) * 0.25 + 0.25;
      const grain = Math.sin(x * 0.71 + y * 1.13) * Math.cos(x * 0.43 - y * 0.67) * 0.14;
      bedHeights[y * bedSize + x] = ripple * 0.6 + dune * 0.28 + grain;
    }
  }
  const seabedNormalMap = heightToNormalTexture(bedHeights, bedSize, 3.2, 24, 24, maxAnisotropy);

  // 3. Organic striated fin-ray membrane texture
  const finCanvas = document.createElement('canvas');
  finCanvas.width = 256;
  finCanvas.height = 256;
  const fctx = finCanvas.getContext('2d')!;
  fctx.fillStyle = '#d4e6f5';
  fctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const t = i / 42;
    const x = t * 256;
    fctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(20,40,70,0.22)';
    fctx.lineWidth = i % 3 === 0 ? 2.2 : 1.1;
    fctx.beginPath();
    fctx.moveTo(x * 0.4 + 35, 256);
    fctx.quadraticCurveTo(x * 0.8 + 10, 128, x, 0);
    fctx.stroke();
  }
  const finRayMap = new THREE.CanvasTexture(finCanvas);
  finRayMap.colorSpace = THREE.SRGBColorSpace;
  finRayMap.wrapS = THREE.ClampToEdgeWrapping;
  finRayMap.wrapT = THREE.ClampToEdgeWrapping;
  finRayMap.anisotropy = maxAnisotropy;

  // 4. Photorealistic tileable seabed sand & basalt rock PBR maps
  const seabedAlbedoMap = loadTileablePbrAlbedo(
    new URL('../assets/images/tex_seabed_sand_1797020240666.jpg', import.meta.url).href,
    22,
    22,
    maxAnisotropy,
  );
  const basaltAlbedoMap = loadTileablePbrAlbedo(
    new URL('../assets/images/tex_basalt_rock_1797020240621.jpg', import.meta.url).href,
    3,
    3,
    maxAnisotropy,
  );

  // 5. Bioluminescent plankton / marine snow glow sprite
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 64;
  const gctx = glowCanvas.getContext('2d')!;
  const gg = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gg.addColorStop(0, 'rgba(255,255,255,1)');
  gg.addColorStop(0.22, 'rgba(220,248,255,0.82)');
  gg.addColorStop(0.55, 'rgba(110,205,255,0.22)');
  gg.addColorStop(1, 'rgba(0,0,0,0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 64, 64);
  const glowSprite = new THREE.CanvasTexture(glowCanvas);
  glowSprite.colorSpace = THREE.SRGBColorSpace;

  // 6. Photorealistic underwater refraction bubble sprite
  const bubCanvas = document.createElement('canvas');
  bubCanvas.width = 64;
  bubCanvas.height = 64;
  const uctx = bubCanvas.getContext('2d')!;
  const bg = uctx.createRadialGradient(32, 32, 8, 32, 32, 28);
  bg.addColorStop(0, 'rgba(200,240,255,0.06)');
  bg.addColorStop(0.65, 'rgba(180,232,255,0.28)');
  bg.addColorStop(0.88, 'rgba(240,252,255,0.88)');
  bg.addColorStop(1, 'rgba(255,255,255,0)');
  uctx.fillStyle = bg;
  uctx.beginPath();
  uctx.arc(32, 32, 28, 0, Math.PI * 2);
  uctx.fill();
  uctx.fillStyle = 'rgba(255,255,255,0.95)';
  uctx.beginPath();
  uctx.arc(23, 21, 3.8, 0, Math.PI * 2);
  uctx.fill();
  const bubbleSprite = new THREE.CanvasTexture(bubCanvas);
  bubbleSprite.colorSpace = THREE.SRGBColorSpace;

  cachedTextures = {
    scaleNormalMap,
    mammalSkinNormalMap,
    scaleRoughnessMap,
    seabedNormalMap,
    finRayMap,
    seabedAlbedoMap,
    basaltAlbedoMap,
    glowSprite,
    bubbleSprite,
  };
  return cachedTextures;
}

export function createSpeciesSkinTexture(
  primaryHex: string,
  bellyHex: string,
  accentHex: string,
  speciesId: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // With flipY = false:
  // u (x): 0 = dorsal top (+Y), 0.25 = right flank (+X), 0.5 = belly (-Y), 0.75 = left flank (-X), 1 = dorsal top
  // v (y): 0 = nose tip (t=0), 512 = caudal tail base (t=1)
  const isOrca = speciesId === 'orca';
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  if (isOrca) {
    // Crisp high-contrast killer whale countershading (jet-black back/flanks, ivory underside)
    grad.addColorStop(0.0, primaryHex);
    grad.addColorStop(0.36, primaryHex);
    grad.addColorStop(0.4, bellyHex);
    grad.addColorStop(0.6, bellyHex);
    grad.addColorStop(0.64, primaryHex);
    grad.addColorStop(1.0, primaryHex);
  } else {
    grad.addColorStop(0.0, primaryHex);
    grad.addColorStop(0.22, primaryHex);
    grad.addColorStop(0.32, accentHex);
    grad.addColorStop(0.42, bellyHex);
    grad.addColorStop(0.58, bellyHex);
    grad.addColorStop(0.68, accentHex);
    grad.addColorStop(0.78, primaryHex);
    grad.addColorStop(1.0, primaryHex);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic skin mottling & micro-pores
  for (let i = 0; i < 420; i++) {
    const px = ((i * 197) % size);
    const py = ((i * 313) % size);
    const r = 1.5 + (i % 4);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(2,8,18,0.05)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!isOrca && speciesId !== 'sperm_whale') {
    // Subtle lateral line nerve ridge along both flanks
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.8;
    for (const flankX of [126, 386]) {
      ctx.beginPath();
      ctx.moveTo(flankX, 60);
      ctx.bezierCurveTo(flankX - 8, 190, flankX + 6, 340, flankX, 468);
      ctx.stroke();
    }
  }

  if (speciesId === 'sailfish' || speciesId === 'tuna') {
    // Iridescent pelagic hunting bars along flanks (nose-to-tail y = 115..385)
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
    ctx.lineWidth = 4.5;
    for (let y = 115; y < 385; y += 26) {
      ctx.beginPath();
      ctx.moveTo(46, y);
      ctx.lineTo(175, y + 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(466, y);
      ctx.lineTo(337, y + 10);
      ctx.stroke();
    }
    if (speciesId === 'sailfish') {
      ctx.fillStyle = 'rgba(10, 25, 65, 0.45)';
      for (let y = 120; y < 375; y += 34) {
        ctx.beginPath();
        ctx.arc(38, y, 4, 0, Math.PI * 2);
        ctx.arc(474, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (speciesId === 'mako') {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side < 0 ? size : 0, 0);
      ctx.scale(side, 1);
      // Five swept gill openings between the eye and pectoral fin.
      for (let gill = 0; gill < 5; gill++) {
        const base = 129 + gill * 12;
        const extent = 70 - gill * 5;
        ctx.fillStyle = 'rgba(15, 27, 36, 0.7)';
        ctx.beginPath();
        ctx.moveTo(111, base);
        ctx.quadraticCurveTo(129, base + 18, 111 + extent, base + 12);
        ctx.quadraticCurveTo(130, base + 24, 111, base + 4);
        ctx.fill();
      }
      // The mouth turns beneath the pointed rostrum.
      ctx.strokeStyle = 'rgba(23, 37, 43, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(256, 42);
      ctx.bezierCurveTo(214, 42, 181, 54, 166, 87);
      ctx.stroke();
      ctx.restore();
    }
  } else if (speciesId === 'greenland_shark') {
    // 5 authentic vertical gill slits right behind the head (y = 148..198)
    ctx.strokeStyle = 'rgba(10, 16, 26, 0.62)';
    ctx.lineWidth = 3.2;
    for (let g = 0; g < 5; g++) {
      const gy = 148 + g * 12;
      ctx.beginPath();
      ctx.arc(146, gy, 18, -0.45, 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(366, gy, 18, Math.PI - 0.5, Math.PI + 0.45);
      ctx.stroke();
    }
  } else if (speciesId === 'orca') {
    // Crisp white post-ocular eye patches near head (y = 92) + grey saddle patch behind dorsal (y = 268)
    ctx.fillStyle = bellyHex;
    for (const ex of [118, 394]) {
      ctx.beginPath();
      ctx.ellipse(ex, 92, 24, 12, ex < 256 ? -0.15 : 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    // White flank hip sweep near rear belly
    ctx.beginPath();
    ctx.ellipse(164, 342, 34, 16, -0.35, 0, Math.PI * 2);
    ctx.ellipse(348, 342, 34, 16, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Soft slate-grey saddle behind dorsal fin (straddling dorsal seam u=0 / u=1)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 278, 52, 34, 0, 0, Math.PI * 2);
    ctx.ellipse(size, 278, 52, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (speciesId === 'sperm_whale') {
    // Weathered deep-sea squid scars & corrugated flank skin creases
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.25)';
    ctx.lineWidth = 2.2;
    for (let s = 0; s < 16; s++) {
      const sx = 60 + ((s * 83) % 390);
      const sy = 55 + ((s * 61) % 240);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 24, sy + (s % 2 === 0 ? 11 : -12));
      ctx.stroke();
    }
  } else if (speciesId === 'manta') {
    // Pale chevron shoulder markings on dorsal back near front
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.beginPath();
    ctx.moveTo(58, 130);
    ctx.lineTo(132, 185);
    ctx.lineTo(95, 204);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(454, 130);
    ctx.lineTo(380, 185);
    ctx.lineTo(417, 204);
    ctx.closePath();
    ctx.fill();
  } else if (speciesId === 'oarfish') {
    ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
    for (let y = 80; y < 440; y += 22) {
      ctx.fillRect(104, y, 22, 6);
      ctx.fillRect(386, y + 8, 22, 6);
    }
  } else if (speciesId === 'anglerfish' || speciesId === 'snailfish') {
    ctx.fillStyle = accentHex;
    for (let y = 95; y < 410; y += 30) {
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(130, y, 3.5, 0, Math.PI * 2);
      ctx.arc(382, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
