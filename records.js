/* 母の予定表 — くすり・数独の記録（共通部品）
   記録はまずこの端末（iPad）に保存し、サーバーにもコピーを置く。
   サーバー側のコピーが消えても、端末から自動で送り直す。 */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var KEY = q.get('key') || '';
  var LS = 'mom-records-v1';
  var JST = 9 * 3600e3;
  var DOW = ['日', '月', '火', '水', '木', '金', '土'];

  var LEVELS = [
    { name: 'とてもやさしい', clues: [50, 52], tech: 0 },
    { name: 'やさしい', clues: [45, 48], tech: 0 },
    { name: '少しやさしい', clues: [40, 43], tech: 1 },
    { name: 'ふつう', clues: [35, 38], tech: 1 },
    { name: '少しむずかしい', clues: [31, 34], tech: 1 },
    { name: 'むずかしい', clues: [27, 30], tech: 2 }
  ];

  /* ---- 日付（日本時間） ---- */
  function jst(ms) { return new Date((ms == null ? Date.now() : ms) + JST); }
  function ymd(ms) { return jst(ms).toISOString().slice(0, 10); }
  function addDays(s, n) { var t = Date.parse(s + 'T00:00:00Z') + n * 864e5; return new Date(t).toISOString().slice(0, 10); }
  function dow(s) { return DOW[new Date(s + 'T00:00:00Z').getUTCDay()]; }
  function mmdd(s) { var p = s.split('-'); return (+p[1]) + '/' + (+p[2]); }
  function hhmm(ts) { var d = jst(ts); return d.getUTCHours() + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function fmt(t) { var m = Math.floor(t / 60), s = t % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function today() { return ymd(); }
  function hour() { return jst().getUTCHours(); }

  /* ---- 端末の保存 ---- */
  var days = {};
  try { var o = JSON.parse(localStorage.getItem(LS) || '{}'); if (o && typeof o === 'object') days = o; } catch (e) {}
  function lsSave() { try { localStorage.setItem(LS, JSON.stringify(days)); } catch (e) {} }

  var listeners = [];
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  var status = { ok: null, text: '' };
  function setStatus(ok, text) { status = { ok: ok, text: text }; emit(); }

  /* ---- サーバーとの同期 ---- */
  var pushTimer = 0, pushing = false, dirtyDates = {};
  var lastMail = null, lastMailJson = '';
  function api(method, body) {
    return fetch('/api/records?key=' + encodeURIComponent(KEY), {
      method: method, cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function push() {
    pushTimer = 0;
    if (pushing) { pushTimer = setTimeout(push, 500); return; }
    var dates = Object.keys(dirtyDates);
    if (!dates.length) return;
    var send = {};
    dates.forEach(function (d) { if (days[d]) send[d] = days[d]; });
    dirtyDates = {};
    pushing = true;
    api('POST', { days: send }).then(function () { pushing = false; setStatus(true, 'ご家族にも共有されています'); })
      .catch(function () {
        pushing = false;
        dates.forEach(function (d) { dirtyDates[d] = 1; });
        setStatus(false, 'ネットにつながっていません（この端末には保存しています）');
        if (!pushTimer) pushTimer = setTimeout(push, 15000);
      });
  }
  function schedulePush(date) { dirtyDates[date] = 1; clearTimeout(pushTimer); pushTimer = setTimeout(push, 600); }

  function sync() {
    return api('GET').then(function (res) {
      var remote = (res && res.records) || {}, changed = false;
      Object.keys(remote).forEach(function (d) {
        var r = remote[d], l = days[d];
        if (!l || (r.u || 0) > (l.u || 0)) { days[d] = r; changed = true; }
        else if (r.mailed && JSON.stringify(r.mailed) !== JSON.stringify(l.mailed)) { l.mailed = r.mailed; changed = true; }   // メール送信済みの印は端末にも持たせる（サーバーが空になっても二重送信しない）
      });
      if (res && res.mail) {
        var mj = JSON.stringify(res.mail);
        if (mj !== lastMailJson) { lastMailJson = mj; lastMail = res.mail; changed = true; }
      }
      Object.keys(days).forEach(function (d) {          // サーバーに無い／古い日は送り直す
        var r = remote[d];
        if (!r || (days[d].u || 0) > (r.u || 0)) dirtyDates[d] = 1;
      });
      lsSave();
      if (Object.keys(dirtyDates).length) { clearTimeout(pushTimer); pushTimer = setTimeout(push, 200); }
      else setStatus(true, 'ご家族にも共有されています');
      if (changed) emit();
    }).catch(function () { setStatus(false, 'ネットにつながっていません（この端末には保存しています）'); });
  }

  var ready = Promise.race([sync(), new Promise(function (res) { setTimeout(res, 4000); })]);
  setInterval(sync, 60e3);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });

  /* ---- 読み書き ---- */
  function get(date) { return days[date] || null; }
  function update(date, fn) {
    var d = days[date] || (days[date] = { date: date, meds: {} });
    if (!d.meds) d.meds = {};
    fn(d);
    d.u = Date.now();
    lsSave(); schedulePush(date); emit();
  }

  /* 前の記録から、今日のレベルを決める */
  function levelFor(date) {
    var prev = null;
    Object.keys(days).sort().forEach(function (k) {
      if (k < date && days[k].sudoku && typeof days[k].sudoku.level === 'number') prev = days[k].sudoku;
    });
    if (!prev) return 1;
    if (prev.done) return (prev.hints || 0) >= 4 ? prev.level : Math.min(LEVELS.length - 1, prev.level + 1);
    return Math.max(0, prev.level - 1);
  }

  function link(path) { return path + (KEY ? '?key=' + encodeURIComponent(KEY) : ''); }

  window.Mom = {
    KEY: KEY, LEVELS: LEVELS, ready: ready,
    ymd: ymd, addDays: addDays, dow: dow, mmdd: mmdd, hhmm: hhmm, fmt: fmt, today: today, hour: hour,
    get: get, update: update, all: function () { return days; }, levelFor: levelFor, link: link,
    mail: function () { return lastMail; },
    onChange: function (f) { listeners.push(f); },
    status: function () { return status; }, sync: sync
  };
})();
