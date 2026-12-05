/* 일조 배치 축소 모형 — 첫 화면의 인터랙티브 배치도.
   광주(북위 35.16°) 동지 09–15시 태양 궤적으로 동 6개의 그림자를 계산하고,
   지면 일조시간 히트맵과 동별 저층부 남측 연속 일조시간을 보여 준다.
   '자동 배치'는 브라우저 안에서 도는 작은 유전 알고리즘이다.
   연구 엔진(M1–M6)과는 별개인, 설명용 축소 모형이다. */
(() => {
  'use strict';

  const root = document.querySelector('[data-sunplan]');
  if (!root) return;
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const ui = {
    time: root.querySelector('[data-sp-time]'),
    timeOut: root.querySelector('[data-sp-time-out]'),
    play: root.querySelector('[data-sp-play]'),
    run: root.querySelector('[data-sp-run]'),
    reset: root.querySelector('[data-sp-reset]'),
    pass: root.querySelector('[data-sp-pass]'),
    mean: root.querySelector('[data-sp-mean]'),
    gen: root.querySelector('[data-sp-gen]'),
  };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 태양 ---------- */
  const RAD = Math.PI / 180;
  const LAT = 35.16 * RAD;           // 광주
  const DEC = -23.44 * RAD;          // 동지
  const T0 = 9, T1 = 15;             // 09–15시 (태양시)
  const STEP_MIN = 15;               // 동별 판정 간격
  const HEAT_STEP_MIN = 20;          // 히트맵 간격
  const FLOOR_H = 3;                 // 층고 (m)

  function sunAt(t) {
    const h = (t - 12) * 15 * RAD;
    const sinAlt = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(h);
    const alt = Math.asin(sinAlt);
    const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(LAT) - Math.tan(DEC) * Math.cos(LAT)); // 남쪽 기준, 서쪽 +
    const k = 1 / Math.tan(alt); // 높이 1m당 그림자 길이
    return { t, alt, az, sx: Math.sin(az) * k, sy: Math.cos(az) * k };
  }
  const times = (step) => {
    const out = [];
    for (let m = 0; m <= (T1 - T0) * 60; m += step) out.push(sunAt(T0 + m / 60));
    return out;
  };
  const SUNS = times(STEP_MIN);
  const HEAT_SUNS = times(HEAT_STEP_MIN);

  /* ---------- 대지와 동 ---------- */
  const SITE = { w: 200, h: 150, setback: 6, gap: 8 };
  const TYPES = [
    { w: 52, d: 14, f: 25 }, { w: 52, d: 14, f: 25 },
    { w: 42, d: 14, f: 20 }, { w: 42, d: 14, f: 20 },
    { w: 42, d: 14, f: 20 },
    { w: 32, d: 14, f: 15 }, { w: 32, d: 14, f: 15 }, { w: 32, d: 14, f: 15 },
  ];
  // 처음 배치: 높은 동을 남쪽에 두고 열 간격을 좁힌, 일부러 불리한 안
  const START = [
    [50, 30], [150, 30], [40, 75], [100, 75], [160, 75], [40, 120], [100, 120], [160, 120],
  ];
  const clampX = (i, x) => Math.min(SITE.w - SITE.setback - TYPES[i].w / 2, Math.max(SITE.setback + TYPES[i].w / 2, x));
  const clampY = (i, y) => Math.min(SITE.h - SITE.setback - TYPES[i].d / 2, Math.max(SITE.setback + TYPES[i].d / 2, y));

  /* ---------- 기하 ---------- */
  // 직사각형 바닥과 그림자 끝을 잇는 볼록 껍질 (반시계)
  function shadowHull(cx, cy, w, d, H, sun) {
    const ox = sun.sx * H, oy = sun.sy * H;
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
    const pts = [
      [x0, y0], [x1, y0], [x1, y1], [x0, y1],
      [x0 + ox, y0 + oy], [x1 + ox, y0 + oy], [x1 + ox, y1 + oy], [x0 + ox, y1 + oy],
    ];
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    lo.pop(); up.pop();
    const hull = lo.concat(up);
    // 빠른 기각용 경계 상자
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of hull) {
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
      if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
    return { pts: hull, bx0, by0, bx1, by1 };
  }
  function inHull(hl, x, y) {
    if (x < hl.bx0 || x > hl.bx1 || y < hl.by0 || y > hl.by1) return false;
    const p = hl.pts, n = p.length;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n];
      if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
    }
    return true;
  }
  function hullsAt(layout, sun) {
    return layout.map(([x, y], i) => shadowHull(x, y, TYPES[i].w, TYPES[i].d, TYPES[i].f * FLOOR_H, sun));
  }

  /* ---------- 평가 ---------- */
  // 동별: 남측 저층부 세 점 중 가장 불리한 점의 '가장 긴 연속 일조' (시간)
  function evaluate(layout) {
    const n = layout.length;
    const hullsByT = SUNS.map((s) => hullsAt(layout, s));
    const hours = new Array(n);
    for (let i = 0; i < n; i++) {
      const [cx, cy] = layout[i], { w, d } = TYPES[i];
      let worst = Infinity;
      for (const fx of [-0.4, 0, 0.4]) {
        const px = cx + fx * w, py = cy - d / 2 - 0.5;
        let run = 0, best = 0;
        for (let t = 0; t < SUNS.length; t++) {
          let lit = true;
          const hs = hullsByT[t];
          for (let j = 0; j < n; j++) if (j !== i && inHull(hs[j], px, py)) { lit = false; break; }
          if (lit) { run++; if (run > best) best = run; } else run = 0;
        }
        worst = Math.min(worst, Math.max(0, best - 1) * STEP_MIN / 60);
      }
      hours[i] = worst;
    }
    // 동 사이 이격 위반
    let viol = 0;
    const bad = new Array(n).fill(false);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = Math.abs(layout[i][0] - layout[j][0]) - (TYPES[i].w + TYPES[j].w) / 2;
      const dy = Math.abs(layout[i][1] - layout[j][1]) - (TYPES[i].d + TYPES[j].d) / 2;
      if (dx < SITE.gap && dy < SITE.gap) {
        viol += Math.min(SITE.gap - dx, SITE.gap - dy);
        bad[i] = bad[j] = true;
      }
    }
    let fit = 0;
    for (const h of hours) fit += Math.min(h, 2.5) + 0.15 * h;
    fit -= viol * 2 + (viol > 0 ? 1 : 0);
    const pass = hours.filter((h, i) => h >= 2 && !bad[i]).length;
    const mean = hours.reduce((a, b) => a + b, 0) / n;
    return { hours, bad, viol, fit, pass, mean };
  }

  /* ---------- 유전 알고리즘 ---------- */
  const GA = { pop: 32, gens: 120, elite: 2 };
  let ga = null;
  const rand = Math.random;
  const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const randomLayout = () => TYPES.map((_, i) => [clampX(i, rand() * SITE.w), clampY(i, rand() * SITE.h)]);
  const clone = (L) => L.map((p) => p.slice());

  function gaStart() {
    const seed = clone(layout);
    const pop = [seed];
    while (pop.length < GA.pop) pop.push(randomLayout());
    ga = { gen: 0, pop: pop.map((L) => ({ L, e: evaluate(L) })) };
    ga.pop.sort((a, b) => b.e.fit - a.e.fit);
  }
  function gaStep() {
    const P = ga.pop, sigma = 22 * (1 - ga.gen / GA.gens) + 2;
    const pick = () => { const a = P[(rand() * P.length) | 0], b = P[(rand() * P.length) | 0]; return a.e.fit > b.e.fit ? a : b; };
    const next = P.slice(0, GA.elite);
    while (next.length < GA.pop) {
      const A = pick().L, B = pick().L;
      const C = A.map((p, i) => {
        const q = B[i], r = rand();
        let x = r < 0.5 ? p[0] : q[0], y = r < 0.5 ? p[1] : q[1];
        if (rand() < 0.35) { x += gauss() * sigma; y += gauss() * sigma; }
        return [clampX(i, x), clampY(i, y)];
      });
      if (rand() < 0.15) { // 두 동 자리 맞바꾸기 (같은 칸 안에서)
        const i = (rand() * C.length) | 0, j = (rand() * C.length) | 0;
        const t = C[i]; C[i] = [clampX(i, C[j][0]), clampY(i, C[j][1])]; C[j] = [clampX(j, t[0]), clampY(j, t[1])];
      }
      next.push({ L: C, e: evaluate(C) });
    }
    next.sort((a, b) => b.e.fit - a.e.fit);
    ga.pop = next;
    ga.gen++;
  }

  /* ---------- 상태 ---------- */
  let layout = clone(START);
  let shown = clone(START);        // 화면에 그리는 위치 (부드럽게 따라감)
  let result = evaluate(layout);
  let tNow = 11.5, playing = !reduceMotion, visible = true;
  let heatDirty = true, drag = null, raf = 0, lastTs = 0;

  /* ---------- 그리기 ---------- */
  const css = getComputedStyle(document.documentElement);
  const C = {
    paper: css.getPropertyValue('--paper').trim() || '#f4f2ed',
    ink: css.getPropertyValue('--ink').trim() || '#15171a',
    muted: css.getPropertyValue('--muted').trim() || '#6b6f76',
    rule: css.getPropertyValue('--rule').trim() || '#d8d3c8',
    sun: css.getPropertyValue('--sun').trim() || '#d0680f',
    pass: css.getPropertyValue('--pass').trim() || '#2b7a56',
    fail: css.getPropertyValue('--fail').trim() || '#c23b2a',
  };
  let view = { s: 1, ox: 0, oy: 0, W: 0, H: 0, dpr: 1 };
  const toPx = (x, y) => [view.ox + x * view.s, view.oy + (SITE.h - y) * view.s];
  const toWorld = (px, py) => [(px - view.ox) / view.s, SITE.h - (py - view.oy) / view.s];

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.W = r.width; view.H = r.height; view.dpr = dpr;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const pad = Math.max(26, Math.min(r.width, r.height) * 0.09);
    view.s = Math.min((r.width - pad * 2) / SITE.w, (r.height - pad * 2) / SITE.h);
    view.ox = (r.width - SITE.w * view.s) / 2;
    view.oy = (r.height - SITE.h * view.s) / 2;
    draw();
  }

  // 지면 일조시간 히트맵 (09–15시 총 일조시간)
  const HEAT_CELL = 3;
  const HW = Math.ceil(SITE.w / HEAT_CELL), HH = Math.ceil(SITE.h / HEAT_CELL);
  const heat = document.createElement('canvas');
  heat.width = HW; heat.height = HH;
  const hctx = heat.getContext('2d');
  const himg = hctx.createImageData(HW, HH);
  const hexToRgb = (h) => { const m = h.replace('#', ''); const v = parseInt(m.length === 3 ? m.replace(/./g, '$&$&') : m, 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const SHADE = [70, 82, 98], LIGHT = hexToRgb(C.sun);
  function buildHeat() {
    const L = shown;
    const hullsByT = HEAT_SUNS.map((s) => hullsAt(L, s));
    const span = HEAT_SUNS.length;
    for (let gy = 0; gy < HH; gy++) {
      const y = SITE.h - (gy + 0.5) * HEAT_CELL;
      for (let gx = 0; gx < HW; gx++) {
        const x = (gx + 0.5) * HEAT_CELL;
        let lit = 0;
        for (let t = 0; t < span; t++) {
          const hs = hullsByT[t];
          let sh = false;
          for (let j = 0; j < hs.length; j++) if (inHull(hs[j], x, y)) { sh = true; break; }
          if (!sh) lit++;
        }
        const f = lit / span; // 0 = 종일 그늘, 1 = 종일 볕
        const k = (gy * HW + gx) * 4;
        himg.data[k] = SHADE[0] + (LIGHT[0] - SHADE[0]) * f;
        himg.data[k + 1] = SHADE[1] + (LIGHT[1] - SHADE[1]) * f;
        himg.data[k + 2] = SHADE[2] + (LIGHT[2] - SHADE[2]) * f;
        himg.data[k + 3] = 255 * (0.62 - 0.38 * f);
      }
    }
    hctx.putImageData(himg, 0, 0);
    heatDirty = false;
  }

  function label(text, x, y, opts = {}) {
    ctx.font = `${opts.weight || 500} ${opts.size || 11}px "JetBrains Mono", "Pretendard Variable", Pretendard, ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = opts.color || C.ink;
    ctx.textAlign = opts.align || 'left';
    ctx.textBaseline = opts.base || 'alphabetic';
    ctx.fillText(text, x, y);
  }

  function draw() {
    const { W, H, dpr, s } = view;
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 10m 격자
    const [sx0, sy0] = toPx(0, SITE.h), [sx1, sy1] = toPx(SITE.w, 0);
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.rule;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (let x = 0; x <= SITE.w; x += 10) { const [px] = toPx(x, 0); ctx.moveTo(Math.round(px) + 0.5, sy0); ctx.lineTo(Math.round(px) + 0.5, sy1); }
    for (let y = 0; y <= SITE.h; y += 10) { const [, py] = toPx(0, y); ctx.moveTo(sx0, Math.round(py) + 0.5); ctx.lineTo(sx1, Math.round(py) + 0.5); }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 히트맵
    if (heatDirty) buildHeat();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(heat, sx0, sy0, sx1 - sx0, sy1 - sy0);

    // 지금 시각의 그림자 (한 경로로 채워 겹침이 진해지지 않게)
    const sun = sunAt(tNow);
    const hs = hullsAt(shown, sun);
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    ctx.clip();
    ctx.beginPath();
    for (const h of hs) {
      h.pts.forEach(([x, y], k) => { const [px, py] = toPx(x, y); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.closePath();
    }
    ctx.fillStyle = C.ink;
    ctx.globalAlpha = 0.26;
    ctx.fill('nonzero');
    ctx.restore();
    ctx.globalAlpha = 1;

    // 대지 경계와 건축선
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(sx0 + 0.5, sy0 + 0.5, sx1 - sx0, sy1 - sy0);
    ctx.setLineDash([]);

    // 동
    shown.forEach(([x, y], i) => {
      const T = TYPES[i];
      const [px, py] = toPx(x - T.w / 2, y + T.d / 2);
      const w = T.w * s, d = T.d * s;
      const bad = result.bad[i];
      ctx.fillStyle = '#fbfaf7';
      ctx.fillRect(px, py, w, d);
      ctx.lineWidth = drag && drag.i === i ? 2.2 : 1.4;
      ctx.strokeStyle = bad ? C.fail : C.ink;
      ctx.strokeRect(px + 0.5, py + 0.5, w - 1, d - 1);
      // 남측 주 채광면
      ctx.fillStyle = C.sun;
      ctx.fillRect(px, py + d - Math.max(2.5, s * 1.4), w, Math.max(2.5, s * 1.4));
      // 층수와 동별 연속 일조 (동 안에 표기)
      const h = result.hours[i];
      const ok = h >= 2 && !bad;
      const fs = Math.max(8.5, Math.min(11, d * 0.42));
      const mid = py + d / 2 + 0.5;
      if (w > fs * 8.2) {
        label(`${T.f}F`, px + 6, mid, { size: fs, weight: 600, base: 'middle', color: C.muted });
        label(`${h.toFixed(1)}h`, px + w - 6, mid, { size: fs, weight: 700, align: 'right', base: 'middle', color: ok ? C.pass : C.fail });
      } else {
        label(`${h.toFixed(1)}h`, px + w / 2, mid, { size: fs, weight: 700, align: 'center', base: 'middle', color: ok ? C.pass : C.fail });
      }
    });

    // 태양 위치 표시
    const cx = (sx0 + sx1) / 2, cy = (sy0 + sy1) / 2;
    const R = Math.hypot(sx1 - sx0, sy1 - sy0) / 2 + 4;
    const ux = -Math.sin(sun.az), uy = Math.cos(sun.az); // 화면 좌표 (아래가 남쪽)
    const spx = Math.min(W - 14, Math.max(14, cx + ux * R)), spy = Math.min(H - 14, Math.max(14, cy + uy * R));
    ctx.beginPath();
    ctx.arc(spx, spy, 7, 0, Math.PI * 2);
    ctx.fillStyle = C.sun;
    ctx.fill();
    ctx.strokeStyle = C.sun;
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(spx + Math.cos(a) * 10, spy + Math.sin(a) * 10);
      ctx.lineTo(spx + Math.cos(a) * 13, spy + Math.sin(a) * 13);
      ctx.stroke();
    }

    // 방위와 축척
    const nx = sx1 - 14, ny = sy0 + 16;
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.moveTo(nx, ny - 9); ctx.lineTo(nx + 5, ny + 5); ctx.lineTo(nx, ny + 2); ctx.lineTo(nx - 5, ny + 5); ctx.closePath();
    ctx.fill();
    label('N', nx, ny + 17, { align: 'center', size: 10, weight: 700 });
    const bar = 50 * s, bx = sx0 + 10, by = sy1 - 12;
    ctx.fillStyle = C.ink;
    ctx.fillRect(bx, by, bar / 2, 3);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bar, 2);
    label('0', bx, by - 4, { size: 9, color: C.ink });
    label('50m', bx + bar, by - 4, { size: 9, align: 'center', color: C.ink });

    // 시각
    const hh = Math.floor(tNow), mm = Math.round((tNow - hh) * 60);
    const clock = `${String(hh).padStart(2, '0')}:${String(mm === 60 ? 0 : mm).padStart(2, '0')}`;
    label(`동지 ${clock}`, sx0 + 2, sy0 - 8, { size: 11, weight: 600, color: C.ink });
    label(`태양고도 ${(sun.alt / RAD).toFixed(1)}°`, sx1, sy0 - 8, { size: 10, align: 'right', color: C.muted });
  }

  function updateHud() {
    if (ui.pass) ui.pass.textContent = `${result.pass}/${TYPES.length}`;
    if (ui.mean) ui.mean.textContent = `${result.mean.toFixed(1)}h`;
    if (ui.gen) ui.gen.textContent = ga ? `${ga.gen}/${GA.gens}` : '—';
    if (ui.time) ui.time.value = tNow;
    if (ui.timeOut) {
      const hh = Math.floor(tNow), mm = Math.round((tNow - hh) * 60) % 60;
      ui.timeOut.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    if (ui.play) {
      ui.play.setAttribute('aria-pressed', String(playing));
      ui.play.textContent = playing ? '일시정지' : '재생';
    }
    if (ui.run) ui.run.disabled = !!ga && ga.gen < GA.gens;
  }

  /* ---------- 루프 ---------- */
  function frame(ts) {
    raf = 0;
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    let changed = false;

    if (ga && ga.gen < GA.gens) {
      gaStep();
      if (ga.gen % 2 === 0 || ga.gen === GA.gens) {
        layout = clone(ga.pop[0].L);
        result = ga.pop[0].e;
      }
      if (ga.gen >= GA.gens) { ga.done = true; }
      changed = true;
    }
    // 화면 위치를 목표 배치로 부드럽게
    if (!drag) {
      const k = reduceMotion ? 1 : 1 - Math.pow(0.0008, dt || 0.016);
      for (let i = 0; i < shown.length; i++) {
        const dx = layout[i][0] - shown[i][0], dy = layout[i][1] - shown[i][1];
        if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
          shown[i][0] += dx * k; shown[i][1] += dy * k; heatDirty = true; changed = true;
        } else if (dx || dy) { shown[i] = layout[i].slice(); heatDirty = true; changed = true; }
      }
    }
    if (playing && !drag) {
      tNow += dt * 0.55;
      if (tNow > T1) tNow = T0;
      changed = true;
    }
    if (changed) { draw(); updateHud(); }
    schedule();
  }
  function needsLoop() {
    if (!visible) return false;
    if (playing || drag) return true;
    if (ga && ga.gen < GA.gens) return true;
    return shown.some((p, i) => p[0] !== layout[i][0] || p[1] !== layout[i][1]);
  }
  function schedule() {
    if (!raf && needsLoop()) raf = requestAnimationFrame(frame);
    if (!raf) lastTs = 0;
  }

  /* ---------- 입력 ---------- */
  function hit(px, py) {
    const [x, y] = toWorld(px, py);
    const pad = 3 / view.s * 4;
    for (let i = shown.length - 1; i >= 0; i--) {
      const T = TYPES[i], [cx, cy] = shown[i];
      if (Math.abs(x - cx) <= T.w / 2 + pad && Math.abs(y - cy) <= T.d / 2 + pad) return { i, ox: x - cx, oy: y - cy };
    }
    return null;
  }
  function local(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function startDrag(px, py) {
    const h = hit(px, py);
    if (!h) return false;
    if (ga && ga.gen < GA.gens) { ga.gen = GA.gens; }
    ga = null;
    drag = h;
    canvas.classList.add('is-dragging');
    schedule();
    return true;
  }
  function moveDrag(px, py) {
    const [x, y] = toWorld(px, py);
    const i = drag.i;
    const nx = clampX(i, x - drag.ox), ny = clampY(i, y - drag.oy);
    layout[i] = [nx, ny];
    shown[i] = [nx, ny];
    result = evaluate(layout);
    heatDirty = true;
    draw(); updateHud();
  }
  function endDrag() {
    drag = null;
    canvas.classList.remove('is-dragging');
    draw();
    schedule();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return; // 터치는 아래 touch 이벤트로 (동을 잡았을 때만 스크롤을 막는다)
    const [px, py] = local(e);
    if (startDrag(px, py)) { canvas.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const [px, py] = local(e);
    if (drag) moveDrag(px, py);
    else canvas.style.cursor = hit(px, py) ? 'grab' : '';
  });
  canvas.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch' && drag) endDrag(); });
  canvas.addEventListener('pointercancel', () => { if (drag) endDrag(); });

  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const [px, py] = local(e.touches[0]);
    if (startDrag(px, py)) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    if (!drag) return;
    e.preventDefault();
    const [px, py] = local(e.touches[0]);
    moveDrag(px, py);
  }, { passive: false });
  canvas.addEventListener('touchend', () => { if (drag) endDrag(); });
  canvas.addEventListener('touchcancel', () => { if (drag) endDrag(); });

  // 키보드: 동 선택(Tab 대신 1–6) + 화살표 이동
  let kbSel = 0;
  canvas.addEventListener('keydown', (e) => {
    if (/^[1-8]$/.test(e.key)) { kbSel = +e.key - 1; e.preventDefault(); return; }
    const step = e.shiftKey ? 10 : 2;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!mv) return;
    e.preventDefault();
    ga = null;
    const i = kbSel;
    layout[i] = [clampX(i, layout[i][0] + mv[0]), clampY(i, layout[i][1] + mv[1])];
    shown[i] = layout[i].slice();
    result = evaluate(layout);
    heatDirty = true;
    draw(); updateHud();
  });

  ui.time && ui.time.addEventListener('input', () => {
    tNow = +ui.time.value;
    playing = false;
    draw(); updateHud();
  });
  ui.play && ui.play.addEventListener('click', () => { playing = !playing; updateHud(); schedule(); });
  ui.run && ui.run.addEventListener('click', () => { gaStart(); updateHud(); schedule(); });
  ui.reset && ui.reset.addEventListener('click', () => {
    ga = null;
    layout = clone(START);
    result = evaluate(layout);
    updateHud(); schedule();
  });

  /* ---------- 시작 ---------- */
  new ResizeObserver(() => resize()).observe(canvas);
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    if (visible) schedule();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; schedule(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  resize();
  updateHud();
  schedule();
})();
