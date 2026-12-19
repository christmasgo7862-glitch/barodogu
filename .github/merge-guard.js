// 바로도구함 자동 수정 반영 전 안전 점검 — 제작 최은영
// 오류 기록(누구나 써 넣을 수 있는 글)을 바탕으로 만든 수정이라서, 실제 도구에 합치기 전에
// 보안에 닿는 변경이 섞였는지 기계로 한 번 더 확인한다. 하나라도 걸리면 합치지 않는다.
'use strict';
const { execFileSync } = require('child_process');

function git(args, cwd) { return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 }).toString(); }
function show(dir, rev, p) { try { return git(['show', rev + ':' + p], dir); } catch (e) { return null; } }

// 자동 수정으로 바꾸면 안 되는 파일 (사람이 직접 확인해야 하는 곳)
const BLOCK_PATH = [
  [/^\.github\//, '자동 작업 설정(.github)'],
  [/^firestore\.rules$/, '서버 권한 규칙(firestore.rules)'],
  [/(^|\/)bd-gate\.js$/, '회원 확인 파일(bd-gate.js)'],
  [/^lib\//, '공용 라이브러리(lib)'],
  [/^CNAME$/, '사이트 주소(CNAME)'],
  [/\.(xlsm|js|mjs|cjs|sh|ps1|bat|cmd|vbs|exe|yml|yaml)$/i, '실행 파일·매크로']
];
const ALLOW_EXT = /\.(html?|json|md|txt|css|xlsx|png|jpe?g|svg|webp|pdf)$/i;

function hosts(s) {
  const out = new Set();
  const re = /https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi; let m;
  while ((m = re.exec(s))) out.add(m[1].toLowerCase());
  return out;
}
function csps(s) { return (s.match(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi) || []).map(x => x.replace(/\s+/g, ' ').trim()).sort(); }
function count(s, re) { return (s.match(re) || []).length; }

// 반환: 문제가 없으면 null, 있으면 사람이 읽을 이유 한 줄
function check(dir, baseRev, newRev) {
  let base;
  try { base = git(['merge-base', baseRev, newRev], dir).trim(); }
  catch (e) {
    try { git(['fetch', '--quiet', '--unshallow', 'origin'], dir); } catch (e2) {}
    try { base = git(['merge-base', baseRev, newRev], dir).trim(); } catch (e3) { return '비교 기준(merge-base)을 찾지 못함'; }
  }
  const lines = git(['diff', '--name-status', '--no-renames', base, newRev], dir).split('\n').filter(Boolean);
  if (!lines.length) return '바뀐 파일이 없음';
  const why = [];
  for (const ln of lines) {
    const [st, p] = ln.split('\t');
    if (st === 'D') { why.push('파일 삭제: ' + p); continue; }
    const blk = BLOCK_PATH.find(([re]) => re.test(p));
    if (blk) { why.push(blk[1] + ' 변경: ' + p); continue; }
    if (!ALLOW_EXT.test(p)) { why.push('허용하지 않는 파일 종류: ' + p); continue; }
    const neu = show(dir, newRev, p), old = show(dir, base, p);
    if (neu === null) continue;
    if (/\.html?$/i.test(p)) {
      if (old === null) { why.push('새 화면 파일 추가: ' + p); continue; }
      const oc = csps(old), nc = csps(neu);
      if (!oc.length) { why.push('보안 설정(CSP)이 없는 화면(첫 화면·관리자 화면 등)은 자동 수정 금지: ' + p); continue; }
      if (JSON.stringify(oc) !== JSON.stringify(nc)) why.push('보안 설정(CSP) 변경·삭제: ' + p);
      if (count(neu, /bd-gate\.js/g) < count(old, /bd-gate\.js/g)) why.push('회원 확인(bd-gate) 삭제: ' + p);
      if (count(neu, /<base\b/gi) > count(old, /<base\b/gi)) why.push('<base> 태그 추가: ' + p);
      if (count(neu, /http-equiv=["']?refresh/gi) > count(old, /http-equiv=["']?refresh/gi)) why.push('자동 이동(refresh) 추가: ' + p);
    }
    if (/\.(html?|json|md|txt|css|svg)$/i.test(p)) {
      const oh = old === null ? new Set() : hosts(old);
      const nh = [...hosts(neu)].filter(h => !oh.has(h));
      if (nh.length) why.push('새 바깥 주소 ' + nh.slice(0, 3).join(', ') + ': ' + p);
    }
  }
  return why.length ? why.slice(0, 4).join(' / ').slice(0, 280) : null;
}

module.exports = { check };
