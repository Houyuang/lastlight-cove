// Sky dome shader — 5-band gradient + sun/moon disc + halo ring + stars (night).
// Uniforms are driven by the grade table (palette.js), so the sky and the scene lights
// always share one interpolation coefficient.
import * as THREE from '../vendor/three.module.min.js';

export function createSky() {
  const uniforms = {
    top: { value: new THREE.Color(0x3f7fc2) },
    mid: { value: new THREE.Color(0x8fc2e8) },
    low: { value: new THREE.Color(0xd8ecf2) },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color(0xfff2d0) },
    sunI: { value: 3.0 },
    starAmt: { value: 0.0 },
    moonDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 top, mid, low, sunColor; uniform vec3 sunDir, moonDir;
      uniform float sunI, starAmt;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){
        float h = clamp(vDir.y, -0.05, 1.0);
        // 六段渐变（调研 #7）：low2（地平线下压暗）与 mid2（mid/top 中间色）由现有色带派生，不加 uniform
        vec3 low2 = low * 0.72;
        vec3 mid2 = mix(mid, top, 0.5);
        vec3 col = mix(low2, low, smoothstep(-0.05, 0.02, h));
        col = mix(col, mid, smoothstep(0.05, 0.18, h));
        col = mix(col, mid2, smoothstep(0.22, 0.42, h));
        col = mix(col, top, smoothstep(0.45, 0.75, h));
        float sd = dot(normalize(vDir), normalize(sunDir));
        float disc = smoothstep(0.9993, 0.9997, sd);
        float halo = pow(max(sd, 0.0), 24.0) * 0.55 + pow(max(sd, 0.0), 350.0) * 1.6;
        col += sunColor * (halo * 0.6 + disc * 1.4) * (0.35 + 0.65 * sunI / 3.0);
        float md = dot(normalize(vDir), normalize(moonDir));
        col += vec3(0.85, 0.9, 1.0) * smoothstep(0.9995, 0.9998, md) * 1.2;
        col += vec3(0.7, 0.75, 0.9) * pow(max(md, 0.0), 60.0) * 0.25;
        // stars: hash-grid points, only at night (starAmt), density varies with direction
        if (starAmt > 0.01 && vDir.y > 0.05) {
          vec3 cell = floor(vDir * 220.0);
          float s = hash(cell);
          float star = step(0.992, s) * smoothstep(0.05, 0.3, vDir.y);
          // a faint milky band: brighter stars near a diagonal band
          float band = 1.0 - abs(dot(normalize(vDir), normalize(vec3(0.6, 0.3, -0.7))));
          star *= 0.5 + 1.6 * pow(band, 6.0);
          col += vec3(0.9, 0.95, 1.0) * star * starAmt * (0.4 + 0.6 * fract(s * 91.7));
        }
        // two drifting cloud bands as soft silhouettes
        float cl = sin(vDir.x * 6.0 + vDir.z * 3.0) * sin(vDir.z * 8.0 - vDir.x * 2.0);
        float cloud = smoothstep(0.55, 0.85, cl) * smoothstep(0.05, 0.2, vDir.y) * (1.0 - smoothstep(0.45, 0.7, vDir.y));
        col = mix(col, mix(top, low, 0.5), cloud * 0.22);
        // dither against banding
        col += (hash(vDir * 913.7) - 0.5) * 0.012;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
export function applyGradeToSky(sky, grade, sunDir, moonDir) {
  sky.uniforms.top.value.setHex(grade.skyTop);
  sky.uniforms.mid.value.setHex(grade.skyMid);
  sky.uniforms.low.value.setHex(grade.skyLow);
  sky.uniforms.sunColor.value.setHex(grade.sun);
  sky.uniforms.sunI.value = grade.sunI;
  sky.uniforms.sunDir.value.copy(sunDir);
  sky.uniforms.moonDir.value.copy(moonDir);
  sky.uniforms.starAmt.value = grade.name === 'night' ? 1.0 : grade.name === 'dusk' ? 0.45 : 0.0;
}
export function sunDirection(grade) {
  const el = grade.sunEl * Math.PI / 180, az = grade.sunAz * Math.PI / 180;
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}
export function moonDirection() {
  return new THREE.Vector3(-0.45, 0.62, -0.55).normalize();
}
