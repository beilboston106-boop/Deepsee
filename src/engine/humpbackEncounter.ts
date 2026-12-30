import * as THREE from 'three';
import { createHumpbackWhale } from './humpbackWhale';
import { SwimObstacles } from '../world/swimCollision';

export function createHumpbackEncounter() {
  const group = new THREE.Group();
  const adult = createHumpbackWhale();
  const calf = createHumpbackWhale(true);
  const obstacles = new SwimObstacles();
  const offset = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  group.add(adult.root, calf.root);
  group.visible = false;

  function update(time: number, title: boolean, visible: boolean) {
    group.visible = visible;
    if (!visible) return;

    const arc = title ? Math.sin(time * 0.12) * 0.12 : time * 0.125;
    const breath = Math.sin(time * 0.26 - 0.35);
    const yaw = Math.atan2(10.0 * Math.cos(arc), 6.2 * Math.sin(arc));
    adult.root.position.set(0.9 - 10 * Math.sin(arc), -3.68 + breath * 0.54, -15.3 + 6.2 * (Math.cos(arc) - 1));
    adult.root.rotation.set(Math.cos(time * 0.26) * 0.045, yaw, -0.1 + Math.sin(arc) * 0.10, 'YXZ');
    offset.set(2.1 + Math.sin(time * 0.42) * 0.55, 2.04 + Math.sin(time * 0.58) * 0.24, 4.65);
    calf.root.position.copy(adult.root.position).add(offset.applyAxisAngle(up, yaw));
    calf.root.rotation.set(0.09 + Math.cos(time * 0.58) * 0.08, yaw - 0.14, 0.06 + Math.sin(time * 0.42) * 0.10, 'YXZ');
    adult.update(time, title ? 0.36 : 0.63);
    calf.update(time + 0.8, 0.72);

    obstacles.clear();
    if (title) return;
    for (const whale of [adult.root, calf.root]) {
      const scale = whale.scale.x;
      for (const [z, width, height, length] of [[-3.5, 1.17, 0.85, 2.55], [-0.25, 1.29, 1.18, 2.95], [3.2, 0.49, 0.52, 2.27]]) {
        offset.set(0, 0.1, z).multiplyScalar(scale).applyQuaternion(whale.quaternion).add(whale.position);
        obstacles.add(offset, new THREE.Vector3(width, height, length).multiplyScalar(scale), whale.quaternion);
      }
    }
  }

  return {
    group,
    obstacles,
    update,
    dispose() {
      adult.dispose();
      calf.dispose();
      obstacles.clear();
    },
  };
}
