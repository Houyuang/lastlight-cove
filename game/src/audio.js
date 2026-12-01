// Audio — WebAudio synthesis only: no audio files. Chop, fire crackle, pickup, build,
// threat hiss, wave, wind, night insects; ambient bed switches with the day phase.
export function createAudio() {
  let ctx = null, master = null, muted = false, started = false;
  let windGain = null, waveGain = null, insectGain = null;
  function ensure() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      const mk = (type, freq, gain) => {
        const src = ctx.createBufferSource();
        const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        src.buffer = buf; src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
        const g = ctx.createGain(); g.gain.value = gain;
        src.connect(f); f.connect(g); g.connect(master); src.start();
        return g;
      };
      windGain = mk('lowpass', 400, 0.03);
      waveGain = mk('bandpass', 300, 0.05);
      insectGain = mk('highpass', 3000, 0.0);
      started = true;
    } catch { ctx = null; }
  }
  function blip(freq, dur, type = 'sine', vol = 0.2, slide = 0) {
    if (!ctx || muted) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g); g.connect(master);
    o.start(); o.stop(ctx.currentTime + dur);
  }
  function noiseBurst(dur, freq, vol = 0.2) {
    if (!ctx || muted) return;
    const src = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
  }
  return {
    ensure,
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; },
    chop() { noiseBurst(0.12, 900, 0.35); blip(140, 0.08, 'triangle', 0.25, -60); },
    pickup() { blip(660, 0.12, 'sine', 0.2, 330); },
    build() { noiseBurst(0.25, 500, 0.3); blip(220, 0.2, 'triangle', 0.2, 110); },
    hit() { noiseBurst(0.1, 1400, 0.3); blip(90, 0.12, 'sawtooth', 0.2, -40); },
    hurt() { blip(180, 0.25, 'sawtooth', 0.25, -90); },
    fireIgnite() { noiseBurst(0.5, 800, 0.25); },
    eat() { blip(440, 0.1, 'sine', 0.18, 220); blip(550, 0.12, 'sine', 0.15, 220); },
    setPhase(phase, weather) {
      if (!ctx) return;
      const t = ctx.currentTime;
      windGain.gain.linearRampToValueAtTime(weather === 'wind' ? 0.08 : 0.03, t + 1);
      waveGain.gain.linearRampToValueAtTime(0.05, t + 1);
      insectGain.gain.linearRampToValueAtTime(phase === 'night' ? 0.02 : 0.0, t + 1);
    },
  };
}
