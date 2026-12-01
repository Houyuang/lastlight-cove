// Sea shader: sun glint path + foam edge + deep/shallow colour zones.
import * as THREE from '../vendor/three.module.min.js';

export function createWater() {
  const uniforms = {
    time: { value: 0 },
    deep: { value: new THREE.Color(0x14424e) },
    shallow: { value: new THREE.Color(0x2e7d8a) },
    foam: { value: new THREE.Color(0xe8f2ec) },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color(0xffc46b) },
    sunI: { value: 2.0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: false, fog: false,
    vertexShader: `varying vec3 vPos; varying vec3 vN;
      uniform float time;
      void main(){ vec3 p = position;
        p.y += sin(p.x*0.08 + time*0.9)*0.12 + cos(p.z*0.06 + time*0.7)*0.12;
        vPos = p; vN = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `
      varying vec3 vPos; varying vec3 vN;
      uniform float time; uniform vec3 deep, shallow, foam, sunDir, sunColor; uniform float sunI;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      void main(){
        float r = length(vPos.xz);
        float shore = smoothstep(58.0, 74.0, r); // 浅->深
        vec3 col = mix(shallow, deep, shore);
        // sun glint path: sparkle where the view direction mirrors the sun
        vec3 vd = normalize(cameraPosition - vPos);
        vec3 n = normalize(vec3(sin(vPos.x*0.05+time*0.25)*0.02, 1.0, cos(vPos.z*0.05+time*0.2)*0.02));
        float spec = pow(max(dot(reflect(-normalize(sunDir), n), vd), 0.0), 24.0);
        col += sunColor * spec * (0.4 + 0.6 * sunI / 3.0) * 1.4;
        float sp = hash(floor(vPos.xz * 2.0) + floor(time * 2.0));
                // foam near the island edge
        float f = smoothstep(56.0, 60.0, r) * (0.55 + 0.45 * hash(floor(vPos.xz * 0.8) + floor(time * 0.7)));
        col = mix(col, foam, clamp(f * 0.55, 0.0, 0.7));
        col += (hash(vPos.xz * 7.7) - 0.5) * 0.02;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const geo = new THREE.PlaneGeometry(900, 900, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  return { mesh, uniforms };
}
