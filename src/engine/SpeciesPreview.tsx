import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MarineSpecies } from '../world/species';
import { animateFishRig, buildProceduralFish, FishRig } from './fishBuilder';

interface PreviewScene {
  setSpecies: (species: MarineSpecies) => void;
  zoom: (factor: number) => void;
}

export function SpeciesPreview({ species }: { species: MarineSpecies }) {
  const mount = useRef<HTMLDivElement>(null);
  const preview = useRef<PreviewScene | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const container = mount.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      setUnavailable(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const reflection = pmrem.fromScene(room, 0.06);
    scene.environment = reflection.texture;
    scene.environmentIntensity = 0.58;
    room.dispose();
    pmrem.dispose();
    const stage = new THREE.Group();
    scene.add(stage, new THREE.HemisphereLight('#d8f5ff', '#193040', 1.35));
    const key = new THREE.DirectionalLight('#fff3dc', 2.85);
    key.position.set(3, 5, 2);
    const rim = new THREE.DirectionalLight('#a1cddc', 1.65);
    rim.position.set(-3, 2, -4);
    scene.add(key, rim);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.03, 70);
    camera.position.set(4.35, 1.2, -2.28);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.enableZoom = true;
    controls.minDistance = 2.5;
    controls.maxDistance = 15;

    let rig: FishRig | undefined;
    let currentSpecies: MarineSpecies | undefined;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const origin = performance.now();

    const resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      camera.aspect = width / height;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17)) / Math.min(1, camera.aspect)));
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    preview.current = {
      setSpecies(next) {
        if (rig) {
          stage.remove(rig.root);
          rig.dispose();
        }
        const nextRig = buildProceduralFish(next, renderer.capabilities.getMaxAnisotropy());
        // Frame each species independently of its real-world size and proportions.
        const bounds = new THREE.Box3();
        nextRig.root.updateMatrixWorld(true);
        nextRig.root.traverseVisible((object) => {
          if (object instanceof THREE.Mesh) bounds.expandByObject(object);
        });
        const sphere = bounds.getBoundingSphere(new THREE.Sphere());
        const scale = 1.68 / Math.max(0.01, sphere.radius);
        stage.scale.setScalar(scale);
        nextRig.root.position.sub(sphere.center);
        stage.add(nextRig.root);
        rig = nextRig;
        currentSpecies = next;
        controls.update();
      },
      zoom(factor) {
        const distance = THREE.MathUtils.clamp(camera.position.length() * factor, controls.minDistance, controls.maxDistance);
        camera.position.setLength(distance);
        controls.update();
      },
    };

    renderer.setAnimationLoop(() => {
      if (rig && currentSpecies && !reduceMotion.matches) {
        animateFishRig(rig, currentSpecies, (performance.now() - origin) / 1000, currentSpecies.cruiseSpeedKmh / 7.2, false);
      }
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      preview.current = null;
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      rig?.dispose();
      reflection.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    preview.current?.setSpecies(species);
  }, [species]);

  return (
    <>
      <div ref={mount} className="explorer-canvas" role="img" aria-label={`Interactive 3D model of ${species.name}`} />
      {unavailable ? (
        <p className="explorer-preview-help">3D preview requires WebGL.</p>
      ) : (
        <div className="explorer-preview-help">
          <span>Drag to rotate</span>
          <button type="button" aria-label="Zoom out" onClick={() => preview.current?.zoom(1.2)}>−</button>
          <button type="button" aria-label="Zoom in" onClick={() => preview.current?.zoom(0.83)}>+</button>
        </div>
      )}
    </>
  );
}
