/* ============================================================
   도입 대상자 · 1인 1시트 채용 보드
   데이터는 이 기기 localStorage 에 먼저 저장되고,
   설정에서 내 구글 시트를 연결하면 양방향으로 동기화됩니다.
   ============================================================ */
(function () {
  'use strict';

  var LS_KEY = 'recruit_pwa_v2';
  var APP_VERSION = '1.1.0';
  var STATE_V = 3;      /* 저장 형식 버전 — 3부터 4단계(사전콜 없음) */
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  /* ───────────── 단계 · 상태 ───────────── */
  /* 2026-12-10 사용자 요청: '사전콜' 단계를 빼고 4단계(통화대기 → 인터뷰 → 보험스쿨 → 위촉)로 씁니다. */
  var STAGES = ['통화대기', '인터뷰', '보험스쿨', '위촉'];

  /* 통화 결과 11종 — 2026-12-10 사용자 요청으로 '보류'를 더했습니다(재통화 다음, 불합격 앞).
     보류는 어느 단계에도 세지 않고 '보류' 칩으로만 관리합니다(단계 값은 지우지 않아 풀면 원래 단계로). */
  var STATUS = [
    { k: 'wait',   label: '통화대기',    cls: 'st-wait',   stage: 0 },
    { k: 'called', label: '통화완료',    cls: 'st-called', stage: 0 },
    { k: 'miss',   label: '부재중',      cls: 'st-miss',   stage: 0 },
    { k: 'retry',  label: '재통화',      cls: 'st-retry',  stage: 0 },
    { k: 'iv',     label: '면접예정',    cls: 'st-iv',     stage: 1 },
    { k: 'ivdone', label: '면접완료',    cls: 'st-ivdone', stage: 1 },
    { k: 'noshow', label: '면접불참',    cls: 'st-noshow', stage: 1 },
    { k: 'follow', label: '후속 대상자', cls: 'st-follow', stage: 0 },
    { k: 'hold',   label: '보류',        cls: 'st-hold',   stage: -1 },
    { k: 'fail',   label: '불합격',      cls: 'st-fail',   stage: -1 },
    { k: 'pass',   label: '최종합격',    cls: 'st-pass',   stage: 3 }
  ];

  /* 통화대기(0단계) 집계에서 빼는 결과 — 통화를 했거나 이미 판정이 난 지원자 */
  var REC_CALLED = ['called', 'miss', 'retry', 'follow', 'noshow', 'iv', 'ivdone', 'hold', 'fail'];
  var REC_HOLD = 'hold';

  /* 필터 칩 — 통화 결과 11종 + 전체 */
  var FILTERS = [{ k: 'all', label: '전체', keys: null }].concat(STATUS.map(function (s) {
    return { k: s.k, label: s.label, keys: [s.k] };
  }));

  /* 오늘 확인콜 시트의 결과 버튼 — 11종 전부 */
  var CALL_RES = STATUS.map(function (s) { return s.k; });

  var DEFAULT_TPL = [
    {
      id: 'tpl_iv', title: '면접 안내 문자', tag: '안내',
      body: '[채용 인터뷰 안내]\n\n안녕하세요, {이름} 님. 방금 통화드린 {회사} 담당자입니다.\n약속드린 인터뷰 일정 안내드립니다.\n\n- 일시: {일시}\n- 장소: {장소}\n- 문의: {연락처}\n\n도착하시면 위 번호로 연락 주세요.\n일정 변경이 필요하면 미리 말씀 부탁드립니다.'
    },
    {
      id: 'tpl_map', title: '오시는 길 · 주차 안내', tag: '약도',
      body: '[오시는 길 안내]\n\n- 주소: {장소}\n- 지도: (지도 링크를 붙여 넣으세요)\n- 주차: 건물 주차장 또는 인근 공영주차장을 이용해 주세요.\n\n내비게이션에 위 주소를 입력하시면 됩니다.\n도착 후 {연락처}로 연락 주세요.'
    },
    {
      id: 'tpl_miss', title: '부재중 · 재통화 문자', tag: '재통화',
      body: '안녕하세요, {이름} 님. {회사} 담당자입니다.\n지원해 주신 공고 관련해 연락드렸는데 통화가 어려우셨나 봅니다.\n\n편하신 시간에 {연락처}로 연락 주시거나,\n통화 가능한 시간을 문자로 알려 주시면 그때 다시 연락드릴게요.'
    },
    {
      id: 'tpl_thanks', title: '통화 후 감사 문자', tag: '감사',
      body: '{이름} 님, 방금 통화 잘 들었습니다.\n바쁘신 중에 시간 내 주셔서 감사합니다.\n\n안내드린 내용 중 궁금한 점 있으시면 언제든 {연락처}로 연락 주세요.\n{일시}에 뵙겠습니다.'
    },
    {
      id: 'tpl_remind', title: '면접 하루 전 확인 문자', tag: '안내',
      body: '[면접 안내]\n\n{이름} 님, 내일 {일시} 면접으로 안내드렸습니다.\n장소는 {장소}입니다.\n\n오시는 길이나 일정에 문제가 있으시면 미리 {연락처}로 알려 주세요.'
    },
    {
      id: 'tpl_pass', title: '최종 합격 안내', tag: '합격',
      body: '{이름} 님, 안녕하세요. {회사} 담당자입니다.\n\n함께하게 되어 정말 기쁩니다.\n안내드린 일정대로 첫 출근 준비 부탁드립니다.\n\n- 시작일: {일시}\n- 장소: {장소}\n- 문의: {연락처}\n\n궁금한 점은 언제든 연락 주세요. 감사합니다.'
    },
    {
      id: 'tpl_cheer', title: '자격시험 응원 문자', tag: '응원',
      body: '{이름} 님, {회사} 담당자입니다.\n자격시험 준비하시느라 고생 많으세요.\n궁금한 점 있으시면 언제든 {연락처}로 연락 주세요.\n좋은 결과 있기를 응원합니다!'
    },
    {
      id: 'tpl_fail', title: '불합격 안내', tag: '결과',
      body: '{이름} 님, 안녕하세요. {회사} 담당자입니다.\n\n지원해 주셔서 진심으로 감사드립니다.\n이번에는 함께하지 못하게 되었습니다.\n\n보내주신 시간과 마음에 감사드리며, 앞으로 좋은 기회가 있기를 바랍니다.'
    }
  ];

  /* ───────────── state ───────────── */
  var DEFAULT_STATE = {
    v: 3,
    applicants: [],
    templates: null,
    settings: {
      mode: 'gas',
      webAppUrl: '',
      clientId: '',
      sheetId: '',
      sheetName: '지원자_관리대장',
      autoSync: true,
      theme: 'auto',
      org: '',
      place: '',
      contact: '',
      lastSyncAt: '',
      oauthEmail: ''
    }
  };

  var state;
  var ui = {
    tab: 'list',
    status: 'all',
    stage: null,        /* 4단계 카드로 고른 단계 — null 이면 단계 조건 없음 */
    listOpen: false,    /* 기본 화면은 명단을 접어 둡니다(칩·단계 카드·날짜를 눌러야 펼쳐짐) */
    q: '',
    quick: null,
    ivEdit: '',
    callTab: 'all',
    cal: null,
    detailId: '',
    editId: '',
    tplId: '',
    msgTpl: '',
    expanded: {}
  };

  /* ───────────── utils ───────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function uid() { return 'ap_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function nowISO() { return new Date().toISOString(); }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }
  function parseDay(s) {
    if (!s) return null;
    var p = String(s).slice(0, 10).split('-');
    if (p.length !== 3) return null;
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function parseDT(s) {
    if (!s) return null;
    var d = parseDay(s);
    if (!d) return null;
    var t = String(s).split('T')[1] || '';
    var hm = t.split(':');
    if (hm.length >= 2) { d.setHours(Number(hm[0])); d.setMinutes(Number(hm[1])); }
    return d;
  }
  function fmtMD(s) {
    var d = parseDay(s);
    return d ? (d.getMonth() + 1) + '/' + d.getDate() : '';
  }
  function fmtKor(s) {
    var d = parseDT(s) || parseDay(s);
    if (!d) return '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')';
  }
  function fmtTime(s) {
    var d = parseDT(s);
    if (!d) return '';
    var h = d.getHours(), m = d.getMinutes();
    var ap = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return ap + ' ' + hh + ':' + pad2(m);
  }
  function fmtIv(s) {
    if (!s) return '';
    var d = parseDT(s);
    if (!d) return '';
    return fmtMD(s) + '(' + DOW[d.getDay()] + ') ' + fmtTime(s);
  }
  function fmtStamp(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return fmtMD(dateKey(d)) + ' ' + fmtTime(dateKey(d) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()));
  }
  function relDay(s) {
    var d = parseDay(s); if (!d) return '';
    var t = parseDay(todayKey());
    var diff = Math.round((d - t) / 86400000);
    if (diff === 0) return '오늘';
    if (diff === 1) return '내일';
    if (diff === -1) return '어제';
    if (diff > 1 && diff < 7) return diff + '일 뒤';
    return '';
  }
  function digits(p) { return String(p || '').replace(/[^0-9+]/g, ''); }
  function telHref(p) { var n = digits(p); return n ? 'tel:' + n : ''; }
  function smsHref(p, body) {
    var n = digits(p);
    if (!n) return '';
    /* iOS 는 &body=, 안드로이드는 ?body= 를 씁니다 */
    var sep = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? '&' : '?';
    return 'sms:' + n + (body ? sep + 'body=' + encodeURIComponent(body) : '');
  }
  function statusOf(k) {
    for (var i = 0; i < STATUS.length; i++) if (STATUS[i].k === k) return STATUS[i];
    return STATUS[0];
  }
  function statusKeyFromLabel(v) {
    var s = String(v || '').trim();
    for (var i = 0; i < STATUS.length; i++) if (STATUS[i].label === s || STATUS[i].k === s) return STATUS[i].k;
    if (s === '대기') return 'wait';
    /* 예전 이름·CSV 머리글 호환 — '보류'는 이제 자기 이름 그대로 '보류'입니다 */
    if (s === '후속·보류' || s === '후속') return 'follow';
    if (s === '부재·재통화') return 'miss';
    if (s === '합격') return 'pass';
    return 'wait';
  }
  function toast(msg, kind) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'on' + (kind === 'err' ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = ''; }, 2400);
  }
  function copyText(text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(fallbackCopy(text)); });
      } else {
        resolve(fallbackCopy(text));
      }
    });
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function haptic() {
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { }
  }

  /* 전화·문자 — 2026-12-10 사용자 요청: 스크립트로 그려 넣은 tel:/sms: 링크는
     앱 화면에서 눌러도 안 열리는 경우가 있습니다. 그래서 누를 때 ①번호/문구를 먼저 복사해 알리고
     ②전화·문자 앱 열기를 시도합니다. 앱이 안 열려도 복사된 번호·문구로 바로 쓸 수 있습니다. */
  function smsSeparator() { return /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? '&' : '?'; }

  function dialAp(id) {
    var a = findAp(id);
    if (!a) return;
    var n = digits(a.phone);
    if (!n) { toast('연락처가 없어요', 'err'); return; }
    haptic();
    copyText(n).then(function (ok) {
      toast(ok ? '번호를 복사했어요 — 전화 앱이 안 열리면 붙여넣어 걸어 주세요' : '번호 복사가 막혔어요. 번호를 길게 눌러 복사해 주세요', ok ? '' : 'err');
    });
    setTimeout(function () { try { window.location.href = 'tel:' + n; } catch (e) { } }, 120);
  }

  /* 면접 안내 문자 — {이름}·{일시}를 지원자 이름·면접 시간으로 바꿔 복사합니다 */
  function ivSmsBody(a) {
    var tpl = null;
    state.templates.forEach(function (t) { if (t.id === 'tpl_iv') tpl = t; });
    if (!tpl) tpl = state.templates[0];
    return tpl ? fillTpl(tpl.body, a) : '';
  }

  function smsAp(id, body) {
    var a = findAp(id);
    if (!a) return;
    var n = digits(a.phone);
    var text = body == null ? ivSmsBody(a) : body;
    haptic();
    if (text) {
      copyText(text).then(function (ok) {
        toast(ok ? a.name + ' 님 문자를 복사했어요 — 문자 앱에 붙여넣으세요' : '문구 복사가 막혔어요. 문구를 길게 눌러 복사해 주세요', ok ? '' : 'err');
      });
    }
    setTimeout(function () {
      try { window.location.href = 'sms:' + n + (text ? smsSeparator() + 'body=' + encodeURIComponent(text) : ''); } catch (e) { }
    }, 120);
  }

  /* ───────────── storage ───────────── */
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) { }
    if (!raw) {
      try { raw = localStorage.getItem('recruit_pwa_v1'); } catch (e) { }
    }
    var s = null;
    if (raw) { try { s = JSON.parse(raw); } catch (e) { s = null; } }
    state = normalize(s);
    save();
  }
  function normalize(s) {
    var d = JSON.parse(JSON.stringify(DEFAULT_STATE));
    if (!s || typeof s !== 'object') { d.templates = JSON.parse(JSON.stringify(DEFAULT_TPL)); return d; }
    var oldV = Number(s.v || 1);
    d.applicants = Array.isArray(s.applicants) ? s.applicants.map(normalizeAp) : [];
    d.templates = Array.isArray(s.templates) && s.templates.length ? s.templates.map(function (t) {
      return { id: t.id || 'tpl_' + Math.random().toString(36).slice(2, 8), title: t.title || '템플릿', tag: t.tag || '안내', body: t.body || '' };
    }) : JSON.parse(JSON.stringify(DEFAULT_TPL));
    if (s.settings && typeof s.settings === 'object') {
      for (var k in d.settings) if (Object.prototype.hasOwnProperty.call(s.settings, k) && s.settings[k] !== undefined) d.settings[k] = s.settings[k];
    }
    /* 2026-12-10: 저장 형식 v3 — 예전 5단계(통화대기·사전콜·인터뷰·보험스쿨·위촉)를 4단계로 옮깁니다.
       예전 1(사전콜)→0(통화대기), 2(인터뷰)→1, 3(보험스쿨)→2, 4(위촉)→3 */
    d.applicants.forEach(function (a) {
      var n = Number(a.stage) || 0;
      if (oldV < STATE_V) n = n - 1;
      a.stage = Math.max(0, Math.min(STAGES.length - 1, n));
    });
    d.v = STATE_V;
    return d;
  }
  function normalizeAp(a) {
    return {
      id: a.id || uid(),
      name: a.name || '',
      age: a.age == null ? '' : String(a.age),
      gender: a.gender || '',
      phone: a.phone || '',
      email: a.email || '',
      source: a.source || '',
      appliedAt: a.appliedAt || todayKey(),
      stage: typeof a.stage === 'number' ? a.stage : (statusOf(a.status || 'wait').stage >= 0 ? statusOf(a.status || 'wait').stage : 0),
      status: statusOf(a.status || 'wait').k,
      interviewAt: a.interviewAt || '',
      note: a.note || '',
      pre: !!a.pre,
      exam: !!a.exam,
      log: Array.isArray(a.log) ? a.log : [],
      createdAt: a.createdAt || nowISO(),
      updatedAt: a.updatedAt || a.createdAt || nowISO()
    };
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { toast('저장 공간이 부족해요. 백업 후 정리해 주세요.', 'err'); }
  }
  function findAp(id) {
    for (var i = 0; i < state.applicants.length; i++) if (state.applicants[i].id === id) return state.applicants[i];
    return null;
  }
  function logLine(ap, text) {
    ap.log.unshift({ at: nowISO(), text: text });
    if (ap.log.length > 60) ap.log.length = 60;
  }

  /* ───────────── derived ───────────── */
  function countBy(fn) { return state.applicants.filter(fn).length; }

  /* ───────────── 4단계 집계 ───────────── */
  function stageIdx(a) { return Math.max(0, Math.min(STAGES.length - 1, Number(a.stage) || 0)); }
  function isHold(a) { return a.status === REC_HOLD; }
  /* 0단계(통화대기)는 '아직 통화 전'만 셉니다 — 통화 결과가 붙은 사람은 빠집니다.
     보류는 어느 단계에도 세지 않고 '보류' 칩으로만 관리합니다. */
  function inStage(a, i) {
    if (isHold(a)) return false;
    if (stageIdx(a) !== i) return false;
    if (i === 0 && REC_CALLED.indexOf(a.status) >= 0) return false;
    return true;
  }
  function stageCount(i) { return state.applicants.filter(function (a) { return inStage(a, i); }).length; }
  function ivList() {
    return state.applicants.filter(function (a) { return !!a.interviewAt; });
  }
  function ivOnDay(key) {
    return ivList().filter(function (a) { return a.interviewAt.slice(0, 10) === key; })
      .sort(function (x, y) { return x.interviewAt < y.interviewAt ? -1 : 1; });
  }
  function inMonth(a, y, m) {
    if (!a.interviewAt) return false;
    var d = parseDay(a.interviewAt);
    return d && d.getFullYear() === y && d.getMonth() === m;
  }
  function filteredList() {
    var q = ui.q.trim().toLowerCase();
    var keys = null;
    if (ui.quick === 'call') keys = ['wait', 'miss', 'retry'];
    else if (ui.quick === 'iv') keys = ['iv'];
    else {
      for (var i = 0; i < FILTERS.length; i++) if (FILTERS[i].k === ui.status) keys = FILTERS[i].keys;
    }
    var out = state.applicants.filter(function (a) {
      if (keys && keys.indexOf(a.status) < 0) return false;
      if (ui.stage !== null && !inStage(a, ui.stage)) return false;
      if (!q) return true;
      var hay = [a.name, a.phone, a.note, a.source, a.email, a.age, a.gender, statusOf(a.status).label].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (ui.quick === 'iv' || ui.status === 'iv') {
      out.sort(function (x, y) {
        var a = x.interviewAt || '9999', b = y.interviewAt || '9999';
        return a < b ? -1 : a > b ? 1 : 0;
      });
    } else {
      out.sort(function (x, y) { return x.updatedAt < y.updatedAt ? 1 : -1; });
    }
    return out;
  }

  /* ───────────── render: header / hero ───────────── */
  function renderHeader() {
    var d = new Date();
    $('hdrDate').textContent = d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')';
    renderSyncPill();
  }

  function renderHero() {
    var d = new Date();
    $('heroMonth').textContent = (d.getMonth() + 1) + '월';
    $('heroDay').textContent = d.getDate();
    $('statAll').textContent = state.applicants.length;
    $('statPass').textContent = countBy(function (a) { return a.status === 'pass'; });
    $('statIvMonth').textContent = ivList().filter(function (a) { return inMonth(a, d.getFullYear(), d.getMonth()); }).length;
    var callN = countBy(function (a) { return ['wait', 'miss', 'retry'].indexOf(a.status) >= 0; });
    $('qbCallN').textContent = callN;
    var ivN = countBy(function (a) { return a.status === 'iv'; });
    $('qbIvN').textContent = ivN;
    var todayN = ivOnDay(todayKey()).length;
    $('qbIvSub').textContent = '오늘 면접 ' + todayN + '명';
    $('qbCall').classList.toggle('on', ui.quick === 'call');
    $('qbIv').classList.toggle('on', ui.quick === 'iv');
  }

  function renderChips() {
    var box = $('chips');
    var counts = {};
    state.applicants.forEach(function (a) { counts[a.status] = (counts[a.status] || 0) + 1; });
    box.innerHTML = FILTERS.map(function (f) {
      var n = f.keys ? f.keys.reduce(function (s, k) { return s + (counts[k] || 0); }, 0) : state.applicants.length;
      var on = (!ui.quick && ui.stage === null && ui.status === f.k) ? ' on' : '';
      return '<button type="button" class="chip' + on + '" data-act="filter" data-filter="' + f.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        f.label + '<span class="n">' + n + '</span></button>';
    }).join('');

    var af = $('activeFilter');
    var label = '', clearAct = 'quick-clear';
    if (ui.quick === 'call') label = '오늘 확인콜 대상 <b>' + countBy(function (a) { return ['wait', 'miss', 'retry'].indexOf(a.status) >= 0; }) + '명</b> — 통화 대기 · 부재 · 재통화';
    else if (ui.quick === 'iv') label = '면접 예정 <b>' + countBy(function (a) { return a.status === 'iv'; }) + '명</b> — 면접 빠른 순';
    if (ui.stage !== null) { label = STAGES[ui.stage] + ' 단계 <b>' + stageCount(ui.stage) + '명</b>'; clearAct = 'stage-clear'; }
    if (label) {
      af.innerHTML = '<span>' + label + '</span><button type="button" data-act="' + clearAct + '">해제</button>';
      af.hidden = false;
    } else { af.hidden = true; af.innerHTML = ''; }
  }

  /* 4단계 카드 — 4열 같은 폭. 누르면 그 단계 지원자만 보여 줍니다. */
  function renderStages() {
    var el = $('stageCards');
    if (!el) return;
    el.innerHTML = STAGES.map(function (name, i) {
      var on = ui.stage === i ? ' on' : '';
      return '<button type="button" class="stg' + on + '" data-act="stage-filter" data-stage="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span>' + name + '</span><b>' + stageCount(i) + '</b></button>';
    }).join('');
  }

  /* ───────────── render: cards ───────────── */
  function cardHtml(a) {
    var st = statusOf(a.status);
    var meta = [a.age ? '만 ' + a.age + '세' : '', a.gender].filter(Boolean).join(' · ');
    var tel = telHref(a.phone);
    var editing = ui.ivEdit === a.id;
    var h = '';
    h += '<article class="ap ' + st.cls + '" data-card="' + esc(a.id) + '">';
    h += '<div class="ap-top">';
    h += '<span class="badge ' + st.cls + '">' + esc(st.label) + '</span>';
    if (a.source) h += '<span class="ap-src">' + esc(a.source) + '</span>';
    h += '<span class="ap-when">' + (a.appliedAt ? fmtMD(a.appliedAt) + ' 지원' : '') + '</span>';
    h += '<button type="button" class="ap-more" data-act="detail" data-id="' + esc(a.id) + '" aria-label="상세 열기">⋯</button>';
    h += '</div>';

    h += '<div class="ap-name"><b>' + esc(a.name || '이름 없음') + '</b>' + (meta ? '<span>' + esc(meta) + '</span>' : '') + '</div>';

    h += '<div class="ap-tel">';
    if (tel) {
      h += '<button type="button" class="num" data-act="copy-phone" data-id="' + esc(a.id) + '" aria-label="번호 복사">' + esc(a.phone) + '</button>';
      h += '<button type="button" class="mini call" data-act="dial" data-id="' + esc(a.id) + '">전화</button>';
      h += '<button type="button" class="mini" data-act="sms" data-id="' + esc(a.id) + '">문자</button>';
    } else {
      h += '<span class="none">연락처 미등록</span>';
    }
    h += '</div>';

    if (editing) {
      h += '<div class="iv-edit">';
      h += '<input type="date" data-iv-date="' + esc(a.id) + '" value="' + esc((a.interviewAt || '').slice(0, 10)) + '" aria-label="면접 날짜">';
      h += '<input type="time" data-iv-time="' + esc(a.id) + '" value="' + esc((a.interviewAt || '').slice(11, 16)) + '" aria-label="면접 시간">';
      h += '<button type="button" class="go" data-act="iv-save" data-id="' + esc(a.id) + '">저장</button>';
      h += '</div>';
      h += '<div class="iv-extra"><button type="button" data-act="iv-close" data-id="' + esc(a.id) + '">닫기</button>' +
        (a.interviewAt ? '<button type="button" class="warn" data-act="iv-clear" data-id="' + esc(a.id) + '">면접일시 지우기</button>' : '') + '</div>';
    } else if (a.interviewAt) {
      var rel = relDay(a.interviewAt);
      h += '<button type="button" class="ap-iv" data-act="iv-edit" data-id="' + esc(a.id) + '"><b>면접</b>' +
        esc(fmtIv(a.interviewAt)) + (rel ? ' · ' + rel : '') + '<span class="go">수정</span></button>';
    } else if (a.status === 'iv') {
      h += '<button type="button" class="ap-iv none" data-act="iv-edit" data-id="' + esc(a.id) + '">면접 일시 넣기</button>';
    }

    h += '<div class="ap-steps">';
    STATUS.forEach(function (s) {
      h += '<button type="button" class="sbtn ' + (s.k === a.status ? 'on ' + s.cls : '') + '" data-act="status" data-id="' + esc(a.id) + '" data-status="' + s.k + '" aria-pressed="' + (s.k === a.status ? 'true' : 'false') + '">' + s.label + '</button>';
    });
    h += '</div>';

    h += '<textarea class="ap-note" rows="2" data-note="' + esc(a.id) + '" placeholder="통화 · 면접 메모">' + esc(a.note) + '</textarea>';
    h += '<div class="ap-foot">';
    h += '<button type="button" class="lnk" data-act="copy-info" data-id="' + esc(a.id) + '">정보 복사</button>';
    h += '<button type="button" class="lnk b" data-act="detail" data-id="' + esc(a.id) + '">기록 · 상세</button>';
    h += '<span class="saved" data-saved="' + esc(a.id) + '">저장됨</span>';
    h += '</div>';
    h += '</article>';
    return h;
  }

  function emptyHtml() {
    var has = state.applicants.length > 0;
    return '<div class="empty">' +
      '<svg class="art" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="9" y="12" width="46" height="42" rx="7"/><path d="M9 24h46"/><circle cx="24" cy="34" r="5"/><path d="M17 46c1.6-3.6 4-5.2 7-5.2s5.4 1.6 7 5.2"/><path d="M37 32h11M37 40h8"/></svg>' +
      (has
        ? '<h3>조건에 맞는 대상자가 없어요</h3><p>검색어를 지우거나 위 <b>전체</b> 칩을 눌러 보세요.</p>'
        : '<h3>아직 등록된 도입 대상자가 없어요</h3><p>지원자가 들어오면 <b>＋ 버튼</b>으로 바로 추가하세요.<br>구글 시트를 연결하면 시트에 있던 명단도 그대로 불러옵니다.</p>' +
          '<button type="button" class="go" data-act="add">＋ 첫 지원자 추가하기</button>') +
      '</div>';
  }

  function renderList() {
    /* 2026-12-10 사용자 요청: 단계 카드·통화 결과 칩·달력 날짜를 누르기 전에는
       지원자 목록을 접어 두고, 펼쳤을 때는 '목록 접기'로 다시 접습니다. */
    var folded = !ui.listOpen;
    var bar = $('listBar'), foldBtn = $('listFold');
    if (bar) bar.hidden = folded;
    if (foldBtn) foldBtn.hidden = folded;
    var el = $('list');
    if (folded) { el.innerHTML = listGuideHtml(); return; }
    var list = filteredList();
    var cnt = $('listCount');
    if (cnt) cnt.textContent = list.length + '명';
    el.innerHTML = list.length ? list.map(cardHtml).join('') : emptyHtml();
  }

  function listGuideHtml() {
    var cond = '';
    if (ui.stage !== null) cond = STAGES[ui.stage] + ' 단계';
    else if (ui.quick === 'call') cond = '오늘 확인콜 대상';
    else if (ui.quick === 'iv') cond = '면접 예정';
    else if (ui.status !== 'all') cond = statusOf(ui.status).label;
    var head = cond ? ('고른 조건: ' + cond + ' · ' + filteredList().length + '명') : '조건을 고르면 지원자가 여기 나옵니다';
    return '<div class="guide">' +
      '<b>' + esc(head) + '</b>' +
      '<p>위 <b>4단계 카드</b>나 <b>통화 결과 칩</b>을 누르면 그 조건의 지원자가 바로 여기 나오고, <b>면접 달력</b>에서 날짜를 누르면 그 날 면접자만 걸러집니다.</p>' +
      '<button type="button" class="go" data-act="show-all">전체 ' + state.applicants.length + '명 보기</button>' +
      '</div>';
  }

  /* ───────────── render: calendar ───────────── */
  function ensureCal() {
    if (!ui.cal) {
      var t = new Date();
      /* 날짜를 누르기 전에는 면접 명단을 펼치지 않습니다 */
      ui.cal = { y: t.getFullYear(), m: t.getMonth(), sel: '' };
    }
  }
  function renderCalendar() {
    ensureCal();
    var y = ui.cal.y, m = ui.cal.m;
    $('calTitle').textContent = y + '년 ' + (m + 1) + '월';

    var first = new Date(y, m, 1);
    var startDow = first.getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var prevDays = new Date(y, m, 0).getDate();
    var cells = [];
    var i;
    for (i = startDow - 1; i >= 0; i--) cells.push({ d: prevDays - i, out: true, dow: (startDow - 1 - i) % 7 });
    for (i = 1; i <= days; i++) cells.push({ d: i, out: false, dow: new Date(y, m, i).getDay() });
    while (cells.length % 7 !== 0) cells.push({ d: cells.length - (startDow + days) + 1, out: true, dow: cells.length % 7 });

    var counts = {};
    ivList().forEach(function (a) {
      var k = a.interviewAt.slice(0, 10);
      counts[k] = (counts[k] || 0) + 1;
    });
    var tk = todayKey();

    $('calGrid').innerHTML = cells.map(function (c, idx) {
      var cls = 'cal-d';
      if (c.out) cls += ' out';
      if (c.dow === 0) cls += ' sun';
      if (c.dow === 6) cls += ' sat';
      var key = '';
      if (!c.out) {
        key = y + '-' + pad2(m + 1) + '-' + pad2(c.d);
        if (key === tk) cls += ' today';
        if (key === ui.cal.sel) cls += ' sel';
      }
      var n = key ? (counts[key] || 0) : 0;
      return '<button type="button" class="' + cls + '"' + (c.out ? ' tabindex="-1"' : ' data-act="cal-day" data-day="' + key + '"') + '>' +
        '<span>' + c.d + '</span>' +
        (n ? '<span class="cnt">' + n + '</span>' : '<span class="dots">' + (n ? '<i></i>' : '') + '</span>') +
        '</button>';
    }).join('');

    var monthIv = ivList().filter(function (a) { return inMonth(a, y, m); });
    $('calSum').innerHTML = '<span>이번 달 면접 <b>' + monthIv.length + '</b>명</span>' +
      '<span>오늘 면접 <b>' + ivOnDay(tk).length + '</b>명</span>' +
      '<span>면접예정 <b>' + countBy(function (a) { return a.status === 'iv'; }) + '</b>명</span>';

    renderCalDay();
  }

  function renderCalDay() {
    var key = ui.cal.sel;
    var list = key ? ivOnDay(key) : [];
    var d = key ? parseDay(key) : null;
    $('calDayTitle').innerHTML = d
      ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ') <span>' + (relDay(key) || '') + ' 면접 ' + list.length + '명</span>'
      : '날짜를 선택하세요';
    if (!list.length) {
      $('calDayList').innerHTML = '<div class="empty" style="padding:26px 16px"><h3 style="font-size:13.5px">' +
        (key ? '이 날은 면접이 없어요' : '날짜를 고르면 면접 명단이 나옵니다') + '</h3><p style="font-size:12px">' +
        (key ? '달력에서 점이 있는 날짜를 눌러 보세요.' : '위 달력에서 날짜를 눌러 그 날 면접자만 보세요.') + '</p></div>';
      return;
    }
    $('calDayList').innerHTML = list.map(function (a) {
      var st = statusOf(a.status);
      return '<div class="iv-row ' + st.cls + '">' +
        '<time>' + esc(fmtTime(a.interviewAt)) + '</time>' +
        '<div class="nm"><b>' + esc(a.name || '이름 없음') + '</b><span>' + esc(st.label) + (a.phone ? ' · ' + esc(a.phone) : '') + '</span></div>' +
        '<div class="act">' +
        (telHref(a.phone) ? '<button type="button" class="call" data-act="dial" data-id="' + esc(a.id) + '">전화</button>' +
          '<button type="button" data-act="sms" data-id="' + esc(a.id) + '">문자</button>' : '') +
        '<button type="button" data-act="detail" data-id="' + esc(a.id) + '">열기</button>' +
        '</div></div>';
    }).join('');
  }

  /* ───────────── render: 자료실 ───────────── */
  function renderKit() {
    $('kitList').innerHTML = state.templates.map(function (t) {
      var open = ui.expanded[t.id] ? ' open' : '';
      return '<article class="tpl">' +
        '<div class="tpl-h"><b>' + esc(t.title) + '</b><span class="tpl-tag">' + esc(t.tag || '안내') + '</span></div>' +
        '<div class="tpl-body' + open + '" data-act="tpl-expand" data-id="' + esc(t.id) + '">' + esc(t.body) + '</div>' +
        '<div class="tpl-act">' +
        '<button type="button" class="pri" data-act="tpl-copy" data-id="' + esc(t.id) + '">복사</button>' +
        '<button type="button" class="sm" data-act="tpl-edit" data-id="' + esc(t.id) + '">편집</button>' +
        '</div></article>';
    }).join('') || '<div class="empty"><h3>템플릿이 없어요</h3><p>면접 안내 문자를 하나 만들어 두면 매번 쓰기 편해요.</p></div>';
  }

  /* ───────────── render: sync pill ───────────── */
  function renderSyncPill() {
    var el = $('hdrSync');
    if (!el) return;
    var s = state.settings;
    var connected = !!(s.webAppUrl || s.sheetId);
    if (!connected) { el.hidden = true; return; }
    el.hidden = false;
    var when = s.lastSyncAt ? fmtStamp(s.lastSyncAt) : '';
    el.innerHTML = '<span class="dot"></span>내 시트 연결됨' + (when ? ' · 마지막 동기화 <b>' + esc(when) + '</b>' : ' · 아직 동기화 전');
  }

  function render() {
    renderHeader();
    renderHero();
    renderStages();
    renderChips();
    renderList();
    renderCalendar();
    renderKit();
    syncSettingsUi();
  }

  /* ───────────── applicant actions ───────────── */
  function setStatus(id, key, silent) {
    var a = findAp(id); if (!a) return;
    var st = statusOf(key);
    if (a.status === key) { if (!silent) toast('이미 ' + st.label + ' 상태예요'); return; }
    var prev = statusOf(a.status).label;
    a.status = key;
    if (st.stage >= 0) a.stage = Math.max(a.stage || 0, st.stage);
    if (key === 'pass') a.stage = STAGES.length - 1;
    logLine(a, '상태 ' + prev + ' → ' + st.label);
    a.updatedAt = nowISO();
    save(); render(); haptic();
    if (!silent) toast(st.label + '(으)로 바꿨어요');
  }

  function setStage(id, stage) {
    var a = findAp(id); if (!a) return;
    a.stage = Math.max(0, Math.min(STAGES.length - 1, stage));
    logLine(a, '단계 → ' + STAGES[a.stage]);
    a.updatedAt = nowISO();
    save();
    /* 단계 카드 숫자·목록이 바로 따라오게 */
    renderStages(); renderChips(); renderList();
    if (ui.detailId === id) renderDetail();
    toast('단계: ' + STAGES[a.stage]);
  }

  function saveIv(id, date, time, close) {
    var a = findAp(id); if (!a) return;
    if (!date) { toast('면접 날짜를 골라 주세요', 'err'); return; }
    var val = date + 'T' + (time || '11:00');
    var prev = a.interviewAt;
    a.interviewAt = val;
    if (a.status !== 'iv' && a.status !== 'ivdone' && a.status !== 'noshow') a.status = 'iv';
    a.stage = Math.max(a.stage || 0, 1);
    logLine(a, '면접 일시 ' + fmtIv(val) + (prev ? ' (이전 ' + fmtIv(prev) + ')' : ''));
    a.updatedAt = nowISO();
    if (close !== false) ui.ivEdit = '';
    save(); render(); haptic();
    toast('면접 ' + fmtIv(val) + ' 저장');
  }

  function clearIv(id) {
    var a = findAp(id); if (!a) return;
    logLine(a, '면접 일시 삭제 (' + fmtIv(a.interviewAt) + ')');
    a.interviewAt = '';
    a.updatedAt = nowISO();
    ui.ivEdit = '';
    save(); render();
    toast('면접 일시를 지웠어요');
  }

  function togglePre(id) {
    var a = findAp(id); if (!a) return;
    a.pre = !a.pre;
    logLine(a, a.pre ? '사전 확인콜 완료' : '사전 확인콜 해제');
    a.updatedAt = nowISO();
    save(); renderCall(); renderList();
  }

  function infoText(a) {
    var st = statusOf(a.status);
    var L = [];
    L.push(a.name + (a.age || a.gender ? ' (' + [a.age ? '만 ' + a.age + '세' : '', a.gender].filter(Boolean).join(' · ') + ')' : ''));
    if (a.phone) L.push(a.phone);
    if (a.email) L.push(a.email);
    L.push([a.source, a.appliedAt ? fmtMD(a.appliedAt) + ' 지원' : ''].filter(Boolean).join(' · '));
    var tail = st.label + (a.interviewAt ? ' · 면접 ' + fmtIv(a.interviewAt) : '');
    var stageLabel = STAGES[stageIdx(a)];
    if (stageLabel && stageLabel !== st.label) tail += ' · ' + stageLabel;
    L.push(tail);
    if (a.note) L.push(a.note);
    return L.filter(Boolean).join('\n');
  }

  function copyInfo(id) {
    var a = findAp(id); if (!a) return;
    copyText(infoText(a)).then(function (ok) {
      toast(ok ? '지원자 정보를 복사했어요' : '복사가 막혀 있어요. 길게 눌러 선택해 주세요', ok ? '' : 'err');
    });
  }

  function fillTpl(body, a) {
    var s = state.settings;
    var iv = a.interviewAt ? fmtKor(a.interviewAt) + ' ' + fmtTime(a.interviewAt) : '○월 ○일(○) ○○:○○';
    return String(body)
      .split('{이름}').join(a.name || '지원자')
      .split('{일시}').join(iv)
      .split('{장소}').join(s.place || '(장소를 입력하세요)')
      .split('{연락처}').join(s.contact || '(연락처를 입력하세요)')
      .split('{회사}').join(s.org || '채용')
      .split('{사이트}').join(a.source || '구인 사이트');
  }

  /* ───────────── 신규 / 수정 ───────────── */
  function openApSheet(id) {
    ui.editId = id || '';
    var a = id ? findAp(id) : null;
    $('apSheetTitle').textContent = a ? '지원자 정보 수정' : '지원자 추가';
    $('fName').value = a ? a.name : '';
    $('fPhone').value = a ? a.phone : '';
    $('fAge').value = a ? a.age : '';
    $('fGender').value = a ? a.gender : '';
    $('fApplied').value = a ? a.appliedAt : todayKey();
    var src = a ? (a.source || '알바몬') : '알바몬';
    var sel = $('fSource');
    var hasOpt = Array.prototype.some.call(sel.options, function (o) { return o.value === src || o.text === src; });
    if (!hasOpt && src) {
      var op = document.createElement('option');
      op.value = src; op.text = src;
      sel.appendChild(op);
    }
    sel.value = src;
    $('fEmail').value = a ? a.email : '';
    $('fMemo').value = a ? a.note : '';
    $('apErr').textContent = '';
    openSheet('apSheet');
    setTimeout(function () { try { $('fName').focus(); } catch (e) { } }, 260);
  }

  function saveApSheet() {
    var name = $('fName').value.trim();
    var phone = $('fPhone').value.trim();
    if (!name) { $('apErr').textContent = '이름을 적어 주세요.'; $('fName').focus(); return; }
    if (name.length > 30) { $('apErr').textContent = '이름이 너무 길어요.'; return; }
    var vals = {
      name: name,
      phone: phone,
      age: $('fAge').value.trim(),
      gender: $('fGender').value,
      appliedAt: $('fApplied').value || todayKey(),
      source: $('fSource').value,
      email: $('fEmail').value.trim(),
      note: $('fMemo').value.trim()
    };
    if (ui.editId) {
      var a = findAp(ui.editId);
      if (a) {
        var changed = [];
        ['name', 'phone', 'age', 'gender', 'appliedAt', 'source', 'email', 'note'].forEach(function (k) {
          if (String(a[k] || '') !== String(vals[k] || '')) changed.push(k);
          a[k] = vals[k];
        });
        a.updatedAt = nowISO();
        if (changed.length) logLine(a, '정보 수정 (' + changed.length + '항목)');
        save(); render();
        if (ui.detailId === a.id) renderDetail();
        toast('수정했어요');
      }
    } else {
      var ap = normalizeAp(vals);
      ap.status = 'wait';
      ap.stage = 0;
      ap.createdAt = ap.updatedAt = nowISO();
      logLine(ap, '신규 등록 (' + (vals.source || '직접') + ')');
      state.applicants.unshift(ap);
      ui.listOpen = true; ui.stage = null; ui.status = 'all'; ui.quick = null;
      save(); render();
      toast(ap.name + ' 님을 추가했어요');
    }
    closeSheet('apSheet');
  }

  function deleteAp(id, fromDetail) {
    var a = findAp(id); if (!a) return;
    if (!confirm('“' + a.name + '” 님을 명단에서 지울까요?\n(구글 시트에 이미 올라간 행은 지워지지 않습니다)')) return;
    state.applicants = state.applicants.filter(function (x) { return x.id !== id; });
    save(); render();
    if (fromDetail) closeSheet('dtSheet');
    toast('명단에서 지웠어요');
  }

  /* ───────────── 상세 ───────────── */
  function openDetail(id) {
    ui.detailId = id;
    ui.msgTpl = state.templates[0] ? state.templates[0].id : '';
    renderDetail();
    openSheet('dtSheet');
  }

  function renderDetail() {
    var a = findAp(ui.detailId);
    var box = $('dtBody');
    if (!a) { box.innerHTML = '<p style="font-size:13px;color:var(--ink-3)">지원자를 찾을 수 없습니다.</p>'; return; }
    var st = statusOf(a.status);
    var initial = (a.name || '?').slice(0, 1);
    var h = '';

    h += '<div class="dt-hero"><div class="dt-av">' + esc(initial) + '</div>' +
      '<div class="nm"><b>' + esc(a.name || '이름 없음') + '</b><span>' + esc([a.age ? '만 ' + a.age + '세' : '', a.gender, a.source].filter(Boolean).join(' · ') || '정보 없음') + '</span></div>' +
      '<span class="badge ' + st.cls + '">' + st.label + '</span></div>';

    h += '<div class="dt-rows">';
    h += '<div class="dt-row"><span class="k">연락처</span><span class="v mono">' + (a.phone ? esc(a.phone) : '—') + '</span></div>';
    if (a.email) h += '<div class="dt-row"><span class="k">이메일</span><span class="v">' + esc(a.email) + '</span></div>';
    h += '<div class="dt-row"><span class="k">지원</span><span class="v">' + esc([a.source, a.appliedAt ? fmtKor(a.appliedAt) : ''].filter(Boolean).join(' · ')) + '</span></div>';
    h += '<div class="dt-row"><span class="k">면접</span><span class="v">' + (a.interviewAt ? esc(fmtKor(a.interviewAt) + ' ' + fmtTime(a.interviewAt)) : '미정') + '</span></div>';
    h += '<div class="dt-row"><span class="k">진행 단계</span><span class="v"><b>' + esc(STAGES[stageIdx(a)]) + '</b> (' + (stageIdx(a) + 1) + '/' + STAGES.length + ')</span></div>';
    h += '</div>';

    h += '<div class="dt-mini">' +
      (telHref(a.phone) ? '<button type="button" class="call" data-act="dial" data-id="' + esc(a.id) + '">전화 걸기</button>' : '') +
      (telHref(a.phone) ? '<button type="button" data-act="sms" data-id="' + esc(a.id) + '">문자</button>' : '') +
      '<button type="button" data-act="copy-info" data-id="' + esc(a.id) + '">정보 복사</button>' +
      '</div>';

    h += '<p class="dt-sec">진행 단계 — 4단계</p>';
    h += '<div class="stepper" style="display:flex;gap:4px">';
    STAGES.forEach(function (s, i) {
      var cur = stageIdx(a);
      var cls = i < cur ? 'on st-ivdone' : (i === cur ? 'on st-pass' : '');
      h += '<button type="button" class="sbtn ' + cls + '" data-act="stage" data-id="' + esc(a.id) + '" data-stage="' + i + '" style="flex:1 1 0;min-width:0;justify-content:center">' + (i + 1) + '. ' + s + '</button>';
    });
    h += '</div>';

    h += '<p class="dt-sec">세부 상태</p>';
    h += '<div class="st-wrap">';
    STATUS.forEach(function (s) {
      var on = s.k === a.status;
      h += '<button type="button" class="sbtn ' + (on ? 'on ' + s.cls : '') + '" data-act="status" data-id="' + esc(a.id) + '" data-status="' + s.k + '">' + s.label + '</button>';
    });
    h += '</div>';

    h += '<p class="dt-sec">자격시험 · 응원</p>';
    h += '<div class="dt-mini" style="margin-top:0">' +
      '<button type="button" class="' + (a.exam ? 'call' : '') + '" data-act="exam" data-id="' + esc(a.id) + '">' +
      (a.exam ? '자격시험 합격 ✓' : '자격시험 미응시') + '</button>' +
      (telHref(a.phone) && state.templates.some(function (t) { return t.id === 'tpl_cheer'; })
        ? '<button type="button" data-act="cheer-sms" data-id="' + esc(a.id) + '">응원 문자</button>'
        : '') +
      '</div>';

    h += '<p class="dt-sec">면접 일시</p>';
    h += '<div class="iv-edit" style="margin-top:0">' +
      '<input type="date" id="dtIvDate" value="' + esc((a.interviewAt || '').slice(0, 10)) + '" aria-label="면접 날짜">' +
      '<input type="time" id="dtIvTime" value="' + esc((a.interviewAt || '').slice(11, 16)) + '" aria-label="면접 시간">' +
      '<button type="button" class="go" data-act="dt-iv-save" data-id="' + esc(a.id) + '">저장</button>' +
      '</div>';
    if (a.interviewAt) h += '<div class="iv-extra"><button type="button" class="warn" data-act="iv-clear" data-id="' + esc(a.id) + '">면접일시 지우기</button></div>';

    h += '<p class="dt-sec">진행 메모</p>';
    h += '<textarea class="ap-note" rows="3" data-note="' + esc(a.id) + '" placeholder="통화 결과 · 면접 인상 · 요청사항">' + esc(a.note) + '</textarea>';

    h += '<p class="dt-sec">문자 보내기</p>';
    h += '<div class="tpl-pick">';
    state.templates.forEach(function (t) {
      h += '<button type="button" class="' + (ui.msgTpl === t.id ? 'on' : '') + '" data-act="msg-pick" data-id="' + esc(t.id) + '">' + esc(t.title) + '</button>';
    });
    h += '</div>';
    var tpl = null;
    state.templates.forEach(function (t) { if (t.id === ui.msgTpl) tpl = t; });
    if (tpl) {
      var body = fillTpl(tpl.body, a);
      window.__msgBody = body;
      h += '<div class="msg-preview" id="msgPreview">' + esc(body) + '</div>';
      h += '<div class="msg-act">' +
        '<button type="button" class="pri" data-act="msg-copy">문구 복사</button>' +
        (telHref(a.phone) ? '<button type="button" data-act="msg-sms" data-id="' + esc(a.id) + '">문자 앱 열기</button>' : '') +
        '</div>';
    } else {
      h += '<p style="font-size:12px;color:var(--ink-3)">자료실에 템플릿이 없습니다.</p>';
    }

    h += '<p class="dt-sec">기록</p>';
    if (a.log.length) {
      h += '<ul class="log">' + a.log.slice(0, 12).map(function (l) {
        var d = new Date(l.at);
        return '<li><time>' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + '</time><span>' + esc(l.text) + '</span></li>';
      }).join('') + '</ul>';
    } else {
      h += '<p style="font-size:12px;color:var(--ink-3)">기록이 없습니다.</p>';
    }

    box.innerHTML = h;
  }

  /* ───────────── 오늘 확인콜 ───────────── */
  function renderCall() {
    var tk = todayKey();
    var today = ivOnDay(tk);
    var miss = state.applicants.filter(function (a) { return ['wait', 'miss', 'retry'].indexOf(a.status) >= 0; })
      .sort(function (x, y) { return x.updatedAt < y.updatedAt ? 1 : -1; });
    $('callMeta').innerHTML = '오늘 면접 <b>' + today.length + '명</b> · 통화 대기 <b>' + miss.length + '명</b>';
    var tab = ui.callTab;
    var h = '';
    function row(a, kind) {
      var st = statusOf(a.status);
      var tel = telHref(a.phone);
      var when = kind === 'today'
        ? (a.interviewAt ? fmtTime(a.interviewAt) : '시간 미정')
        : st.label;
      var chips = CALL_RES.map(function (k) {
        var s = statusOf(k);
        return '<button type="button" class="sbtn ' + (a.status === k ? 'on ' + s.cls : '') + '" data-act="status" data-id="' + esc(a.id) + '" data-status="' + k + '">' + s.label + '</button>';
      }).join('');
      return '<article class="ap ' + st.cls + '" style="margin-bottom:8px">' +
        '<div class="ap-top"><span class="badge ' + st.cls + '">' + esc(when) + '</span>' +
        (a.source ? '<span class="ap-src">' + esc(a.source) + '</span>' : '') +
        '<span class="ap-when">' + (a.appliedAt ? fmtMD(a.appliedAt) + ' 지원' : '') + '</span></div>' +
        '<div class="ap-name"><b>' + esc(a.name || '이름 없음') + '</b></div>' +
        '<div class="ap-tel">' +
        (tel ? '<button type="button" class="num" data-act="copy-phone" data-id="' + esc(a.id) + '">' + esc(a.phone) + '</button>' +
          '<button type="button" class="mini call" data-act="dial" data-id="' + esc(a.id) + '">전화</button>' +
          '<button type="button" class="mini" data-act="sms" data-id="' + esc(a.id) + '">문자</button>'
          : '<span class="none">연락처 미등록</span>') +
        (kind === 'today'
          ? '<button type="button" class="mini ' + (a.pre ? 'call' : '') + '" data-act="pre" data-id="' + esc(a.id) + '">' + (a.pre ? '확인콜 완료' : '사전 확인콜') + '</button>'
          : '') +
        '</div>' +
        '<div class="ap-steps">' + chips + '</div>' +
        '<div class="ap-foot"><button type="button" class="lnk" data-act="copy-info" data-id="' + esc(a.id) + '">정보 복사</button>' +
        '<button type="button" class="lnk b" data-act="detail" data-id="' + esc(a.id) + '">기록 · 상세</button></div>' +
        '</article>';
    }
    if (tab !== 'miss') {
      h += '<p class="dt-sec" style="margin-top:2px">오늘 면접 확인콜</p>';
      h += today.length ? today.map(function (a) { return row(a, 'today'); }).join('')
        : '<div class="empty" style="padding:22px 14px"><p style="font-size:12.5px">오늘 면접이 잡힌 지원자가 없습니다.</p></div>';
    }
    if (tab !== 'today') {
      h += '<p class="dt-sec">아직 통화 전</p>';
      h += miss.length ? miss.map(function (a) { return row(a, 'miss'); }).join('')
        : '<div class="empty" style="padding:22px 14px"><p style="font-size:12.5px">통화 대기 중인 지원자가 없습니다.</p></div>';
    }
    $('callBody').innerHTML = h;
    Array.prototype.forEach.call($('callTabs').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-call-tab') === tab);
    });
  }

  /* ───────────── 달력 이미지 ───────────── */
  function makeCalImage() {
    ensureCal();
    var y = ui.cal.y, m = ui.cal.m;
    var W = 1080;
    var gx = 60, gy = 250, cw = (W - 120) / 7, ch = 92;
    var first = new Date(y, m, 1), startDow = first.getDay(), days = new Date(y, m + 1, 0).getDate();
    var rows = Math.ceil((startDow + days) / 7);
    var monthIv = ivList().filter(function (a) { return inMonth(a, y, m); });
    monthIv.sort(function (a, b) { return a.interviewAt < b.interviewAt ? -1 : 1; });
    var shown = Math.min(monthIv.length, 12);
    var listTop = gy + rows * ch + 46;
    var H = listTop + 74 + Math.max(shown, 1) * 46 + (monthIv.length > shown ? 40 : 0) + 76;
    if (H < 900) H = 900;

    var c = document.createElement('canvas');
    c.width = W; c.height = Math.round(H);
    var g = c.getContext('2d');
    var FONT = '"Apple SD Gothic Neo","Pretendard","Noto Sans KR","Malgun Gothic",sans-serif';

    g.fillStyle = '#FAF8F5'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#8A1533';
    g.fillRect(0, 0, W, 210);
    g.fillStyle = 'rgba(255,255,255,.10)';
    g.beginPath(); g.arc(940, 30, 150, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FBEFD6';
    g.font = '600 30px ' + FONT;
    g.fillText('면접 일정', 64, 92);
    g.font = '800 64px ' + FONT;
    g.fillText(y + '년 ' + (m + 1) + '월', 62, 166);
    g.font = '600 26px ' + FONT;
    g.textAlign = 'right';
    g.fillStyle = 'rgba(251,239,214,.85)';
    g.fillText('면접 ' + monthIv.length + '명', W - 64, 120);
    g.fillText('최종합격 ' + countBy(function (a) { return a.status === 'pass'; }) + '명', W - 64, 160);
    g.textAlign = 'left';

    /* 요일 */
    var dows = ['일', '월', '화', '수', '목', '금', '토'];
    g.font = '700 24px ' + FONT;
    dows.forEach(function (d, i) {
      g.fillStyle = i === 0 ? '#B4574F' : (i === 6 ? '#5A6E9B' : '#8A7871');
      g.textAlign = 'center';
      g.fillText(d, gx + cw * i + cw / 2, gy - 12);
    });
    g.textAlign = 'left';

    /* 날짜 칸 */
    var counts = {};
    ivList().forEach(function (a) { var k = a.interviewAt.slice(0, 10); counts[k] = (counts[k] || 0) + 1; });
    var tk = todayKey();
    for (var i = 0; i < rows * 7; i++) {
      var rw = Math.floor(i / 7), col = i % 7;
      var x = gx + col * cw, yTop = gy + rw * ch;
      var dayN = i - startDow + 1;
      if (dayN < 1 || dayN > days) continue;
      var key = y + '-' + pad2(m + 1) + '-' + pad2(dayN);
      var n = counts[key] || 0;
      if (n) {
        g.fillStyle = '#F8E7EB';
        roundRect(g, x + 5, yTop + 5, cw - 10, ch - 10, 16); g.fill();
        g.strokeStyle = '#E9C9D2'; g.lineWidth = 2;
        roundRect(g, x + 5, yTop + 5, cw - 10, ch - 10, 16); g.stroke();
      }
      if (key === tk) {
        g.strokeStyle = '#8A1533'; g.lineWidth = 3;
        roundRect(g, x + 5, yTop + 5, cw - 10, ch - 10, 16); g.stroke();
      }
      g.font = '700 28px ' + FONT;
      g.fillStyle = n ? '#8A1533' : (col === 0 ? '#B4574F' : (col === 6 ? '#5A6E9B' : '#3A2E2A'));
      g.textAlign = 'center';
      g.fillText(String(dayN), x + cw / 2, yTop + 42);
      if (n) {
        g.font = '800 20px ' + FONT;
        g.fillStyle = '#8A1533';
        g.fillText(n + '명', x + cw / 2, yTop + 72);
      }
      g.textAlign = 'left';
    }

    /* 목록 */
    var ly = listTop;
    g.fillStyle = '#8A1533';
    g.font = '800 28px ' + FONT;
    g.fillText('이번 달 면접 명단', 60, ly);
    g.fillStyle = '#EBE0D7';
    g.fillRect(60, ly + 16, W - 120, 2);
    ly += 58;

    if (!monthIv.length) {
      g.fillStyle = '#9B8B84';
      g.font = '600 24px ' + FONT;
      g.fillText('이번 달에 잠힌 면접이 없습니다.', 60, ly);
    } else {
      monthIv.slice(0, shown).forEach(function (a) {
        var d = parseDT(a.interviewAt);
        g.fillStyle = '#8A1533';
        g.font = '800 24px ' + FONT;
        g.fillText((d.getMonth() + 1) + '/' + d.getDate() + ' (' + DOW[d.getDay()] + ')', 60, ly);
        g.fillStyle = '#241C1A';
        g.font = '700 26px ' + FONT;
        g.fillText(fmtTime(a.interviewAt), 250, ly);
        g.fillText((a.name || '이름 없음').slice(0, 10), 450, ly);
        g.fillStyle = '#8A7871';
        g.font = '600 22px ' + FONT;
        g.fillText(statusOf(a.status).label, 790, ly);
        ly += 46;
      });
      if (monthIv.length > shown) {
        g.fillStyle = '#9B8B84';
        g.font = '600 22px ' + FONT;
        g.fillText('외 ' + (monthIv.length - shown) + '명', 60, ly);
      }
    }

    g.fillStyle = '#9B8B84';
    g.font = '600 20px ' + FONT;
    g.textAlign = 'right';
    g.fillText('도입 대상자 · 채용 보드', W - 60, H - 34);
    g.textAlign = 'left';
    return c.toDataURL('image/png');
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function openCalImage() {
    var url = makeCalImage();
    $('imgPreview').src = url;
    $('imgDownload').href = url;
    $('imgDownload').download = '면접달력_' + ui.cal.y + '-' + pad2(ui.cal.m + 1) + '.png';
    $('imgTitle').textContent = ui.cal.y + '년 ' + (ui.cal.m + 1) + '월 면접 달력';
    openSheet('imgSheet');
  }

  /* ───────────── 자료실 동작 ───────────── */
  function openTpl(tplId) {
    ui.tplId = tplId || '';
    var t = null;
    state.templates.forEach(function (x) { if (x.id === tplId) t = x; });
    $('tplSheetTitle').textContent = t ? '템플릿 편집' : '새 템플릿';
    $('tTitle').value = t ? t.title : '';
    $('tTag').value = t ? t.tag : '안내';
    $('tBody').value = t ? t.body : '';
    $('tplErr').textContent = '';
    $('tplDel').style.display = t ? '' : 'none';
    openSheet('tplSheet');
  }
  function saveTpl() {
    var title = $('tTitle').value.trim();
    var body = $('tBody').value.trim();
    if (!title) { $('tplErr').textContent = '제목을 적어 주세요.'; return; }
    if (!body) { $('tplErr').textContent = '문구를 적어 주세요.'; return; }
    if (ui.tplId) {
      state.templates.forEach(function (t) { if (t.id === ui.tplId) { t.title = title; t.tag = $('tTag').value.trim() || '안내'; t.body = body; } });
      toast('템플릿을 저장했어요');
    } else {
      state.templates.unshift({ id: 'tpl_' + Math.random().toString(36).slice(2, 8), title: title, tag: $('tTag').value.trim() || '안내', body: body });
      toast('템플릿을 만들었어요');
    }
    save(); renderKit(); closeSheet('tplSheet');
  }
  function delTpl() {
    if (!ui.tplId) return;
    if (!confirm('이 템플릿을 지울까요?')) return;
    state.templates = state.templates.filter(function (t) { return t.id !== ui.tplId; });
    save(); renderKit(); closeSheet('tplSheet');
    toast('지웠어요');
  }

  /* ───────────── sheets (modals) ───────────── */
  var openStack = [];
  function openSheet(id) {
    var el = $(id);
    if (!el || !el.hidden) return;
    el.hidden = false;
    openStack.push(id);
    document.body.style.overflow = 'hidden';
  }
  function closeSheet(id) {
    var el = $(id);
    if (!el) return;
    el.hidden = true;
    openStack = openStack.filter(function (x) { return x !== id; });
    if (!openStack.length) document.body.style.overflow = '';
  }
  function closeTop() {
    if (openStack.length) closeSheet(openStack[openStack.length - 1]);
  }

  /* ───────────── 설정 UI ───────────── */
  function syncSettingsUi() {
    var s = state.settings;
    var connected = !!(s.webAppUrl || s.sheetId);
    $('connTitle').textContent = connected ? (s.webAppUrl ? '앱스 스크립트로 연결됨' : '구글 로그인으로 연결됨') : '연결 안 됨';
    $('connSub').textContent = connected
      ? (s.webAppUrl || ('시트 ' + (s.sheetId || '').slice(0, 14) + '…'))
      : '이 기기에만 저장 중 · 시트를 연결하면 백업됩니다';
    var dot = $('connDot');
    dot.textContent = connected ? '연결됨' : '미연결';
    dot.classList.toggle('on', connected);
    $('connLast').textContent = s.lastSyncAt ? ('마지막 동기화 ' + fmtStamp(s.lastSyncAt)) : '마지막 동기화 —';
    $('fGasUrl').value = s.webAppUrl || '';
    $('fClientId').value = s.clientId || '';
    $('fSheet').value = s.sheetId || '';
    $('fTab').value = s.sheetName || '지원자_관리대장';
    $('autoSync').checked = !!s.autoSync;
    $('fOrg').value = s.org || '';
    $('fPlace').value = s.place || '';
    $('fContact').value = s.contact || '';
    $('metaVer').textContent = APP_VERSION;
    $('metaCount').textContent = state.applicants.length;
    $('metaTpl').textContent = state.templates.length;

    Array.prototype.forEach.call($('modeSeg').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === (s.mode || 'gas'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-panel]'), function (p) {
      p.classList.toggle('on', p.getAttribute('data-panel') === (s.mode || 'gas'));
    });
    Array.prototype.forEach.call($('themeSeg').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-theme-set') === (s.theme || 'auto'));
    });
    if ($('originHint') && !$('originHint').dataset.done) {
      $('originHint').textContent = location.origin + '/';
      $('originHint').dataset.done = '1';
    }
  }

  /* ───────────── 백업 ───────────── */
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function exportJson() {
    var copy = JSON.parse(JSON.stringify(state));
    download('도입대상자_백업_' + todayKey() + '.json', JSON.stringify(copy, null, 2), 'application/json');
    toast('JSON 백업 파일을 만들었어요');
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    var head = ['이름', '나이', '성별', '연락처', '이메일', '유입경로', '지원일', '상태', '면접일시', '메모'];
    var rows = state.applicants.map(function (a) {
      return [a.name, a.age, a.gender, a.phone, a.email, a.source, a.appliedAt, statusOf(a.status).label, a.interviewAt, a.note].map(csvCell).join(',');
    });
    download('도입대상자_' + todayKey() + '.csv', '\ufeff' + head.join(',') + '\n' + rows.join('\n'), 'text/csv;charset=utf-8');
    toast('CSV 파일을 만들었어요');
  }
  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else {
        if (ch === '"') q = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
        else if (ch !== '\r') cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  function importCsv(text) {
    var rows = parseCsv(text);
    if (!rows.length) { toast('CSV에 내용이 없어요', 'err'); return; }
    var head = rows[0].map(function (h) { return h.trim(); });
    var idx = {};
    head.forEach(function (h, i) { idx[h] = i; });
    var hasHead = head.indexOf('이름') >= 0;
    var body = hasHead ? rows.slice(1) : rows;
    var added = 0;
    body.forEach(function (r) {
      function get(k, alt) { var i = idx[k]; if (i === undefined) i = idx[alt]; return i === undefined ? '' : String(r[i] || '').trim(); }
      var name = get('이름', '성명');
      if (!name) return;
      var ap = normalizeAp({
        name: name, age: get('나이'), gender: get('성별'), phone: get('연락처', '전화번호'),
        email: get('이메일'), source: get('유입경로', '사이트'), appliedAt: get('지원일') || todayKey(),
        status: statusKeyFromLabel(get('상태')), interviewAt: get('면접일시') || '', note: get('메모')
      });
      ap.createdAt = ap.updatedAt = nowISO();
      logLine(ap, 'CSV 가져오기');
      state.applicants.push(ap);
      added++;
    });
    save(); render();
    toast(added + '명을 가져왔어요');
  }
  function importJson(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { toast('JSON 파일을 읽을 수 없어요', 'err'); return; }
    var list = Array.isArray(data) ? data : (data.applicants || []);
    if (!Array.isArray(list)) { toast('지원자 목록이 없어요', 'err'); return; }
    var byId = {};
    state.applicants.forEach(function (a) { byId[a.id] = a; });
    var added = 0, updated = 0;
    list.forEach(function (raw) {
      var a = normalizeAp(raw);
      var ex = byId[a.id];
      if (ex) {
        if (String(a.updatedAt) > String(ex.updatedAt)) {
          for (var k in a) ex[k] = a[k];
          updated++;
        }
      } else {
        state.applicants.push(a); byId[a.id] = a; added++;
      }
    });
    if (Array.isArray(data.templates) && data.templates.length) {
      var ids = {};
      state.templates.forEach(function (t) { ids[t.id] = 1; });
      data.templates.forEach(function (t) {
        if (!ids[t.id]) state.templates.push({ id: t.id || ('tpl_' + Math.random().toString(36).slice(2, 8)), title: t.title || '템플릿', tag: t.tag || '안내', body: t.body || '' });
      });
    }
    save(); render();
    toast('백업 불러오기 완료 · 새로 ' + added + '명 · 갱신 ' + updated + '명');
  }
  function addDemo() {
    var demo = [
      { name: '김샘플', age: '38', gender: '여', phone: '010-0000-0000', source: '알바몬', appliedAt: todayKey(), status: 'iv', interviewAt: todayKey() + 'T11:00', note: '샘플 데이터 · 오전 통화 가능' },
      { name: '이체험', age: '45', gender: '남', phone: '010-0000-0001', source: '잡코리아', appliedAt: todayKey(), status: 'wait', interviewAt: '', note: '샘플 데이터 · 3년 경력' }
    ];
    demo.forEach(function (d) {
      var a = normalizeAp(d);
      a.stage = d.status === 'iv' ? 1 : 0;
      a.createdAt = a.updatedAt = nowISO();
      logLine(a, '샘플로 추가');
      state.applicants.unshift(a);
    });
    save(); render();
    toast('샘플 2건을 넣었어요');
  }
  function wipeAll() {
    if (!confirm('이 기기의 지원자 ' + state.applicants.length + '명과 기록을 모두 지울까요?\n되돌릴 수 없습니다.')) return;
    if (!confirm('정말 지울까요? 필요하면 먼저 JSON 백업을 받아 두세요.')) return;
    state.applicants = [];
    save(); render();
    toast('모두 지웠어요');
  }

  /* ───────────── events ───────────── */
  function switchTab(tab) {
    ui.tab = tab;
    ['list', 'cal', 'kit'].forEach(function (t) {
      $('view-' + t).hidden = (t !== tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tabbar button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === tab);
    });
    $('btnAdd').classList.toggle('hide', tab !== 'list');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab === 'cal') renderCalendar();
    if (tab === 'kit') renderKit();
  }

  function bindEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      var closeEl = t.closest('[data-close]');
      if (closeEl) {
        var wrap = closeEl.closest('.sheet-wrap');
        if (wrap) closeSheet(wrap.id);
        return;
      }
      var tabBtn = t.closest('[data-tab]');
      if (tabBtn) { switchTab(tabBtn.getAttribute('data-tab')); return; }

      var el = t.closest('[data-act]');
      if (!el) return;
      var act = el.getAttribute('data-act');
      var id = el.getAttribute('data-id');

      switch (act) {
        case 'filter':
          /* 같은 칩을 한 번 더 누르면 목록을 접어 기본 화면으로 */
          if (ui.status === el.getAttribute('data-filter') && ui.quick === null && ui.stage === null && ui.listOpen) {
            ui.listOpen = false;
          } else {
            ui.status = el.getAttribute('data-filter');
            ui.quick = null; ui.stage = null; ui.listOpen = true;
          }
          renderHero(); renderStages(); renderChips(); renderList(); break;
        case 'stage-filter':
          var sn = Number(el.getAttribute('data-stage'));
          if (ui.stage === sn) { ui.stage = null; ui.listOpen = false; }
          else { ui.stage = sn; ui.status = 'all'; ui.quick = null; ui.listOpen = true; }
          renderHero(); renderStages(); renderChips(); renderList(); break;
        case 'stage-clear':
          ui.stage = null; renderStages(); renderChips(); renderList(); break;
        case 'list-fold':
          ui.listOpen = false; renderList();
          try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { }
          break;
        case 'show-all':
          ui.stage = null; ui.status = 'all'; ui.quick = null; ui.q = '';
          if ($('q')) $('q').value = '';
          if ($('qClear')) $('qClear').hidden = true;
          ui.listOpen = true;
          renderHero(); renderStages(); renderChips(); renderList(); break;
        case 'dial':
          dialAp(id); break;
        case 'sms':
          smsAp(id); break;
        case 'copy-phone':
          var apa = findAp(id);
          if (apa) {
            copyText(digits(apa.phone)).then(function (ok) {
              toast(ok ? '번호를 복사했어요' : '복사가 막혔어요. 번호를 길게 눌러 주세요', ok ? '' : 'err');
            });
            haptic();
          }
          break;
        case 'msg-sms':
          smsAp(id, window.__msgBody || ''); break;
        case 'cheer-sms':
          var cheer = state.templates.filter(function (t) { return t.id === 'tpl_cheer'; })[0];
          smsAp(id, cheer ? fillTpl(cheer.body, findAp(id) || {}) : ''); break;
        case 'quick-clear':
          ui.quick = null; ui.status = 'all'; ui.stage = null; ui.listOpen = false;
          renderChips(); renderHero(); renderStages(); renderList(); break;
        case 'status':
          var snew = el.getAttribute('data-status');
          /* 2026-12-10: 바꾼 카드가 필터에 가려 사라지지 않게 조건을 먼저 풀어 둡니다 */
          if (el.closest && el.closest('#list')) {
            if (ui.status !== 'all' && ui.status !== snew) ui.status = 'all';
            var as0 = findAp(id);
            if (ui.stage !== null && as0 && !inStage(as0, ui.stage)) ui.stage = null;
          }
          setStatus(id, snew);
          if (ui.detailId === id) renderDetail();
          if (!$('callSheet').hidden) renderCall();
          break;
        case 'stage':
          setStage(id, Number(el.getAttribute('data-stage')));
          break;
        case 'detail':
          openDetail(id); break;
        case 'add':
          openApSheet(''); break;
        case 'iv-edit':
          ui.ivEdit = id; renderList();
          setTimeout(function () {
            var card = document.querySelector('[data-card="' + id + '"]');
            if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            var inp = document.querySelector('[data-iv-date="' + id + '"]');
            if (inp) { try { inp.focus(); } catch (e) { } }
          }, 80);
          break;
        case 'iv-close':
          ui.ivEdit = ''; renderList(); break;
        case 'iv-save':
          saveIv(id, (document.querySelector('[data-iv-date="' + id + '"]') || {}).value, (document.querySelector('[data-iv-time="' + id + '"]') || {}).value);
          break;
        case 'iv-clear':
          clearIv(id);
          if (ui.detailId === id) renderDetail();
          break;
        case 'dt-iv-save':
          saveIv(id, ($('dtIvDate') || {}).value, ($('dtIvTime') || {}).value, false);
          renderDetail();
          break;
        case 'copy-info':
          copyInfo(id); break;
        case 'pre':
          togglePre(id); break;
        case 'exam':
          var ap0 = findAp(id);
          if (ap0) {
            ap0.exam = !ap0.exam;
            logLine(ap0, ap0.exam ? '자격시험 합격' : '자격시험 미응시로 변경');
            ap0.updatedAt = nowISO();
            save(); renderList(); renderDetail();
            toast(ap0.exam ? '자격시험 합격으로 표시했어요' : '미응시로 되돌렸어요');
          }
          break;
        case 'msg-pick':
          ui.msgTpl = el.getAttribute('data-id'); renderDetail(); break;
        case 'msg-copy':
          copyText(window.__msgBody || '').then(function (ok) { toast(ok ? '문구를 복사했어요' : '복사가 막혀 있어요', ok ? '' : 'err'); });
          break;
        case 'tpl-copy':
          var tp = null;
          state.templates.forEach(function (x) { if (x.id === id) tp = x; });
          if (tp) copyText(tp.body).then(function (ok) { toast(ok ? '템플릿 문구를 복사했어요' : '복사가 막혀 있어요. 길게 눌러 선택해 주세요', ok ? '' : 'err'); });
          break;
        case 'tpl-edit':
          openTpl(id); break;
        case 'tpl-expand':
          ui.expanded[id] = !ui.expanded[id]; renderKit(); break;
        case 'cal-day':
          ui.cal.sel = el.getAttribute('data-day');
          renderCalendar(); break;
        case 'cal-month':
          var delta = Number(el.getAttribute('data-delta'));
          var nm = ui.cal.m + delta, ny = ui.cal.y;
          if (nm < 0) { nm = 11; ny--; } if (nm > 11) { nm = 0; ny++; }
          ui.cal.y = ny; ui.cal.m = nm;
          renderCalendar(); break;
        case 'cal-today':
          var d0 = new Date();
          ui.cal.y = d0.getFullYear(); ui.cal.m = d0.getMonth(); ui.cal.sel = todayKey();
          renderCalendar(); break;
        case 'cal-img':
          openCalImage(); break;
      }
    });

    /* 검색 */
    $('q').addEventListener('input', function () {
      ui.q = this.value;
      $('qClear').hidden = !this.value;
      if (this.value.trim()) ui.listOpen = true;   /* 검색하면 목록을 펼칩니다 */
      renderList();
    });
    $('qClear').addEventListener('click', function () {
      $('q').value = ''; ui.q = ''; this.hidden = true; renderList(); $('q').focus();
    });

    /* 빠른 필터 */
    $('qbCall').addEventListener('click', function () {
      if (ui.quick === 'call' && ui.listOpen) { ui.quick = null; ui.listOpen = false; }
      else { ui.quick = 'call'; ui.status = 'all'; ui.stage = null; ui.listOpen = true; }
      renderHero(); renderStages(); renderChips(); renderList();
    });
    $('qbIv').addEventListener('click', function () {
      if (ui.quick === 'iv' && ui.listOpen) { ui.quick = null; ui.listOpen = false; }
      else { ui.quick = 'iv'; ui.status = 'all'; ui.stage = null; ui.listOpen = true; }
      renderHero(); renderStages(); renderChips(); renderList();
    });

    /* 메모 자동 저장 */
    var noteTimers = {};
    document.addEventListener('input', function (e) {
      var ta = e.target.closest('[data-note]');
      if (!ta) return;
      var id = ta.getAttribute('data-note');
      var a = findAp(id); if (!a) return;
      var val = ta.value;
      clearTimeout(noteTimers[id]);
      noteTimers[id] = setTimeout(function () {
        a.note = val;
        a.updatedAt = nowISO();
        save();
        var s = document.querySelector('[data-saved="' + id + '"]');
        if (s) { s.classList.add('on'); setTimeout(function () { s.classList.remove('on'); }, 1200); }
      }, 450);
    });

    /* 탭바 */
    Array.prototype.forEach.call(document.querySelectorAll('.tabbar button'), function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });

    $('btnAdd').addEventListener('click', function () { openApSheet(''); });
    $('btnSettings').addEventListener('click', function () { syncSettingsUi(); openSheet('setSheet'); });
    $('btnCallSheet').addEventListener('click', function () { renderCall(); openSheet('callSheet'); });

    /* 확인콜 탭 */
    $('callTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-call-tab]');
      if (!b) return;
      ui.callTab = b.getAttribute('data-call-tab');
      renderCall();
    });

    /* 지원자 폼 */
    $('apSave').addEventListener('click', saveApSheet);

    /* 상세 */
    $('dtClose').addEventListener('click', function () { closeSheet('dtSheet'); });
    $('dtEdit').addEventListener('click', function () {
      var id = ui.detailId;
      closeSheet('dtSheet');
      setTimeout(function () { openApSheet(id); }, 180);
    });
    $('dtDel').addEventListener('click', function () { deleteAp(ui.detailId, true); });

    /* 템플릿 */
    $('btnTplAdd').addEventListener('click', function () { openTpl(''); });
    $('tplSave').addEventListener('click', saveTpl);
    $('tplDel').addEventListener('click', delTpl);

    /* 달력 */
    $('calPrev').addEventListener('click', function () { shiftMonth(-1); });
    $('calNext').addEventListener('click', function () { shiftMonth(1); });
    $('calToday').addEventListener('click', function () {
      var d = new Date(); ui.cal.y = d.getFullYear(); ui.cal.m = d.getMonth(); ui.cal.sel = todayKey(); renderCalendar();
    });
    $('calSaveImg').addEventListener('click', openCalImage);

    /* 설정 */
    $('modeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      state.settings.mode = b.getAttribute('data-mode');
      save(); syncSettingsUi();
    });
    $('themeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-theme-set]');
      if (!b) return;
      state.settings.theme = b.getAttribute('data-theme-set');
      applyTheme(); save(); syncSettingsUi();
    });
    ['fGasUrl', 'fClientId', 'fSheet', 'fTab', 'fOrg', 'fPlace', 'fContact'].forEach(function (fid) {
      var el = $(fid);
      if (!el) return;
      el.addEventListener('change', function () {
        if (fid === 'fGasUrl') state.settings.webAppUrl = el.value.trim();
        if (fid === 'fClientId') state.settings.clientId = el.value.trim();
        if (fid === 'fSheet') state.settings.sheetId = el.value.trim();
        if (fid === 'fTab') state.settings.sheetName = el.value.trim() || '지원자_관리대장';
        if (fid === 'fOrg') state.settings.org = el.value.trim();
        if (fid === 'fPlace') state.settings.place = el.value.trim();
        if (fid === 'fContact') state.settings.contact = el.value.trim();
        save(); renderSyncPill(); renderKit();
      });
    });
    $('autoSync').addEventListener('change', function () {
      state.settings.autoSync = this.checked; save();
    });
    $('btnExportJson').addEventListener('click', exportJson);
    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnImportJson').addEventListener('click', function () { $('fileJson').click(); });
    $('btnImportCsv').addEventListener('click', function () { $('fileCsv').click(); });
    $('fileJson').addEventListener('change', function () {
      var f = this.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { importJson(String(fr.result)); };
      fr.readAsText(f);
      this.value = '';
    });
    $('fileCsv').addEventListener('change', function () {
      var f = this.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { importCsv(String(fr.result)); };
      fr.readAsText(f);
      this.value = '';
    });
    $('btnDemo').addEventListener('click', addDemo);
    $('btnWipe').addEventListener('click', wipeAll);

    /* ESC */
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeTop();
    });
  }

  function shiftMonth(delta) {
    ensureCal();
    var m = ui.cal.m + delta, y = ui.cal.y;
    if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
    ui.cal.y = y; ui.cal.m = m;
    renderCalendar();
  }

  /* ───────────── theme ───────────── */
  function applyTheme() {
    var t = state.settings.theme || 'auto';
    document.documentElement.setAttribute('data-theme', t);
    /* 상태바 색: 수동 선택이면 그 색 하나, 자동이면 미디어별 두 개 */
    Array.prototype.forEach.call(document.querySelectorAll('meta[name="theme-color"]'), function (m) { m.remove(); });
    function add(color, media) {
      var m = document.createElement('meta');
      m.name = 'theme-color';
      m.content = color;
      if (media) m.setAttribute('media', media);
      document.head.appendChild(m);
    }
    if (t === 'dark') add('#14100F');
    else if (t === 'light') add('#FAF8F5');
    else { add('#FAF8F5', '(prefers-color-scheme: light)'); add('#14100F', '(prefers-color-scheme: dark)'); }
  }

  /* ───────────── PWA ───────────── */
  var PWA = {
    reg: null,
    apply: null,
    register: function () {
      if (!('serviceWorker' in navigator)) return;
      var hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        PWA.reg = reg;
        /* 이미 기다리는 새 버전이 있으면 알림 */
        if (reg.waiting && hadController) showUpdate();
        reg.addEventListener('updatefound', function () {
          var sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', function () {
            /* 첫 설치(컨트롤러 없음)는 알리지 않습니다 */
            if (sw.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
          });
        });
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') { try { reg.update(); } catch (e) { } }
        });
      }).catch(function () { });
      var updating = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!updating) return;   /* 첫 설치·자동 활성화로는 새로고침하지 않음 */
        location.reload();
      });
      PWA.apply = function () {
        updating = true;
        if (PWA.reg && PWA.reg.waiting) PWA.reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        else location.reload();
      };
    }
  };
  function showUpdate() {
    var bar = $('updBar');
    if (!bar || !bar.hidden) return;
    bar.hidden = false;
    $('updGo').addEventListener('click', function () {
      if (PWA.apply) PWA.apply();
      else location.reload();
    });
  }

  /* ───────────── 외부 공개 API (시트 동기화용) ───────────── */
  /* 시트 머리글 — 2026-12-10 '사전콜' 단계가 없어져 단계 열은 4단계 이름을 쓰고,
     사전 확인콜 체크 열은 '사전확인콜'로 이름을 바꿨습니다(열 수는 그대로 15개). */
  var SHEET_HEAD = ['ID', '이름', '나이', '성별', '연락처', '이메일', '유입경로', '지원일', '상태', '면접일시', '메모', '수정시각', '단계', '사전확인콜', '자격시험'];

  window.App = {
    version: APP_VERSION,
    head: SHEET_HEAD,
    statusList: STATUS,
    statusOf: statusOf,
    statusKeyFromLabel: statusKeyFromLabel,
    getState: function () { return state; },
    getRows: function () {
      return state.applicants.map(function (a) {
        return [a.id, a.name, a.age, a.gender, a.phone, a.email, a.source, a.appliedAt,
          statusOf(a.status).label, a.interviewAt, a.note, a.updatedAt, STAGES[stageIdx(a)], a.pre ? 'Y' : '', a.exam ? '합격' : ''];
      });
    },
    mergeRows: function (rows) {
      if (!Array.isArray(rows) || !rows.length) return { added: 0, updated: 0 };
      var byId = {}, byKey = {};
      state.applicants.forEach(function (a) {
        byId[a.id] = a;
        byKey[(a.name || '') + '|' + (a.phone || '')] = a;
      });
      var added = 0, updated = 0;
      rows.forEach(function (r) {
        if (!r || !r.length) return;
        var id = String(r[0] || '').trim();
        var name = String(r[1] == null ? '' : r[1]).trim();
        if (!name && !id) return;
        var phone = String(r[4] == null ? '' : r[4]).trim();
        var ex = (id && byId[id]) || byKey[name + '|' + phone] || null;
        var at = String(r[11] || '').trim() || nowISO();
        var obj = {
          name: name || (ex ? ex.name : ''),
          age: String(r[2] == null ? '' : r[2]).trim(),
          gender: String(r[3] == null ? '' : r[3]).trim(),
          phone: phone,
          email: String(r[5] == null ? '' : r[5]).trim(),
          source: String(r[6] == null ? '' : r[6]).trim(),
          appliedAt: String(r[7] == null ? '' : r[7]).slice(0, 10) || todayKey(),
          status: statusKeyFromLabel(r[8]),
          interviewAt: String(r[9] == null ? '' : r[9]).trim(),
          note: String(r[10] == null ? '' : r[10]),
          exam: String(r[14] == null ? '' : r[14]).trim() === '합격' || String(r[14] || '').trim() === 'Y',
          updatedAt: at
        };
        if (ex) {
          if (String(obj.updatedAt) >= String(ex.updatedAt)) {
            for (var k in obj) if (k !== 'updatedAt' || true) ex[k] = obj[k];
            var stg = statusOf(ex.status).stage;
            if (stg >= 0) ex.stage = Math.max(ex.stage || 0, stg);
            updated++;
          }
        } else {
          var ap = normalizeAp(obj);
          ap.id = id || uid();
          ap.createdAt = ap.updatedAt = at;
          var sg = statusOf(ap.status).stage;
          ap.stage = sg >= 0 ? sg : 0;
          logLine(ap, '시트에서 가져옴');
          state.applicants.push(ap);
          byId[ap.id] = ap;
          added++;
        }
      });
      save(); render();
      return { added: added, updated: updated };
    },
    replaceRows: function (rows) {
      /* 서버가 합친 결과를 그대로 반영 */
      var keep = {};
      state.applicants.forEach(function (a) { keep[a.id] = a; });
      var out = [];
      (rows || []).forEach(function (r) {
        var id = String(r[0] || '').trim();
        var ap = keep[id];
        if (!ap) {
          ap = normalizeAp({
            name: String(r[1] || ''), age: String(r[2] || ''), gender: String(r[3] || ''),
            phone: String(r[4] || ''), email: String(r[5] || ''), source: String(r[6] || ''),
            appliedAt: String(r[7] || ''), status: statusKeyFromLabel(r[8]),
            interviewAt: String(r[9] || ''), note: String(r[10] || ''), updatedAt: String(r[11] || nowISO())
          });
          ap.id = id || uid();
          ap.createdAt = ap.updatedAt;
        } else {
          ap.name = String(r[1] || ap.name);
          ap.age = String(r[2] == null ? '' : r[2]);
          ap.gender = String(r[3] || '');
          ap.phone = String(r[4] || '');
          ap.email = String(r[5] || '');
          ap.source = String(r[6] || '');
          ap.appliedAt = String(r[7] || ap.appliedAt).slice(0, 10);
          ap.status = statusKeyFromLabel(r[8]);
          ap.interviewAt = String(r[9] || '');
          ap.note = String(r[10] || '');
          ap.exam = String(r[14] == null ? '' : r[14]).trim() === '합격' || String(r[14] || '').trim() === 'Y';
          ap.updatedAt = String(r[11] || ap.updatedAt);
          var sg2 = statusOf(ap.status).stage;
          if (sg2 >= 0) ap.stage = Math.max(ap.stage || 0, sg2);
        }
        out.push(ap);
      });
      if (out.length) state.applicants = out;
      save(); render();
      return out.length;
    },
    onSynced: function () {
      state.settings.lastSyncAt = nowISO();
      save(); renderSyncPill(); syncSettingsUi();
    },
    save: save,
    render: render,
    renderSyncPill: renderSyncPill,
    renderDetail: renderDetail,
    toast: toast,
    openDetail: openDetail,
    closeSheet: closeSheet,
    todayKey: todayKey,
    fmtMDIn: fmtMD,
    fmtTimeIn: fmtTime
  };
  window.RecruitPWA = PWA;

  /* ───────────── boot ───────────── */
  function boot() {
    load();
    applyTheme();
    bindEvents();
    render();
    /* 첫 실행: ?add=1 로 열면 바로 추가 화면 */
    try {
      if (/[?&]add=1/.test(location.search)) setTimeout(function () { openApSheet(''); }, 200);
    } catch (e) { }
    /* 자동 동기화 */
    setTimeout(function () {
      if (state.settings.autoSync && (state.settings.webAppUrl || state.settings.sheetId) && navigator.onLine) {
        if (window.RecruitSync && window.RecruitSync.autoPull) window.RecruitSync.autoPull();
      }
    }, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
