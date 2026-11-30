/* 실사형 3D 뷰어 핵심 (아티팩트 3D 탭과 발표본이 같이 씀). 일반 스크립트라 file:// 에서도 실림.
   모형은 Blender 장면(blender/build_scene.py)에서 뽑은 glb, 수치·세대·시각은 scene.json(엔진 값).
   좌표: 엔진 (x 동, y 북, z 위) → three (X = x - cx, Y = z, Z = -(y - cy)).
   그림자·햇빛은 보여 주기용이다. 일조 판정은 scene.json 의 엔진 값만 쓴다.

   쓰는 법:
     const v = await RealView.create({ THREE, OrbitControls, GLTFLoader, MeshoptDecoder, Sky },
                                     { canvas, stage, S, glb: ArrayBuffer, onPick(k) {} });
     v.setPlan(i); v.setSun(i); v.setCam("air" | "sky" | "w0" | "w1" | "w2"); v.setShot(shot); v.resize(); */
(function () {
  "use strict";
  var EYE_OUT = 0.0, EYE_UP = 0.0, WIN_VFOV = 50;   // export_3d.py 와 같은 값: 눈 = 엔진 M3 측정점

  async function create(D, o) {
    var THREE = D.THREE, S = o.S, canvas = o.canvas, stage = o.stage;
    var cx = S.center[0], cy = S.center[1];
    var P = function (x, y, z) { return new THREE.Vector3(x - cx, z || 0, -(y - cy)); };
    var dirOf = function (yawDeg, pitchDeg) {   // 방위(북쪽에서 시계 방향)·올려봄 → three 방향
      var a = THREE.MathUtils.degToRad(yawDeg), p = THREE.MathUtils.degToRad(pitchDeg);
      return new THREE.Vector3(Math.sin(a) * Math.cos(p), Math.sin(p), -Math.cos(a) * Math.cos(p));
    };

    // ---------- 렌더러
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.62;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;          // 해·안이 바뀔 때만 그림자를 다시 그림 (약한 GPU 배려)
    var maxTex = renderer.capabilities.maxTextureSize;
    var quality = { pr: 1.5, shadow: maxTex >= 4096 ? 4096 : 2048 };

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xc9d3dc, 700, 4200);
    var camera = new THREE.PerspectiveCamera(42, 1, 0.3, 9000);
    var controls = new D.OrbitControls(camera, canvas);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.enableDamping = false;
    controls.addEventListener("change", function () { render(); });

    // ---------- 하늘 (Preetham) + 하늘로 만든 환경광 (유리·물 반사)
    var sky = new D.Sky();
    sky.scale.setScalar(8000);
    scene.add(sky);
    var envSky = new D.Sky();
    envSky.scale.setScalar(8000);
    var envScene = new THREE.Scene();
    envScene.add(envSky);
    [sky, envSky].forEach(function (s) {
      var u = s.material.uniforms;
      u.turbidity.value = 5.5; u.rayleigh.value = 1.3; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.82;
    });
    var pmrem = new THREE.PMREMGenerator(renderer);
    var envRT = null;

    // 해 번짐: 하늘 원반이 작아 잘 안 보이므로 멀리 둔 빛 번짐 그림. 깊이 검사를 켜 두어 앞 동에 가리면 안 보임
    function glowTex(stops) {
      var c = document.createElement("canvas"); c.width = c.height = 256;
      var g = c.getContext("2d"), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      stops.forEach(function (st) { r.addColorStop(st[0], st[1]); });
      g.fillStyle = r; g.fillRect(0, 0, 256, 256);
      var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    }
    function sprite(stops, size) {
      var m = new THREE.SpriteMaterial({ map: glowTex(stops), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, transparent: true });
      var sp = new THREE.Sprite(m); sp.scale.setScalar(size); sp.renderOrder = 10; scene.add(sp); return sp;
    }
    // 원반(약 2.5°, 아주 밝음)과 옅은 번짐(약 9°) 두 겹
    var glowCore = sprite([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,245,1)"], [0.6, "rgba(255,245,220,0.6)"], [1, "rgba(255,235,200,0)"]], 150);
    var sunDir = new THREE.Vector3(0, 1, 0);
    var glowHalo = sprite([[0, "rgba(255,240,210,0.45)"], [0.3, "rgba(255,230,190,0.18)"], [1, "rgba(255,220,170,0)"]], 560);

    var hemi = new THREE.HemisphereLight(0xdfe8f2, 0x6d6a60, 0.35);
    scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadow, quality.shadow);
    Object.assign(sun.shadow.camera, { left: -360, right: 360, top: 360, bottom: -360, near: 10, far: 4000 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.5;
    scene.add(sun, sun.target);

    // ---------- glb 읽기
    var loader = new D.GLTFLoader();
    loader.setMeshoptDecoder(D.MeshoptDecoder);
    var gltf = await new Promise(function (res, rej) { loader.parse(o.glb, "", res, rej); });
    var root = gltf.scene;
    scene.add(root);
    var byName = {};
    root.traverse(function (n) { byName[n.name] = n; });
    root.traverse(function (n) {
      if (!n.isMesh) return;
      var nm = (n.parent && n.parent.name) || n.name;
      var key = n.name + " " + nm;
      n.material.envMapIntensity = 0.9;
      if (/_bld|env_ctx/.test(key)) { n.castShadow = true; n.receiveShadow = true; }
      else if (/env_far/.test(key)) { n.castShadow = false; n.receiveShadow = false; }
      else { n.receiveShadow = true; }
      n.matrixAutoUpdate = false; n.updateMatrix();
    });

    // 나무: 원형(proto_*)을 인스턴스로 다시 배치 (Blender 렌더와 같은 위치·크기·회전)
    var protos = ["proto_pine", "proto_bare"].map(function (nm) {
      var g = byName[nm], parts = [];
      if (!g) return parts;
      g.visible = false;
      g.traverse(function (m) { if (m.isMesh) parts.push(m); });
      return parts;
    });
    var M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    function forest(list, cast) {
      var grp = new THREE.Group();
      [0, 1].forEach(function (kind) {
        var pts = list.filter(function (t) { return t[3] === kind; });
        if (!pts.length) return;
        protos[kind].forEach(function (m) {
          var im = new THREE.InstancedMesh(m.geometry, m.material, pts.length);
          pts.forEach(function (t, i) {
            V.set(t[0] - cx, 0, -(t[1] - cy)); Q.setFromAxisAngle(UP, t[4]); SC.setScalar(t[2]);
            im.setMatrixAt(i, M4.compose(V, Q, SC));
          });
          im.castShadow = cast; im.receiveShadow = false;
          im.frustumCulled = false;
          grp.add(im);
        });
      });
      scene.add(grp);
      return grp;
    }
    forest(S.park_trees || [], false);
    var planTrees = {};

    // ---------- 안 전환
    var plan = null, planIdx = -1, camMode = "air", tIdx = 24, shotNow = null;
    var markers = new THREE.Group();
    scene.add(markers);
    var mOk = new THREE.MeshBasicMaterial({ color: 0x2b7a4b }), mNo = new THREE.MeshBasicMaterial({ color: 0xb46400 });
    var ball = new THREE.SphereGeometry(2.0, 16, 12);
    function setPlan(i) {
      planIdx = i; plan = S.plans[i];
      S.plans.forEach(function (p, j) {
        var n = byName["plan_" + p.key];
        if (n) n.visible = j === i;
        if (planTrees[p.key]) planTrees[p.key].visible = j === i;
      });
      if (!planTrees[plan.key]) planTrees[plan.key] = forest(plan.trees || [], true);
      markers.clear();
      plan.units.forEach(function (u, k) {
        var s = new THREE.Mesh(ball, u.ok ? mOk : mNo);
        s.position.copy(P(u.x + u.nx * 2.6, u.y + u.ny * 2.6, u.z + 0.4));
        s.userData.unit = k;
        markers.add(s);
      });
      renderer.shadowMap.needsUpdate = true;
      if (camMode.charAt(0) === "w") setCam(camMode, true); else render();
    }

    // ---------- 해와 하늘
    function sunColor(alt) {   // 낮은 겨울 해는 노랗게 (Blender 렌더와 같은 근사)
      var t = Math.max(0, Math.min(1, (alt - 5) / 25));
      return new THREE.Color(1.0, 0.80 + 0.14 * t, 0.62 + 0.26 * t);
    }
    var envTimer = null;
    function updateEnv() {
      if (envRT) envRT.dispose();
      envRT = pmrem.fromScene(envScene, 0, 1, 9000);
      scene.environment = envRT.texture;
    }
    function setSun(i) {
      tIdx = i;
      var s = S.sun[i], alt = THREE.MathUtils.degToRad(s.alt), c = Math.cos(alt);
      var d = new THREE.Vector3(s.dx * c, Math.sin(alt), -s.dy * c).normalize();
      sky.material.uniforms.sunPosition.value.copy(d);
      envSky.material.uniforms.sunPosition.value.copy(d);
      sun.position.copy(d).multiplyScalar(1800);
      sunDir.copy(d);
      glowCore.visible = glowHalo.visible = s.alt > 0;
      sun.target.position.set(0, 0, 0);
      sun.color.copy(sunColor(s.alt));
      sun.intensity = s.alt > 0 ? 2.6 * Math.min(1, s.alt / 8) : 0;
      clearTimeout(envTimer);
      envTimer = setTimeout(function () { updateEnv(); render(); }, 60);   // 슬라이더를 끄는 동안은 환경광을 미룸
      renderer.shadowMap.needsUpdate = true;
      render();
    }

    // ---------- 시점
    function lookFrom(eye, dir, vfov) {
      camera.fov = vfov;
      camera.position.copy(eye);
      controls.target.copy(eye.clone().add(dir.multiplyScalar(0.05)));   // 거의 제자리에서 둘러봄
      controls.enableZoom = controls.enablePan = false;
      controls.minPolarAngle = 0.15; controls.maxPolarAngle = Math.PI - 0.15;   // 창가에서는 위(해)를 올려볼 수 있게
    }
    function setCam(mode, keep) {
      camMode = mode;
      if (!keep) shotNow = null;
      markers.children.forEach(function (m) { m.visible = true; });
      controls.enableZoom = controls.enablePan = true;
      controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI / 2 - 0.02;   // 바깥 시점은 땅 밑으로 못 내려가게
      if (mode === "air") {
        camera.fov = 40; camera.position.set(210, 260, 300); controls.target.set(0, 25, 0);
      } else if (mode === "sky") {
        camera.fov = 30; camera.position.copy(P(cx + 20, cy - 600, 45)); controls.target.copy(P(cx, cy, 50));
      } else {
        var k = +mode.slice(1), u = plan.units[k];
        var eye = P(u.x + u.nx * EYE_OUT, u.y + u.ny * EYE_OUT, u.z + EYE_UP);
        var yaw = THREE.MathUtils.radToDeg(Math.atan2(u.nx, u.ny)), pitch = 5, fov = WIN_VFOV;
        if (shotNow && shotNow.unit === k) { yaw = shotNow.yaw; pitch = shotNow.pitch; fov = shotNow.vfov; }
        lookFrom(eye, dirOf(yaw, pitch), fov);
        markers.children.forEach(function (m) { if (m.userData.unit === k) m.visible = false; });
      }
      camera.updateProjectionMatrix();
      controls.update();
      render();
    }
    // 렌더 시점: 그 세대 창에서 렌더와 같은 방향·시각 (안은 지금 안 그대로, 눈 위치는 지금 안의 같은 자리 세대)
    function setShot(sh) {
      shotNow = sh;
      setSun(sh.sun_i);
      setCam("w" + sh.unit, true);
    }

    // ---------- 고르기 (창 공을 누르면 그 창으로)
    var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), down = null;
    canvas.addEventListener("pointerdown", function (e) { down = [e.clientX, e.clientY]; });
    canvas.addEventListener("pointerup", function (e) {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      var r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var hit = ray.intersectObjects(markers.children.filter(function (m) { return m.visible; }))[0];
      if (hit && o.onPick) o.onPick(hit.object.userData.unit);
    });

    // ---------- 그리기 (필요할 때만) + 느리면 품질 낮춤
    var queued = false, times = [], lowered = false;
    function render() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        var t0 = performance.now();
        glowCore.position.copy(camera.position).addScaledVector(sunDir, 3500);   // 카메라에서 본 해 방향 그대로
        glowHalo.position.copy(glowCore.position);
        renderer.render(scene, camera);
        if (o.onFrame) o.onFrame();
        if (!lowered) {
          var gl = renderer.getContext(); gl.finish && gl.finish();
          times.push(performance.now() - t0);
          if (times.length >= 6) {
            var avg = times.slice(2).reduce(function (a, b) { return a + b; }, 0) / (times.length - 2);
            if (avg > 45) lower(); else if (times.length > 12) lowered = true;
          }
        }
      });
    }
    function lower() {   // 강의실 PC가 느릴 때: 해상도 배율 1, 그림자 2048
      lowered = true;
      quality.pr = 1; quality.shadow = 2048;
      sun.shadow.map && sun.shadow.map.dispose(); sun.shadow.map = null;
      sun.shadow.mapSize.set(2048, 2048);
      renderer.shadowMap.needsUpdate = true;
      resize();
    }
    function resize(scale) {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(quality.pr, (window.devicePixelRatio || 1) * (scale || 1)));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    }

    updateEnv();
    return {
      THREE: THREE, scene: scene, camera: camera, controls: controls, renderer: renderer,
      setPlan: setPlan, setSun: setSun, setCam: setCam, setShot: setShot, render: render, resize: resize,
      get plan() { return plan; }, get planIdx() { return planIdx; }, get camMode() { return camMode; },
      get tIdx() { return tIdx; }, get shot() { return shotNow; }, get lowered() { return lowered; },
    };
  }

  function b64ToBuffer(b64) {   // 발표본(file://)은 glb를 base64 스크립트로 싣는다
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }

  window.RealView = { create: create, b64ToBuffer: b64ToBuffer };
})();
