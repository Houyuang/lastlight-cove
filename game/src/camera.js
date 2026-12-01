// Camera — follow camera + danger-lookahead framing (criterion 3): when a threat enters,
// the camera pulls back slightly and shifts toward it so the danger is shown early.
import * as THREE from '../vendor/three.module.min.js';

export function createCamera() {
  return { yaw: 0.6, pitch: 0.42, dist: 9.5, lookAhead: 0, trauma: 0 };
}
export function updateCamera(cam, target, threats, dt, input) {
  cam.yaw += input.yawDelta || 0;
  cam.pitch = Math.max(0.15, Math.min(0.9, cam.pitch + (input.pitchDelta || 0)));
  let pull = 0, lx = 0, lz = 0;
  let nearest = Infinity;
  for (const t of threats) {
    const d = Math.hypot(t.group.position.x - target.x, t.group.position.z - target.z);
    if (d < nearest) { nearest = d; lx = t.group.position.x; lz = t.group.position.z; }
  }
  const want = nearest < 14 ? 1 : 0;
  cam.lookAhead += (want - cam.lookAhead) * Math.min(1, dt * 2);
  pull = cam.lookAhead * 2.5;
  const dist = cam.dist + pull;
  const cx = target.x - Math.sin(cam.yaw) * Math.cos(cam.pitch) * dist;
  const cz = target.z - Math.cos(cam.yaw) * Math.cos(cam.pitch) * dist;
  const cy = target.y + 1.6 + Math.sin(cam.pitch) * dist;
  const lookX = target.x + (lx - target.x) * cam.lookAhead * 0.25;
  const lookZ = target.z + (lz - target.z) * cam.lookAhead * 0.25;
  const shake = cam.trauma * cam.trauma;
  const sx = (Math.random() - 0.5) * shake * 0.5, sy = (Math.random() - 0.5) * shake * 0.5;
  return { pos: new THREE.Vector3(cx + sx, cy + sy, cz), look: new THREE.Vector3(lookX, target.y + 1.2, lookZ) };
}
