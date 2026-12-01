// Animation layer — injection items 7-10 live here, shared by keeper and threats.
// damp: exponential approach (rate per action); phaseGait: legs/arms/bob from one phase;
// envelope: attack/hit timing envelopes; spring2: second-order spring for attachments.
export function damp(current, target, rate, dt) {
  const a = 1 - Math.exp(-rate * dt);
  return current + (target - current) * a;
}
export function dampAngle(current, target, rate, dt) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const a = 1 - Math.exp(-rate * dt);
  return current + d * a;
}
// Phase gait (item 8): leg swing 0.45->0.95 rad with speed, knee bends only on swing-back,
// bob uses |cos| double frequency (walk 0.03 / run 0.05), step freq = 4.2 + 1.15*speed.
export function phaseGait(phase, speed) {
  const amp = 0.45 + (0.95 - 0.45) * Math.min(1, speed / 9.5);
  const freq = 4.2 + 1.15 * speed;
  const s = Math.sin(phase);
  const legL = s * amp, legR = -s * amp;
  // knee bends only during swing-back phase (sin derivative negative side)
  const kneeL = Math.max(0, -Math.cos(phase)) * amp * 1.1;
  const kneeR = Math.max(0, Math.cos(phase)) * amp * 1.1;
  const bob = Math.abs(Math.cos(phase)) * (speed > 7 ? 0.05 : 0.03);
  const armL = -s * amp * 0.6, armR = s * amp * 0.6;
  return { legL, legR, kneeL, kneeR, bob, armL, armR, freq };
}
// Attack envelope (item 9): 0.35 s — windup 30% / strike 25% / recover 45%.
// Returns 0..1 extension factor. Hit envelope: 0.3 s sine.
export function attackEnvelope(t, dur = 0.35) {
  const u = Math.min(1, t / dur);
  if (u < 0.3) return (u / 0.3) * 0.25; // 蓄势
  if (u < 0.55) return 0.25 + ((u - 0.3) / 0.25) * 0.75; // 出手
  return 1 - ((u - 0.55) / 0.45) * 0.9; // 收回
}
export function hitEnvelope(t, dur = 0.3) {
  const u = Math.min(1, t / dur);
  return Math.sin(u * Math.PI);
}
export function makeSpring(k = 60, d = 9) {
  return { x: 0, v: 0, k, d,
    step(target, dt) {
      const a = -this.k * (this.x - target) - this.d * this.v;
      this.v += a * dt; this.x += this.v * dt;
      return this.x;
    } };
}
// Head stabilisation (item 10): head pitch = -0.75 * spine pitch.
export function headStabilise(spinePitch) { return -0.75 * spinePitch; }
