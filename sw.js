/* ============================================================
   도입 대상자 PWA — 오프라인 캐시 + 새 버전 감지
   · 설치 시 핵심 파일을 미리 받아 둡니다.
   · 새 버전은 대기 상태로 두고, 사용자가 '새로고침'을 누르면 교체합니다.
   · 구글 API 등 외부 요청은 캐시하지 않습니다.
   ============================================================ */
var VERSION = '1.1.0';
var CACHE = 'recruit-pwa-' + VERSION;

var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './sheets.js',
  './manifest.json',
  './apps-script/Code.gs',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.svg'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () { return null; });
      }));
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;   /* 구글 API·폰트 CDN 은 그대로 네트워크로 */

  /* 화면 이동: 네트워크 우선, 끊기면 캐시된 첫 화면 */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
    return;
  }

  /* 정적 파일: 캐시 먼저 보여주고 뒤에서 갱신 */
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
