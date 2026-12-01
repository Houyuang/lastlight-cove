// Particles — pooled Points emitters: wood chips, embers, smoke, pickup bursts, fireflies.
// Zero runtime allocation after warm-up; over-life curves per emitter config.
import * as THREE from '../vendor/three.module.min.js';

export function createParticleSystem(capacity = 300) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(capacity * 3);
  const col = new Float32Array(capacity * 3);
  const size = new Float32Array(capacity);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.PointsMaterial({
    size: 0.14, vertexColors: true, transparent: true, opacity: 0.95,
    depthWrite: false, sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const parts = [];
  for (let i = 0; i < capacity; i++) parts.push({ alive: false, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, r: 1, g: 1, b: 1, grav: 0, drag: 0 });
  let cursor = 0;
  function emit(x, y, z, o) {
    const p = parts[cursor]; cursor = (cursor + 1) % capacity;
    p.alive = true; p.x = x; p.y = y; p.z = z;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.vz = o.vz ?? 0;
    p.life = 0; p.max = o.life ?? 1;
    p.r = o.r ?? 1; p.g = o.g ?? 1; p.b = o.b ?? 1;
    p.grav = o.grav ?? 0; p.drag = o.drag ?? 0;
  }
  function burst(x, y, z, n, o) { for (let i = 0; i < n; i++) emit(x + (Math.random() - 0.5) * 0.3, y + Math.random() * 0.3, z + (Math.random() - 0.5) * 0.3, o); }
  function update(dt) {
    for (let i = 0; i < capacity; i++) {
      const p = parts[i];
      if (!p.alive) { pos[i * 3 + 1] = -99; continue; }
      p.life += dt;
      if (p.life >= p.max) { p.alive = false; pos[i * 3 + 1] = -99; continue; }
      p.vy -= p.grav * dt;
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.life / p.max;
      const fade = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      col[i * 3] = p.r * fade; col[i * 3 + 1] = p.g * fade; col[i * 3 + 2] = p.b * fade;
      size[i * 3] = 1;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }
  return { points, emit, burst, update };
}
export const EMITTERS = {
  woodChips: (ps, x, y, z) => ps.burst(x, y, z, 14, { vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 2, vz: (Math.random() - 0.5) * 3, life: 0.7, r: 0.85, g: 0.65, b: 0.35, grav: 6 }),
  embers: (ps, x, y, z) => ps.emit(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, { vx: (Math.random() - 0.5) * 0.4, vy: 1.2 + Math.random(), vz: (Math.random() - 0.5) * 0.4, life: 1.4, r: 1, g: 0.55, b: 0.1, grav: -0.4 }),
  smoke: (ps, x, y, z) => ps.emit(x, y, z, { vx: 0.15, vy: 0.7, vz: 0.1, life: 2.6, r: 0.35, g: 0.35, b: 0.38, grav: -0.2 }),
  pickup: (ps, x, y, z) => ps.burst(x, y + 0.5, z, 10, { vx: (Math.random() - 0.5) * 2, vy: 1.5 + Math.random(), vz: (Math.random() - 0.5) * 2, life: 0.6, r: 1, g: 0.85, b: 0.3, grav: 3 }),
  firefly: (ps, x, y, z) => ps.emit(x, y, z, { vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.2, vz: (Math.random() - 0.5) * 0.3, life: 3, r: 0.5, g: 1, b: 0.8, grav: 0 }),
};
