/* ============================================================
   내 구글 시트 연결
   · 방식 B: Apps Script 웹 앱 URL (로그인·Client ID 없이)
   · 방식 A: Google OAuth + Sheets API
   모든 데이터는 앱(localStorage)이 원본이고, 시트는 사본입니다.
   ============================================================ */
(function () {
  'use strict';

  var SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
  var $ = function (id) { return document.getElementById(id); };
  var S = function () { return window.App.getState().settings; };
  var busy = false;

  function cfg() { return S(); }
  function tab() { return (cfg().sheetName || '지원자_관리대장').trim() || '지원자_관리대장'; }
  function toast(m, k) { window.App.toast(m, k); }

  function sheetIdFrom(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (m) return m[1];
    var m2 = s.match(/([a-zA-Z0-9-_]{20,})/);
    return m2 ? m2[1] : '';
  }

  /* 데이터 정규화: 시트에서 숫자로 읽힌 날짜(엑셀 시리얼)를 문자열로 바꿉니다 */
  function serialToStr(n) {
    var ms = Math.round(Number(n) * 86400000);
    var d = new Date(Date.UTC(1899, 11, 30) + ms);
    var y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, da = d.getUTCDate();
    var h = d.getUTCHours(), mi = d.getUTCMinutes();
    var pad = function (x) { return (x < 10 ? '0' : '') + x; };
    var out = y + '-' + pad(mo) + '-' + pad(da);
    if (h || mi) out += 'T' + pad(h) + ':' + pad(mi);
    return out;
  }
  function fixRows(rows) {
    return (rows || []).map(function (r) {
      var out = (r || []).slice(0, 15);
      [7, 9].forEach(function (i) {
        var v = out[i];
        if (typeof v === 'number' && v > 20000 && v < 90000) out[i] = serialToStr(v);
        else if (v == null) out[i] = '';
      });
      return out;
    });
  }

  /* ───────────── Apps Script 웹 앱 ───────────── */
  function gasPost(url, payload, timeoutMs) {
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000);
    return fetch(url, {
      method: 'POST',
      /* text/plain 으로 보내야 CORS 사전요청(preflight) 없이 Apps Script 가 받습니다 */
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error('웹 앱 응답 오류 (' + r.status + ')');
      return r.text();
    }).then(function (txt) {
      var j;
      try { j = JSON.parse(txt); } catch (e) { throw new Error('웹 앱이 JSON 을 돌려주지 않았습니다. 배포 설정(액세스: 모든 사용자)을 확인하세요.'); }
      if (!j.ok) throw new Error(j.message || '웹 앱에서 오류가 돌아왔습니다.');
      return j;
    }).catch(function (e) {
      clearTimeout(t);
      if (e && e.name === 'AbortError') throw new Error('시간이 초과됐어요. 잠시 뒤 다시 시도해 주세요.');
      throw e;
    });
  }

  function gasPing(url) {
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 'ping=1', { method: 'GET', redirect: 'follow' })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        var j = JSON.parse(txt);
        if (!j.ok) throw new Error(j.message || '연결 확인 실패');
        return j;
      })
      .catch(function () { return gasPost(url, { action: 'ping' }); });
  }

  function gasSyncClient() {
    var url = cfg().webAppUrl;
    if (!url) return Promise.reject(new Error('웹 앱 URL 이 없습니다.'));
    var rows = window.App.getRows();
    return gasPost(url, { action: 'sync', rows: rows }, 25000).then(function (j) {
      if (j.rows && j.rows.length) window.App.replaceRows(fixRows(j.rows));
      window.App.onSynced();
      return j;
    });
  }

  function gasPull() {
    var url = cfg().webAppUrl;
    return gasPost(url, { action: 'pull' }, 20000).then(function (j) {
      var res = window.App.mergeRows(fixRows(j.rows));
      window.App.onSynced();
      return res;
    });
  }

  /* ───────────── Google OAuth + Sheets API ───────────── */
  var token = '', tokenExp = 0, tokenClient = null;

  function ensureGis() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) return resolve();
      var sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true;
      sc.onload = function () { resolve(); };
      sc.onerror = function () { reject(new Error('구글 로그인 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); };
      document.head.appendChild(sc);
    });
  }

  function requestToken(prompt) {
    return new Promise(function (resolve, reject) {
      var c = cfg();
      if (!c.clientId) return reject(new Error('OAuth Client ID 를 먼저 넣어 주세요.'));
      ensureGis().then(function () {
        try {
          if (!tokenClient) {
            tokenClient = window.google.accounts.oauth2.initTokenClient({
              client_id: c.clientId,
              scope: SCOPE,
              callback: function (resp) {
                if (resp.error) return reject(new Error('로그인 취소 또는 오류: ' + resp.error));
                token = resp.access_token;
                tokenExp = Date.now() + (Number(resp.expires_in || 3500) - 90) * 1000;
                resolve(token);
              }
            });
          } else {
            tokenClient = window.google.accounts.oauth2.initTokenClient({
              client_id: c.clientId,
              scope: SCOPE,
              callback: function (resp) {
                if (resp.error) return reject(new Error('로그인 취소 또는 오류: ' + resp.error));
                token = resp.access_token;
                tokenExp = Date.now() + (Number(resp.expires_in || 3500) - 90) * 1000;
                resolve(token);
              }
            });
          }
          tokenClient.requestAccessToken({ prompt: prompt || '' });
        } catch (e) { reject(e); }
      }).catch(reject);
    });
  }

  function getToken() {
    if (token && Date.now() < tokenExp) return Promise.resolve(token);
    return requestToken(token ? '' : 'consent');
  }

  function api(path, opts) {
    opts = opts || {};
    return getToken().then(function (tk) {
      var headers = opts.headers || {};
      headers.Authorization = 'Bearer ' + tk;
      if (opts.body) headers['Content-Type'] = 'application/json';
      return fetch('https://sheets.googleapis.com/v4/spreadsheets/' + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = {};
        try { j = txt ? JSON.parse(txt) : {}; } catch (e) { j = {}; }
        if (!r.ok) {
          var msg = (j.error && j.error.message) || ('Sheets API 오류 ' + r.status);
          if (r.status === 403) msg += ' — 시트 편집 권한과 Sheets API 사용 설정을 확인하세요.';
          if (r.status === 404) msg += ' — 시트 ID 를 확인하세요.';
          throw new Error(msg);
        }
        return j;
      });
    });
  }

  function range(t) {
    return encodeURIComponent(t + '!A1:O');
  }

  function ensureTab() {
    var id = sheetIdFrom(cfg().sheetId);
    return api(id + '?fields=sheets.properties.title').then(function (j) {
      var names = (j.sheets || []).map(function (s) { return s.properties.title; });
      if (names.indexOf(tab()) >= 0) return true;
      return api(id + ':batchUpdate', {
        method: 'POST',
        body: { requests: [{ addSheet: { properties: { title: tab() } } }] }
      }).then(function () { return true; });
    });
  }

  function oauthPull() {
    var id = sheetIdFrom(cfg().sheetId);
    if (!id) return Promise.reject(new Error('시트 ID 가 없습니다.'));
    return api(id + '/values/' + range(tab()) + '?valueRenderOption=UNFORMATTED_VALUE')
      .then(function (j) {
        var vals = (j.values || []).slice(1);
        var res = window.App.mergeRows(fixRows(vals));
        window.App.onSynced();
        return res;
      });
  }

  function oauthPush() {
    var id = sheetIdFrom(cfg().sheetId);
    if (!id) return Promise.reject(new Error('시트 ID 가 없습니다.'));
    var head = window.App.head;
    var rows = window.App.getRows();
    return api(id + '/values/' + range(tab()) + ':clear', { method: 'POST' })
      .then(function () {
        return api(id + '/values/' + encodeURIComponent(tab() + '!A1') + '?valueInputOption=RAW', {
          method: 'PUT',
          body: { values: [head].concat(rows) }
        });
      })
      .then(function () {
        window.App.onSynced();
        return { count: rows.length };
      });
  }

  /* ───────────── 공개 동작 ───────────── */
  function setBusy(on, label) {
    busy = on;
    ['btnSyncNow', 'btnGasConnect', 'btnOauthConnect'].forEach(function (id) {
      var b = $(id);
      if (b) { b.disabled = on; if (on && label) b.dataset.old = b.textContent; }
    });
    if (label) toast(label);
  }

  function connectGas() {
    var url = ($('fGasUrl') || {}).value ? $('fGasUrl').value.trim() : '';
    if (!url) { toast('웹 앱 URL 을 붙여넣어 주세요', 'err'); return; }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/(exec|dev)/.test(url)) {
      if (!confirm('주소가 Apps Script 웹 앱 형식(…/exec)이 아니에요. 그래도 연결해 볼까요?')) return;
    }
    cfg().webAppUrl = url;
    window.App.save();
    setBusy(true, '시트와 연결하는 중…');
    gasPing(url).then(function (info) {
      return gasSyncClient().then(function (j) {
        return { info: info, count: (j.rows || []).length };
      });
    }).then(function (r) {
      setBusy(false);
      window.App.save();
      window.App.renderSyncPill();
      if (window.App.render && window.App.getState) window.App.render();
      toast('연결 완료 · 시트 ' + (r.count || 0) + '행과 맞췄어요');
      if (window.App.closeSheet) window.App.closeSheet('setSheet');
    }).catch(function (e) {
      setBusy(false);
      toast('연결 실패: ' + e.message, 'err');
      alert('시트 연결에 실패했어요.\n\n' + e.message + '\n\n확인할 것\n1) 배포 → 웹 앱 → 액세스 권한이 "모든 사용자"인지\n2) 주소가 …/exec 로 끝나는지\n3) 저장 후 다시 배포했는지');
    });
  }

  function connectOAuth() {
    var c = cfg();
    c.clientId = ($('fClientId') || {}).value ? $('fClientId').value.trim() : c.clientId;
    var sid = sheetIdFrom(($('fSheet') || {}).value || c.sheetId);
    c.sheetId = sid;
    c.sheetName = ($('fTab') || {}).value ? ($('fTab').value.trim() || '지원자_관리대장') : c.sheetName;
    c.webAppUrl = '';
    if (!c.clientId) { toast('OAuth Client ID 를 넣어 주세요', 'err'); return; }
    window.App.save();
    setBusy(true, '구글 로그인 창을 여는 중…');
    getToken().then(function () {
      if (!c.sheetId) {
        /* 시트가 없으면 새로 만들어 드립니다 */
        return api('', { method: 'POST', body: { properties: { title: '도입 대상자 관리' } } }).then(function (j) {
          c.sheetId = j.spreadsheetId;
          window.App.save();
          toast('내 구글 시트를 새로 만들었어요');
        });
      }
    }).then(function () {
      return ensureTab();
    }).then(function () {
      return oauthPull();
    }).then(function () {
      return oauthPush();
    }).then(function () {
      setBusy(false);
      window.App.onSynced();
      window.App.render();
      toast('연결 완료 · 내 시트와 동기화했어요');
      if (window.App.closeSheet) window.App.closeSheet('setSheet');
    }).catch(function (e) {
      setBusy(false);
      toast('연결 실패: ' + e.message, 'err');
    });
  }

  function syncNow() {
    var c = cfg();
    if (!c.webAppUrl && !c.sheetId) { toast('먼저 시트를 연결해 주세요', 'err'); return; }
    if (busy) return;
    setBusy(true, '동기화 중…');
    var p = c.webAppUrl ? gasSyncClient() : (ensureTab().then(oauthPull).then(oauthPush));
    p.then(function () {
      setBusy(false);
      window.App.render();
      toast('동기화 완료 · 양쪽을 맞췄어요');
    }).catch(function (e) {
      setBusy(false);
      toast('동기화 실패: ' + e.message, 'err');
    });
  }

  function disconnect() {
    if (!confirm('시트 연결을 끊을까요?\n이 기기의 명단은 그대로 남고, 시트도 그대로 있습니다.')) return;
    var c = cfg();
    c.webAppUrl = ''; c.sheetId = ''; c.lastSyncAt = '';
    window.App.save();
    window.App.render();
    toast('연결을 해제했어요');
  }

  function autoPull() {
    var c = cfg();
    if (!c.webAppUrl) return;
    gasPull().then(function (res) {
      if (res && (res.added || res.updated)) toast('시트에서 ' + (res.added + res.updated) + '건을 확인했어요');
    }).catch(function () { });
  }

  /* Code.gs 복사 · 미리보기 */
  var codeCache = '';
  function loadCode() {
    if (codeCache) return Promise.resolve(codeCache);
    return fetch('./apps-script/Code.gs').then(function (r) { return r.text(); }).then(function (t) {
      codeCache = t; return t;
    }).catch(function () {
      return '// Code.gs 파일을 불러오지 못했습니다. apps-script/Code.gs 파일을 직접 열어 복사해 주세요.';
    });
  }
  function showCode() {
    loadCode().then(function (t) {
      var box = $('codeBox');
      if (box) box.textContent = t;
    });
  }
  function copyCode() {
    loadCode().then(function (t) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(t).then(function () { toast('Code.gs 전체를 복사했어요'); }, fallback);
      } else fallback();
      function fallback() {
        try {
          var ta = document.createElement('textarea');
          ta.value = t; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
          document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); ta.remove();
          toast('Code.gs 전체를 복사했어요');
        } catch (e) { toast('복사가 막혀 있어요. 코드를 길게 눌러 선택하세요', 'err'); }
      }
    });
  }

  function bind() {
    var b;
    if ((b = $('btnGasConnect'))) b.addEventListener('click', connectGas);
    if ((b = $('btnOauthConnect'))) b.addEventListener('click', connectOAuth);
    if ((b = $('btnSyncNow'))) b.addEventListener('click', syncNow);
    if ((b = $('btnSyncOff'))) b.addEventListener('click', disconnect);
    if ((b = $('btnCopyCode'))) b.addEventListener('click', copyCode);
    if ((b = $('btnSettings'))) b.addEventListener('click', showCode);
    if ((b = $('fGasUrl'))) b.addEventListener('change', function () {
      cfg().webAppUrl = b.value.trim(); window.App.save(); window.App.renderSyncPill();
    });
    if ((b = $('fClientId'))) b.addEventListener('change', function () {
      cfg().clientId = b.value.trim(); window.App.save(); tokenClient = null;
    });
    if ((b = $('fSheet'))) b.addEventListener('change', function () {
      cfg().sheetId = sheetIdFrom(b.value); window.App.save();
    });
    if ((b = $('fTab'))) b.addEventListener('change', function () {
      cfg().sheetName = b.value.trim() || '지원자_관리대장'; window.App.save();
    });
  }

  window.RecruitSync = {
    connectGas: connectGas,
    connectOAuth: connectOAuth,
    sync: syncNow,
    pull: function () { return cfg().webAppUrl ? gasPull() : oauthPull(); },
    push: function () { return cfg().webAppUrl ? gasSyncClient() : oauthPush(); },
    disconnect: disconnect,
    autoPull: autoPull,
    sheetIdFrom: sheetIdFrom
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
