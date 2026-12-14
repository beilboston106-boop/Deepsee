import { Quaternion, Vector3 } from 'three';

const CELL_SIZE = 8;
const BODY_CLEARANCE_LIMIT = 2;
const CONTACT_SKIN = 0.012;
const MAX_STEP = 0.2;

interface Ellipsoid {
  center: Vector3;
  radii: Vector3;
  inverseRotation: Quaternion;
  rotation: Quaternion;
  extent: number;
}

export class SwimObstacles {
  private cells = new Map<number, Map<number, Ellipsoid[]>>();
  private local = new Vector3();
  private size = new Vector3();
  private normal = new Vector3();

  clear() {
    this.cells.clear();
  }

  add(center: Vector3, radii: Vector3, rotation = new Quaternion()) {
    const extent = Math.max(radii.x, radii.y, radii.z);
    const up = this.local.set(0, 1, 0).applyQuaternion(rotation);
    const bounds = Math.max(radii.x, radii.z) + Math.hypot(up.x, up.z) * radii.y + BODY_CLEARANCE_LIMIT;
    const shape = { center: center.clone(), radii: radii.clone(), rotation: rotation.clone(), inverseRotation: rotation.clone().invert(), extent };
    for (let x = Math.floor((center.x - bounds) / CELL_SIZE); x <= Math.floor((center.x + bounds) / CELL_SIZE); x++) {
      let column = this.cells.get(x);
      if (!column) this.cells.set(x, column = new Map());
      for (let z = Math.floor((center.z - bounds) / CELL_SIZE); z <= Math.floor((center.z + bounds) / CELL_SIZE); z++) {
        let cell = column.get(z);
        if (!cell) column.set(z, cell = []);
        cell.push(shape);
      }
    }
  }

  contact(point: Vector3, radius: number, correction: Vector3) {
    const cell = this.cells.get(Math.floor(point.x / CELL_SIZE))?.get(Math.floor(point.z / CELL_SIZE));
    let maxDepth = correction.lengthSq();
    for (const shape of cell ?? []) {
      if (Math.abs(point.y - shape.center.y) >= shape.extent + radius) continue;
      const local = this.local.copy(point).sub(shape.center).applyQuaternion(shape.inverseRotation);
      const size = this.size.copy(shape.radii).addScalar(radius);
      local.divide(size);
      const distance = local.length();
      if (distance >= 1) continue;
      if (distance < 1e-6) local.set(0, 1, 0);
      else local.multiplyScalar(1 / distance);
      const normal = this.normal.copy(local).divide(size);
      const gradient = normal.length();
      // Translate along the surface normal so contact removes inward motion and preserves the glide.
      const depth = (1 - distance) / gradient;
      if (depth * depth > maxDepth) {
        maxDepth = depth * depth;
        correction.copy(normal).applyQuaternion(shape.rotation).multiplyScalar(depth / gradient);
      }
    }
  }
}

type Contact = (point: Vector3, radius: number, correction: Vector3) => void;

export function contactSeafloor(
  height: (x: number, z: number) => number, point: Vector3, radius: number, correction: Vector3,
) {
  const penetration = height(point.x, point.z) + radius - point.y;
  if (penetration <= 0) return;
  const dx = (height(point.x + 0.2, point.z) - height(point.x - 0.2, point.z)) / 0.4;
  const dz = (height(point.x, point.z + 0.2) - height(point.x, point.z - 0.2)) / 0.4;
  correction.set(-dx, 1, -dz).multiplyScalar(penetration / (1 + dx * dx + dz * dz));
}

export class SwimCollision {
  private point = new Vector3();
  private step = new Vector3();
  private correction = new Vector3();
  private probe = new Vector3();
  private probeCorrection = new Vector3();

  constructor(private contact: Contact) {}

  move(start: Vector3, displacement: Vector3, radius: number, out: Vector3, bodyAxis?: Vector3) {
    // Small substeps catch obstacles during boosts and time warp. Resolve corners with several passes.
    const count = Math.max(1, Math.ceil(displacement.length() / MAX_STEP));
    const step = this.step.copy(displacement).multiplyScalar(1 / count);
    const point = this.point.copy(start);
    for (let i = 0; i < count; i++) {
      point.add(step);
      for (let pass = 0; pass < 6; pass++) {
        this.contact(point, radius, this.correction.set(0, 0, 0));
        if (bodyAxis) {
          for (const direction of [-1, 1]) {
            this.contact(this.probe.copy(point).addScaledVector(bodyAxis, direction), radius, this.probeCorrection.set(0, 0, 0));
            if (this.probeCorrection.lengthSq() > this.correction.lengthSq()) this.correction.copy(this.probeCorrection);
          }
        }
        const depth = this.correction.length();
        if (depth < 1e-5) break;
        const normal = this.correction.multiplyScalar(1 / depth);
        point.addScaledVector(normal, depth + CONTACT_SKIN);
        step.addScaledVector(normal, Math.max(0, -step.dot(normal)));
      }
    }
    return out.copy(point).sub(start);
  }

  clipCamera(start: Vector3, desired: Vector3) {
    const count = Math.max(1, Math.ceil(start.distanceTo(desired) / MAX_STEP));
    for (let i = 1; i <= count; i++) {
      const sample = this.point.copy(start).lerp(desired, i / count);
      this.contact(sample, 0.2, this.correction.set(0, 0, 0));
      if (this.correction.lengthSq() > 0) {
        desired.lerp(start, 1 - (i - 1) / count);
        break;
      }
    }
  }
}
