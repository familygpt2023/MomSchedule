// 母の予定表（iPad常時表示用）サーバー — 依存パッケージなし、Node 20以上
// 読むもの : お母様のGoogleカレンダーの予定 と ToDo専用リスト「見守りめーる」
// 書くもの : ToDo専用リスト「見守りめーる」のタスクの「完了／未完了」だけ（題名や期限は変えない）
//
// 環境変数（Renderの Environment に設定する）:
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN  … auth-display.mjs が表示する値
//   ACCESS_KEY … 長い合言葉。URLの ?key= に付ける。違うとページもデータも見せない
//   MOCK=1     … 動作確認用のサンプルデータ（Googleには接続しない）

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MOCK = process.env.MOCK === '1';
const KEY = process.env.ACCESS_KEY || '';
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REFRESH = process.env.GOOGLE_REFRESH_TOKEN;
const LIST_TITLE = '見守りめーる';
const SCOPE_TASKS_WRITE = 'https://www.googleapis.com/auth/tasks';
const JST = 9 * 3600e3;
const DAY = 864e5;

if (!KEY || KEY.length < 16) {
  console.error('ACCESS_KEY（16文字以上の合言葉）が設定されていません。公開を防ぐため起動を中止します。');
  process.exit(1);
}
if (!MOCK && !(CLIENT_ID && CLIENT_SECRET && REFRESH)) {
  console.error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN が必要です。');
  process.exit(1);
}

/* ---------- 認証（トークンはメモリ内だけで更新） ---------- */

let access = null, accessExp = 0, grantedScope = '';
async function accessToken() {
  if (access && Date.now() < accessExp - 60e3) return access;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
      refresh_token: REFRESH, grant_type: 'refresh_token',
    }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error(`トークン更新に失敗 (${r.status}) ${j.error || ''}`);
  access = j.access_token;
  accessExp = Date.now() + (j.expires_in ?? 3600) * 1000;
  grantedScope = j.scope || grantedScope;
  return access;
}
async function google(url, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Google API ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? {} : r.json();
}
const canCheck = () => MOCK || grantedScope.split(/\s+/).includes(SCOPE_TASKS_WRITE);

/* ---------- データ作成 ---------- */

const jstMidnight = (now) => {
  const j = new Date(now.getTime() + JST); j.setUTCHours(0, 0, 0, 0);
  return new Date(j.getTime() - JST);
};

let listId = null;
async function managedListId() {
  if (listId) return listId;
  const lists = await google('https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100');
  listId = (lists.items || []).find((l) => l.title === LIST_TITLE)?.id || null;
  return listId;
}

async function fromGoogle() {
  const day0 = jstMidnight(new Date());
  const q = new URLSearchParams({
    timeMin: day0.toISOString(), timeMax: new Date(day0.getTime() + 8 * DAY).toISOString(),
    singleEvents: 'true', orderBy: 'startTime', maxResults: '100',
  });
  const ev = await google(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`);
  const events = (ev.items || []).filter((e) => e.status !== 'cancelled').map((e) => {
    const hidden = e.visibility === 'private' || e.visibility === 'confidential';
    return {
      id: e.id,
      title: hidden ? '予定あり' : (e.summary || '（題名なし）'),
      location: hidden ? '' : (e.location || ''),
      notes: hidden ? '' : String(e.description || '').replace(/<[^>]+>/g, ' ').trim().slice(0, 400),
      allDay: !!e.start?.date,
      start: e.start?.dateTime || e.start?.date,
      end: e.end?.dateTime || e.end?.date,
    };
  });

  let tasks = [];
  try {
    const id = await managedListId();
    if (id) {
      const t = await google(`https://tasks.googleapis.com/tasks/v1/lists/${id}/tasks?maxResults=100&showCompleted=true&showHidden=true`);
      tasks = (t.items || []).filter((x) => x.title).flatMap((x) => {
        const done = x.status === 'completed';
        if (done && !(x.completed && Date.parse(x.completed) >= day0.getTime())) return [];   // きょう完了したものだけ残す
        return [{ id: x.id, title: x.title, notes: x.notes || '', due: x.due ? x.due.slice(0, 10) : '', done }];
      });
    }
  } catch (e) { console.error('ToDo取得失敗:', e.message); }
  return { events, tasks };
}

// 動作確認用のサンプル
const mockTasks = [
  { id: 't1', title: '息子と寿司屋へ行く準備', notes: '', due: '', done: false },
  { id: 't2', title: '薬を飲む', notes: '朝と夜', due: '', done: false },
  { id: 't3', title: '洗濯物を取り込む', notes: '', due: '', done: true },
];
function sample() {
  const d0 = jstMidnight(new Date()).getTime();
  const at = (days, h, m = 0) => new Date(d0 + days * DAY + (h * 60 + m) * 60e3).toISOString();
  const date = (days) => new Date(d0 + JST + days * DAY).toISOString().slice(0, 10);
  return {
    events: [
      { id: 'a', title: '体操教室', location: '公民館', notes: '動きやすい服で。タオルを持っていく。', allDay: false, start: at(0, 9), end: at(0, 10, 30) },
      { id: 'b', title: 'かかりつけ医の電話予約', location: '', notes: '保険証を手元に置いておく。', allDay: false, start: at(0, 14), end: at(0, 14, 30) },
      { id: 'c', title: '息子と寿司屋へ', location: '駅前の寿司屋', notes: '17時に迎えに来る。', allDay: false, start: at(0, 17), end: at(0, 19) },
      { id: 'd', title: '燃えるごみの日', location: '', notes: '', allDay: true, start: date(1), end: date(2) },
      { id: 'e', title: '歯医者', location: '田中歯科', notes: '', allDay: false, start: at(1, 10, 30), end: at(1, 11, 30) },
      { id: 'f', title: '孫が遊びに来る', location: '', notes: '', allDay: false, start: at(3, 13), end: at(3, 16) },
      { id: 'g', title: '町内会の集まり', location: '集会所', notes: '', allDay: false, start: at(5, 10), end: at(5, 11, 30) },
    ],
    tasks: mockTasks.map((t) => ({ ...t })),
  };
}

let cache = null, cacheAt = 0, inflight = null, lastError = '';
async function getData(force = false) {
  if (!force && cache && Date.now() - cacheAt < 60e3) return { ...cache, canCheck: canCheck(), stale: false };
  if (!inflight) {
    const refresh = async () => {
      try {
        const d = MOCK ? sample() : await fromGoogle();
        cache = { ...d, updated: new Date().toISOString() };
        cacheAt = Date.now(); lastError = '';
      } catch (e) { lastError = e.message; console.error(new Date().toISOString(), e.message); }
    };
    inflight = refresh().finally(() => { inflight = null; });   // 同時に何度も取りに行かない
  }
  await inflight;
  if (!cache) throw new Error(lastError || 'データを取得できません');
  return { ...cache, canCheck: canCheck(), stale: !!lastError };
}

// ToDoの完了／未完了だけを変える（専用リストの中のタスクに限る）
async function setTaskDone(id, done) {
  if (MOCK) {
    const t = mockTasks.find((x) => x.id === id);
    if (!t) throw Object.assign(new Error('見つかりません'), { status: 404 });
    t.done = done;
    return;
  }
  if (!canCheck()) await accessToken();
  if (!canCheck()) throw Object.assign(new Error('チェックの権限がありません（認証をやり直してください）'), { status: 403 });
  const lid = await managedListId();
  if (!lid) throw Object.assign(new Error('専用リストがありません'), { status: 404 });
  await google(`https://tasks.googleapis.com/tasks/v1/lists/${lid}/tasks/${encodeURIComponent(id)}`, 'PATCH',
    done ? { status: 'completed' } : { status: 'needsAction', completed: null });
}

/* ---------- HTTP ---------- */

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const keyOk = (k) => crypto.timingSafeEqual(sha(k || ''), sha(KEY));
const HTML = fs.readFileSync(path.join(HERE, 'index.html'));
const SUB_PAGES = { '/sudoku': fs.readFileSync(path.join(HERE, 'sudoku.html')), '/log': fs.readFileSync(path.join(HERE, 'log.html')) };
const RECORDS_JS = fs.readFileSync(path.join(HERE, 'records.js'));
const VERSION = crypto.createHash('sha256').update(HTML).update(SUB_PAGES['/sudoku']).update(SUB_PAGES['/log']).update(RECORDS_JS).digest('hex').slice(0, 12);   // ページの版。新しい版を出すと変わる（画面側はこれを見て読み込み直す）
/* ---------- できたことのお知らせメール ----------
   くすり（朝・夜・寝る前）・体重・血圧・数独の完成・「やること」のチェックが記録されたら、
   3分のあいだ新しい記録がなければ、まとめて1通送る（続けて記録したときに、何通も届かないように）。
   10時になっても朝のくすり・体重・血圧がそろっていなければ、足りない分を書いて1通だけ送る。
   送ったものは記録の mailed に印を付け、同じことを二度送らない（サーバーが再起動しても、iPadが印を持っている）。
   送信は Google Apps Script のウェブアプリ（apps-script/Code.gs）に、HTTPSで件名と本文を送るだけ。
   宛先はスクリプト側に固定してあるので、パスワードや鍵はいらない。RenderのFreeはSMTPが使えないため、この方式にしている。
   環境変数: MAIL_URL（ウェブアプリのURL。https://script.google.com/macros/s/…/exec）/ MAIL_DRY=1（送らず画面ログだけ） */
const MAIL_URL = (process.env.MAIL_URL || '').trim().split(/\s+/)[0];   // 前後の空白や、URLが2つ並んで入っていても、最初の1つだけ使う
const MAIL_DRY = process.env.MAIL_DRY === '1';
const mailReady = () => MAIL_DRY || /^https:\/\/script\.google\.com\//.test(MAIL_URL);
async function sendMail(subject, text) {
  if (MAIL_DRY) { console.log('[MAIL_DRY]', subject, '\n' + text); return; }
  // Apps Script は結果を別のアドレスへ転送して返す。fetch は自動で追いかける
  const r = await fetch(MAIL_URL, {
    method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(30e3),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ subject, text }),
  });
  const body = await r.text();
  let j = null; try { j = JSON.parse(body); } catch { /* HTMLのエラー画面など */ }
  if (!r.ok || !j || j.ok !== true) {
    // Googleの画面(HTML)が返ったときは、URLか公開設定がちがう。原因を探せるよう、返事の場所と、設定したURLの長さ・末尾を添える
    let where = ''; try { const u = new URL(r.url); where = u.host + u.pathname.slice(0, 24); } catch { /* ignore */ }
    const plain = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = ((body.match(/<title>([^<]{0,80})/i) || [])[1] || '') + ' | ' + plain.slice(0, 220);
    const why = j && j.error ? j.error : `Apps Scriptが想定外の画面を返しました「${title}」（${r.headers.get('content-type') || ''}）`;
    throw new Error(`メール送信に失敗 (${r.status}) ${why}［返事の場所 ${where}／設定したURLの長さ ${MAIL_URL.length}・末尾 ${MAIL_URL.slice(-6)}］`);
  }
}
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const SETTLE = 3 * 60e3, LATE_HOUR = 10, LATE_END = 13, QUIET = 10 * 60e3;
const jstDate = (ms = Date.now()) => new Date(ms + JST);
const hm = (ts) => { const d = jstDate(ts); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const dayLabelJa = (date) => { const d = new Date(date + 'T00:00:00Z'); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WD[d.getUTCDay()]}）`; };
const MED_NAMES = [['morning', '朝のくすり'], ['night', '夜のくすり'], ['bed', '寝る前のくすり']];

function prevWeight(date) {
  for (const k of Object.keys(records).sort().reverse()) if (k < date && records[k].weight) return records[k].weight.v;
  return null;
}
// その日に「できた」ことの一覧（at＝できた時刻）
function completions(date) {
  const r = records[date] || {}, out = [];
  for (const [k, label] of MED_NAMES) if (r.meds?.[k]) out.push({ key: 'med:' + k, at: r.meds[k], label, detail: `のみました（${hm(r.meds[k])}）` });
  if (r.weight) {
    const p = prevWeight(date), diff = p != null ? `　前回より ${r.weight.v - p >= 0 ? '+' : ''}${(r.weight.v - p).toFixed(1)}kg` : '';
    out.push({ key: 'weight', at: r.weight.at, label: '体重', detail: `${r.weight.v}kg${diff}（${hm(r.weight.at)}）` });
  }
  if (r.bp) out.push({ key: 'bp', at: r.bp.at, label: '血圧', detail: `${r.bp.sys}/${r.bp.dia}${r.bp.pulse ? `　脈拍${r.bp.pulse}` : ''}（${hm(r.bp.at)}）` });
  if (r.sudoku?.done) {
    const s = r.sudoku;
    out.push({ key: 'sudoku', at: s.doneAt || r.u || 0, label: '数独', detail: `完成（レベル${(s.level | 0) + 1}・${mmss(s.elapsed | 0)}・ヒント${s.hints | 0}回）` });
  }
  for (const [id, t] of Object.entries(r.mailed?.todos || {})) if (!t.undone) out.push({ key: 'todo:' + id, at: t.at, label: `やること「${t.title}」`, detail: 'おわりました' });
  return out;
}
function statusLines(date) {
  const r = records[date] || {}, lines = [];
  for (const [k, label] of MED_NAMES) lines.push(`${label}：${r.meds?.[k] ? `のみました（${hm(r.meds[k])}）` : 'まだ'}`);
  lines.push(`体重：${r.weight ? `${r.weight.v}kg（${hm(r.weight.at)}）` : 'まだ'}`);
  lines.push(`血圧：${r.bp ? `${r.bp.sys}/${r.bp.dia}${r.bp.pulse ? `　脈拍${r.bp.pulse}` : ''}（${hm(r.bp.at)}）` : 'まだ'}`);
  lines.push(`数独：${r.sudoku?.done ? '完成' : r.sudoku?.filled > 0 ? '途中' : 'まだ'}`);
  return lines.join('\n');
}
function doneMail(date, fresh) {
  const labels = fresh.map((c) => c.label).join('・');
  return {
    subject: `【母のきろく】${labels}が おわりました`.slice(0, 110),
    text: `${dayLabelJa(date)}\n\nいま おわったこと\n${fresh.map((c) => `・${c.label}：${c.detail}`).join('\n')}\n\nきょうのようす（${hm(Date.now())}ごろ）\n${statusLines(date)}\n`,
  };
}
function lateMail(date, missing) {
  return {
    subject: `【母のきろく】${missing.join('・')} が まだです`,
    text: `${dayLabelJa(date)}\n\n${LATE_HOUR}時になりましたが、まだ記録がないものがあります。\n・${missing.join('\n・')}\n声をかけてみてください。\n\nきょうのようす（${hm(Date.now())}ごろ）\n${statusLines(date)}\n`,
  };
}
// サーバーが持つ印（mailed）を、iPadから届いた記録とあわせる（サーバー側を優先して、足し合わせる）
function mergeMailed(server, incoming) {
  if (!server) return incoming;
  if (!incoming) return server;
  return { ...incoming, ...server, items: { ...(incoming.items || {}), ...(server.items || {}) }, todos: { ...(incoming.todos || {}), ...(server.todos || {}) }, late: server.late || incoming.late };
}
// 「やること」のチェックを、お知らせの対象として覚える（外すときは、取り消しの印だけ付ける）
function noteTask(id, done) {
  const date = jstDate().toISOString().slice(0, 10);
  const title = (cache?.tasks || []).find((t) => t.id === id)?.title;
  const rec = (records[date] ||= { date, meds: {} });
  const todos = ((rec.mailed ||= {}).todos ||= {});
  if (done) todos[id] = { title: title || todos[id]?.title || 'やること', at: Date.now() };
  else if (todos[id]) todos[id] = { ...todos[id], undone: true };
  persistRecords();
}

let firstSyncAt = 0, sending = false, nextTry = 0;
async function checkMail() {
  if (!mailReady() || sending || Date.now() < nextTry) return;
  const j = jstDate(), date = j.toISOString().slice(0, 10), m = records[date]?.mailed || {};
  const fresh = completions(date).filter((c) => !m.items?.[c.key]);
  let mail = null, mark = null;
  if (fresh.length) {
    if (Date.now() - Math.max(...fresh.map((c) => c.at)) <= SETTLE) return;   // 続けて記録しているあいだは待つ
    mail = doneMail(date, fresh);
    mark = (mm) => { mm.items = { ...(mm.items || {}), ...Object.fromEntries(fresh.map((c) => [c.key, Date.now()])) }; };
  } else {
    // 10時〜13時の確認。iPadとつながってから2分たつまで待つ（サーバーが再起動した直後は記録が空のため）。
    // 今まさに朝の記録をしている最中（直近10分に記録がある）ときは送らない
    const r = records[date], lastAct = Math.max(0, ...completions(date).map((c) => c.at));
    const ready = j.getUTCHours() >= LATE_HOUR && j.getUTCHours() < LATE_END && firstSyncAt && Date.now() - firstSyncAt > 120e3 && Date.now() - lastAct > QUIET;
    const missing = [!r?.meds?.morning && '朝のくすり', !r?.weight && '体重', !r?.bp && '血圧'].filter(Boolean);
    if (!ready || m.late || !missing.length) return;
    mail = lateMail(date, missing);
    mark = (mm) => { mm.late = Date.now(); };
  }
  sending = true;
  try {
    await sendMail(mail.subject, mail.text);
    const rec = (records[date] ||= { date, meds: {} });
    mark(rec.mailed ||= {});
    persistRecords();
  } catch (e) { console.error(new Date().toISOString(), e.message); nextTry = Date.now() + 10 * 60e3; }
  finally { sending = false; }
}
const readBody = (req, max = 2048) => new Promise((resolve, reject) => {
  let n = 0; const chunks = [];
  req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

/* ---------- くすり・数独の記録 ----------
   保存先は DATA_DIR/records.json。Renderの無料プランは再起動でファイルが消えるが、
   iPad側が自分の記録を持っていて、サーバーが空だと送り直してくる（records.js）。 */
const DATA_DIR = process.env.DATA_DIR || path.join(HERE, 'data');
const REC_FILE = path.join(DATA_DIR, 'records.json');
let records = {};
try { records = JSON.parse(fs.readFileSync(REC_FILE, 'utf8')); } catch { /* 初回は空 */ }
function persistRecords() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(REC_FILE + '.tmp', JSON.stringify(records));
    fs.renameSync(REC_FILE + '.tmp', REC_FILE);
  } catch (e) { console.error('記録の保存に失敗:', e.message); }
}
function putDays(days) {
  let n = 0;
  for (const [date, day] of Object.entries(days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day !== 'object' || Array.isArray(day)) continue;
    if (JSON.stringify(day).length > 20000) continue;
    const u = Number(day.u) || 0;
    if (!records[date] || (records[date].u || 0) <= u) {
      if (records[date]?.mailed) day.mailed = mergeMailed(records[date].mailed, day.mailed);   // 送信済みの印は消さない
      records[date] = day; n++;
    }
  }
  const keys = Object.keys(records).sort();
  while (keys.length > 400) delete records[keys.shift()];
  if (n) persistRecords();
  return n;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const base = {
    'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  };
  const send = (code, type, body) => { res.writeHead(code, { ...base, 'Content-Type': type }); res.end(body); };
  const json = (code, obj) => send(code, 'application/json; charset=utf-8', JSON.stringify(obj));

  if (url.pathname === '/healthz') return send(200, 'text/plain', 'ok');
  if (url.pathname === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nDisallow: /\n');

  if (url.pathname === '/records.js') return send(200, 'application/javascript; charset=utf-8', RECORDS_JS);

  if (['/', '/sudoku', '/log', '/api/data', '/api/task', '/api/records', '/api/mail-test'].includes(url.pathname)) {
    if (!keyOk(url.searchParams.get('key'))) return send(404, 'text/plain', 'Not found');
    if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', HTML);
    if (url.pathname in SUB_PAGES) return send(200, 'text/html; charset=utf-8', SUB_PAGES[url.pathname]);
    if (url.pathname === '/api/records') {
      if (req.method === 'GET') { firstSyncAt ||= Date.now(); return json(200, { records, mail: { configured: mailReady() } }); }
      if (req.method !== 'POST') return json(405, { error: 'GETかPOSTで呼んでください' });
      try {
        const saved = putDays(JSON.parse(await readBody(req, 262144)).days);
        checkMail();
        return json(200, { ok: true, saved });
      } catch { return json(400, { error: '形式が正しくありません' }); }
    }
    if (url.pathname === '/api/mail-test') {   // メール設定の確認用：POSTすると、テストメールを1通送る
      if (req.method !== 'POST') return json(405, { error: 'POSTで呼んでください' });
      if (!mailReady()) return json(503, { error: 'メールの設定がありません（MAIL_URL）' });
      try { await sendMail('【母の見守り】テスト送信', '予定表からの、テストメールです。このメールが届いていれば、できたことのお知らせも届きます。'); return json(200, { ok: true }); }
      catch (e) { return json(502, { error: e.message }); }
    }
    try {
      if (url.pathname === '/api/data') return json(200, { ...(await getData()), version: VERSION });
      // POST /api/task  {id, done}
      if (req.method !== 'POST') return json(405, { error: 'POSTで呼んでください' });
      let b; try { b = JSON.parse(await readBody(req)); } catch { return json(400, { error: '形式が正しくありません' }); }
      if (typeof b.id !== 'string' || !b.id || b.id.length > 200 || typeof b.done !== 'boolean') return json(400, { error: '形式が正しくありません' });
      await setTaskDone(b.id, b.done);
      noteTask(b.id, b.done);   // お知らせメールの対象にする
      return json(200, { ...(await getData(true)), version: VERSION });
    } catch (e) { return json(e.status || 502, { error: e.message }); }
  }
  send(404, 'text/plain', 'Not found');
}).listen(PORT, () => console.log(`予定表サーバー起動: port ${PORT}${MOCK ? '（サンプルデータ）' : ''}　朝のメール: ${mailReady() ? (MAIL_DRY ? 'テスト（送らない）' : '設定あり') : '未設定'}`));
setInterval(checkMail, 30e3);
