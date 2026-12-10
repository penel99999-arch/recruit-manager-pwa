/**
 * 도입 대상자 · 1인 1시트 연동용 Google Apps Script
 * ────────────────────────────────────────────────
 * 사용법
 *  1. 내 구글 시트를 엽니다.  (https://sheets.new)
 *  2. 확장 프로그램 → Apps Script 를 엽니다.
 *  3. 이 파일 내용 전체를 붙여넣고 저장합니다.
 *  4. 배포 → 새 배포 → 유형 '웹 앱'
 *     · 실행 계정: 나
 *     · 액세스 권한: 모든 사용자
 *  5. 배포 후 나오는 웹 앱 URL(…/exec)을 앱 설정에 붙여넣습니다.
 *
 * 이 스크립트는 시트 안에서만 동작하며, 앱이 보낸 지원자 행만 읽고 씁니다.
 */

var SHEET_NAME = '지원자_관리대장';
var HEAD = ['ID', '이름', '나이', '성별', '연락처', '이메일', '유입경로', '지원일', '상태', '면접일시', '메모', '수정시각', '단계', '사전확인콜', '자격시험'];

function doGet(e) {
  try {
    var sh = getSheet();
    return json({ ok: true, version: 1, sheet: sh.getName(), count: Math.max(0, sh.getLastRow() - 1) });
  } catch (err) {
    return json({ ok: false, message: String(err) });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    var action = body.action || 'pull';
    if (action === 'ping') return json({ ok: true, version: 1, sheet: getSheet().getName() });
    if (action === 'pull') return json({ ok: true, rows: read(), version: 1 });
    if (action === 'push') { write(body.rows || []); return json({ ok: true, rows: read(), version: 1 }); }
    if (action === 'sync') {
      var merged = mergeRows(read(), body.rows || []);
      write(merged);
      return json({ ok: true, rows: merged, count: merged.length, version: 1 });
    }
    return json({ ok: false, message: '알 수 없는 요청: ' + action });
  } catch (err) {
    return json({ ok: false, message: String(err) });
  }
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function getSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('이 스크립트는 구글 시트에서 [확장 프로그램 → Apps Script]로 열어야 합니다.');
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD])
      .setFontWeight('bold').setBackground('#8A1533').setFontColor('#FBEFD6');
    sh.setFrozenRows(1);
    sh.setColumnWidth(2, 110);
    sh.setColumnWidth(5, 130);
    sh.setColumnWidth(11, 320);
  }
  return sh;
}

function read() {
  var sh = getSheet();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, HEAD.length).getDisplayValues();
  return vals.filter(function (r) {
    return r.some(function (c) { return String(c).trim() !== ''; });
  });
}

function write(rows) {
  var sh = getSheet();
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, HEAD.length).clearContent();
  if (!rows || !rows.length) return;
  var norm = rows.map(function (r) {
    var out = [];
    for (var i = 0; i < HEAD.length; i++) out.push(r[i] == null ? '' : String(r[i]));
    return out;
  });
  var rng = sh.getRange(2, 1, norm.length, HEAD.length);
  rng.setNumberFormat('@');       /* 날짜가 임의로 변환되지 않게 텍스트로 저장 */
  rng.setValues(norm);
}

/**
 * 시트 행과 앱 행을 합칩니다.
 *  1) ID 가 같으면 수정시각이 더 새로운 쪽을 남깁니다.
 *  2) ID 가 없으면 이름+연락처로 기존 행을 찾아 같은 사람으로 묶습니다.
 */
function mergeRows(sheetRows, clientRows) {
  var map = {}, order = [], byKey = {};
  function key(r) { return String(r[1] || '').trim() + '|' + String(r[4] || '').trim(); }
  function put(r) {
    var id = String(r[0] || '').trim();
    var k = key(r);
    if (!id && byKey[k]) id = byKey[k];              /* 이름+연락처로 같은 사람 찾기 */
    if (!id) id = 'ap_' + Utilities.getUuid().slice(0, 8);
    r[0] = id;
    byKey[k] = id;
    if (!map[id]) { map[id] = r; order.push(id); return; }
    var a = String(map[id][11] || ''), b = String(r[11] || '');
    if (b && (!a || b > a)) map[id] = r;
  }
  (sheetRows || []).forEach(put);
  (clientRows || []).forEach(put);
  return order.map(function (id) { return map[id]; });
}
