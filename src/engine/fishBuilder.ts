import * as THREE from 'three';
import { createDetailedFish } from './fishModels';
import { MarineSpecies } from '../world/species';
import { createSpeciesSkinTexture, getSharedProceduralTextures } from './proceduralTextures';
import { createHumpbackWhale } from './humpbackWhale';

interface FishRigBase {
  root: THREE.Group;
  fpvLocalOffset: THREE.Vector3;
  dispose: () => void;
}

interface ProceduralFishRig extends FishRigBase {
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  tailPivot: THREE.Group;
  leftPectoral: THREE.Group;
  rightPectoral: THREE.Group;
  dorsalFin: THREE.Mesh;
  lurePivot?: THREE.Group;
  lureLight?: THREE.PointLight;
  detailed?: ReturnType<typeof createDetailedFish>;
}

export type FishRig = ProceduralFishRig | (FishRigBase & { swim: (time: number, effort: number) => void });

function createSculptedFin(
  points: Array<[number, number]>,
  maxThickness = 0.048,
  curveSubdivs = 22,
): THREE.BufferGeometry {
  // Smooth closed spline curve silhouette -> organic curved fin instead of boxy straight edges
  const vec2s = points.map((p) => new THREE.Vector2(p[0], p[1]));
  const spline = new THREE.SplineCurve(vec2s);
  const sampled = spline.getPoints(curveSubdivs);
  const shape = new THREE.Shape(sampled);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: maxThickness,
    bevelEnabled: true,
    bevelThickness: maxThickness * 0.45,
    bevelSize: maxThickness * 0.28,
    bevelSegments: 3,
    curveSegments: curveSubdivs,
  });
  geo.translate(0, 0, -maxThickness * 0.5);

  // Airfoil thickness taper: thickest near root & leading quarter, tapering razor-smooth toward tips & edges
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const minX = bb.min.x;
  const spanX = Math.max(0.001, bb.max.x - minX);
  const minY = bb.min.y;
  const spanY = Math.max(0.001, bb.max.y - minY);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = (x - minX) / spanX;
    const ny = (y - minY) / spanY;
    // Parabolic smooth hydrofoil envelope across both axes
    const envX = Math.sin(Math.max(0.04, Math.min(0.96, nx)) * Math.PI);
    const envY = Math.sin(Math.max(0.04, Math.min(0.96, ny)) * Math.PI);
    const taper = 0.12 + 0.88 * Math.pow(envX * envY, 0.35);
    pos.setZ(i, z * taper);
  }
  geo.computeVertexNormals();
  if (geo.index) {
    geo.computeTangents();
  }
  return geo;
}

function buildBodyGeometry(species: MarineSpecies): {
  geo: THREE.BufferGeometry;
  tailAnchorZ: number;
} {
  // Smooth 38-step organic longitudinal profile (0 = nose, 1 = caudal peduncle)
  const segs = 38;
  const lathePts: THREE.Vector2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    let r = 0;
    if (species.id === 'oarfish') {
      r = Math.sin(Math.pow(t, 0.42) * Math.PI) * 0.145;
    } else if (species.id === 'sunfish') {
      r = Math.sin(t ** 0.67 * Math.PI * 0.91) * 0.50 * (0.94 + t * 0.20);
    } else if (species.id === 'snailfish') {
      const head = 0.40 * Math.sin(t ** 0.39 * Math.PI) * (1 - t * 0.67);
      r = Math.max(0.025 + t * 0.012, head);
    } else if (species.id === 'anglerfish') {
      r = Math.sin(Math.pow(t, 0.55) * Math.PI) * 0.49 * (1.28 - t * 0.72);
    } else if (species.id === 'sperm_whale') {
      const front =
        t < 0.25
          ? Math.pow(t / 0.25, 0.32) * 0.38
          : 0.38 * Math.cos(((t - 0.25) / 0.75) * (Math.PI * 0.45));
      r = Math.max(0.052, front);
    } else if (species.id === 'manta') {
      r = Math.sin(t * Math.PI) * 0.28;
    } else if (species.id === 'mako') {
      // The pointed rostrum expands gradually into the shoulder, then tapers to a narrow keel.
      const shoulder = 0.32 * Math.sin(Math.pow(t, 0.79) * Math.PI);
      const tailKeel = 0.042 * THREE.MathUtils.smoothstep(t, 0.83, 1.0);
      r = shoulder + tailKeel;
    } else if (species.id === 'greenland_shark') {
      const snout =
        t < 0.18
          ? Math.pow(t / 0.18, 0.68) * 0.29
          : 0.29 * Math.sin(Math.pow((t - 0.05) / 0.95, 0.62) * Math.PI);
      r = Math.max(0.048, snout);
    } else if (species.id === 'orca') {
      // Robust rounded melon head + muscular torso tapering smoothly into vertical fluke keel
      const torso = Math.sin(Math.pow(t, 0.5) * Math.PI) * 0.35;
      r = t > 0.85 ? Math.max(0.062, torso) : torso;
    } else {
      r = Math.sin(Math.pow(t, 0.54) * Math.PI) * 0.32;
      if (t > 0.88) r = Math.max(0.042, r);
    }
    lathePts.push(new THREE.Vector2(Math.max(0.008, r), (0.45 - t) * 2.25));
  }

  const geo = new THREE.LatheGeometry(lathePts, 40);
  // Rotate so nose (+Y in Lathe) points toward -Z (forward in Three.js camera space)
  geo.rotateX(-Math.PI / 2);

  let zScale = 1.12;
  if (species.id === 'manta') {
    zScale = 0.86;
    geo.scale(1.68, 0.36, zScale);
  } else if (species.id === 'sunfish') {
    zScale = 0.72;
    geo.scale(0.36, 1.35, zScale);
  } else if (species.id === 'snailfish') {
    zScale = 1.14;
    geo.scale(0.86, 0.72, zScale);
  } else if (species.id === 'oarfish') {
    zScale = 2.35;
    geo.scale(0.42, 0.88, zScale);
  } else if (species.id === 'sperm_whale') {
    zScale = 1.38;
    geo.scale(0.86, 1.12, zScale);
  } else if (species.id === 'orca') {
    zScale = 1.18;
    geo.scale(0.92, 1.02, zScale);
  } else if (species.id === 'mako') {
    geo.scale(0.75, 0.98, zScale);
    const positions = geo.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const z = positions.getZ(i);
      const snoutDrop = 0.065 * (1 - THREE.MathUtils.smoothstep(z, -1.14, -0.61));
      positions.setY(i, positions.getY(i) - snoutDrop);
    }
  } else if (species.id === 'anglerfish') {
    zScale = 0.78;
    geo.scale(1.06, 1.0, zScale);
  } else {
    geo.scale(0.74, 1.04, zScale);
  }

  geo.computeVertexNormals();
  geo.computeTangents();
  // Posterior end of LatheGeometry: (0.45 - 1.0) * 2.25 * zScale -> -z = +0.55 * 2.25 * zScale
  const tailAnchorZ = 0.55 * 2.25 * zScale - 0.06;
  return { geo, tailAnchorZ };
}

export function buildProceduralFish(
  species: MarineSpecies,
  maxAnisotropy = 4,
): FishRig {
  if (species.id === 'humpback') {
    const whale = createHumpbackWhale();
    return { root: whale.root, fpvLocalOffset: new THREE.Vector3(0, 0.43, -6.28), swim: whale.update, dispose: whale.dispose };
  }
  const textures = getSharedProceduralTextures(maxAnisotropy);
  if (species.id === 'diver') {
    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];

    const suitMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0c1f33'),
      normalMap: textures.mammalSkinNormalMap,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.55,
    });
    const trimMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#22d3ee'),
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.45,
      roughness: 0.28,
      clearcoat: 0.85,
    });
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d6a88c'),
      roughness: 0.48,
      clearcoat: 0.35,
    });
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#67e8f9'),
      emissive: new THREE.Color('#0284c7'),
      emissiveIntensity: 0.55,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const finMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0ea5e9'),
      roughness: 0.32,
      clearcoat: 0.78,
    });
    disposableMats.push(suitMat, trimMat, skinMat, visorMat, finMat);

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    const headGroup = new THREE.Group();
    root.add(bodyGroup);
    bodyGroup.add(headGroup);
    root.scale.setScalar(1.38);

    // Streamlined swimmer torso
    const torsoGeo = new THREE.CapsuleGeometry(0.18, 0.72, 10, 18);
    torsoGeo.rotateX(Math.PI / 2);
    torsoGeo.scale(1.12, 0.78, 1.0);
    const torsoMesh = new THREE.Mesh(torsoGeo, suitMat);
    torsoMesh.castShadow = true;
    bodyGroup.add(torsoMesh);

    // Buoyancy harness / cyan trim + sleek compact air tank
    const tankGeo = new THREE.CapsuleGeometry(0.085, 0.44, 8, 14);
    tankGeo.rotateX(Math.PI / 2);
    const tankMesh = new THREE.Mesh(tankGeo, trimMat);
    tankMesh.position.set(0, 0.16, 0.04);
    bodyGroup.add(tankMesh);

    // Head + dive hood + panoramic visor
    const headGeo = new THREE.SphereGeometry(0.15, 18, 16);
    const headMesh = new THREE.Mesh(headGeo, suitMat);
    headMesh.position.set(0, 0.04, -0.62);
    const visorGeo = new THREE.SphereGeometry(0.115, 16, 12);
    visorGeo.scale(1.08, 0.65, 0.78);
    const visorMesh = new THREE.Mesh(visorGeo, visorMat);
    visorMesh.position.set(0, 0.05, -0.71);
    headGroup.add(headMesh, visorMesh);

    // Left & right articulated swimming arms (reusing leftPectoral / rightPectoral slots)
    const armGeo = new THREE.CapsuleGeometry(0.052, 0.54, 6, 12);
    armGeo.rotateX(Math.PI / 2);
    armGeo.translate(0, 0, -0.27);
    const handGeo = new THREE.SphereGeometry(0.062, 10, 10);
    handGeo.scale(1.1, 0.45, 1.35);
    handGeo.translate(0, 0, -0.58);

    const leftPectoral = new THREE.Group();
    leftPectoral.position.set(0.22, 0.02, -0.34);
    leftPectoral.add(new THREE.Mesh(armGeo, suitMat), new THREE.Mesh(handGeo, skinMat));

    const rightPectoral = new THREE.Group();
    rightPectoral.position.set(-0.22, 0.02, -0.34);
    rightPectoral.add(new THREE.Mesh(armGeo, suitMat), new THREE.Mesh(handGeo, skinMat));
    bodyGroup.add(leftPectoral, rightPectoral);

    // Articulated dual legs + hydrofoil swim fins anchored at tailPivot
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0, 0.42);
    const legGeo = new THREE.CapsuleGeometry(0.068, 0.56, 6, 12);
    legGeo.rotateX(Math.PI / 2);
    legGeo.translate(0, 0, 0.28);
    const flipperGeo = createSculptedFin(
      [
        [0, 0.06],
        [0.44, 0.14],
        [0.48, 0.0],
        [0.44, -0.14],
        [0, -0.06],
      ],
      0.024,
      14,
    );
    flipperGeo.rotateX(Math.PI / 2);
    flipperGeo.rotateY(-Math.PI / 2);
    flipperGeo.translate(0, 0, 0.62);

    const leftLeg = new THREE.Group();
    leftLeg.name = 'leftLeg';
    leftLeg.position.set(0.1, -0.02, 0);
    leftLeg.add(new THREE.Mesh(legGeo, suitMat), new THREE.Mesh(flipperGeo, finMat));

    const rightLeg = new THREE.Group();
    rightLeg.name = 'rightLeg';
    rightLeg.position.set(-0.1, -0.02, 0);
    rightLeg.add(new THREE.Mesh(legGeo, suitMat), new THREE.Mesh(flipperGeo, finMat));

    tailPivot.add(leftLeg, rightLeg);
    bodyGroup.add(tailPivot);

    // Dummy dorsal reference to satisfy FishRig interface cleanly
    const dorsalFin = new THREE.Mesh(new THREE.BufferGeometry(), finMat);
    dorsalFin.visible = false;
    bodyGroup.add(dorsalFin);

    // Headlamp glow for deep-ocean immersion
    const lureLight = new THREE.PointLight('#67e8f9', 3.4, 24, 1.5);
    lureLight.position.set(0, 0.12, -0.82);
    headGroup.add(lureLight);

    disposableGeos.push(torsoGeo, tankGeo, headGeo, visorGeo, armGeo, handGeo, legGeo, flipperGeo, dorsalFin.geometry);

    return {
      root,
      bodyGroup,
      headGroup,
      tailPivot,
      leftPectoral,
      rightPectoral,
      dorsalFin,
      lureLight,
      fpvLocalOffset: new THREE.Vector3(0, 0.06, -0.78),
      dispose: () => {
        disposableGeos.forEach((g) => g.dispose());
        disposableMats.forEach((m) => m.dispose());
      },
    };
  }

  const skinTex = createSpeciesSkinTexture(
    species.primaryColor,
    species.bellyColor,
    species.accentColor,
    species.id,
    maxAnisotropy,
  );

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const isMako = species.id === 'mako';
  const isMammal = species.id === 'orca' || species.id === 'sperm_whale';
  const isSharkOrRay =
    species.id === 'mako' || species.id === 'greenland_shark' || species.id === 'manta';
  const smoothMarineSkin = isMammal || isSharkOrRay;

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    map: skinTex,
    normalMap: smoothMarineSkin ? textures.mammalSkinNormalMap : textures.scaleNormalMap,
    normalScale: new THREE.Vector2(
      smoothMarineSkin ? 0.16 : 0.42,
      smoothMarineSkin ? 0.16 : 0.42,
    ),
    ...(smoothMarineSkin ? {} : { roughnessMap: textures.scaleRoughnessMap }),
    roughness: species.id === 'sunfish' ? 0.68 : isMammal
      ? 0.28
      : species.id === 'sailfish' || species.id === 'tuna'
        ? 0.34
        : 0.44,
    metalness: species.id === 'oarfish' || species.id === 'tuna' ? 0.36 : 0.04,
    clearcoat: species.id === 'sunfish' ? 0.26 : isMako ? 0.42 : 0.72,
    clearcoatRoughness: isMammal ? 0.18 : 0.28,
    sheen: species.id === 'snailfish' ? 0.42 : 0.12,
    sheenColor: new THREE.Color(species.id === 'snailfish' ? '#ffaeb2' : '#a3bccf'),
    iridescence:
      species.id === 'sailfish' || species.id === 'oarfish' || species.id === 'tuna'
        ? 0.42
        : 0.06,
    iridescenceIOR: 1.35,
  });
  disposableMats.push(bodyMat);

  // Mammals, sharks, and rays have solid hydrofoil skin fins matching dorsal pigment; bony fish get striated fin-ray membranes
  const finColor = smoothMarineSkin
    ? new THREE.Color(species.primaryColor)
    : new THREE.Color(species.accentColor).lerp(new THREE.Color(species.primaryColor), 0.58);

  const finMat = new THREE.MeshPhysicalMaterial({
    color: finColor,
    ...(smoothMarineSkin
      ? {
          normalMap: textures.mammalSkinNormalMap,
          normalScale: new THREE.Vector2(0.14, 0.14),
        }
      : { map: textures.finRayMap }),
    roughness: smoothMarineSkin ? 0.28 : 0.42,
    metalness: 0.05,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
    transparent: species.id === 'snailfish' || species.id === 'anglerfish' || species.id === 'sailfish',
    opacity:
      species.id === 'snailfish'
        ? 0.72
        : species.id === 'sailfish'
          ? 0.92
          : 0.98,
  });
  disposableMats.push(finMat);

  const irisColor =
    species.id === 'sailfish'
      ? '#1d4ed8'
      : species.id === 'tuna'
        ? '#b45309'
        : species.bioluminescent
          ? species.glowColor
          : '#0b1420';

  const irisMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(irisColor),
    roughness: 0.12,
    metalness: 0.15,
    clearcoat: 1.0,
    emissive: species.bioluminescent ? new THREE.Color(species.glowColor) : new THREE.Color('#000000'),
    emissiveIntensity: species.bioluminescent ? 0.65 : 0,
  });
  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#020408'),
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  });
  disposableMats.push(irisMat, pupilMat);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  root.add(bodyGroup);
  bodyGroup.add(headGroup);

  const visualScale = Math.max(
    0.95,
    Math.min(2.6, Math.pow(species.lengthM / 3.2, 0.42) * 1.2),
  );
  root.scale.setScalar(visualScale);

  // 1. Primary Sculpted Body
  const { geo: bodyGeo, tailAnchorZ } = buildBodyGeometry(species);
  disposableGeos.push(bodyGeo);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // 2. Recessed Realistic Marine Eyes (low-profile dark cornea + iris flush on head contour)
  const irisGeo = new THREE.SphereGeometry(isMako ? 0.024 : species.id === 'anglerfish' ? 0.044 : species.id === 'snailfish' ? 0.027 : 0.036, 14, 14);
  const pupilGeo = new THREE.SphereGeometry(isMako ? 0.017 : species.id === 'anglerfish' ? 0.026 : species.id === 'snailfish' ? 0.017 : 0.022, 12, 12);
  disposableGeos.push(irisGeo, pupilGeo);

  const eyeOffsetZ =
    species.id === 'oarfish'
      ? -1.78
      : species.id === 'sperm_whale'
        ? -0.96
        : species.id === 'orca'
          ? -0.78
          : isMako
            ? -0.73
            : species.id === 'snailfish' ? -0.86 : -0.76;
  const eyeOffsetX =
    species.id === 'sunfish'
      ? 0.132
      : species.id === 'manta'
        ? 0.275
        : species.id === 'sperm_whale'
          ? 0.22
          : species.id === 'orca'
            ? 0.19
            : isMako ? 0.143 : species.id === 'snailfish' ? 0.212 : 0.138;
  const eyeOffsetY = species.id === 'manta' ? 0.024 : isMako ? 0.015 : 0.055;

  for (const side of [-1, 1]) {
    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.scale.set(0.32, 0.88, 0.94);
    iris.position.set(side * eyeOffsetX, eyeOffsetY, eyeOffsetZ);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.scale.set(0.38, 0.88, 0.94);
    pupil.position.set(side * (eyeOffsetX + 0.008), eyeOffsetY, eyeOffsetZ - 0.004);
    headGroup.add(iris, pupil);
  }

  // Sailfish spear rostrum (dark cobalt textured bill)
  if (species.id === 'sailfish') {
    const billGeo = new THREE.ConeGeometry(0.036, 0.98, 14);
    billGeo.rotateX(-Math.PI / 2);
    const billMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0f274e'),
      roughness: 0.26,
      metalness: 0.12,
      clearcoat: 0.9,
    });
    disposableGeos.push(billGeo);
    disposableMats.push(billMat);
    const bill = new THREE.Mesh(billGeo, billMat);
    bill.position.set(0, 0.012, -1.52);
    headGroup.add(bill);
  }

  // Manta cephalic feeding lobes (twin forward curved horn fins)
  if (species.id === 'manta') {
    const lobeGeo = createSculptedFin(
      [
        [0, 0.01],
        [-0.22, 0.05],
        [-0.38, 0.02],
        [-0.31, -0.07],
        [-0.08, -0.07],
        [0, -0.02],
      ],
      0.024,
      14,
    );
    lobeGeo.rotateY(-Math.PI / 2);
    disposableGeos.push(lobeGeo);
    for (const side of [-1, 1]) {
      const lobe = new THREE.Mesh(lobeGeo, finMat);
      lobe.position.set(side * 0.25, -0.02, -0.94);
      lobe.rotation.z = side * 0.22;
      headGroup.add(lobe);
    }
  }

  // Anglerfish translucent curved fangs + glowing bioluminescent esca lure
  let lurePivot: THREE.Group | undefined;
  let lureLight: THREE.PointLight | undefined;
  if (species.id === 'anglerfish') {
    const fangGeo = new THREE.ConeGeometry(0.018, 0.14, 8);
    const fangMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e2e8f0'),
      roughness: 0.18,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    });
    disposableGeos.push(fangGeo);
    disposableMats.push(fangMat);
    for (let f = 0; f < 6; f++) {
      const angle = ((f - 2.5) / 3) * 0.8;
      const fang = new THREE.Mesh(fangGeo, fangMat);
      fang.position.set(Math.sin(angle) * 0.18, -0.09, -0.74 + Math.abs(angle) * 0.08);
      fang.rotation.x = -0.35;
      headGroup.add(fang);
    }

    lurePivot = new THREE.Group();
    lurePivot.position.set(0, 0.24, -0.58);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.44, -0.26),
      new THREE.Vector3(0, 0.33, -0.82),
    ]);
    const stalkGeo = new THREE.TubeGeometry(curve, 16, 0.016, 8, false);
    const bulbGeo = new THREE.SphereGeometry(0.085, 18, 18);
    const lureMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#cffafe'),
      emissive: new THREE.Color(species.glowColor),
      emissiveIntensity: 3.4,
      roughness: 0.12,
    });
    disposableGeos.push(stalkGeo, bulbGeo);
    disposableMats.push(lureMat);

    const stalk = new THREE.Mesh(stalkGeo, finMat);
    const bulb = new THREE.Mesh(bulbGeo, lureMat);
    bulb.position.set(0, 0.33, -0.82);
    lurePivot.add(stalk, bulb);

    lureLight = new THREE.PointLight(species.glowColor, 6.2, 24, 1.5);
    lureLight.position.set(0, 0.33, -0.88);
    lurePivot.add(lureLight);
    headGroup.add(lurePivot);
  }

  // 3. Organic Curved Dorsal Fin (+ pelagic finlets)
  let dorsalPts: Array<[number, number]>;
  if (species.id === 'sailfish') {
    dorsalPts = [
      [-0.64, -0.04],
      [-0.56, 0.56],
      [-0.25, 0.84],
      [0.08, 0.72],
      [0.4, 0.42],
      [0.68, 0.14],
      [0.74, -0.04],
    ];
  } else if (isMako) {
    dorsalPts = [
      [-0.30, -0.06],
      [-0.15, 0.13],
      [-0.02, 0.42],
      [0.10, 0.58],
      [0.13, 0.49],
      [0.12, 0.22],
      [0.23, 0.02],
      [0.26, -0.06],
    ];
  } else if (species.id === 'orca') {
    // Tall curved falcate Orca dorsal fin
    dorsalPts = [
      [-0.26, -0.05],
      [-0.08, 0.48],
      [0.12, 0.92],
      [0.24, 0.86],
      [0.16, 0.36],
      [0.22, -0.05],
    ];
  } else if (species.id === 'oarfish') {
    dorsalPts = [
      [-1.78, -0.03],
      [-1.62, 0.52],
      [-1.12, 0.24],
      [1.45, 0.18],
      [1.75, -0.03],
    ];
  } else if (species.id === 'sunfish') {
    dorsalPts = [
      [-0.18, -0.04],
      [0.04, 0.92],
      [0.26, 0.84],
      [0.2, 0.35],
      [0.22, -0.04],
    ];
  } else {
    dorsalPts = [
      [-0.24, -0.04],
      [-0.04, 0.28],
      [0.12, 0.48],
      [0.28, 0.36],
      [0.18, 0.14],
      [0.22, -0.04],
    ];
  }

  const dorsalGeo = createSculptedFin(dorsalPts, isMammal ? 0.085 : 0.042, 26);
  dorsalGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(dorsalGeo);
  const dorsalFin = new THREE.Mesh(dorsalGeo, finMat);
  dorsalFin.position.set(0, species.id === 'sunfish' ? 0.68 : isMako ? 0.275 : 0.22, isMako ? -0.02 : 0.05);
  dorsalFin.visible = species.id !== 'sperm_whale' && species.id !== 'manta';
  bodyGroup.add(dorsalFin);

  // Tuna & Sailfish dorsal + ventral finlets near caudal peduncle
  if (species.id === 'tuna' || species.id === 'sailfish') {
    const finletGeo = createSculptedFin(
      [
        [-0.06, -0.01],
        [0.01, 0.1],
        [0.06, 0.08],
        [0.04, -0.01],
      ],
      0.018,
      10,
    );
    finletGeo.rotateY(-Math.PI / 2);
    disposableGeos.push(finletGeo);
    for (let k = 0; k < 4; k++) {
      const fTop = new THREE.Mesh(finletGeo, finMat);
      fTop.position.set(0, 0.14 - k * 0.022, 0.55 + k * 0.14);
      const fBot = new THREE.Mesh(finletGeo, finMat);
      fBot.rotation.z = Math.PI;
      fBot.position.set(0, -0.13 + k * 0.02, 0.57 + k * 0.14);
      bodyGroup.add(fTop, fBot);
    }
  }

  // Sunfish ventral anal fin
  if (species.id === 'sunfish') {
    const analGeo = dorsalGeo.clone();
    analGeo.rotateZ(Math.PI);
    disposableGeos.push(analGeo);
    const analFin = new THREE.Mesh(analGeo, finMat);
    analFin.position.set(0, -0.68, 0.05);
    bodyGroup.add(analFin);
  }

  // 4. Sculpted Curved Pectoral Flippers / Wings & Pelvic Stabilizers
  const leftPectoral = new THREE.Group();
  const rightPectoral = new THREE.Group();

  let wingPts: Array<[number, number]>;
  if (species.id === 'manta') {
    wingPts = [
      [-0.04, 0.44],
      [0.85, 0.28],
      [1.62, -0.04],
      [1.25, -0.26],
      [0.52, -0.44],
      [-0.04, -0.36],
    ];
  } else if (isMako) {
    wingPts = [
      [-0.06, 0.11],
      [0.22, -0.01],
      [0.49, -0.17],
      [0.78, -0.34],
      [0.74, -0.39],
      [0.46, -0.31],
      [0.15, -0.18],
      [-0.05, -0.12],
    ];
  } else if (isMammal) {
    // Broad paddle-shaped cetacean flippers
    wingPts = [
      [-0.04, 0.14],
      [0.36, 0.06],
      [0.64, -0.16],
      [0.44, -0.35],
      [0.14, -0.26],
      [-0.04, -0.11],
    ];
  } else {
    wingPts = [
      [-0.04, 0.14],
      [0.35, -0.02],
      [0.64, -0.22],
      [0.46, -0.34],
      [0.14, -0.19],
      [-0.04, -0.11],
    ];
  }
  const pecGeo = createSculptedFin(wingPts, isMammal ? 0.068 : 0.036, 22);
  pecGeo.rotateX(Math.PI / 2);
  disposableGeos.push(pecGeo);

  const leftWingMesh = new THREE.Mesh(pecGeo, species.id === 'manta' ? bodyMat : finMat);
  const rightWingMesh = new THREE.Mesh(pecGeo, species.id === 'manta' ? bodyMat : finMat);
  rightWingMesh.scale.x = -1;

  const pecAnchorX = species.id === 'manta' ? 0.34 : isMammal ? 0.2 : 0.14;
  const pecAnchorZ = species.id === 'manta' ? -0.18 : isMako ? -0.24 : -0.34;
  leftPectoral.position.set(pecAnchorX, -0.08, pecAnchorZ);
  rightPectoral.position.set(-pecAnchorX, -0.08, pecAnchorZ);
  if (species.id !== 'manta') {
    leftPectoral.rotation.y = -0.32;
    rightPectoral.rotation.y = 0.32;
  }
  leftPectoral.add(leftWingMesh);
  rightPectoral.add(rightWingMesh);
  bodyGroup.add(leftPectoral, rightPectoral);

  // Subtle pelvic stabilizer fins on fish & sharks
  if (!isMammal && species.id !== 'manta' && species.id !== 'sunfish') {
    const pelvGeo = createSculptedFin(
      [
        [-0.02, 0.07],
        [0.18, -0.04],
        [0.24, -0.12],
        [0.1, -0.15],
        [-0.02, -0.05],
      ],
      0.02,
      12,
    );
    pelvGeo.rotateX(Math.PI / 2);
    disposableGeos.push(pelvGeo);
    for (const side of [-1, 1]) {
      const pelv = new THREE.Mesh(pelvGeo, finMat);
      pelv.scale.x = side;
      pelv.position.set(side * 0.08, -0.22, 0.25);
      pelv.rotation.z = side * -0.45;
      bodyGroup.add(pelv);
    }
  }

  // 5. Seamless Articulated Caudal Tail Fin / Fluke
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, tailAnchorZ);

  let tailGeo: THREE.BufferGeometry;
  if (species.tailMotion === 'vertical') {
    const flukePts: Array<[number, number]> = [
      [0, -0.04],
      [0.42, 0.2],
      [0.68, 0.44],
      [0.54, 0.56],
      [0.14, 0.24],
      [0, 0.16],
      [-0.14, 0.24],
      [-0.54, 0.56],
      [-0.68, 0.44],
      [-0.42, 0.2],
    ];
    tailGeo = createSculptedFin(flukePts, 0.068, 28);
    tailGeo.rotateX(Math.PI / 2);
  } else if (species.id === 'manta') {
    tailGeo = new THREE.ConeGeometry(0.028, 1.45, 10);
    tailGeo.rotateX(Math.PI / 2);
    tailGeo.translate(0, 0, 0.68);
  } else if (species.id === 'sunfish') {
    // Truncated, rounded clavus at the rear of the flattened trunk.
    tailGeo = createSculptedFin([
      [-0.16, 0.34], [0.04, 0.32], [0.18, 0.22], [0.22, 0.03],
      [0.17, -0.22], [0.03, -0.34], [-0.16, -0.34],
    ], 0.095, 27);
    tailGeo.rotateY(-Math.PI / 2);
  } else if (species.id === 'snailfish') {
    tailGeo = createSculptedFin([
      [-0.12, 0.095], [0.10, 0.075], [0.24, 0.027], [0.27, -0.022], [0.13, -0.066], [-0.12, -0.079],
    ], 0.016, 22);
    tailGeo.rotateY(-Math.PI / 2);
  } else if (isMako) {
    tailGeo = createSculptedFin([
      [-0.07, 0.043], [0.12, 0.26], [0.29, 0.54], [0.46, 0.69],
      [0.48, 0.59], [0.32, 0.25], [0.23, 0.09], [0.22, -0.05],
      [0.33, -0.25], [0.40, -0.53], [0.34, -0.58],
      [0.20, -0.39], [0.03, -0.15], [-0.07, -0.046],
    ], 0.032, 32);
    tailGeo.rotateY(-Math.PI / 2);
  } else {
    const caudalPts: Array<[number, number]> = [
      [-0.04, 0.06],
      [0.28, 0.34],
      [0.48, 0.64],
      [0.54, 0.52],
      [0.22, 0.05],
      [0.22, -0.05],
      [0.54, -0.52],
      [0.48, -0.64],
      [0.28, -0.34],
      [-0.04, -0.06],
    ];
    tailGeo = createSculptedFin(caudalPts, 0.04, 28);
    tailGeo.rotateY(-Math.PI / 2);
  }
  disposableGeos.push(tailGeo);
  const tailMesh = new THREE.Mesh(tailGeo, finMat);
  tailPivot.add(tailMesh);
  bodyGroup.add(tailPivot);

  // First-person snout/eye anchor in local root space (multiplied by visualScale later)
  const noseZ =
    species.id === 'sailfish'
      ? -1.48
      : species.id === 'oarfish'
        ? -2.25
        : species.id === 'sperm_whale'
          ? -1.55
          : -1.26;
  const fpvLocalOffset = new THREE.Vector3(0, 0.22, noseZ);

  root.updateMatrixWorld(true);
  const fallbackBox = new THREE.Box3().setFromObject(bodyGroup);
  const modelCenter = fallbackBox.getCenter(new THREE.Vector3()).divideScalar(visualScale);
  const modelDimensions = fallbackBox.getSize(new THREE.Vector3()).divideScalar(visualScale);
  const detailed = createDetailedFish(species, modelDimensions, modelCenter, () => {
    // Keep the active light while the higher-detail skin replaces the procedural silhouette.
    if (lureLight) root.attach(lureLight);
    bodyGroup.visible = false;
  });
  if (detailed) root.add(detailed.group);

  return {
    root,
    bodyGroup,
    headGroup,
    tailPivot,
    leftPectoral,
    rightPectoral,
    dorsalFin,
    lurePivot,
    lureLight,
    fpvLocalOffset,
    detailed,
    dispose: () => {
      detailed?.dispose();
      skinTex.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}

export function animateFishRig(
  rig: FishRig,
  species: MarineSpecies,
  elapsed: number,
  speedMps: number,
  isBoosting: boolean,
): void {
  const speedNorm = Math.min(1.5, speedMps / Math.max(1, species.cruiseSpeedKmh / 3.6));
  if ('swim' in rig) {
    rig.swim(elapsed, speedNorm);
    return;
  }
  const freq = species.tailFrequencyBase * (0.65 + speedNorm * 1.15) * (isBoosting ? 1.35 : 1);
  const phase = elapsed * freq * Math.PI * 0.65;
  const amp = 0.24 + Math.min(0.32, speedNorm * 0.22);
  rig.detailed?.update(elapsed, freq * (species.tailMotion === 'wing' ? 0.86 : 1), speedNorm);

  if (species.tailMotion === 'swim') {
    // Natural freestyle / breaststroke swimming cadence: alternating flutter kick & sweeping arm strokes
    const strokePhase = phase * 0.72;
    const leftLeg = rig.tailPivot.getObjectByName('leftLeg');
    const rightLeg = rig.tailPivot.getObjectByName('rightLeg');
    if (leftLeg && rightLeg) {
      leftLeg.rotation.x = Math.sin(strokePhase * 2.0) * (0.28 + speedNorm * 0.12);
      rightLeg.rotation.x = -Math.sin(strokePhase * 2.0) * (0.28 + speedNorm * 0.12);
    }
    rig.leftPectoral.rotation.y = 0.35 + Math.cos(strokePhase) * 0.65;
    rig.leftPectoral.rotation.x = Math.sin(strokePhase) * 0.42;
    rig.rightPectoral.rotation.y = -0.35 - Math.cos(strokePhase + Math.PI * 0.15) * 0.65;
    rig.rightPectoral.rotation.x = Math.sin(strokePhase + Math.PI * 0.15) * 0.42;
    rig.bodyGroup.rotation.z = Math.sin(strokePhase) * 0.12;
  } else if (species.tailMotion === 'vertical') {
    rig.tailPivot.rotation.x = Math.sin(phase) * amp * 0.95;
    rig.tailPivot.rotation.y = 0;
    rig.bodyGroup.rotation.x = -Math.sin(phase - 0.6) * amp * 0.14;
    rig.leftPectoral.rotation.z = Math.sin(phase * 0.5) * 0.08;
    rig.rightPectoral.rotation.z = -Math.sin(phase * 0.5) * 0.08;
  } else if (species.tailMotion === 'wing') {
    const flap = Math.sin(phase * 0.85);
    rig.leftPectoral.rotation.z = flap * 0.42;
    rig.rightPectoral.rotation.z = -flap * 0.42;
    rig.tailPivot.rotation.x = Math.sin(phase - 0.5) * 0.12;
    rig.bodyGroup.position.y = Math.sin(phase * 0.85 - 0.8) * 0.06;
  } else if (species.tailMotion === 'scull') {
    rig.dorsalFin.rotation.z = Math.sin(phase) * 0.35;
    rig.tailPivot.rotation.y = Math.sin(phase) * 0.18;
  } else {
    rig.tailPivot.rotation.y = Math.sin(phase) * amp * 1.15;
    rig.tailPivot.rotation.x = 0;
    rig.bodyGroup.rotation.y = -Math.sin(phase - 0.7) * amp * 0.16;
    rig.headGroup.rotation.y = Math.sin(phase - 1.2) * amp * 0.06;
    rig.leftPectoral.rotation.z = -0.15 + Math.sin(phase * 0.5) * 0.08;
    rig.rightPectoral.rotation.z = 0.15 - Math.sin(phase * 0.5) * 0.08;
  }

  if (rig.lurePivot) {
    rig.lurePivot.rotation.x = Math.sin(elapsed * 2.2) * 0.08;
    rig.lurePivot.rotation.z = Math.cos(elapsed * 1.7) * 0.12;
  }
}
