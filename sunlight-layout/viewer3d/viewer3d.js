// 3D 비교 탭 (실사형): Blender 장면에서 뽑은 glb(viewer3d/scene.glb) + 엔진 값(viewer3d/scene.json).
// 핵심 그리기는 viewer3d/realview.js (발표본과 같은 파일). 햇빛·그림자는 보여 주기용, 판정은 scene.json의 엔진 값.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Sky } from "three/addons/objects/Sky.js";

const $ = (id) => document.getElementById(id);
const fmtH = (h) => { const m = Math.round(h * 60); return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
const pct = (v) => (v * 100).toFixed(1) + "%";
const MARK = "①②③";

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error(src)); document.head.append(s); });
}

// 탭 설명 글: 블록 매스 시절 문구를 실사형 모형과 새 대표 세대 규칙에 맞춤 (페이지 본문은 그대로 두고 여기서 바꿈)
function refreshText(S) {
  const sec = $("view-view3d");
  if (!sec) return;
  const lead = sec.querySelector(".phead .lead");
  if (lead) lead.textContent = "실제 라클래시와 AI 안을 같은 자리에서 실사형 3D로 봅니다. 모형은 엔진 배치 자료로 Blender 장면을 만들어 뽑았습니다. 동지 시각을 옮기며 햇빛과 그림자를 보고, 대표 세대의 창가에 서서 안을 바꾸면 창밖의 앞 동·해·공원이 어떻게 달라지는지 봅니다.";
  const names = ["창 ① 남쪽 저층", "창 ② 가운데 중층", "창 ③ 북쪽 고층"];
  sec.querySelectorAll('#v3-cams button[data-cam^="w"]').forEach((b) => { b.textContent = names[+b.dataset.cam.slice(1)]; });
  const dl = sec.querySelector("ul.dl");
  if (dl) dl.innerHTML = `
    <li><b>모형</b><span>엔진 배치 자료(동 외곽선·높이·벽면 종류)로 Blender 장면을 만들고, 같은 장면에서 이 화면의 모형(glTF)과 렌더 12장을 뽑았습니다. 외벽·창·발코니·크라운·필로티는 라클래시·라클라스·루체하임 사진을 보고 코드로 그린 질감입니다. 동 모형은 엔진의 외곽선 × 높이 안에만 두었습니다(옥탑·내민 띠 없음).</span></li>
    <li><b>햇빛</b><span>햇빛·그림자는 보여 주기용입니다. 일조 판정은 엔진이 세대마다 동지 2분 간격 광선으로 계산한 값이고, 창가 시점의 "지금 해가 드는가"도 그 계산을 읽은 것입니다. 대표 창 30곳 × 동지 49개 시각에서 모형이 해를 가리는지와 엔진 판정은 99.3% 일치합니다(어긋난 곳은 해가 동 모서리를 스치는 시각, 8시대의 아주 낮은 해).</span></li>
    <li><b>대표 세대</b><span>대지 중심선 위 세 기준점(남북 범위 25% 지점 4층, 대지 무게중심 15층, 75% 지점 25층)에 가장 가까운 남향 세대입니다. 안마다 동 위치가 달라 같은 세대가 아니라 비슷한 자리로 맞췄습니다. 창가 시점의 눈은 엔진 측정점(창 밖 0.15m, 바닥 위 1.2m)과 같습니다. 모형의 작은 공이 그 창이고, 초록은 일조 확보, 주황은 미확보입니다.</span></li>
    <li><b>렌더 시각</b><span>창가 시점에서 고를 수 있는 두 시각은 실제 배치와 4차 AI 균형안 #1180에서 같은 자리 세대의 엔진 판정이 갈리는 시각(한쪽만 해가 듦)입니다. 같은 시각·방향의 Cycles 렌더가 아래에 있습니다.</span></li>
    <li><b>주변</b><span>대지 중심 520m 안의 주변 건물은 엔진과 같은 것(엔진처럼 볼록 껍질)이고, 1.5km까지의 건물은 배경 매스(판정에 쓰지 않음)입니다. 지형은 평평하다고 봅니다. 나무는 겨울(상록·낙엽수) 모양이며 판정에 넣지 않습니다.</span></li>`;
}

// 렌더 12장 (있으면): 같은 자리·같은 시각의 실제 | 4차 균형안 비교판
async function gallery(S, onShot) {
  const sec = $("view-view3d");
  if (!sec || $("v3-renders")) return;
  const pairs = [];
  const seen = {};
  for (const sh of S.shots || []) {
    const key = sh.unit + "_" + sh.h;
    if (seen[key]) continue;
    seen[key] = 1;
    pairs.push(sh);
  }
  const ok = await fetch(`renders/pair_u${pairs[0].unit + 1}_${fmtH(pairs[0].h).replace(":", "")}.jpg`, { method: "HEAD" }).then((r) => r.ok).catch(() => false);
  if (!ok) return;
  const box = document.createElement("section");
  box.id = "v3-renders";
  box.innerHTML = `<div class="eyebrow">렌더 12장 · Blender Cycles</div>
    <h2>같은 자리, 같은 시각: 실제 라클래시 | 4차 AI 균형안</h2>
    <p class="caption">그림마다 그 세대의 엔진 판정(일조·조망)을 적었습니다. 렌더는 보여 주기용입니다. 그림을 누르면 위 모형이 그 창·시각·방향으로 갑니다.</p>
    <div class="v3-rgrid">${pairs.map((sh) => {
      const u = S.plans[0].units[sh.unit], f = `renders/pair_u${sh.unit + 1}_${fmtH(sh.h).replace(":", "")}.jpg`;
      return `<figure><a href="${f}" data-shot="${sh.id}"><img src="${f}" loading="lazy" alt="${u.role} 창, 동지 ${fmtH(sh.h)}: 왼쪽 실제, 오른쪽 4차 AI 균형안"></a><figcaption>${u.role} 창 · 동지 ${fmtH(sh.h)}</figcaption></figure>`;
    }).join("")}</div>`;
  const anchor = sec.querySelector("section:nth-of-type(1)");
  anchor.after(box);
  box.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-shot]");
    if (!a) return;
    e.preventDefault();
    onShot(S.shots.find((x) => x.id === a.dataset.shot));
    $("v3-stage").scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

export async function start() {
  // glb는 아티팩트가 그대로 내주지 않는 형식이라 base64 스크립트(scene_glb.js, 발표본과 같은 파일)로 싣는다
  const [S] = await Promise.all([
    fetch("viewer3d/scene.json").then((r) => r.json()),
    window.SCENE_GLB ? null : loadScript("viewer3d/scene_glb.js"),
    window.RealView ? null : loadScript("viewer3d/realview.js"),
  ]);
  const glb = window.RealView.b64ToBuffer(window.SCENE_GLB);
  const style = document.createElement("style");
  style.textContent = `.v3-stage canvas { position: absolute; inset: 0; }
    .v3-unit .shots { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; }
    .v3-unit .shots button { font: 600 13px/1.3 var(--body); color: var(--ink); background: var(--sheet); border: 1px solid var(--rule); padding: 5px 10px; cursor: pointer; }
    .v3-unit .shots button[aria-pressed="true"] { border-color: var(--ink); box-shadow: inset 0 -3px 0 var(--sun); }
    .v3-rgrid { display: grid; gap: 14px; }
    .v3-rgrid figure { margin: 0; display: grid; gap: 4px; }
    .v3-rgrid img { width: 100%; height: auto; display: block; border: 1px solid var(--rule); }
    .v3-rgrid figcaption { font-size: 13.5px; color: var(--muted); }`;
  document.head.append(style);
  refreshText(S);

  const canvas = $("v3-canvas"), stage = $("v3-stage");
  const v = await window.RealView.create({ THREE, OrbitControls, GLTFLoader, MeshoptDecoder, Sky },
    { canvas, stage, S, glb, onPick: (k) => setCam("w" + k) });

  function hudCam() {
    const m = v.camMode;
    if (m === "air") return "조감 · 끌어서 돌리기, 휠로 확대";
    if (m === "sky") return "남쪽 600m, 높이 45m(주변 옥상 높이)에서 본 스카이라인";
    const k = +m.slice(1), u = v.plan.units[k];
    return `창 ${MARK[k]} ${u.building}동 ${u.floor}층 · 끌어서 둘러보기` + (v.shot ? " · 렌더 시점" : "");
  }
  function setSun(i) {
    v.setSun(i);
    const s = S.sun[i];
    $("v3-out").textContent = fmtH(s.h);
    $("v3-slider").value = i;
    $("v3-slider").setAttribute("aria-valuetext", `진태양시 ${fmtH(s.h)}, 태양 고도 ${s.alt.toFixed(1)}도`);
    $("v3-hud-time").textContent = `동지 진태양시 ${fmtH(s.h)} · 태양 고도 ${s.alt.toFixed(1)}°`;
    unitCard();
  }
  function pressCams(mode) {
    document.querySelectorAll("#v3-cams button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cam === mode ? "true" : "false"));
  }
  function setCam(mode) {
    v.setCam(mode);
    pressCams(mode);
    $("v3-hud-cam").textContent = hudCam();
    unitCard();
  }
  function setShot(sh) {
    v.setShot(sh);
    setSun(sh.sun_i);
    pressCams("w" + sh.unit);
    $("v3-hud-cam").textContent = hudCam();
    unitCard();
  }
  const shotsOf = (k) => { const seen = {}; return (S.shots || []).filter((sh) => sh.unit === k && !seen[sh.h] && (seen[sh.h] = 1)); };
  function unitCard() {
    const box = $("v3-unit");
    const m = v.camMode;
    if (!v.plan || m.charAt(0) !== "w") { box.hidden = true; return; }
    const k = +m.slice(1), u = v.plan.units[k], t = v.tIdx, lit = u.lit[t] === "1", vw = u.view;
    box.hidden = false;
    const sh = shotsOf(k).map((x) => `<button type="button" data-shot="${x.id}" aria-pressed="${v.shot && v.shot.h === x.h ? "true" : "false"}">${fmtH(x.h)}</button>`).join("");
    box.innerHTML = `<div class="h">창 ${MARK[k]} · ${v.plan.name} · ${u.building}동 ${u.line}라인 ${u.floor}층 (${u.role})</div>
      <div class="row"><span class="now ${lit ? "ok" : "no"}">${fmtH(S.sun[t].h)} 지금: ${lit ? "해가 듦" : "해가 들지 않음"}</span>
      <span>동지 연속 ${u.cont.toFixed(1)}시간 · 누적 ${u.total.toFixed(1)}시간</span>
      <span class="${u.ok ? "ok" : "no"}">일조 ${u.ok ? "확보" : "미확보"}</span>
      <span class="${vw && vw.ok ? "ok" : "no"}">자연 조망 ${vw && vw.ok ? "있음" : "없음"}${vw ? ` (공원 ${vw.park}°, 하천 ${vw.river}°)` : ""}</span></div>
      ${sh ? `<div class="shots"><span class="why">렌더 시각 (실제와 4차 균형안의 판정이 갈리는 시각)</span>${sh}</div>` : ""}
      <div class="why">고른 규칙: ${u.why}. 층은 1층 필로티를 넣어 센 번호. 눈 위치 = 엔진 측정점. 값은 모두 평가 엔진 계산(동지 2분 간격 광선, 조망은 창 정면 ±60°).</div>`;
  }
  $("v3-unit").addEventListener("click", (e) => { const b = e.target.closest("button[data-shot]"); if (b) setShot(S.shots.find((x) => x.id === b.dataset.shot)); });

  // 표와 안 단추
  const best = [1, 2, 3, 4].map((i) => Math.max(...S.plans.map((p) => p.objectives[i])));
  const tb = $("v3-tbl").querySelector("tbody");
  const plansEl = $("v3-plans");
  tb.innerHTML = ""; plansEl.innerHTML = "";
  let grp = "";
  S.plans.forEach((p, i) => {
    const fl = p.buildings.filter((b) => b.kind !== "amen" && !b.id.includes("-")).map((b) => b.floors);
    const hmax = Math.max(...p.buildings.map((b) => b.h));
    if (p.group !== grp) {
      grp = p.group;
      tb.insertAdjacentHTML("beforeend", `<tr aria-hidden="true"><td class="grp" colspan="8">${grp}</td></tr>`);
      plansEl.insertAdjacentHTML("beforeend", `<span class="g">${grp}</span>`);
    }
    const cells = [1, 2, 3, 4].map((k) => `<td class="${p.objectives[k] === best[k - 1] ? "best" : ""}">${pct(p.objectives[k])}</td>`).join("");
    tb.insertAdjacentHTML("beforeend", `<tr data-i="${i}" tabindex="0"><td>${p.name}</td>${cells}<td>${p.households}</td>` +
      `<td>${fl.length}개 동, ${Math.min(...fl)}~${Math.max(...fl)}층</td><td>${hmax.toFixed(0)}m</td></tr>`);
    plansEl.insertAdjacentHTML("beforeend", `<button type="button" data-i="${i}" aria-pressed="false">${p.name.replace(/^[234]차 /, "")}</button>`);
  });
  const pick = (i) => {
    v.setPlan(i);
    plansEl.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.i === i ? "true" : "false"));
    tb.querySelectorAll("tr[data-i]").forEach((r) => r.setAttribute("aria-selected", +r.dataset.i === i ? "true" : "false"));
    $("v3-hud-plan").textContent = `${v.plan.name} · 일조 ${pct(v.plan.objectives[1])} · ${v.plan.households}세대`;
    $("v3-hud-cam").textContent = hudCam();
    unitCard();
  };
  plansEl.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) pick(+b.dataset.i); });
  tb.addEventListener("click", (e) => { const r = e.target.closest("tr[data-i]"); if (r) pick(+r.dataset.i); });
  tb.addEventListener("keydown", (e) => { const r = e.target.closest("tr[data-i]"); if (r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(+r.dataset.i); } });
  $("v3-cams").addEventListener("click", (e) => { const b = e.target.closest("button[data-cam]"); if (b) setCam(b.dataset.cam); });
  $("v3-slider").max = S.sun.length - 1;
  $("v3-slider").addEventListener("input", (e) => setSun(+e.target.value));
  let timer = null;
  $("v3-play").addEventListener("click", (e) => {
    const b = e.currentTarget;
    if (timer) { clearInterval(timer); timer = null; b.setAttribute("aria-pressed", "false"); b.textContent = "재생"; return; }
    b.setAttribute("aria-pressed", "true"); b.textContent = "멈춤";
    timer = setInterval(() => setSun((v.tIdx + 1) % S.sun.length), 300);
  });
  new ResizeObserver(() => v.resize()).observe(stage);

  // 기본: 4차 균형안, 조감, 정오
  const i4 = S.plans.findIndex((p) => /4차 AI 균형/.test(p.name));
  pick(i4 >= 0 ? i4 : 0);
  setCam("air");
  setSun(24);
  v.resize();
  $("v3-load").hidden = true;
  window.__v3 = { v, pick, setCam, setSun, setShot };
  gallery(S, (sh) => { pick(S.plans.findIndex((p) => p.key === sh.plan)); setShot(sh); });
}
