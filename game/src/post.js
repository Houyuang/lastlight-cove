// Post — hand-written post chain (no EffectComposer): scene -> render target ->
// bloom pass (bright extract + two-pass blur + additive) -> grade pass -> vignette + grain.
// Every pass is visible in the screenshots.
import * as THREE from '../vendor/three.module.min.js';

function quadMat(frag, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: frag, depthTest: false, depthWrite: false,
  });
}
export function createPost(renderer, width, height) {
  const rtA = new THREE.WebGLRenderTarget(width, height, { samples: 0 });
  const rtB = new THREE.WebGLRenderTarget(width / 2, height / 2);
  const rtC = new THREE.WebGLRenderTarget(width / 2, height / 2);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
  scene.add(quad);
  const brightU = { t: { value: null }, threshold: { value: 0.8 } };
  const brightMat = quadMat(`
    varying vec2 vUv; uniform sampler2D t; uniform float threshold;
    void main(){ vec3 c = texture2D(t, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 b = c * smoothstep(threshold, threshold + 0.25, l);
      gl_FragColor = vec4(b, 1.0); }`, brightU);
  const blurU = { t: { value: null }, dir: { value: new THREE.Vector2(1, 0) }, res: { value: new THREE.Vector2(640, 360) } };
  const blurMat = quadMat(`
    varying vec2 vUv; uniform sampler2D t; uniform vec2 dir, res;
    void main(){ vec3 c = vec3(0.0); float wsum = 0.0;
      for (int i = -4; i <= 4; i++) { float w = 1.0 - abs(float(i)) / 5.0;
        c += texture2D(t, vUv + dir * float(i) / res).rgb * w; wsum += w; }
      gl_FragColor = vec4(c / wsum, 1.0); }`, blurU);
  const compU = {
    t: { value: null }, bloom: { value: null },
    tint: { value: new THREE.Color(0xffffff) }, tintAmt: { value: 0.1 },
    sat: { value: 1.0 }, // 饱和倍率（grade 驱动，日间 ~1.12、夜 1.0 不许霓虹）
    vignette: { value: 0.22 }, time: { value: 0 }, hitFlash: { value: 0 },
    gain: { value: 1.0 }, // 按 grade 的后期增益（夜 0.5）：线性暗值经 sRGB 伽马会被抬成灰雾，夜需在伽马前压暗
    expo: { value: 1.0 }, // 全局曝光（质感升级 2026-12-01）：本管线的真曝光杆——场景渲进 RT，renderer.toneMappingExposure 不作用于 RT，已实测无效
  };
  const compMat = quadMat(`
    varying vec2 vUv; uniform sampler2D t, bloom; uniform vec3 tint; uniform float tintAmt, sat, vignette, time, hitFlash, gain, expo;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(t, vUv).rgb;
      // grade：调色乘法 + 饱和 + 冷阴影/暖高光分色调（#1 链序：grade 先行）
      c = mix(c, c * tint, tintAmt);
      float l0 = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l0), c, sat);
      c *= mix(vec3(0.98, 0.995, 1.01), vec3(1.01, 0.998, 0.98), smoothstep(0.12, 0.8, l0));
      c *= gain * expo;
      // bloom：阈值 0.8、强度 0.5（只有真亮的东西发光）
      c += texture2D(bloom, vUv).rgb * 0.5;
      // tonemap：ACES 近似（场景渲进 RT，renderer.toneMapping 不作用于此，必须在链内做）
      c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
      // 暗角 + 颗粒放最后（收尾统一，不冒充质感）
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - vignette * smoothstep(0.45, 0.85, d) * 1.4; // 暗角
      c += (hash(vUv * 913.0 + fract(time) * 7.0) - 0.5) * 0.03; // 颗粒
      c = mix(c, vec3(1.0), hitFlash * 0.6); // 受击闪帧
      c = pow(clamp(c, 0.0, 1.0), vec3(0.4545)); // 线性 -> sRGB（render target 存的是线性值）
      gl_FragColor = vec4(c, 1.0); }`, compU);
  function render(renderer, scene3d, camera) {
    renderer.setRenderTarget(rtA);
    renderer.render(scene3d, camera);
    quad.material = brightMat; brightU.t.value = rtA.texture;
    renderer.setRenderTarget(rtB); renderer.render(scene, cam);
    quad.material = blurMat; blurU.t.value = rtB.texture; blurU.dir.value.set(1, 0); blurU.res.value.set(640, 360);
    renderer.setRenderTarget(rtC); renderer.render(scene, cam);
    blurU.t.value = rtC.texture; blurU.dir.value.set(0, 1);
    renderer.setRenderTarget(rtB); renderer.render(scene, cam);
    quad.material = compMat; compU.t.value = rtA.texture; compU.bloom.value = rtB.texture;
    renderer.setRenderTarget(null); renderer.render(scene, cam);
  }
  return {
    render,
    setGrade(tintHex, tintAmt, vignette, gain = 1.0, sat = 1.0) {
      compU.tint.value.setHex(tintHex); compU.tintAmt.value = tintAmt; compU.vignette.value = vignette;
      compU.gain.value = gain; compU.sat.value = sat;
    },
    setExposure(v) { compU.expo.value = v; },
    setTime(t) { compU.time.value = t; },
    setHitFlash(v) { compU.hitFlash.value = v; },
    setSize(w, h) {
      rtA.setSize(w, h); rtB.setSize(w / 2, h / 2); rtC.setSize(w / 2, h / 2);
    },
  };
}
