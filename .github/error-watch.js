// 바로도구함 오류 자동 처리 — 15분마다 실행 (GitHub Actions)
// 1) 새 오류를 묶어 「수정 요청(fixes)」으로 접수하고 비공개 저장소 barodogu-ops/queue 에 넘김 → Claude 예약 작업이 고침
// 2) Claude가 고친 결과(ready·need-info)를 오류 기록 화면에 보이게 옮김
// 3) 제작자가 오류 기록 화면에서 [반영 승인]을 누르면, 안전 점검(merge-guard.js)을 통과한 경우에만 실제 도구에 반영(merge)하고 오류를 처리 완료로 바꿈
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const guard = require('./merge-guard.js');

const OWNER = 'christmasgo7862-glitch';
const OPS = 'barodogu-ops';
const REPOS = ['barodogu', 'baroyeobi', 'barobong-hobong-pay', 'barogeunsok', 'baro-gyoyukbi', 'time-lecturer-pay', 'gongmu-insight-lab'];
const SA = process.env.SA, TOKEN = String(process.env.OPS_TOKEN || '').replace(/[\s\u200b\ufeff]+/g, '');

if (!SA) { console.log('::warning::FIREBASE_SERVICE_ACCOUNT 비밀값이 없어 건너뜁니다.'); process.exit(0); }
if (!TOKEN) { console.log('::warning::OPS_TOKEN 비밀값이 아직 없어 건너뜁니다. (설치 안내 2단계)'); process.exit(0); }
if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(TOKEN)) { console.log('::warning::OPS_TOKEN 비밀값 모양이 올바르지 않습니다(github_pat_로 시작하는 글자만 넣어야 함, 길이 ' + TOKEN.length + '자, 시작 ' + JSON.stringify(TOKEN.slice(0, 4)) + '). 토큰을 다시 복사해 비밀값을 고쳐 주세요.'); process.exit(0); }

const admin = require('firebase-admin');
const sa = JSON.parse(SA);
admin.initializeApp({ credential: admin.credential.cert(sa), projectId: sa.project_id });
const db = admin.firestore();
const TS = admin.firestore.FieldValue.serverTimestamp;

function git(args, cwd) { return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString(); }
function url(repo) { return process.env.GIT_BASE ? process.env.GIT_BASE + '/' + repo + '.git' : `https://x-access-token:${TOKEN}@github.com/${OWNER}/${repo}.git`; }
function clone(repo, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  git(['clone', '--quiet', '--depth', '50', url(repo), dir]);
  git(['config', 'user.name', 'barodogu-bot'], dir); git(['config', 'user.email', 'barodogu-bot@users.noreply.github.com'], dir);
}
function repoOf(tool) { return REPOS.includes(tool) && tool !== 'barodogu' ? tool : 'barodogu'; }
function norm(msg) { return String(msg || '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160); }
function browser(ua) { ua = ua || ''; return /Edg\//.test(ua) ? '엣지' : /Whale/.test(ua) ? '웨일' : /Chrome\//.test(ua) ? '크롬' : /Firefox/.test(ua) ? '파이어폭스' : /Safari/.test(ua) ? '사파리' : '기타'; }
const ts = v => (v && v.toDate ? v.toDate() : v ? new Date(v) : null);
const OPEN = ['new', 'working', 'ready', 'need-info', 'approved', 'merge-failed'];

(async () => {
  const W = '/tmp/ew'; fs.mkdirSync(W, { recursive: true });
  const opsDir = path.join(W, 'ops');
  try { clone(OPS, opsDir); } catch (e) { const why = String((e.stderr || e.message || '')).split(TOKEN).join('***').replace(/\s+/g, ' ').slice(0, 200); console.log('::warning::비공개 저장소 ' + OPS + '에 들어가지 못해 건너뜁니다. (설치 안내 1·2단계: 저장소 만들기, 토큰 권한) 원인: ' + why); return; }
  const qDir = path.join(opsDir, 'queue'); fs.mkdirSync(qDir, { recursive: true });
  let opsChanged = false;
  const writeQ = (id, obj) => { fs.writeFileSync(path.join(qDir, id + '.json'), JSON.stringify(obj, null, 2) + '\n'); opsChanged = true; };
  const readQ = id => { try { return JSON.parse(fs.readFileSync(path.join(qDir, id + '.json'), 'utf8')); } catch (e) { return null; } };

  // ── 1) 새 오류 접수 ──
  const since = new Date(Date.now() - 14 * 864e5);
  const es = await db.collection('errors').where('t', '>=', since).get();
  const groups = {};
  es.forEach(d => {
    const e = d.data(); if (e.done === true || e.ticket) return;
    const k = (e.tool || 'unknown') + '|' + (e.kind || '') + '|' + norm(e.msg);
    (groups[k] = groups[k] || []).push({ ref: d.ref, ...e });
  });
  for (const k of Object.keys(groups)) {
    const list = groups[k];
    let id = crypto.createHash('sha1').update(k).digest('hex').slice(0, 20);
    const fref = db.collection('fixes').doc(id), fsnap = await fref.get();
    if (fsnap.exists && !OPEN.includes(fsnap.data().status)) id = crypto.createHash('sha1').update(k + Date.now()).digest('hex').slice(0, 20);
    const ref = db.collection('fixes').doc(id), snap = await ref.get();
    const tool = list[0].tool || 'unknown', times = list.map(e => ts(e.t)).filter(Boolean).sort((a, b) => a - b);
    const msgs = [...new Set(list.map(e => e.msg))].slice(0, 5);
    const info = {
      id, tool, repo: repoOf(tool), kind: list[0].kind || '', ver: list[list.length - 1].ver || '',
      page: list[0].page || '', where: [...new Set(list.map(e => e.where).filter(Boolean))].join(', '),
      browsers: [...new Set(list.map(e => browser(e.ua)))].join(', '), msgs
    };
    if (!snap.exists) {
      await ref.set({ ...info, msg: msgs[0], count: list.length, first: times[0] || new Date(), last: times[times.length - 1] || new Date(), status: 'new', created: TS() });
      writeQ(id, { ...info, count: list.length, first: (times[0] || new Date()).toISOString(), last: (times[times.length - 1] || new Date()).toISOString(), status: 'new' });
      console.log('::notice::새 오류 접수 ' + id + ' ' + tool);
    } else {
      const old = snap.data();
      await ref.update({ count: (old.count || 0) + list.length, last: times[times.length - 1] || new Date(), msgs });
      const q = readQ(id); if (q) { q.count = (q.count || 0) + list.length; q.last = (times[times.length - 1] || new Date()).toISOString(); q.msgs = msgs; writeQ(id, q); }
    }
    const b = db.batch(); list.forEach(e => b.update(e.ref, { ticket: id })); await b.commit();
  }

  // ── 2) Claude가 남긴 결과를 화면으로 옮김 ──
  for (const f of fs.readdirSync(qDir).filter(n => n.endsWith('.json'))) {
    const q = readQ(f.replace(/\.json$/, '')); if (!q || !q.id) continue;
    if (!['working', 'ready', 'need-info'].includes(q.status)) continue;
    const ref = db.collection('fixes').doc(q.id), snap = await ref.get(); if (!snap.exists) continue;
    const cur = snap.data();
    if (['approved', 'merged', 'closed', 'rejected'].includes(cur.status)) continue;
    if (cur.status !== q.status || cur.report !== (q.report || '') || cur.branch !== (q.branch || '')) {
      await ref.update({ status: q.status, report: String(q.report || '').slice(0, 4000), branch: q.branch || '', repo: q.repo || cur.repo, updated: TS() });
      console.log('::notice::결과 반영 ' + q.id + ' → ' + q.status);
    }
  }

  // ── 3) 승인·거절 처리 ──
  const dec = await db.collection('fixes').where('status', 'in', ['approved', 'rejected']).get();
  for (const d of dec.docs) {
    const f = d.data(), repo = f.repo || 'barodogu', br = f.branch || '';
    const q = readQ(d.id) || { id: d.id };
    if (f.status === 'rejected') {
      if (br) { try { git(['push', url(repo), '--delete', br]); } catch (e) {} }
      await d.ref.update({ status: 'closed', closedAt: TS() });
      q.status = 'rejected'; writeQ(d.id, q); console.log('::notice::거절 처리 ' + d.id); continue;
    }
    if (!br) { await d.ref.update({ status: 'merge-failed', error: '고친 브랜치 이름이 없습니다.' }); continue; }
    if (!/^claude-fix\/[A-Za-z0-9._-]{1,60}$/.test(br) || !REPOS.includes(repo)) { await d.ref.update({ status: 'merge-failed', error: '브랜치 이름(claude-fix/…)이나 저장소 이름이 올바르지 않아 반영하지 않았습니다.' }); continue; }
    const dir = path.join(W, 'r-' + repo);
    try {
      clone(repo, dir);
      git(['fetch', '--quiet', 'origin', br], dir);
      const unsafe = guard.check(dir, 'HEAD', 'FETCH_HEAD');
      if (unsafe) {
        const why = '안전 점검에 걸려 반영하지 않았습니다 — ' + unsafe + ' (보안에 닿는 변경은 제작자가 직접 확인해 주세요)';
        await d.ref.update({ status: 'merge-failed', error: why.slice(0, 300) });
        q.status = 'merge-failed'; q.error = why.slice(0, 300); writeQ(d.id, q);
        console.log('::warning::안전 점검 차단 ' + d.id + ' ' + unsafe);
        continue;
      }
      git(['merge', '--no-ff', '-m', `오류 자동 수정 반영: ${f.tool} (제작자 승인)`, 'FETCH_HEAD'], dir);
      git(['push', '--quiet', 'origin', 'HEAD'], dir);
      try { git(['push', '--quiet', 'origin', '--delete', br], dir); } catch (e) {}
      await d.ref.update({ status: 'merged', mergedAt: TS() });
      const note = '🤖 Claude 수정 반영 (' + new Date().toISOString().slice(0, 10) + '): ' + String(f.report || '').split('\n')[0].slice(0, 120);
      const es2 = await db.collection('errors').where('ticket', '==', d.id).get();
      const b = db.batch(); es2.forEach(e => b.update(e.ref, { done: true, fixNote: note })); await b.commit();
      q.status = 'merged'; writeQ(d.id, q); console.log('::notice::반영 완료 ' + d.id + ' → ' + repo);
    } catch (e) {
      const msg = String(e.stderr || e.message || e).slice(0, 300).replace(TOKEN, '***');
      await d.ref.update({ status: 'merge-failed', error: msg });
      q.status = 'merge-failed'; q.error = msg; writeQ(d.id, q);
      console.log('::error::반영 실패 ' + d.id + ' ' + msg);
    }
  }

  if (opsChanged) {
    git(['add', '-A'], opsDir);
    try { git(['commit', '-q', '-m', '오류 접수·상태 갱신 ' + new Date().toISOString()], opsDir); git(['push', '--quiet', 'origin', 'HEAD'], opsDir); } catch (e) { console.log('::warning::ops 저장 실패 ' + String(e.message).replace(TOKEN, '***')); }
  }
})().catch(e => { console.error('::error::' + String(e.message || e).replace(TOKEN || '@@', '***')); process.exit(1); });
