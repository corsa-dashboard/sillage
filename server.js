/* SILLAGE ・ 店に置く台
 *
 * この1本だけで動く。入れるものは何もない。
 *   node server.js
 *
 * やっていることは3つだけ。
 *   1. 画面（index.html）を配る
 *   2. 端末から届いた「起きたこと」を、届いた順に並べて持つ
 *   3. その並びを端末に返す
 *
 * 中身の意味は見ない。合計も来店回数も、端末が並びから計算する。
 * 並べる順をここで決めるので、2台が同時に打っても消えない。
 *
 * 客の名前も金額も、この建物から出ない。外のサーバーは使っていない。
 */
'use strict';
const http = require('http');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

const DIR  = __dirname;
const FILE = path.join(DIR, '今夜の記録.json');
const PORT = Number(process.env.PORT) || 8080;

// ── 起きたことの並び ──────────────────────────────
let log = [];
let day = null;
try {
  const box = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  log = box.log || [];
  day = box.day || null;
} catch (e) { /* 初めての夜 */ }

// 書き損じで一晩を失わないよう、別名で書いてから置き換える
let saving = false, again = false;
function save() {
  if (saving) { again = true; return; }
  saving = true;
  const tmp = FILE + '.tmp';
  fs.writeFile(tmp, JSON.stringify({ day: day, saved: stamp(), log: log }), (err) => {
    if (!err) { try { fs.renameSync(tmp, FILE); } catch (e) {} }
    saving = false;
    if (again) { again = false; save(); }
  });
}

// ── 誰がつないでいるか ────────────────────────────
const seen = {};                       // 端末 → 最後に声をかけてきた時刻
function here() {
  const now = Date.now();
  let n = 0;
  for (const k in seen) {
    if (now - seen[k] < 20000) n++; else delete seen[k];
  }
  return n;
}

function clock() {
  const d = new Date();
  return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}
function stamp() {
  const d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)
       + ' ' + clock();
}
// 営業は20:00→翌5:00。朝5時より前は前の日の営業として数える
function nightOf() {
  const d = new Date();
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

// ── 配るもの ─────────────────────────────────────
const TYPE = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

function send(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(s)
  });
  res.end(s);
}

function body(req, done) {
  let s = '', over = false;
  req.on('data', (c) => {
    s += c;
    if (s.length > 2e6) { over = true; req.destroy(); }   // 一夜の量をはるかに超えている
  });
  req.on('end', () => {
    if (over) return done(null);
    try { done(JSON.parse(s || '{}')); } catch (e) { done(null); }
  });
  req.on('error', () => done(null));
}

const BOX = (os.hostname() || '店の台').replace(/\.local$/, '');

// 店のwifiでの住所。画面にそのまま出すので、キャストはこれを携帯に入れる
function lan() {
  const n = os.networkInterfaces();
  const out = [];
  for (const k in n) for (const a of n[k]) {
    if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}
const ADDR = lan().length ? 'http://' + lan()[0] + ':' + PORT : null;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;

  // ── 並びを渡す ──
  if (p === '/log' && req.method === 'GET') {
    const me = u.searchParams.get('me');
    if (me) seen[me] = Date.now();
    const since = Math.max(0, Math.min(log.length, Number(u.searchParams.get('since')) || 0));
    return send(res, 200, { seq: log.length, acts: log.slice(since), box: BOX, addr: ADDR, here: here() });
  }

  // ── 受け取って、返す。端末との行き来はこの1本だけ ──
  // 送信と受信を別々にすると、行き違いで記録が飛ぶ。1往復にまとめて防ぐ
  if (p === '/log/sync' && req.method === 'POST') {
    return body(req, (b) => {
      if (!b || !Array.isArray(b.acts)) return send(res, 400, { err: '読めません' });
      if (b.me) seen[b.me] = Date.now();
      const now = clock();
      for (const a of b.acts) {
        if (!a || typeof a.t !== 'string') continue;
        if (!day) day = nightOf();
        a.at = now;                      // 時刻は店の時計で1本にそろえる
        a.dev = b.me || null;
        log.push(a);
      }
      if (b.acts.length) save();
      const since = Math.max(0, Math.min(log.length, Number(b.since) || 0));
      send(res, 200, { seq: log.length, since: since, acts: log.slice(since),
                       box: BOX, addr: ADDR, here: here() });
    });
  }

  // ── 最初に戻す ──
  if (p === '/log/clear' && req.method === 'POST') {
    return body(req, (b) => {
      if (b && b.me) seen[b.me] = Date.now();
      log = []; day = nightOf(); save();
      send(res, 200, { seq: 0, acts: [], box: BOX, addr: ADDR, here: here() });
    });
  }

  // ── 画面を配る ──
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { err: '' });
  let name = decodeURIComponent(p) === '/' ? '/index.html' : decodeURIComponent(p);
  const file = path.join(DIR, name);
  if (!file.startsWith(DIR + path.sep)) return send(res, 403, { err: '' });  // 外には出さない
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { err: 'ありません' });
    res.writeHead(200, {
      'Content-Type': TYPE[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': buf.length
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
});

// ── 住所を大きく出す ─────────────────────────────
server.listen(PORT, () => {
  const ips = lan();
  const line = '─'.repeat(46);
  console.log('');
  console.log('  SILLAGE ・ 店の台が動いています');
  console.log('  ' + line);
  if (ips.length) {
    console.log('');
    console.log('  キャストの携帯で、この住所を開いてください');
    console.log('');
    ips.forEach((ip) => console.log('      http://' + ip + ':' + PORT));
    console.log('');
    console.log('  （店のwifiにつながっている端末だけ開けます）');
  } else {
    console.log('  wifiにつながっていません');
  }
  console.log('  ' + line);
  console.log('  この台で見る     http://localhost:' + PORT);
  console.log('  記録の置き場     ' + FILE);
  console.log('  今あるぶん       ' + log.length + '件' + (day ? '（' + day + 'の営業）' : ''));
  console.log('  止めるとき       この画面で control を押しながら C');
  console.log('');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log('');
    console.log('  ' + PORT + '番はもう使われています。すでに台が動いているかもしれません。');
    console.log('  別の番号で動かすなら  PORT=8081 node server.js');
    console.log('');
  } else {
    console.log('  動きませんでした: ' + e.message);
  }
  process.exit(1);
});

process.on('SIGINT', () => {
  save();
  console.log('\n  台を止めました。記録は ' + FILE + ' に残っています。\n');
  process.exit(0);
});
