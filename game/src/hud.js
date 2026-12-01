// HUD — DOM panels in the same wood + brass language as the shelter and beacon.
// No emoji (V-17): icons are drawn with CSS shapes and plain glyphs.
import { COSTS } from './config.js';
export function createHUD(root) {
  const el = document.createElement('div');
  el.id = 'hud';
  el.innerHTML = `
  <div class="hud-tl panel">
    <div class="bar-row"><span class="bar-label">体力</span><div class="bar"><div id="hpFill" class="fill hp"></div></div><span id="hpNum" class="num">100</span></div>
    <div class="bar-row"><span class="bar-label">饥饿</span><div class="bar"><div id="hungerFill" class="fill hunger"></div></div><span id="hungerNum" class="num">80</span></div>
    <div class="bar-row small"><span class="bar-label">分数</span><span id="scoreNum" class="num big">0</span></div>
  </div>
  <div class="hud-tc panel">
    <div id="compass" class="compass"><span id="sunMoon" class="orb"></span><span id="dayLabel">第 1 天 · 白天</span><span id="weatherLabel" class="wx">晴</span></div>
    <div id="objective" class="objective">天黑前：生起营火</div>
  </div>
  <div class="hud-tr panel">
    <div class="beacon-row">信标材料 <span id="beaconProg">0 / 3</span></div>
    <div id="fireFuel" class="fuel">火：未生</div>
  </div>
  <div class="hud-bc">
    <div id="inventory" class="panel inv"></div>
    <div id="buildMenu" class="panel build-menu hidden"></div>
    <div id="toast" class="toast"></div>
  </div>
  <div id="screenOverlay" class="overlay hidden"><div id="overlayTitle"></div><div id="overlaySub"></div><div class="overlay-hint">按 Enter 重新开始 · 按 M 静音</div></div>`;
  root.appendChild(el);
  const inv = el.querySelector('#inventory');
  const slots = ['wood', 'stone', 'fibre', 'glowcap', 'kelp', 'berry', 'roasted', 'dried'];
  const labels = { wood: '木', stone: '石', fibre: '纤维', glowcap: '夜光菌', kelp: '海藻', berry: '浆果', roasted: '烤海藻', dried: '晾海藻' };
  const slotEls = {};
  for (const k of slots) {
    const d = document.createElement('div');
    d.className = 'slot'; d.dataset.res = k;
    d.innerHTML = `<span class="slot-ico">${labels[k]}</span><span class="slot-n">0</span>`;
    inv.appendChild(d);
    slotEls[k] = d.querySelector('.slot-n');
  }
  return {
    el,
    update(sim, timeOfDay) {
      el.querySelector('#hpNum').textContent = Math.round(sim.hp);
      el.querySelector('#hpFill').style.width = sim.hp + '%';
      el.querySelector('#hungerNum').textContent = Math.round(sim.hunger);
      el.querySelector('#hungerFill').style.width = sim.hunger + '%';
      el.querySelector('#hungerFill').classList.toggle('pulse', sim.hunger < 30);
      el.querySelector('#scoreNum').textContent = sim.score;
      el.querySelector('#objective').textContent = sim.objective;
      const phase = timeOfDay.phase;
      el.querySelector('#dayLabel').textContent = `第 ${sim.day} 天 · ${phase}`;
      el.querySelector('#weatherLabel').textContent = { sunny: '晴', fog: '海雾', wind: '晚风' }[sim.weather] || '晴';
      const orb = el.querySelector('#sunMoon');
      const frac = sim.t / 260;
      orb.style.left = (8 + frac * 84) + '%';
      orb.style.background = phase === '夜晚' ? '#d8e0f0' : '#ffcf5e';
      // 信标进度 = 按信标配方（8 木 4 石 2 菌）逐项核对已凑齐的材料种数（修：旧版用已建成种类数近似）
      const bc = COSTS.beacon;
      const prog = (sim.beaconLit || sim.built.beacon) ? 3
        : (sim.inv.wood >= bc.wood ? 1 : 0) + (sim.inv.stone >= bc.stone ? 1 : 0) + (sim.inv.glowcap >= bc.glowcap ? 1 : 0);
      el.querySelector('#beaconProg').textContent = `${prog} / 3`;
      const fuel = el.querySelector('#fireFuel');
      if (!sim.fire.built) { fuel.textContent = '火：未生'; fuel.classList.remove('warn'); }
      else if (!sim.fire.lit) { fuel.textContent = '火：已灭（按 E 重燃 8 秒）'; fuel.classList.add('warn'); }
      else {
        fuel.textContent = `火：燃料 ${Math.ceil(sim.fire.fuel)} 秒`;
        fuel.classList.toggle('warn', sim.fire.fuel < 20);
      }
      for (const k of slots) slotEls[k].textContent = sim.inv[k] ?? 0;
      const toast = el.querySelector('#toast');
      toast.textContent = sim.messageT > 0 ? sim.message : '';
      toast.style.opacity = sim.messageT > 0 ? 1 : 0;
    },
    showBuildMenu(costs, sim, selected) {
      const m = el.querySelector('#buildMenu');
      m.classList.remove('hidden');
      m.innerHTML = Object.keys(costs).map((k, i) => {
        const c = costs[k];
        const ok = Object.keys(c).every((r) => (sim.inv[r] ?? 0) >= c[r]);
        const txt = Object.keys(c).map((r) => `${c[r]}${{ wood: '木', stone: '石', fibre: '纤维', glowcap: '菌' }[r]}`).join(' ');
        return `<div class="build-item ${i === selected ? 'sel' : ''} ${ok ? '' : 'lack'}"><span class="bkey">${i + 1}</span> ${{ fire: '营火', shelter: '庇护所', lantern: '提灯', fence: '苇围栏', rack: '晾架', beacon: '信标' }[k]} <span class="bcost">${txt}</span></div>`;
      }).join('') + '<div class="build-hint">数字键选 · 左键放置 · 右键取消</div>';
    },
    hideBuildMenu() { el.querySelector('#buildMenu').classList.add('hidden'); },
    bumpSlot(res) {
      const s = inv.querySelector(`[data-res="${res}"]`);
      if (s) { s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump'); }
    },
    showOverlay(title, sub) {
      const o = el.querySelector('#screenOverlay');
      o.classList.remove('hidden');
      el.querySelector('#overlayTitle').textContent = title;
      el.querySelector('#overlaySub').textContent = sub;
    },
    hideOverlay() { el.querySelector('#screenOverlay').classList.add('hidden'); },
  };
}
