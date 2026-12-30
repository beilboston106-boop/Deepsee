import * as THREE from 'three';
import { FOOD_LABELS, SPAWN_NUTRITION, canBroadcastSpawn, foodForSpecies } from '../world/wildlife';
import type { FoodKind, WildlifeStatus } from '../world/wildlife';
import type { PlayerSimState } from '../world/simulation';
import { SPECIES_BY_ID } from '../world/species';
import { animateFishRig, buildProceduralFish } from './fishBuilder';
import type { FishRig } from './fishBuilder';
import { loadFishModel, makeFishMaterial, PELAGIC_FISH_MODEL } from './fishModels';

const NUTRITION_PER_MEAL = 19;
const FOOD_COUNT = 18;
const EGG_COUNT = 52;
const FOOD_STYLE: Record<FoodKind, { scale: [number, number, number]; color: string; reach: number }> = {
  baitfish: { scale: [0.055, 0.082, 0.23], color: '#b2b3a3', reach: 1.45 },
  plankton: { scale: [0.12, 0.16, 0.2], color: '#bcbb90', reach: 2.3 },
  shrimp: { scale: [0.065, 0.075, 0.15], color: '#c98e87', reach: 1.45 },
  jelly: { scale: [0.23, 0.11, 0.23], color: '#baa3b7', reach: 1.8 },
  squid: { scale: [0.12, 0.11, 0.39], color: '#d9978e', reach: 2.4 },
};

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function createWildlife(scene: THREE.Scene, anisotropy: number, onEvent: (message: string) => void) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const random = seeded(61887);
  const foodGeo = new THREE.SphereGeometry(1, 9, 6);
  const foodMaterial = new THREE.MeshPhysicalMaterial({ roughness: 0.56, clearcoat: 0.17 });
  const food = new THREE.InstancedMesh(foodGeo, foodMaterial, FOOD_COUNT);
  food.frustumCulled = false;
  food.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(food);
  const points = new Float32Array(EGG_COUNT * 3);
  const eggGeo = new THREE.BufferGeometry();
  eggGeo.setAttribute('position', new THREE.BufferAttribute(points, 3));
  const eggMaterial = new THREE.PointsMaterial({ color: '#d5d3ae', size: 0.055, transparent: true, opacity: 0.67, depthWrite: false });
  const eggs = new THREE.Points(eggGeo, eggMaterial);
  eggs.visible = false;
  eggs.frustumCulled = false;
  group.add(eggs);
  const eggDirections = Array.from({ length: EGG_COUNT }, (_, i) => new THREE.Vector3(
    Math.cos(i * 2.39996) * (0.25 + random() * 0.6),
    (random() - 0.52) * 0.48,
    Math.sin(i * 2.39996) * (0.28 + random() * 0.74),
  ));
  const foodSlots = Array.from({ length: FOOD_COUNT }, () => ({
    home: new THREE.Vector3(),
    position: new THREE.Vector3(),
    phase: random() * Math.PI * 2,
  }));
  const scratch = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const predatorHome = new THREE.Vector3();
  const patrolRotation = new THREE.Quaternion();
  const patrolEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const target = new THREE.Vector3();
  const eggCenter = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  const baitMeshes: THREE.InstancedMesh[] = [];
  let baitAttempted = false;
  let disposed = false;
  const baitMotion = { phase: { value: 0 }, strength: { value: 0.075 }, time: { value: 0 } };

  let predator: FishRig | undefined;
  let mate: FishRig | undefined;
  let predatorSpeed = 0;
  let diet: FoodKind | undefined;
  let energy = 43;
  let threat: WildlifeStatus['threat'] = 'calm';
  let partnerNearby = false;
  let canSpawn = false;
  let spawned = 0;
  let nextSpawnAt = 0;
  let runTime = 0;
  let protection = 12;
  let huntTime = 0;
  let eggTime = -1;
  let warningLatched = false;

  function swimToward(rig: FishRig, point: THREE.Vector3, speed: number, dt: number) {
    delta.subVectors(point, rig.root.position);
    if (delta.lengthSq() < 0.05) return;
    delta.normalize();
    const yaw = Math.atan2(-delta.x, -delta.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(delta.y, -1, 1)) * 0.65;
    patrolEuler.set(pitch, yaw, 0);
    patrolRotation.setFromEuler(patrolEuler);
    rig.root.quaternion.slerp(patrolRotation, 1 - Math.exp(-dt * 3.3));
    rig.root.position.addScaledVector(delta, speed * dt);
  }

  function removeRigs() {
    if (predator) { group.remove(predator.root); predator.dispose(); }
    if (mate) { group.remove(mate.root); mate.dispose(); }
    predator = mate = undefined;
  }

  function scatterSlot(index: number, player: THREE.Vector3, facing: number, near: boolean) {
    const slot = foodSlots[index];
    const far = near ? 4 + index * 1.55 : 9 + random() * 17;
    const angle = facing + (near ? (index % 5 - 2) * 0.23 : (random() - 0.5) * 2.8);
    slot.home.set(
      player.x + Math.sin(angle) * far,
      Math.min(-0.6, player.y + (near ? (index % 3 - 1) * 0.44 : (random() - 0.48) * 5)),
      player.z - Math.cos(angle) * far,
    );
    slot.position.copy(slot.home);
  }

  function loadBaitfish() {
    if (baitAttempted) return;
    baitAttempted = true;
    void loadFishModel(PELAGIC_FISH_MODEL).then((model) => {
      if (disposed) return;
      for (const surface of model.surfaces) {
        const material = makeFishMaterial(surface.material, baitMotion, 'lateral', model.size, true);
        material.color.set('#d8dfd5');
        const mesh = new THREE.InstancedMesh(surface.geometry, material, FOOD_COUNT);
        mesh.instanceMatrix = food.instanceMatrix;
        mesh.frustumCulled = false;
        mesh.visible = diet === 'baitfish';
        baitMeshes.push(mesh);
        group.add(mesh);
      }
      food.visible = diet !== 'baitfish';
    }).catch(() => {});
  }

  function reset(sim: PlayerSimState, player: THREE.Vector3) {
    removeRigs();
    diet = sim.mode === 'wildlife' ? foodForSpecies(sim.species) : undefined;
    energy = 43;
    threat = 'calm';
    partnerNearby = false;
    canSpawn = false;
    spawned = 0;
    nextSpawnAt = 0;
    runTime = 0;
    protection = 12;
    huntTime = 0;
    eggTime = -1;
    warningLatched = false;
    eggs.visible = false;
    group.visible = Boolean(diet);
    if (!diet) return;
    const style = FOOD_STYLE[diet];
    foodMaterial.color.set(style.color);
    foodMaterial.transparent = diet === 'jelly' || diet === 'plankton';
    foodMaterial.opacity = diet === 'jelly' ? 0.52 : 1;
    foodMaterial.needsUpdate = true;
    if (diet === 'baitfish') loadBaitfish();
    food.visible = diet !== 'baitfish' || !baitMeshes.length;
    baitMeshes.forEach((mesh) => { mesh.visible = diet === 'baitfish'; });
    foodSlots.forEach((_, index) => scatterSlot(index, player, sim.headingRad, index < 7));
    if (sim.depthM <= 330 && sim.species.id !== 'orca' && sim.species.id !== 'sperm_whale') {
      const shark = sim.species.id === 'mako';
      predator = buildProceduralFish(SPECIES_BY_ID[shark ? 'orca' : 'mako'], anisotropy);
      predatorHome.copy(player).add(scratch.set(-14, -0.6, -14));
      predator.root.position.copy(predatorHome);
      predatorSpeed = shark ? 5.4 : 4.6;
      group.add(predator.root);
    }
    if (canBroadcastSpawn(sim.species, sim.depthM)) {
      mate = buildProceduralFish(sim.species, anisotropy);
      mate.root.scale.multiplyScalar(0.87);
      mate.root.position.copy(player).add(new THREE.Vector3(4.8, 0.45, -13.5));
      group.add(mate.root);
    }
  }

  function snapshot(): WildlifeStatus | undefined {
    return diet ? {
      diet, energy: Math.round(energy), threat, partnerNearby, canSpawn,
      spawnReady: canSpawn && energy >= SPAWN_NUTRITION && threat !== 'chasing' && runTime >= nextSpawnAt,
      spawned,
    } : undefined;
  }

  return {
    reset,
    snapshot,
    update(sim: PlayerSimState, player: THREE.Vector3, dt: number, seabedY: number) {
      if (!diet) return;
      runTime += dt;
      protection = Math.max(0, protection - dt);
      energy = Math.max(0, energy - dt * (sim.boostActive ? 0.86 : 0.13));
      baitMotion.phase.value = runTime * 8;
      baitMotion.time.value = runTime;
      const style = FOOD_STYLE[diet];
      foodSlots.forEach((slot, index) => {
        const angle = runTime * (0.7 + index % 4 * 0.12) + slot.phase;
        slot.position.set(slot.home.x + Math.cos(angle) * 0.48,
          THREE.MathUtils.clamp(slot.home.y + Math.sin(angle * 1.1) * 0.23, seabedY + 0.53, -0.35),
          slot.home.z + Math.sin(angle) * 0.56);
        const distance = player.distanceToSquared(slot.position);
        if (distance < style.reach ** 2 && sim.depthM > 0.15 && energy < 98) {
          energy = Math.min(100, energy + NUTRITION_PER_MEAL);
          sim.stamina = Math.min(100, sim.stamina + 14);
          onEvent('Fed on ' + FOOD_LABELS[diet!]);
          scatterSlot(index, player, sim.headingRad, false);
        } else if (distance > 51 ** 2) {
          scatterSlot(index, player, sim.headingRad, false);
        }
        dummy.position.copy(slot.position);
        dummy.rotation.set(0, angle + Math.PI / 2, 0);
        if (diet === 'baitfish' && baitMeshes.length) dummy.scale.setScalar(0.33 + (index % 5) * 0.038);
        else dummy.scale.set(...style.scale);
        dummy.updateMatrix();
        food.setMatrixAt(index, dummy.matrix);
      });
      food.instanceMatrix.needsUpdate = true;

      threat = 'calm';
      if (predator) {
        predator.root.visible = sim.depthM > 1.2 && sim.depthM < 345;
        if (predator.root.visible) {
          const distance = predator.root.position.distanceTo(player);
          if (distance > 69) {
            heading.set(-Math.cos(sim.headingRad), 0, -Math.sin(sim.headingRad));
            predator.root.position.copy(player).addScaledVector(heading, 24);
            predator.root.position.y = Math.min(-1.6, player.y - 1);
            predatorHome.copy(predator.root.position);
            protection = 9;
            huntTime = 0;
          }
          const noticed = protection === 0 && distance < 25;
          huntTime = noticed ? huntTime + dt : 0;
          const pursuing = noticed && huntTime < 12;
          if (huntTime >= 12) { protection = 23; huntTime = 0; }
          threat = pursuing ? 'chasing' : distance < 30 && protection < 4 ? 'nearby' : 'calm';
          if (threat === 'chasing' && !warningLatched) onEvent('Predator approaching. Turn, change depth, or burst away.');
          warningLatched = threat === 'chasing';
          if (pursuing) target.copy(player);
          else {
            const orbit = runTime * 0.12;
            target.copy(predatorHome).add(scratch.set(Math.cos(orbit) * 10.5, Math.sin(orbit * 0.5) * 1.4, Math.sin(orbit) * 12));
          }
          target.y = THREE.MathUtils.clamp(target.y, seabedY + 2.1, -1.4);
          const speed = pursuing ? predatorSpeed : 1.7;
          swimToward(predator, target, speed, dt);
          animateFishRig(predator, SPECIES_BY_ID[sim.species.id === 'mako' ? 'orca' : 'mako'], runTime, speed, pursuing);
          if (pursuing && distance < 2.55) {
            energy = Math.max(0, energy - 26);
            sim.stamina = Math.max(0, sim.stamina - 15);
            protection = 23;
            huntTime = 0;
            onEvent('Predator caught up. Break away and feed to recover.');
          }
        }
      }

      canSpawn = Boolean(mate && canBroadcastSpawn(sim.species, sim.depthM));
      partnerNearby = false;
      if (mate) {
        mate.root.visible = canSpawn;
        if (canSpawn) {
          const orbit = runTime * 0.34;
          target.set(player.x + Math.cos(orbit) * 3.2, player.y + Math.sin(orbit) * 0.6, player.z - Math.cos(orbit * 0.5) * 3.5 - 4);
          target.y = THREE.MathUtils.clamp(target.y, seabedY + 1, -1.6);
          swimToward(mate, target, energy >= SPAWN_NUTRITION ? 2.1 : 1.2, dt);
          animateFishRig(mate, sim.species, runTime, 2.2, false);
          partnerNearby = mate.root.position.distanceToSquared(player) < 4.6 ** 2;
        }
      }
      if (eggTime >= 0) {
        eggTime += dt;
        eggs.visible = eggTime < 7;
        eggMaterial.opacity = Math.max(0, (1 - eggTime / 7) * 0.75);
        const drift = (1 - Math.exp(-eggTime * 0.75)) * 0.8;
        eggDirections.forEach((direction, i) => {
          scratch.copy(eggCenter).addScaledVector(direction, drift);
          scratch.x += eggTime * 0.11;
          scratch.toArray(points, i * 3);
        });
        eggGeo.attributes.position.needsUpdate = true;
        if (!eggs.visible) eggTime = -1;
      }
    },
    interact(player: THREE.Vector3) {
      if (!diet) return;
      if (!canSpawn) return onEvent('This explorer does not have a spawning encounter here.');
      if (threat === 'chasing') return onEvent('Lose the predator before spawning.');
      if (runTime < nextSpawnAt) return onEvent('The fish are recovering after spawning.');
      if (energy < SPAWN_NUTRITION) return onEvent('Feed first to build enough energy to spawn.');
      if (!partnerNearby || !mate) return onEvent('Swim closer to the other fish of your species.');
      energy -= 24;
      spawned++;
      nextSpawnAt = runTime + 42;
      eggTime = 0;
      eggCenter.copy(player).lerp(mate.root.position, 0.47);
      onEvent('Spawned. Eggs are drifting with the current.');
    },
    dispose() {
      disposed = true;
      removeRigs();
      food.dispose();
      for (const mesh of baitMeshes) {
        (mesh.material as THREE.Material).dispose();
        mesh.dispose();
      }
      foodGeo.dispose();
      foodMaterial.dispose();
      eggGeo.dispose();
      eggMaterial.dispose();
      scene.remove(group);
    },
  };
}
