#!/usr/bin/env node
/*
 * 캡스톤 폴더의 "일조 배치 최적화 대결.html"을 sunlight-layout/index.html로 옮깁니다.
 *
 * 원본은 Claude 아티팩트에서 쓰는 조각(fragment)이라 <!doctype>·<html>·<head>·<body>가 없습니다.
 * 아티팩트 화면에서는 claude.ai가 그 틀을 씌워 주지만, 파일을 그대로 웹에 올리면
 * 브라우저가 quirks mode(document.compatMode === "BackCompat")로 읽고,
 * quirks mode에서는 hidden 속성이 먹지 않아 12개 페이지가 한꺼번에 보입니다.
 * 그래서 여기서 표준 문서 틀을 입혀 저장합니다.
 *
 * 사용법: node tools/sync-sunlight.js [원본경로] [딸린 파일 폴더]
 *   원본경로는 캡스톤 폴더의 조각 html이나, claude.ai 아티팩트에서 받은 index.html(틀 포함) 둘 다 됩니다.
 *   딸린 파일 폴더 기본값: 원본 옆의 data/experiment_report/
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const src = process.argv[2] || path.resolve(root, "../캡스톤/일조 배치 최적화 대결.html");
const dest = path.join(root, "sunlight-layout", "index.html");

let raw = fs.readFileSync(src, "utf8");
if (/<!doctype/i.test(raw)) {
  // claude.ai에서 받은 아티팩트 index.html은 claude.ai가 씌운 틀(<!doctype>…<body>)에 원본 조각이 들어 있습니다.
  // 그 틀을 벗겨 원본 조각만 꺼내 씁니다.
  const b = raw.search(/<body[^>]*>/i), e = raw.lastIndexOf("</body>");
  const inner = b < 0 || e < 0 ? "" : raw.slice(raw.indexOf(">", b) + 1, e);
  if (/<!doctype|<\/?(html|head|body)\b/i.test(inner) || !/<title>/i.test(inner)) {
    console.error("doctype이 있는데 claude.ai 아티팩트 틀 모양이 아닙니다. 이 스크립트를 손봐야 합니다: " + src);
    process.exit(1);
  }
  raw = inner.trim() + "\n";
}
const marker = '<div class="shell">';
const cut = raw.indexOf(marker);
if (cut < 0) {
  console.error('원본에서 \'<div class="shell">\'을 찾지 못했습니다. 구조가 바뀐 것 같습니다: ' + src);
  process.exit(1);
}
const headPart = raw.slice(0, cut).trim();   // title · meta · 폰트 link · style
const bodyPart = raw.slice(cut).trim();      // 본문과 스크립트

const out = [
  "<!doctype html>",
  '<html lang="ko">',
  "<head>",
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  "<!-- 이 파일은 tools/sync-sunlight.js가 만듭니다. 직접 고치지 말고 캡스톤 폴더의 원본을 고친 뒤 다시 돌리세요. -->",
  "<style>[hidden]{display:none!important}</style>",
  "<noscript><style>",
  "/* 스크립트가 막힌 환경(예: HTML 파일을 그대로 올린 노션)에서는 사이드바가 동작하지 못하니 전부 펼쳐 둡니다. */",
  ".page[hidden]{display:grid!important}",
  "</style></noscript>",
  headPart,
  "</head>",
  "<body>",
  bodyPart,
  "</body>",
  "</html>",
  ""
].join("\n");

fs.writeFileSync(dest, out);
console.log("원본 " + raw.length + "B → " + dest + " " + out.length + "B");

/*
 * 페이지가 상대 경로로 부르는 파일(배치도 PNG, 3D 비교 탭의 viewer3d/*)도 함께 옮깁니다.
 * 아티팩트에서는 이 파일들을 따로 올려 두지만 원본 html 옆에는 없고,
 * 캡스톤 폴더의 data/experiment_report/ 아래에 있습니다.
 * 페이지의 src·href·import("./…")를 찾고, 옮긴 .js 안에서 다시 부르는 "폴더/파일" 문자열도 따라갑니다.
 * renders/ 는 viewer3d.js가 HEAD로 있는지만 보고 없으면 건너뛰는 선택 파일이라 옮기지 않습니다.
 */
const assetRoot = process.argv[3] || path.resolve(path.dirname(src), "data", "experiment_report");
const destDir = path.dirname(dest);
const isRel = (p) => p && !/^(https?:|data:|mailto:|#|\/\/)/i.test(p) && !p.startsWith("/");
const queue = [];
for (const m of raw.matchAll(/\b(?:src|href)="([^"#?]+)"/g)) if (isRel(m[1])) queue.push(m[1]);
for (const m of raw.matchAll(/import\(\s*["'`](\.\/[^"'`]+)["'`]/g)) queue.push(m[1]);
const seen = new Set();
let copied = 0, bytes = 0;
while (queue.length) {
  const rel = queue.shift().replace(/^\.\//, "");
  if (seen.has(rel)) continue;
  seen.add(rel);
  const from = path.join(assetRoot, rel);
  if (!fs.existsSync(from)) {
    console.error("페이지가 부르는 파일을 찾지 못했습니다: " + rel + " (찾은 곳: " + assetRoot + ")");
    process.exit(1);
  }
  const to = path.join(destDir, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied++; bytes += fs.statSync(from).size;
  if (rel.endsWith(".js")) {
    const js = fs.readFileSync(from, "utf8");
    for (const m of js.matchAll(/["'`]([\w-]+\/[\w.-]+\.(?:js|json|png|jpg|svg))["'`]/g)) {
      if (!m[1].startsWith("renders/")) queue.push(m[1]);
    }
  }
}
console.log("딸린 파일 " + copied + "개 " + (bytes / 1048576).toFixed(1) + "MB → " + destDir);
