// Input — keyboard + mouse mapping. Gameplay code never reads raw key codes.
export function createInput(canvas) {
  const keys = new Set();
  const state = { moveX: 0, moveZ: 0, run: false, swing: false, interact: false, build: false, pause: false, mute: false, digit: -1, cancel: false };
  const edge = { swing: false, interact: false, build: false, pause: false, mute: false, digit: -1, cancel: false };
  const down = new Set();
  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!e.repeat) down.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) down.add('MouseLeft');
    if (e.button === 2) down.add('MouseRight');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let yawDelta = 0, pitchDelta = 0;
  canvas.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) {
      yawDelta -= e.movementX * 0.003;
      pitchDelta -= e.movementY * 0.002;
    }
  });
  canvas.addEventListener('click', () => {
    if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
  });
  function poll() {
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    state.moveX = r; state.moveZ = f;
    state.run = keys.has('ShiftLeft') || keys.has('ShiftRight');
    state.swing = down.has('MouseLeft') || down.has('Space');
    state.interact = down.has('KeyE');
    state.interactHeld = keys.has('KeyE'); // 按住 E（重燃 8 秒用边沿检测不到按住）
    state.build = down.has('KeyB');
    state.pause = down.has('Escape');
    state.mute = down.has('KeyM');
    state.cancel = down.has('MouseRight');
    state.digit = -1;
    for (let i = 1; i <= 6; i++) if (down.has('Digit' + i)) state.digit = i - 1;
    edge.swing = state.swing; edge.interact = state.interact; edge.build = state.build;
    edge.pause = state.pause; edge.mute = state.mute; edge.digit = state.digit; edge.cancel = state.cancel;
    down.clear();
    const y = yawDelta, p = pitchDelta; yawDelta = 0; pitchDelta = 0;
    return { ...state, yawDelta: y, pitchDelta: p };
  }
  return { poll };
}
