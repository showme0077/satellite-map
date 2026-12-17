/* 위성지도 주소검색 - Kakao 로컬 검색 + Leaflet(OSM / Esri 위성) */
(() => {
  'use strict';

  // ---------------------------------------------------------------- 상수/유틸
  const STORE_KEY = 'satmap.data.v1';
  const KEY_KEY = 'satmap.kakaoKey';
  const VIEW_KEY = 'satmap.view';
  const LAYER_KEY = 'satmap.layer';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtCoord = (lat, lng) => `${(+lat).toFixed(6)}, ${(+lng).toFixed(6)}`;
  const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------------------------------------------------------------- 그림(도형) 유틸
  const R_EARTH = 6378137;
  const toRad = (d) => d * Math.PI / 180;
  const SHAPE_LABEL = { line: '선', polygon: '도형', circle: '원', pen: '펜', text: '글자' };
  const SHAPE_ICON = { line: 'd-line', polygon: 'd-polygon', circle: 'd-circle', pen: 'd-pen', text: 'd-text' };
  const HEX = /^#[0-9a-f]{3,8}$/i;
  const isLL = (a) => Array.isArray(a) && a.length >= 2 && Number.isFinite(+a[0]) && Number.isFinite(+a[1]);

  function pathLength(pts) {
    let d = 0;
    for (let i = 1; i < pts.length; i++) d += L.latLng(pts[i - 1]).distanceTo(pts[i]);
    return d;
  }
  /** 측지 면적(㎡) */
  function ringArea(pts) {
    if (pts.length < 3) return 0;
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      a += toRad(p2[1] - p1[1]) * (2 + Math.sin(toRad(p1[0])) + Math.sin(toRad(p2[0])));
    }
    return Math.abs(a * R_EARTH * R_EARTH / 2);
  }
  const fmtLen = (m) => (m < 1000 ? `${Math.round(m).toLocaleString()} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`);
  const fmtArea = (a) => {
    const py = Math.round(a / 3.305785).toLocaleString();
    return a < 1e6 ? `${Math.round(a).toLocaleString()} ㎡ (${py}평)` : `${(a / 1e6).toFixed(2)} ㎢ (${py}평)`;
  };
  function shapeStats(s) {
    if (s.kind === 'line') return [['길이', fmtLen(pathLength(s.points))]];
    if (s.kind === 'pen') {
      const len = ['길이', fmtLen(s.points.reduce((t, st) => t + pathLength(st), 0))];
      return s.closed ? [['면적', fmtArea(ringArea(s.points[0]))], len] : [len];
    }
    if (s.kind === 'polygon') return [['면적', fmtArea(ringArea(s.points))], ['둘레', fmtLen(pathLength([...s.points, s.points[0]]))]];
    if (s.kind === 'circle') return [['반지름', fmtLen(s.radius)], ['면적', fmtArea(Math.PI * s.radius * s.radius)]];
    if (s.kind === 'text') return [['내용', s.text]];
    return [];
  }
  const shapeSummary = (s) => `${SHAPE_LABEL[s.kind]} · ${shapeStats(s)[0]?.[1] ?? ''}`;
  function shapeBounds(s) {
    if (s.kind === 'circle') return L.latLng(s.center).toBounds(s.radius * 2);
    if (s.kind === 'text') return L.latLngBounds([s.center, s.center]);
    return L.latLngBounds(s.kind === 'pen' ? s.points.flat() : s.points);
  }
  function shapeCenter(s) {
    if (s.kind === 'circle' || s.kind === 'text') return s.center;
    const c = shapeBounds(s).getCenter();
    return [c.lat, c.lng];
  }
  function defaultShapeName(s) {
    if (s.kind === 'text') return s.text.slice(0, 30);
    const v = shapeStats(s)[0]?.[1] || '';
    return `${SHAPE_LABEL[s.kind]} ${v.replace(/ \(.*\)$/, '')}`.trim();
  }
  /** 저장/불러온 도형 검증 (잘못된 값이나 스크립트 주입 방지) */
  function cleanShape(s) {
    if (!s || !SHAPE_LABEL[s.kind]) return null;
    const o = { kind: s.kind, color: HEX.test(s.color) ? s.color : '#ff3b30', weight: Math.min(20, Math.max(1, +s.weight || 4)) };
    const pt = (p) => [+p[0], +p[1]];
    if (s.kind === 'line' || s.kind === 'polygon') {
      if (!Array.isArray(s.points) || s.points.length < 2 || !s.points.every(isLL)) return null;
      o.points = s.points.map(pt);
    }
    if (s.kind === 'pen') {
      if (!Array.isArray(s.points) || !s.points.length || !s.points.every((st) => Array.isArray(st) && st.length && st.every(isLL))) return null;
      o.points = s.points.map((st) => st.map(pt));
      if (s.closed === true && o.points.length === 1 && o.points[0].length >= 3) o.closed = true;
    }
    if (s.kind === 'circle' || s.kind === 'text') {
      if (!isLL(s.center)) return null;
      o.center = pt(s.center);
    }
    if (s.kind === 'circle') {
      o.radius = +s.radius;
      if (!(o.radius > 0)) return null;
    }
    if (s.kind === 'text') {
      o.text = String(s.text || '').slice(0, 60);
      o.size = Math.min(48, Math.max(10, +s.size || 20));
      if (!o.text) return null;
    }
    return o;
  }
  function cleanData(d) {
    d.places.forEach((p) => {
      if (!p.shape) return;
      const s = cleanShape(p.shape);
      if (s) p.shape = s; else delete p.shape;
    });
    return d;
  }
  function textIcon(s) {
    return L.divIcon({
      className: 'map-text-wrap', iconSize: null,
      html: `<div class="map-text" style="color:${s.color};font-size:${s.size}px">${esc(s.text)}</div>`,
    });
  }
  /** 도형 → Leaflet 레이어 (그림은 눌리지 않음: 그림 위에도 핀을 꽂을 수 있게. 선택은 그리기 '편집'에서) */
  function shapeLayer(s) {
    const st = { color: s.color, weight: s.weight || 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false, shape: true };
    if (s.kind === 'pen' && s.closed) return L.polygon(s.points[0], { ...st, fillColor: s.color, fillOpacity: 0.18 });
    if (s.kind === 'line' || s.kind === 'pen') return L.polyline(s.points, st);
    if (s.kind === 'polygon') return L.polygon(s.points, { ...st, fillColor: s.color, fillOpacity: 0.22 });
    if (s.kind === 'circle') return L.circle(s.center, { ...st, radius: s.radius, fillColor: s.color, fillOpacity: 0.18 });
    if (s.kind === 'text') return L.marker(s.center, { icon: textIcon(s), keyboard: false, interactive: false, shape: true, capture: { type: 'text', text: s.text, color: s.color, size: s.size } });
    return null;
  }
  const pinMarker = (latlng, saved, opts = {}) => L.marker(latlng, {
    icon: saved ? ICON_SAVED : ICON_TEMP, capture: { type: 'pin', color: saved ? '#ff3b30' : '#007aff' }, ...opts,
  });

  // ---------------------------------------------------------------- 저장 데이터
  function defaultData() {
    return { folders: [{ id: 'default', name: '기본', collapsed: false, hidden: false }], places: [] };
  }
  function loadData() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY));
      if (d && Array.isArray(d.folders) && Array.isArray(d.places)) {
        if (!d.folders.length) d.folders = defaultData().folders;
        return cleanData(d);
      }
    } catch (_) { /* ignore */ }
    return defaultData();
  }
  let data = loadData();
  function persist() {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    renderSaved();
    renderSavedMarkers();
  }

  // ---------------------------------------------------------------- 지도
  const savedView = (() => { try { return JSON.parse(localStorage.getItem(VIEW_KEY)); } catch (_) { return null; } })();
  const map = L.map('map', { zoomControl: false, maxZoom: 19 })
    .setView(savedView ? [savedView.lat, savedView.lng] : [37.5665, 126.978], savedView ? savedView.z : 13);

  const esriImagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, maxNativeZoom: 19,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
  });
  const esriLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, pane: 'overlayPane', opacity: 0.9,
  });
  const esriRoads = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, pane: 'overlayPane', opacity: 0.7,
  });
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  // 스크린샷을 위해 타일을 CORS로 받음. 서버가 거부하면 CORS 없이 다시 받음(이 경우 스크린샷만 불가)
  [esriImagery, esriLabels, esriRoads, osm].forEach((l) => {
    l.options.crossOrigin = 'anonymous';
    let ok = 0;
    let bad = 0;
    l.on('tileload', () => { ok++; });
    l.on('tileerror', () => {
      if (++bad >= 4 && ok === 0 && l.options.crossOrigin) { l.options.crossOrigin = false; l.redraw(); }
    });
  });
  const LAYERS = {
    hybrid: [esriImagery, esriRoads, esriLabels],
    satellite: [esriImagery],
    osm: [osm],
  };
  let currentLayer = null;
  function setLayer(name) {
    if (!LAYERS[name]) name = 'hybrid';
    Object.values(LAYERS).flat().forEach((l) => map.hasLayer(l) && map.removeLayer(l));
    LAYERS[name].forEach((l) => l.addTo(map));
    currentLayer = name;
    localStorage.setItem(LAYER_KEY, name);
    $$('.layer-switch button').forEach((b) => b.classList.toggle('active', b.dataset.layer === name));
  }
  setLayer(localStorage.getItem(LAYER_KEY) || 'hybrid');
  $$('.layer-switch button').forEach((b) => b.addEventListener('click', () => setLayer(b.dataset.layer)));

  map.on('moveend', () => {
    const c = map.getCenter();
    localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() }));
  });

  // 라벨 표시 토글
  const chkLabels = $('#chkLabels');
  chkLabels.checked = localStorage.getItem('satmap.labels') !== '0';
  const applyLabels = () => {
    $('#mapWrap').classList.toggle('hide-labels', !chkLabels.checked);
    localStorage.setItem('satmap.labels', chkLabels.checked ? '1' : '0');
  };
  chkLabels.addEventListener('change', applyLabels);
  applyLabels();

  // 마커들
  const savedLayer = L.layerGroup().addTo(map);
  const tempLayer = L.layerGroup().addTo(map);
  const savedMarkers = new Map(); // placeId -> marker

  const pinIcon = (color) => L.divIcon({
    className: '',
    iconSize: [30, 40], iconAnchor: [15, 39], tooltipAnchor: [12, -22],
    html: `<svg class="pin" width="30" height="40" viewBox="0 0 30 40"><defs><linearGradient id="g${color.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path d="M15 1.5C7.5 1.5 1.5 7.5 1.5 15c0 10 13.5 23.5 13.5 23.5S28.5 25 28.5 15C28.5 7.5 22.5 1.5 15 1.5z" fill="${color}" stroke="#fff" stroke-width="2.2"/><path d="M15 1.5C7.5 1.5 1.5 7.5 1.5 15c0 2 .5 4 1.3 6C6 14 20 9 28.2 12.5 27 6.2 21.5 1.5 15 1.5z" fill="url(#g${color.slice(1)})"/><circle cx="15" cy="15" r="5" fill="#fff"/></svg>`,
  });
  const ICON_SAVED = pinIcon('#ff3b30');
  const ICON_TEMP = pinIcon('#007aff');

  // 떠 있는 패널/카드에 가리지 않도록 보이는 영역의 중심으로 이동
  function visibleInsets() {
    const sb = $('#sidebar');
    const left = isMobile() || $('#app').classList.contains('sidebar-collapsed') ? 0 : sb.getBoundingClientRect().right;
    return { left, bottom: 220, top: isMobile() ? 120 : 70, right: 70 };
  }
  function focusPoint(latlng, zoom) {
    const z = zoom ?? Math.max(map.getZoom(), 17);
    const ins = visibleInsets();
    const pt = map.project(L.latLng(latlng), z).subtract([ins.left / 2, -(ins.bottom - ins.top) / 2 * 0.6]);
    map.flyTo(map.unproject(pt, z), z, { duration: 0.8 });
  }
  function focusBounds(bounds, maxZoom = 17) {
    const ins = visibleInsets();
    map.flyToBounds(bounds, { paddingTopLeft: [ins.left + 30, ins.top], paddingBottomRight: [ins.right, ins.bottom], maxZoom, duration: 0.8 });
  }

  function renderSavedMarkers() {
    savedLayer.clearLayers();
    savedMarkers.clear();
    const hiddenFolders = new Set(data.folders.filter((f) => f.hidden).map((f) => f.id));
    data.places.forEach((p) => {
      if (hiddenFolders.has(p.folderId)) return;
      if (p.shape) {
        const lyr = shapeLayer(p.shape);
        if (!lyr) return;
        if (p.shape.kind !== 'text') lyr.bindTooltip(`<span data-sid="s:${p.id}">${esc(p.name)}</span>`, { permanent: true, direction: 'center', className: 'place-label sel-label' });
        lyr.addTo(savedLayer);
        savedMarkers.set(p.id, lyr);
        return;
      }
      const m = pinMarker([p.lat, p.lng], true, { title: p.name })
        .bindTooltip(esc(p.name), { permanent: true, direction: 'right', className: 'place-label', offset: [4, 0] })
        .on('click', () => openSaved(p.id, false));
      m.addTo(savedLayer);
      savedMarkers.set(p.id, m);
    });
    if (draw.sel) refreshSelection();
  }

  // ---------------------------------------------------------------- 카카오 SDK
  let kakaoReady = null; // Promise
  let geocoder = null;
  let places = null;

  function loadKakao(key) {
    if (!key) return Promise.reject(new Error('NO_KEY'));
    if (window.kakao && window.kakao.maps && window.kakao.maps.services) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
      s.onerror = () => reject(new Error('SDK_LOAD_FAIL'));
      s.onload = () => {
        if (!window.kakao || !window.kakao.maps) return reject(new Error('SDK_LOAD_FAIL'));
        window.kakao.maps.load(() => resolve());
      };
      document.head.appendChild(s);
    }).then(() => {
      geocoder = new kakao.maps.services.Geocoder();
      places = new kakao.maps.services.Places();
    });
  }

  function openGuide(step = 0) {
    if (window.satmapGuide) window.satmapGuide.open(step);
    else openSettings();
  }

  function ensureKakao(silent = false) {
    const key = localStorage.getItem(KEY_KEY);
    if (!key) {
      if (!silent) openGuide(0);
      return Promise.reject(new Error('NO_KEY'));
    }
    if (!kakaoReady) {
      kakaoReady = loadKakao(key).catch((e) => {
        kakaoReady = null;
        if (e.message === 'SDK_LOAD_FAIL' && !silent) {
          openSettings('카카오 지도를 불러오지 못했어요. 키가 JavaScript 키인지, JavaScript SDK 도메인에 이 주소가 등록됐는지, 카카오맵 사용 설정이 ON인지 확인해 주세요.');
        }
        throw e;
      });
    }
    return kakaoReady;
  }

  /** 가이드/설정에서 키 적용 */
  function applyKey(k) {
    const changed = k !== (localStorage.getItem(KEY_KEY) || '');
    localStorage.setItem(KEY_KEY, k);
    if (changed && window.kakao) {
      // 이미 다른 키로 SDK가 로드된 경우 새 키 적용을 위해 새로고침
      location.reload();
      return new Promise(() => {});
    }
    return ensureKakao(true).then(() => {
      toast('카카오 API가 연결됐어요. 이제 검색해 보세요!');
      setTimeout(() => $('#searchInput').focus(), 300);
    });
  }

  const kStatus = () => window.kakao.maps.services.Status;
  let searchErrors = 0;

  function addressSearch(q) {
    return new Promise((resolve) => {
      geocoder.addressSearch(q, (res, status) => {
        if (status === kStatus().ERROR) searchErrors++;
        resolve(status === kStatus().OK ? res : []);
      }, { size: 10 });
    });
  }

  function keywordSearch(q) {
    return new Promise((resolve) => {
      places.keywordSearch(q, (res, status, pagination) => {
        if (status === kStatus().ERROR) searchErrors++;
        resolve({ list: status === kStatus().OK ? res : [], pagination: status === kStatus().OK ? pagination : null });
      }, { size: 15 });
    });
  }

  /** 좌표 → 실제 주소 (도로명/지번) */
  function reverseGeocode(lat, lng) {
    return ensureKakao().then(() => new Promise((resolve) => {
      geocoder.coord2Address(lng, lat, (res, status) => {
        if (status !== kStatus().OK || !res.length) return resolve(null);
        const r = res[0];
        resolve({
          jibun: r.address ? r.address.address_name : '',
          road: r.road_address ? r.road_address.address_name : '',
          building: r.road_address ? r.road_address.building_name : '',
          zone: r.road_address ? r.road_address.zone_no : '',
        });
      });
    })).then((addr) => {
      if (addr) return addr;
      // 도로가 없는 곳(산, 바다 등)은 행정구역이라도 표시
      return new Promise((resolve) => {
        geocoder.coord2RegionCode(lng, lat, (res, status) => {
          if (status !== kStatus().OK || !res.length) return resolve(null);
          const h = res.find((x) => x.region_type === 'B') || res[0];
          resolve({ jibun: h.address_name, road: '', building: '', zone: '', regionOnly: true });
        });
      });
    }).catch(() => null);
  }

  // ---------------------------------------------------------------- 검색
  let lastResults = [];
  let lastPagination = null;

  function normalizeAddress(a) {
    return {
      kind: 'address',
      name: a.road_address?.building_name || a.address_name,
      address: a.address?.address_name || a.address_name,
      roadAddress: a.road_address?.address_name || '',
      category: a.address_type === 'ROAD_ADDR' ? '도로명주소' : a.address_type === 'REGION' || a.address_type === 'ROAD' ? '지역' : '지번주소',
      lat: +a.y, lng: +a.x,
    };
  }
  function normalizePlace(p) {
    return {
      kind: 'place',
      name: p.place_name,
      address: p.address_name,
      roadAddress: p.road_address_name,
      category: p.category_name ? p.category_name.split(' > ').slice(-2).join(' > ') : '',
      phone: p.phone,
      url: p.place_url,
      lat: +p.y, lng: +p.x,
    };
  }

  async function doSearch(q) {
    q = q.trim();
    if (!q) return;
    try { await ensureKakao(); } catch (_) { return; }
    showTab('results');
    $('#results').innerHTML = '<p class="empty">검색 중…</p>';
    searchErrors = 0;
    const [addrs, kw] = await Promise.all([addressSearch(q), keywordSearch(q)]);
    if (searchErrors === 2) {
      $('#results').innerHTML = `<div class="empty">카카오 검색이 거절됐어요.<br />카카오맵 사용 설정과 도메인 등록을 확인해 주세요.<br /><br />
        <button type="button" class="btn-capsule tinted" data-open-guide="3">설정 방법 보기</button></div>`;
      $('#resultCount').textContent = 0;
      $('#btnMore').classList.add('hidden');
      return;
    }
    lastResults = [...addrs.map(normalizeAddress), ...kw.list.map(normalizePlace)];
    lastPagination = kw.pagination;
    renderResults();
    if (lastResults.length) {
      selectResult(0);
      if (lastResults.length > 1) {
        const b = L.latLngBounds(lastResults.map((r) => [r.lat, r.lng]));
        // 결과가 너무 흩어져 있으면 첫 결과 중심으로
        if (b.getNorthEast().distanceTo(b.getSouthWest()) < 30000) focusBounds(b, 17);
      }
    } else {
      toast('검색 결과가 없습니다.');
    }
  }

  function loadMore() {
    if (!lastPagination || !lastPagination.hasNextPage) return;
    const pg = lastPagination;
    // pagination.nextPage()는 처음 keywordSearch 콜백을 다시 호출하므로 콜백을 새로 등록하는 방식 대신 page 옵션을 사용
    places.keywordSearch($('#searchInput').value.trim(), (res, status, p2) => {
      if (status === kStatus().OK) {
        lastResults.push(...res.map(normalizePlace));
        lastPagination = p2;
        renderResults();
      }
    }, { size: 15, page: pg.current + 1 });
  }

  function renderResults() {
    $('#resultCount').textContent = lastResults.length;
    const box = $('#results');
    if (!lastResults.length) {
      box.innerHTML = '<p class="empty">검색 결과가 없습니다.</p>';
    } else {
      box.innerHTML = lastResults.map((r, i) => `
        <div class="item" data-i="${i}">
          <span class="lead ${r.kind}" title="${r.kind === 'place' ? '장소' : '주소'}">${ic(r.kind === 'place' ? 'pin' : 'location')}</span>
          <div class="main">
            <div class="title">${esc(r.name)}</div>
            <div class="sub">${esc(r.roadAddress || r.address)}</div>
            ${r.category ? `<div class="cat">${esc(r.category)}</div>` : ''}
          </div>
          <div class="actions"><button class="icon-btn" data-act="save" title="저장" aria-label="저장">${ic('star')}</button></div>
        </div>`).join('');
    }
    $('#btnMore').classList.toggle('hidden', !(lastPagination && lastPagination.hasNextPage));
  }

  $('#results').addEventListener('click', (e) => {
    const it = e.target.closest('.item');
    if (!it) return;
    const i = +it.dataset.i;
    if (e.target.closest('[data-act="save"]')) {
      const r = lastResults[i];
      openSaveDialog({ name: r.name, lat: r.lat, lng: r.lng, address: r.address, roadAddress: r.roadAddress });
      return;
    }
    selectResult(i);
    closeSidebarOnMobile();
  });

  function selectResult(i) {
    const r = lastResults[i];
    $$('#results .item').forEach((el) => el.classList.toggle('selected', +el.dataset.i === i));
    showTemp(r.lat, r.lng, {
      title: r.name,
      kind: r.kind,
      category: r.category,
      phone: r.phone,
      url: r.url,
      address: r.address,
      roadAddress: r.roadAddress,
    });
  }

  // ---------------------------------------------------------------- 정보 카드
  let current = null; // 현재 카드에 표시중인 위치

  function showTemp(lat, lng, info) {
    tempLayer.clearLayers();
    pinMarker([lat, lng], false).addTo(tempLayer);
    focusPoint([lat, lng]);
    current = { type: 'temp', lat, lng, ...info };
    renderInfo();
    // 검색 결과에 주소가 없을 수도 있으므로 실제 주소를 좌표로 다시 조회
    if (!info.address && !info.roadAddress) {
      reverseGeocode(lat, lng).then((a) => {
        if (current && current.lat === lat && current.lng === lng && a) {
          current.address = a.jibun; current.roadAddress = a.road; current.building = a.building;
          current.zone = a.zone; current.regionOnly = a.regionOnly;
          if (!current.title || current.title === '선택한 위치') current.title = a.building || a.road || a.jibun || '선택한 위치';
          renderInfo();
        }
      });
    }
  }

  function openSaved(id, fly = true) {
    const p = data.places.find((x) => x.id === id);
    if (!p) return;
    tempLayer.clearLayers();
    if (fly) {
      if (p.shape && p.shape.kind !== 'text') focusBounds(shapeBounds(p.shape), 18);
      else focusPoint([p.lat, p.lng]);
    }
    current = { type: 'saved', id: p.id, lat: p.lat, lng: p.lng, title: p.name, memo: p.memo, shape: p.shape,
      address: p.address, roadAddress: p.roadAddress, loading: true };
    renderInfo();
    $$('#savedList .item').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
    // 저장된 좌표의 실제 주소를 다시 확인
    reverseGeocode(p.lat, p.lng).then((a) => {
      if (!current || current.id !== id) return;
      current.loading = false;
      if (a) {
        current.address = a.jibun || current.address;
        current.roadAddress = a.road || current.roadAddress;
        current.building = a.building; current.zone = a.zone; current.regionOnly = a.regionOnly;
        // 저장 데이터에 주소가 비어 있으면 채워 둠
        if ((!p.address && a.jibun) || (!p.roadAddress && a.road)) {
          p.address = p.address || a.jibun; p.roadAddress = p.roadAddress || a.road;
          localStorage.setItem(STORE_KEY, JSON.stringify(data));
          renderSaved();
        }
      }
      renderInfo();
    });
  }

  function renderInfo() {
    const c = current;
    const card = $('#infoCard');
    if (!c) { card.classList.add('hidden'); syncPeek(); return; }
    const key = c.type + ':' + (c.id || c.draftId || c.lat + ',' + c.lng);
    if (key !== renderInfo.key) { renderInfo.key = key; setCardExpanded(false, true); }
    const folder = c.type === 'saved' ? data.folders.find((f) => f.id === data.places.find((p) => p.id === c.id)?.folderId) : null;
    if (c.shape) { renderShapeInfo(c, folder); card.classList.remove('hidden'); syncPeek(); return; }
    $('#infoBody').innerHTML = `
      <h3>${c.type === 'saved' ? ic('pin') : ''}<span>${esc(c.title || '선택한 위치')}</span></h3>
      <p class="peek">${esc(c.roadAddress || c.address || (c.loading ? '주소 조회 중…' : fmtCoord(c.lat, c.lng)))}</p>
      <p class="subtitle">${[folder ? esc(folder.name) + ' 폴더' : '', esc(c.category || '')].filter(Boolean).join(' · ') || (c.type === 'saved' ? '' : '검색한 위치')}</p>
      <div class="rows">
      <div class="row"><b>도로명</b><span>${esc(c.roadAddress || (c.loading ? '조회 중…' : '-'))}${c.zone ? ` <span class="muted">(${esc(c.zone)})</span>` : ''}</span></div>
      <div class="row"><b>${c.regionOnly ? '행정구역' : '지번'}</b><span>${esc(c.address || (c.loading ? '조회 중…' : '-'))}</span></div>
      ${c.building ? `<div class="row"><b>건물명</b><span>${esc(c.building)}</span></div>` : ''}
      ${c.phone ? `<div class="row"><b>전화</b><span>${esc(c.phone)}</span></div>` : ''}
      <div class="row"><b>좌표</b><span class="coord">${fmtCoord(c.lat, c.lng)}</span></div>
      </div>
      ${c.memo ? `<div class="memo">${esc(c.memo)}</div>` : ''}
      <div class="btns">
        ${c.type === 'saved'
          ? `<button data-act="edit" class="btn-capsule">${ic('pencil')}수정</button><button data-act="del" class="btn-capsule destructive square" aria-label="삭제">${ic('trash')}</button>`
          : `<button data-act="save" class="btn-capsule tinted">${ic('star')}저장</button>`}
        <button data-act="copy" class="btn-capsule">${ic('copy')}복사</button>
        ${c.url ? `<button data-act="kakao" class="btn-capsule square" aria-label="카카오맵 상세">${ic('external')}</button>` : ''}
      </div>`;
    card.classList.remove('hidden');
    syncPeek();
  }

  function renderShapeInfo(c, folder) {
    const s = c.shape;
    const color = s.color === '#ffffff' ? 'var(--label-2)' : s.color;
    const addr = c.roadAddress || c.address || (c.loading ? '조회 중…' : '-');
    $('#infoBody').innerHTML = `
      <h3><span class="shape-ic" style="color:${color}">${ic(SHAPE_ICON[s.kind])}</span><span>${esc(c.title)}</span></h3>
      <p class="peek">${esc([shapeSummary(s), addr].join(' · '))}</p>
      <p class="subtitle">${[folder ? esc(folder.name) + ' 폴더' : '', SHAPE_LABEL[s.kind], c.type === 'temp' ? '저장 안 됨' : ''].filter(Boolean).join(' · ')}</p>
      <div class="rows">
        ${shapeStats(s).map(([k, v]) => `<div class="row"><b>${k}</b><span>${esc(v)}</span></div>`).join('')}
        <div class="row"><b>${c.regionOnly ? '행정구역' : '주소'}</b><span>${esc(addr)}${s.kind === 'text' ? '' : ' <span class="muted">(가운데 기준)</span>'}</span></div>
      </div>
      ${c.memo ? `<div class="memo">${esc(c.memo)}</div>` : ''}
      <div class="btns">
        ${c.type === 'saved'
          ? `<button data-act="edit" class="btn-capsule">${ic('pencil')}수정</button><button data-act="del" class="btn-capsule destructive square" aria-label="삭제">${ic('trash')}</button>`
          : `<button data-act="save" class="btn-capsule tinted">${ic('star')}저장</button><button data-act="del-draft" class="btn-capsule destructive square" aria-label="지우기">${ic('trash')}</button>`}
        <button data-act="copy" class="btn-capsule">${ic('copy')}복사</button>
      </div>`;
  }

  $('#infoBody').addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act || !current) return;
    const c = current;
    if (act === 'save') openSaveDialog({ name: c.title, lat: c.lat, lng: c.lng, address: c.address, roadAddress: c.roadAddress, shape: c.shape, draftId: c.draftId });
    if (act === 'del-draft') removeDraft(c.draftId);
    if (act === 'edit') editPlace(c.id);
    if (act === 'del') deletePlace(c.id);
    if (act === 'kakao') window.open(c.url, '_blank', 'noopener');
    if (act === 'copy') {
      const where = c.roadAddress || c.address || fmtCoord(c.lat, c.lng);
      const text = c.shape ? `${c.title} (${shapeStats(c.shape).map(([k, v]) => `${k} ${v}`).join(', ')}) - ${where}` : where;
      navigator.clipboard?.writeText(text).then(() => toast('복사했습니다: ' + text), () => toast(text));
    }
  });
  $('#infoClose').addEventListener('click', closeCard);
  function closeCard() { current = null; tempLayer.clearLayers(); renderInfo(); }

  // ---------- 휴대폰: 아래 카드 (작게 = 이름·주소만 / 끌어올리거나 누르면 크게, 손가락을 따라 높이가 바뀜)
  let cardExpanded = false;
  const cardEl = $('#infoCard');
  /** 카드를 접거나 편 직후 이어지는 '클릭'이 지도에 닿아 핀이 찍히지 않게 막기 */
  let clickBlockUntil = 0;
  function blockClicks(ms = 450) { clickBlockUntil = Date.now() + ms; }
  window.addEventListener('click', (e) => {
    // 지도 위로 새어 나간 클릭만 막음 (버튼·도구 막대는 그대로)
    if (Date.now() < clickBlockUntil && e.target.closest('#map') && !e.target.closest('.sel-actions')) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  function cardHeights() {
    const peek = cardEl.querySelector('.peek');
    if (!peek || cardEl.classList.contains('hidden')) return null;
    const prev = cardEl.style.height;
    cardEl.style.height = 'auto';
    const full = Math.min(cardEl.offsetHeight, innerHeight - 96);
    cardEl.style.height = prev;
    const compact = Math.ceil(peek.offsetTop + peek.offsetHeight + 14);
    return { compact, full: Math.max(full, compact + 1) };
  }
  function setCardHeight(h, hs) {
    cardEl.style.height = h + 'px';
    const p = Math.max(0, Math.min(1, (h - hs.compact) / (hs.full - hs.compact)));
    cardEl.style.setProperty('--p', p.toFixed(3));
  }
  function layoutCard() {
    if (!isMobile()) { cardEl.style.height = ''; cardEl.style.removeProperty('--p'); return; }
    const hs = cardHeights();
    if (!hs) return;
    setCardHeight(cardExpanded ? hs.full : hs.compact, hs);
    cardEl.classList.toggle('scrolly', cardExpanded && hs.full >= innerHeight - 96);
  }
  function setCardExpanded(on, quiet = false) {
    cardExpanded = on;
    cardEl.classList.toggle('expanded', on);
    const gb = $('#infoGrab');
    gb.setAttribute('aria-expanded', String(on));
    gb.setAttribute('aria-label', on ? '작게 보기' : '자세히 보기');
    if (on && !quiet && isMobile()) setMobileOpen(false); // 크게 펼치면 검색 목록은 접기
    syncPeek();
  }
  /** 카드 높이 맞추고, 목록을 펼칠 때 아래 작은 카드 높이만큼 비워 두기 */
  function syncPeek() {
    layoutCard();
    const show = isMobile() && !cardEl.classList.contains('hidden') && !cardExpanded;
    const hs = show && cardHeights();
    document.documentElement.style.setProperty('--peek-h', hs ? hs.compact + 'px' : '0px');
  }
  addEventListener('resize', syncPeek);

  (() => {
    let y0 = null, dy = 0, moved = false, tapHead = false, h0 = 0, hs = null, samples = [];
    cardEl.addEventListener('pointerdown', (e) => {
      if (!isMobile() || !e.isPrimary || e.target.closest('button:not(.grabber), a, input')) return;
      if (cardEl.classList.contains('scrolly') && e.target.closest('.rows')) return; // 긴 카드는 안에서 스크롤
      tapHead = !cardExpanded || !!e.target.closest('h3, .grabber, .subtitle');
      hs = cardHeights();
      if (!hs) return;
      y0 = e.clientY; dy = 0; moved = false; h0 = cardEl.offsetHeight;
      samples = [[e.timeStamp, e.clientY]];
      cardEl.setPointerCapture(e.pointerId);
      cardEl.classList.add('dragging');
    });
    cardEl.addEventListener('pointermove', (e) => {
      if (y0 === null) return;
      dy = e.clientY - y0;
      if (Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      samples.push([e.timeStamp, e.clientY]);
      if (samples.length > 5) samples.shift();
      let h = h0 - dy;
      if (h > hs.full) h = hs.full + (h - hs.full) * 0.25; // 끝에서는 고무줄처럼
      if (h >= hs.compact) { setCardHeight(h, hs); cardEl.style.translate = ''; cardEl.style.opacity = ''; }
      else { // 작은 상태에서 더 내리면 아래로 밀려나며 흐려짐 (손을 떼면 닫힘)
        setCardHeight(hs.compact, hs);
        cardEl.style.translate = `0 ${hs.compact - h}px`;
        cardEl.style.opacity = String(Math.max(0.3, 1 - (hs.compact - h) / 160));
      }
    });
    const end = (e) => {
      if (y0 === null) return;
      cardEl.classList.remove('dragging');
      cardEl.style.translate = ''; cardEl.style.opacity = '';
      y0 = null;
      blockClicks(); // 손을 뗀 뒤 지도에 클릭이 전달되어 핀이 찍히는 문제 방지
      if (!moved) { if (tapHead) setCardExpanded(!cardExpanded); return; } // 누르기 = 펼치기 / 제목 누르기 = 접기
      const [t1, y1] = samples[0], [t2, y2] = samples[samples.length - 1];
      const v = (y2 - y1) / Math.max(1, t2 - t1); // px/ms (+ = 아래로)
      const h = h0 - dy;
      if (h < hs.compact - 50 && !cardExpanded) { closeCard(); return; }
      const open = v < -0.35 ? true : v > 0.35 ? false : h > (hs.compact + hs.full) / 2;
      if (open === cardExpanded) layoutCard(); else setCardExpanded(open);
      if (e && e.type === 'pointercancel') layoutCard();
    };
    cardEl.addEventListener('pointerup', end);
    cardEl.addEventListener('pointercancel', end);
    // 터치 후 따라오는 마우스 호환 이벤트(click)를 막음
    cardEl.addEventListener('touchend', (e) => { if (isMobile() && !e.target.closest('button:not(.grabber), a, input')) e.preventDefault(); }, { passive: false });
    // 키보드: 손잡이 버튼
    $('#infoGrab').addEventListener('click', (e) => { if (e.detail === 0) setCardExpanded(!cardExpanded); });
  })();

  // 지도 클릭 → 그 지점 주소 조회
  map.on('click', (e) => {
    if (draw.active) return; // 그리기 중에는 그리기 동작만
    closeSidebarOnMobile();
    const { lat, lng } = e.latlng;
    tempLayer.clearLayers();
    pinMarker([lat, lng], false).addTo(tempLayer);
    current = { type: 'temp', lat, lng, title: '선택한 위치', loading: true };
    renderInfo();
    reverseGeocode(lat, lng).then((a) => {
      if (!current || current.lat !== lat || current.lng !== lng) return;
      current.loading = false;
      if (a) {
        current.address = a.jibun; current.roadAddress = a.road; current.building = a.building;
        current.zone = a.zone; current.regionOnly = a.regionOnly;
        current.title = a.building || a.road || a.jibun || '선택한 위치';
      }
      renderInfo();
    });
  });

  // ---------------------------------------------------------------- 저장 다이얼로그
  const dlg = $('#saveDialog');
  let pending = null; // { mode: 'new'|'edit', ... }

  function fillFolderSelect(selected) {
    const sel = $('#saveFolder');
    sel.innerHTML = data.folders.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')
      + '<option value="__new__">+ 새 폴더 만들기…</option>';
    sel.value = selected && data.folders.some((f) => f.id === selected) ? selected : data.folders[0].id;
    $('#newFolderRow').classList.add('hidden');
  }
  $('#saveFolder').addEventListener('change', (e) => {
    const isNew = e.target.value === '__new__';
    $('#newFolderRow').classList.toggle('hidden', !isNew);
    if (isNew) $('#saveNewFolder').focus();
  });

  // 그림 색·굵기·글자 (저장/수정 공통)
  function weightIndex(s) {
    const key = s.kind === 'text' ? 't' : 'w';
    const v = s.kind === 'text' ? s.size : s.weight;
    let best = 0;
    WEIGHTS.forEach((w, i) => { if (Math.abs(w[key] - v) < Math.abs(WEIGHTS[best][key] - v)) best = i; });
    return best;
  }
  function setupShapeFields(shape) {
    const isShape = !!shape;
    $('#shapeStyleRow').classList.toggle('hidden', !isShape);
    $('#shapeTextRow').classList.toggle('hidden', !(isShape && shape.kind === 'text'));
    if (!isShape) return;
    pending.color = COLORS.includes(shape.color) ? shape.color : shape.color || COLORS[0];
    pending.wi = weightIndex(shape);
    $('#saveText').value = shape.kind === 'text' ? shape.text : '';
    $('#saveColors').innerHTML = COLORS.map((c) => `<button type="button" class="swatch${c === pending.color ? ' active' : ''}" data-color="${c}" style="background:${c}" aria-label="색 ${c}"></button>`).join('');
    $('#saveWeights').innerHTML = WEIGHTS.map((w, i) => `<button type="button" class="wt${i === pending.wi ? ' active' : ''}" data-wi="${i}" aria-label="굵기 ${i + 1}"><i style="width:${w.d}px;height:${w.d}px"></i></button>`).join('');
  }
  $('#shapeStyleRow').addEventListener('click', (e) => {
    const c = e.target.closest('[data-color]');
    const w = e.target.closest('[data-wi]');
    if (!pending) return;
    if (c) { pending.color = c.dataset.color; $$('#saveColors .swatch').forEach((b) => b.classList.toggle('active', b === c)); }
    if (w) { pending.wi = +w.dataset.wi; $$('#saveWeights .wt').forEach((b) => b.classList.toggle('active', b === w)); }
  });
  /** 다이얼로그에서 고른 값으로 도형 갱신 */
  function styledShape(shape) {
    const wt = WEIGHTS[pending.wi] || WEIGHTS[1];
    const s = { ...shape, color: pending.color, weight: wt.w };
    if (shape.kind === 'text') { s.size = wt.t; s.text = $('#saveText').value.trim() || shape.text; }
    return cleanShape(s) || shape;
  }

  function openSaveDialog(loc) {
    pending = { mode: 'new', ...loc };
    setupShapeFields(loc.shape);
    $('#saveTitle').textContent = loc.shape ? '그림 저장' : '장소 저장';
    $('#saveName').value = loc.name && loc.name !== '선택한 위치' ? loc.name : '';
    $('#saveMemo').value = '';
    $('#saveNewFolder').value = '';
    fillFolderSelect(localStorage.getItem('satmap.lastFolder'));
    $('#saveAddr').textContent = [loc.shape ? shapeSummary(loc.shape) : '', loc.roadAddress || loc.address || fmtCoord(loc.lat, loc.lng)].filter(Boolean).join(' · ');
    dlg.showModal();
    $('#saveName').select();
  }

  function editPlace(id) {
    const p = data.places.find((x) => x.id === id);
    if (!p) return;
    pending = { mode: 'edit', id };
    setupShapeFields(p.shape);
    $('#saveTitle').textContent = p.shape ? '그림 수정' : '저장 정보 수정';
    $('#saveName').value = p.name;
    $('#saveMemo').value = p.memo || '';
    $('#saveNewFolder').value = '';
    fillFolderSelect(p.folderId);
    $('#saveAddr').textContent = [p.shape ? shapeSummary(p.shape) : '', p.roadAddress || p.address || fmtCoord(p.lat, p.lng)].filter(Boolean).join(' · ');
    dlg.showModal();
    $('#saveName').select();
  }

  $('#saveCancel').addEventListener('click', () => dlg.close());
  $('#saveForm').addEventListener('submit', (e) => {
    const name = $('#saveName').value.trim();
    if (!pending) return;
    if (!name) { e.preventDefault(); return; }
    let folderId = $('#saveFolder').value;
    if (folderId === '__new__') {
      const fname = $('#saveNewFolder').value.trim();
      if (!fname) { e.preventDefault(); $('#saveNewFolder').focus(); return; }
      folderId = createFolder(fname, false);
    }
    localStorage.setItem('satmap.lastFolder', folderId);
    const memo = $('#saveMemo').value.trim();
    if (pending.mode === 'new') {
      const p = {
        id: uid(), name, folderId, memo,
        lat: pending.lat, lng: pending.lng,
        address: pending.address || '', roadAddress: pending.roadAddress || '',
        originalName: pending.name || '', createdAt: new Date().toISOString(),
      };
      if (pending.shape) {
        p.shape = styledShape(pending.shape);
        const [clat, clng] = shapeCenter(p.shape);
        p.lat = clat; p.lng = clng;
      }
      data.places.push(p);
      if (pending.draftId) removeDraft(pending.draftId, false);
      const f = data.folders.find((x) => x.id === folderId);
      if (f) { f.hidden = false; f.collapsed = false; }
      persist();
      toast(`'${name}' 저장됨`);
      if (draw.active) { draw.tool === 'select' ? select('s:' + p.id) : (current = null, renderInfo()); } else openSaved(p.id, false);
    } else {
      const p = data.places.find((x) => x.id === pending.id);
      if (p) {
        p.name = name; p.folderId = folderId; p.memo = memo;
        if (p.shape) p.shape = styledShape(p.shape);
      }
      persist();
      toast('수정했습니다');
      if (current && current.id === pending.id) openSaved(pending.id, false);
    }
    pending = null;
  });

  function deletePlace(id) {
    const p = data.places.find((x) => x.id === id);
    if (!p || !confirm(`'${p.name}'을(를) 삭제할까요?`)) return;
    data.places = data.places.filter((x) => x.id !== id);
    if (current && current.id === id) { current = null; renderInfo(); }
    persist();
  }

  // ---------------------------------------------------------------- 폴더 / 저장목록
  function createFolder(name, render = true) {
    const f = { id: uid(), name, collapsed: false, hidden: false };
    data.folders.push(f);
    if (render) persist();
    return f.id;
  }

  $('#btnNewFolder').addEventListener('click', () => {
    const name = prompt('새 폴더 이름');
    if (name && name.trim()) createFolder(name.trim());
  });

  function renderSaved() {
    $('#savedCount').textContent = data.places.length;
    const q = $('#savedFilter').value.trim().toLowerCase();
    const box = $('#savedList');
    const match = (p) => !q || [p.name, p.address, p.roadAddress, p.memo, p.shape?.text, p.shape && SHAPE_LABEL[p.shape.kind]].some((s) => (s || '').toLowerCase().includes(q));
    const lead = (p) => {
      if (!p.shape) return `<span class="lead saved">${ic('pin')}</span>`;
      const c = p.shape.color === '#ffffff' ? 'var(--label-2)' : p.shape.color;
      return `<span class="lead shape" style="--c:${c}">${ic(SHAPE_ICON[p.shape.kind])}</span>`;
    };
    const sub = (p) => {
      const addr = p.roadAddress || p.address || fmtCoord(p.lat, p.lng);
      return p.shape ? `${shapeSummary(p.shape)} · ${addr}` : addr;
    };
    box.innerHTML = data.folders.map((f, fi) => {
      const items = data.places.filter((p) => p.folderId === f.id && match(p));
      if (q && !items.length) return '';
      return `
        <div class="folder ${f.collapsed && !q ? 'collapsed' : ''} ${f.hidden ? 'dim' : ''}" data-fid="${esc(f.id)}">
          <div class="folder-head">
            ${ic('chevron', 'chev')}
            ${ic('folder', 'fic')}
            <span class="fname">${esc(f.name)}</span>
            <span class="fbtns">
              <button class="icon-btn" data-fact="fit" title="폴더 전체 보기" aria-label="폴더 전체 보기">${ic('scope')}</button>
              <button class="icon-btn" data-fact="up" title="위로" aria-label="위로" ${fi === 0 ? 'disabled' : ''}>${ic('up')}</button>
              <button class="icon-btn" data-fact="ren" title="이름 변경" aria-label="이름 변경">${ic('pencil')}</button>
              <button class="icon-btn" data-fact="del" title="폴더 삭제" aria-label="폴더 삭제">${ic('trash')}</button>
            </span>
            <button class="icon-btn" data-fact="vis" title="지도에 표시/숨김" aria-label="지도에 표시/숨김">${ic(f.hidden ? 'eye-off' : 'eye')}</button>
            <span class="cnt">${items.length}</span>
          </div>
          <div class="folder-items">
            ${items.length ? items.map((p) => `
              <div class="item" draggable="true" data-id="${esc(p.id)}">
                ${lead(p)}
                <div class="main">
                  <div class="title">${esc(p.name)}</div>
                  <div class="sub">${esc(sub(p))}</div>
                </div>
                <div class="actions">
                  <button class="icon-btn" data-act="edit" title="이름/폴더 수정" aria-label="수정">${ic('pencil')}</button>
                  <button class="icon-btn" data-act="del" title="삭제" aria-label="삭제">${ic('trash')}</button>
                </div>
              </div>`).join('') : '<p class="empty">비어 있음 · 장소를 끌어다 놓을 수 있어요</p>'}
          </div>
        </div>`;
    }).join('') || '<p class="empty">일치하는 장소가 없습니다.</p>';
    if (!data.places.length && !q) {
      box.insertAdjacentHTML('afterbegin', '<p class="empty">검색 결과나 지도에서 ☆ 저장을 눌러<br />장소와 그림을 모아 보세요.</p>');
    }
  }
  $('#savedFilter').addEventListener('input', renderSaved);

  $('#savedList').addEventListener('click', (e) => {
    const folderEl = e.target.closest('.folder');
    if (!folderEl) return;
    const f = data.folders.find((x) => x.id === folderEl.dataset.fid);
    const fbtn = e.target.closest('[data-fact]');
    const item = e.target.closest('.item');

    if (fbtn) {
      const act = fbtn.dataset.fact;
      if (act === 'vis') { f.hidden = !f.hidden; persist(); }
      if (act === 'ren') {
        const n = prompt('폴더 이름', f.name);
        if (n && n.trim()) { f.name = n.trim(); persist(); renderInfo(); }
      }
      if (act === 'up') {
        const i = data.folders.indexOf(f);
        if (i > 0) { [data.folders[i - 1], data.folders[i]] = [data.folders[i], data.folders[i - 1]]; persist(); }
      }
      if (act === 'fit') {
        const pts = data.places.filter((p) => p.folderId === f.id).flatMap((p) => {
          if (!p.shape || p.shape.kind === 'text') return [[p.lat, p.lng]];
          const b = shapeBounds(p.shape);
          return [b.getSouthWest(), b.getNorthEast()];
        });
        if (!pts.length) return toast('폴더가 비어 있습니다');
        if (f.hidden) { f.hidden = false; persist(); }
        if (pts.length === 1) focusPoint(pts[0], 17); else focusBounds(L.latLngBounds(pts), 18);
        closeSidebarOnMobile();
      }
      if (act === 'del') deleteFolder(f);
      return;
    }
    if (item) {
      const id = item.dataset.id;
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'edit') return editPlace(id);
      if (act === 'del') return deletePlace(id);
      openSaved(id, true);
      closeSidebarOnMobile();
      return;
    }
    if (e.target.closest('.folder-head')) { f.collapsed = !f.collapsed; persist(); }
  });

  function deleteFolder(f) {
    const cnt = data.places.filter((p) => p.folderId === f.id).length;
    if (data.folders.length === 1) {
      if (!cnt) return toast('마지막 폴더는 삭제할 수 없습니다');
      if (!confirm(`'${f.name}' 폴더의 장소 ${cnt}개를 모두 삭제할까요?`)) return;
      data.places = data.places.filter((p) => p.folderId !== f.id);
      return persist();
    }
    let msg = `'${f.name}' 폴더를 삭제할까요?`;
    if (cnt) msg += `\n\n확인: 안의 장소 ${cnt}개를 다른 폴더('${data.folders.find((x) => x.id !== f.id).name}')로 옮기고 폴더만 삭제`;
    if (!confirm(msg)) return;
    const target = data.folders.find((x) => x.id !== f.id);
    data.places.forEach((p) => { if (p.folderId === f.id) p.folderId = target.id; });
    data.folders = data.folders.filter((x) => x.id !== f.id);
    persist();
  }

  // 드래그해서 폴더 이동
  $('#savedList').addEventListener('dragstart', (e) => {
    const it = e.target.closest('.item');
    if (it) e.dataTransfer.setData('text/plain', it.dataset.id);
  });
  $('#savedList').addEventListener('dragover', (e) => {
    const fe = e.target.closest('.folder');
    if (!fe) return;
    e.preventDefault();
    $$('.folder.drag-over').forEach((x) => x !== fe && x.classList.remove('drag-over'));
    fe.classList.add('drag-over');
  });
  $('#savedList').addEventListener('dragleave', (e) => {
    const fe = e.target.closest('.folder');
    if (fe && !fe.contains(e.relatedTarget)) fe.classList.remove('drag-over');
  });
  $('#savedList').addEventListener('drop', (e) => {
    const fe = e.target.closest('.folder');
    $$('.folder.drag-over').forEach((x) => x.classList.remove('drag-over'));
    if (!fe) return;
    e.preventDefault();
    const p = data.places.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (p && p.folderId !== fe.dataset.fid) { p.folderId = fe.dataset.fid; persist(); toast('폴더를 옮겼습니다'); }
  });

  // 내보내기 / 불러오기
  $('#btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `satmap-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.folders) || !Array.isArray(d.places)) throw new Error();
      cleanData(d);
      const replace = confirm('불러온 데이터로 교체할까요?\n\n확인: 기존 목록을 교체\n취소: 기존 목록에 합치기');
      if (replace) data = d;
      else {
        const fids = new Set(data.folders.map((f) => f.id));
        const pids = new Set(data.places.map((p) => p.id));
        d.folders.forEach((f) => !fids.has(f.id) && data.folders.push(f));
        d.places.forEach((p) => !pids.has(p.id) && data.places.push(p));
      }
      if (!data.folders.length) data.folders = defaultData().folders;
      const valid = new Set(data.folders.map((f) => f.id));
      data.places.forEach((p) => { if (!valid.has(p.folderId)) p.folderId = data.folders[0].id; });
      persist();
      toast('불러왔습니다');
    } catch (_) {
      toast('올바른 백업 파일이 아닙니다');
    }
  });

  // ---------------------------------------------------------------- 설정
  const sdlg = $('#settingsDialog');
  function openSettings(msg) {
    $('#kakaoKey').value = localStorage.getItem(KEY_KEY) || '';
    $('#kakaoStatus').textContent = msg || '';
    $('#kakaoStatus').classList.toggle('error', !!msg);
    if (!sdlg.open) sdlg.showModal();
  }
  $('#btnSettings').addEventListener('click', () => openSettings());
  $('#btnGuide').addEventListener('click', () => openGuide(0));
  $('#btnOpenGuide').addEventListener('click', () => { sdlg.close(); openGuide(0); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-open-guide]');
    if (b) openGuide(+b.dataset.openGuide);
  });
  $('#settingsCancel').addEventListener('click', () => sdlg.close());
  $('#settingsForm').addEventListener('submit', () => {
    const k = $('#kakaoKey').value.trim();
    if (!k) { localStorage.removeItem(KEY_KEY); return; }
    applyKey(k).catch(() => openSettings('카카오 지도를 불러오지 못했어요. 키가 JavaScript 키인지, JavaScript SDK 도메인에 이 주소가 등록됐는지, 카카오맵 사용 설정이 ON인지 확인해 주세요.'));
  });

  // ---------------------------------------------------------------- 탭 / 기타 UI
  function showTab(name) {
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    $('#searchInput').blur();
    if (isMobile()) setMobileOpen(true);
    doSearch($('#searchInput').value);
  });
  $('#btnMore').addEventListener('click', loadMore);

  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  // 휴대폰: 위쪽 검색바 + 아래로 펼쳐지는 목록
  function setMobileOpen(on) {
    $('#app').classList.toggle('sidebar-open', on);
    if (on && cardExpanded) setCardExpanded(false); // 목록을 펼치면 카드는 다시 작게
    const b = $('#btnCloseSidebar');
    b.setAttribute('aria-expanded', String(on));
    b.title = on ? '목록 접기' : '목록 펼치기';
    b.setAttribute('aria-label', b.title);
  }
  new MutationObserver(() => {
    const on = $('#app').classList.contains('sidebar-open');
    if ($('#btnCloseSidebar').getAttribute('aria-expanded') !== String(on)) setMobileOpen(on);
  }).observe($('#app'), { attributes: true, attributeFilter: ['class'] });
  function closeSidebarOnMobile() { if (isMobile()) setMobileOpen(false); }
  $('#searchInput').addEventListener('focus', () => { if (isMobile()) setMobileOpen(true); });
  // 사이드바 접기/펴기 (컴퓨터: 접기 상태 기억, 휴대폰: 열기/닫기)
  function setCollapsed(on) {
    $('#app').classList.toggle('sidebar-collapsed', on);
    localStorage.setItem('satmap.sidebarCollapsed', on ? '1' : '0');
    if (!on) setTimeout(() => $('#searchInput').focus({ preventScroll: true }), 350);
  }
  $('#btnToggleSidebar').addEventListener('click', () => {
    if (isMobile()) setMobileOpen(!$('#app').classList.contains('sidebar-open'));
    else setCollapsed(false);
  });
  $('#btnCollapse').addEventListener('click', () => setCollapsed(true));
  $('#btnCloseSidebar').addEventListener('click', () => setMobileOpen(!$('#app').classList.contains('sidebar-open')));
  if (localStorage.getItem('satmap.sidebarCollapsed') === '1') $('#app').classList.add('sidebar-collapsed');
  $('#zoomIn').addEventListener('click', () => map.zoomIn());
  $('#zoomOut').addEventListener('click', () => map.zoomOut());

  // ---------------------------------------------------------------- 내 위치
  const meLayer = L.layerGroup().addTo(map);
  const ME_ICON = L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
  let meWatch = null;
  let me = null; // { lat, lng, acc }
  let meMarker = null;
  let meCircle = null;
  const btnLocate = $('#btnLocate');

  function setLocateState(state) {
    btnLocate.classList.toggle('loading', state === 'loading');
    btnLocate.classList.toggle('active', state === 'active');
    btnLocate.setAttribute('aria-pressed', state === 'active' ? 'true' : 'false');
    btnLocate.querySelector('use').setAttribute('href', state === 'active' ? '#i-location-fill' : '#i-location');
  }

  function showMyInfo() {
    if (!me) return;
    const { lat, lng, acc } = me;
    tempLayer.clearLayers();
    current = { type: 'temp', lat, lng, title: '내 위치', category: `정확도 약 ${Math.round(acc)}m`, loading: true };
    renderInfo();
    reverseGeocode(lat, lng).then((a) => {
      if (!current || current.title !== '내 위치' || current.lat !== lat) return;
      current.loading = false;
      if (a) {
        current.address = a.jibun; current.roadAddress = a.road; current.building = a.building;
        current.zone = a.zone; current.regionOnly = a.regionOnly;
      }
      renderInfo();
    });
  }

  function stopLocate() {
    if (meWatch !== null) navigator.geolocation.clearWatch(meWatch);
    meWatch = null;
    setLocateState('idle');
  }

  btnLocate.addEventListener('click', () => {
    if (!('geolocation' in navigator)) return toast('이 브라우저는 위치 기능을 지원하지 않아요');
    if (!window.isSecureContext) return toast('내 위치는 https 주소에서만 사용할 수 있어요');
    // 이미 추적 중이면 다시 내 위치로 이동
    if (me && meWatch !== null) {
      focusPoint([me.lat, me.lng], Math.max(map.getZoom(), 17));
      showMyInfo();
      closeSidebarOnMobile();
      return;
    }
    setLocateState('loading');
    let first = true;
    meWatch = navigator.geolocation.watchPosition((pos) => {
      const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
      me = { lat, lng, acc };
      if (!meMarker) {
        meCircle = L.circle([lat, lng], { radius: acc, color: '#007aff', weight: 1, opacity: 0.5, fillColor: '#007aff', fillOpacity: 0.12, interactive: false }).addTo(meLayer);
        meMarker = L.marker([lat, lng], { icon: ME_ICON, zIndexOffset: 1000, title: '내 위치', capture: { type: 'me' } })
          .on('click', (e) => { L.DomEvent.stopPropagation(e); showMyInfo(); })
          .addTo(meLayer);
      } else {
        meMarker.setLatLng([lat, lng]);
        meCircle.setLatLng([lat, lng]).setRadius(acc);
      }
      if (first) {
        first = false;
        setLocateState('active');
        focusPoint([lat, lng], Math.max(map.getZoom(), 17));
        showMyInfo();
        closeSidebarOnMobile();
      }
    }, (err) => {
      toast(err.code === 1 ? '위치 권한이 거부됐어요. 브라우저 설정에서 허용해 주세요'
        : err.code === 3 ? '위치를 찾는 데 시간이 너무 오래 걸려요' : '현재 위치를 찾을 수 없어요');
      stopLocate();
      if (!me) { meLayer.clearLayers(); meMarker = null; meCircle = null; }
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  });

  // ---------------------------------------------------------------- 그리기
  const draftLayer = L.layerGroup().addTo(map);
  const selLayer = L.layerGroup().addTo(map); // 선택 표시 · 이동/지우기 손잡이
  const drafts = new Map(); // id -> { shape, layer }
  const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#007aff', '#af52de', '#ffffff'];
  const WEIGHTS = [{ w: 3, t: 16, d: 5 }, { w: 5, t: 22, d: 8 }, { w: 9, t: 30, d: 12 }];
  const ERASER_R = [10, 16, 26]; // 지우개 반지름(px) = 굵기 3단계
  const LP_MS = 380; // 길게 누르기 → 확대경
  const coarse = () => matchMedia('(pointer: coarse)').matches;
  const HINTS = {
    select: '그림을 눌러 선택해요. ✥를 끌면 옮겨지고 🗑로 지워져요. 겹쳐 있으면 길이·면적 라벨을 누르세요. 선택한 그림은 색·굵기도 바꿀 수 있어요.',
    eraser: '문지르면 지워져요. 펜은 지나간 부분만, 다른 그림은 통째로 지워져요. 굵기로 지우개 크기를 골라요.',
    line: '지도를 눌러 점을 찍어요. 마지막 점을 한 번 더 누르면 끝나고, 첫 점에 닿으면 도형(면적)이 돼요. 길게 누르면 확대경이 떠요.',
    polygon: '꼭짓점을 차례로 찍어요. 첫 점을 다시 누르거나 [완료]로 닫아요. 길게 누르면 확대경이 떠요.',
    circle: '가운데를 누른 채 끌면 원이 그려져요. (가운데를 누르고 → 가장자리를 눌러도 돼요. 길게 누르면 확대경)',
    pen: '손가락이나 마우스로 자유롭게 그려요. 끝을 시작점에 닿게 그리면 면적도 재요. (펜을 쓰는 동안 지도는 두 손가락이나 확대/축소 버튼으로 움직여요)',
    text: '글자를 넣을 곳을 눌러요. 길게 누르면 확대경으로 정확한 위치를 고를 수 있어요.',
  };
  const draw = {
    active: false, tool: localStorage.getItem('satmap.drawTool') || 'line',
    color: localStorage.getItem('satmap.drawColor') || COLORS[0], wi: +(localStorage.getItem('satmap.drawWeight') ?? 1),
    pts: [], strokes: [], stroke: null, center: null, cursor: null,
    preview: L.layerGroup().addTo(map), livePen: null,
    sel: null, history: [],
  };
  if (!HINTS[draw.tool]) draw.tool = 'line';
  if (!COLORS.includes(draw.color)) draw.color = COLORS[0];
  if (!WEIGHTS[draw.wi]) draw.wi = 1;
  const drawBar = $('#drawBar');
  new ResizeObserver(() => $('#app').style.setProperty('--drawbar-h', drawBar.offsetHeight + 'px')).observe(drawBar);

  $('#dbColors').innerHTML = COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="색 ${c}"></button>`).join('');
  $('#dbWeights').innerHTML = WEIGHTS.map((w, i) => `<button type="button" class="wt" data-wi="${i}" aria-label="굵기 ${i + 1}"><i style="width:${w.d}px;height:${w.d}px"></i></button>`).join('');

  function syncDrawBar() {
    $$('#drawBar [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === draw.tool));
    $$('#dbColors .swatch').forEach((b) => b.classList.toggle('active', b.dataset.color === draw.color));
    $$('#dbWeights .wt').forEach((b) => b.classList.toggle('active', +b.dataset.wi === draw.wi));
    drawBar.dataset.mode = draw.tool;
    let hint = HINTS[draw.tool];
    const it = itemOf(draw.sel);
    if (draw.tool === 'select' && it) hint = `선택: ${it.saved ? esc(it.place.name) + ' · ' : ''}${shapeSummary(it.shape)} — ✥ 끌어서 옮기기 · ${it.saved ? '✎ 정보 수정' : '★ 저장'} · 🗑 지우기${it.shape.kind === 'text' ? ' · T 글자 고치기' : ''}`;
    else if (draw.lastMsg && !inProgress()) hint = `${draw.lastMsg} · 끝내면 저장할 수 있어요`;
    $('#dbHint').textContent = hint;
    $('#drawDone').disabled = !inProgress();
    $('#drawUndo').disabled = !inProgress() && !draw.history.length;
  }
  const inProgress = () => draw.pts.length > 0 || draw.strokes.length > 0 || !!draw.center;
  const drawStyle = () => ({ color: draw.color, weight: WEIGHTS[draw.wi].w, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false, capture: false });
  const curStyle = () => ({ color: draw.color, weight: WEIGHTS[draw.wi].w });

  // ---------- 그림 항목: 저장 전 'd:id' / 저장됨 's:id'
  function itemOf(key) {
    if (!key) return null;
    const id = key.slice(2);
    if (key[0] === 'd') { const d = drafts.get(id); return d ? { key, id, saved: false, shape: d.shape, layer: d.layer } : null; }
    const p = data.places.find((x) => x.id === id && x.shape);
    const layer = savedMarkers.get(id);
    return p && layer ? { key, id, saved: true, shape: p.shape, layer, place: p } : null;
  }
  function allItems() {
    const out = [];
    drafts.forEach((d, id) => out.push({ key: 'd:' + id, id, saved: false, shape: d.shape, layer: d.layer }));
    data.places.forEach((p) => {
      const layer = p.shape && savedMarkers.get(p.id);
      if (layer) out.push({ key: 's:' + p.id, id: p.id, saved: true, shape: p.shape, layer, place: p });
    });
    return out;
  }
  function pushHistory(undo) {
    draw.history.push(undo);
    if (draw.history.length > 100) draw.history.shift();
    if (draw.active) syncDrawBar();
  }

  // ---------- 화면 좌표 계산 (선택 · 지우개)
  const cp = (ll) => map.latLngToContainerPoint(ll);
  const toLL = (p) => { const r = map.containerPointToLatLng(p); return [r.lat, r.lng]; };
  function distSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }
  function inRing(p, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  const circlePx = (s) => { const c = cp(s.center); return { c, r: c.distanceTo(cp([s.center[0] + s.radius / 111320, s.center[1]])) }; };
  function textBox(it) {
    const el = it.layer.getElement && it.layer.getElement();
    const t = el && el.querySelector('.map-text');
    if (!t) { const c = cp(it.shape.center); return L.bounds([c.x - 10, c.y - 10], [c.x + 10, c.y + 10]); }
    const r = t.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
    return L.bounds([r.left - m.left, r.top - m.top], [r.right - m.left, r.bottom - m.top]);
  }
  function pxBounds(it) {
    const s = it.shape;
    if (s.kind === 'text') return textBox(it);
    if (s.kind === 'circle') { const { c, r } = circlePx(s); return L.bounds([c.x - r, c.y - r], [c.x + r, c.y + r]); }
    return L.bounds((s.kind === 'pen' ? s.points.flat() : s.points).map(cp));
  }
  /** 점 p에서 그림까지의 거리(px). 안쪽이면 0 */
  function hitDist(it, p) {
    const s = it.shape, hw = (s.weight || 4) / 2;
    if (s.kind === 'text') {
      const b = textBox(it);
      return Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.y - p.y, 0, p.y - b.max.y));
    }
    if (s.kind === 'circle') { const { c, r } = circlePx(s); return Math.max(0, c.distanceTo(p) - r - hw); }
    const rings = s.kind === 'pen' ? s.points : [s.points];
    let d = Infinity;
    rings.forEach((ring) => {
      const px = ring.map(cp);
      if ((s.kind === 'polygon' || s.closed) && px.length >= 3) {
        if (inRing(p, px)) d = 0;
        px.push(px[0]);
      }
      if (px.length === 1) d = Math.min(d, px[0].distanceTo(p));
      for (let i = 1; i < px.length; i++) d = Math.min(d, distSeg(p, px[i - 1], px[i]));
    });
    return Math.max(0, d - hw);
  }
  function hitTest(p, tol) {
    let best = null, bd = Infinity, ba = Infinity;
    allItems().forEach((it) => {
      const d = hitDist(it, p);
      if (d > tol) return;
      const b = pxBounds(it), a = Math.max(1, (b.max.x - b.min.x) * (b.max.y - b.min.y));
      // 더 가까운 것, 비슷하면 더 작은 그림 (큰 도형 안의 작은 그림을 고를 수 있게)
      if (d < bd - 3 || (d <= bd + 3 && a < ba)) { best = it; bd = d; ba = a; }
    });
    return best;
  }

  // ---------- 그림 고치기 (저장 전 · 저장됨 공통, 되돌리기 기록)
  const shiftLL = (ll, d) => toLL(cp(ll).add(d));
  function translateShape(s, d) {
    const o = { ...s };
    if (s.center) o.center = shiftLL(s.center, d);
    if (s.kind === 'pen') o.points = s.points.map((st) => st.map((q) => shiftLL(q, d)));
    else if (s.points) o.points = s.points.map((q) => shiftLL(q, d));
    return o;
  }
  function applyGeometry(layer, s) {
    if (s.kind === 'circle' || s.kind === 'text') layer.setLatLng(s.center);
    else if (s.kind === 'pen' && s.closed) layer.setLatLngs(s.points[0]);
    else layer.setLatLngs(s.points);
  }
  function updateShape(key, shape, record = true) {
    const s = cleanShape(shape);
    const it = itemOf(key);
    if (!s || !it) return;
    const old = it.shape;
    if (record) pushHistory(() => updateShape(key, old, false));
    const [lat, lng] = shapeCenter(s);
    if (!it.saved) {
      const d = drafts.get(it.id);
      d.layer.remove();
      d.shape = s;
      d.layer = draftLayerOf(it.id, s).addTo(draftLayer);
      if (draw.sel === key) refreshSelection();
    } else {
      const p = it.place;
      const moved = Math.abs(p.lat - lat) > 1e-7 || Math.abs(p.lng - lng) > 1e-7;
      p.shape = s; p.lat = lat; p.lng = lng;
      persist(); // 저장목록·지도 다시 그림 (선택 표시도 갱신됨)
      if (moved) {
        reverseGeocode(lat, lng).then((a) => {
          if (!a || p.lat !== lat || p.lng !== lng) return;
          p.address = a.jibun; p.roadAddress = a.road;
          localStorage.setItem(STORE_KEY, JSON.stringify(data));
          renderSaved();
          if (current && current.id === p.id) { current.address = a.jibun; current.roadAddress = a.road; renderInfo(); }
        });
      }
    }
    if (current && (current.draftId === it.id || current.id === it.id)) {
      current.shape = s; current.lat = lat; current.lng = lng;
      if (s.kind === 'text' && !it.saved) current.title = defaultShapeName(s);
      renderInfo();
    }
    if (draw.active) syncDrawBar();
  }
  function deleteItem(key, record = true) {
    const it = itemOf(key);
    if (!it) return;
    if (!it.saved) { removeDraft(it.id, record); return; }
    const idx = data.places.indexOf(it.place);
    data.places.splice(idx, 1);
    if (record) pushHistory(() => { data.places.splice(Math.min(idx, data.places.length), 0, it.place); persist(); });
    if (draw.sel === key) select(null);
    if (current && current.id === it.id) { current = null; renderInfo(); }
    persist();
    toast(`'${it.place.name}' 지움 · 되돌리기로 살릴 수 있어요`);
  }

  // ---------- 선택 (편집)
  function select(key) {
    draw.sel = itemOf(key) ? key : null;
    refreshSelection();
    const it = itemOf(draw.sel);
    if (current && current.shape) { current = null; renderInfo(); } // 그리는 중에는 카드 대신 그림 옆 버튼과 도구 막대에 정보 표시
    if (it) {
      if (WEIGHTS.some((w) => w.w === it.shape.weight)) draw.wi = WEIGHTS.findIndex((w) => w.w === it.shape.weight);
      if (COLORS.includes(it.shape.color)) draw.color = it.shape.color;
    }
    if (draw.active) syncDrawBar();
  }
  function refreshSelection() {
    selLayer.clearLayers();
    const it = itemOf(draw.sel);
    if (!it || !draw.active) { if (!it) draw.sel = null; return; }
    const b = pxBounds(it), pad = 9;
    L.rectangle([toLL([b.min.x - pad, b.max.y + pad]), toLL([b.max.x + pad, b.min.y - pad])], {
      color: '#fff', weight: 1.5, dashArray: '5 5', fill: false, interactive: false, capture: false, className: 'sel-box',
    }).addTo(selLayer);
    const ctr = b.getCenter();
    const isText = it.shape.kind === 'text';
    // 글자는 손잡이가 글자를 가리지 않게 아래쪽에
    const handleAt = isText ? L.point(ctr.x, b.max.y + pad + 24) : L.point(ctr.x, Math.min(ctr.y + 34, b.max.y + pad + 24)); // 가운데 라벨을 가리지 않게
    const mv = L.marker(toLL(handleAt), {
      draggable: true, keyboard: false, zIndexOffset: 1000, title: '끌어서 옮기기',
      icon: L.divIcon({ className: 'sel-handle', iconSize: [44, 44], html: `<span>${ic('move')}</span>` }),
    }).addTo(selLayer);
    const acts = L.marker(toLL([ctr.x, b.min.y - pad - 6]), {
      keyboard: false, zIndexOffset: 1000,
      icon: L.divIcon({
        className: 'sel-actions-wrap', iconSize: null,
        html: `<div class="sel-actions">${it.saved
          ? `<button type="button" data-sa="info" title="이름 · 폴더 · 색 수정" aria-label="이름 · 폴더 · 색 수정">${ic('pencil')}</button>`
          : `<button type="button" data-sa="save" class="tint" title="저장하기" aria-label="저장하기">${ic('star')}</button>`}${isText ? `<button type="button" data-sa="text" title="글자 고치기" aria-label="글자 고치기">${ic('d-text')}</button>` : ''}<button type="button" data-sa="del" class="danger" title="지우기" aria-label="지우기">${ic('trash')}</button></div>`,
      }),
    }).addTo(selLayer);
    const ael = acts.getElement();
    L.DomEvent.disableClickPropagation(ael);
    ael.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sa]');
      if (!btn) return;
      const sa = btn.dataset.sa;
      if (sa === 'del') deleteItem(it.key);
      else if (sa === 'text') openTextDialog(null, it.key);
      else if (sa === 'info') editPlace(it.id);
      else if (sa === 'save') {
        const [lat, lng] = shapeCenter(it.shape);
        openSaveDialog({ name: defaultShapeName(it.shape), lat, lng, shape: it.shape, draftId: it.id });
      }
    });
    let start = null, orig = null;
    mv.on('dragstart', () => { start = cp(mv.getLatLng()); orig = it.shape; acts.remove(); $('#app').classList.add('moving'); });
    mv.on('drag', () => applyGeometry(it.layer, translateShape(orig, cp(mv.getLatLng()).subtract(start))));
    mv.on('dragend', () => {
      $('#app').classList.remove('moving');
      const d = cp(mv.getLatLng()).subtract(start);
      if (Math.abs(d.x) + Math.abs(d.y) > 1) updateShape(it.key, translateShape(orig, d));
      else refreshSelection();
    });
  }
  map.on('zoomend', () => { if (draw.sel) refreshSelection(); });

  // ---------- 그리기 시작 · 끝 · 도구
  function startDraw() {
    draw.active = true;
    draw.lastMsg = '';
    draw.history = [];
    current = null;
    tempLayer.clearLayers();
    renderInfo();
    $('#app').classList.add('drawing');
    drawBar.classList.remove('hidden');
    $('#btnDraw').classList.add('active');
    map.doubleClickZoom.disable();
    closeSidebarOnMobile();
    setTool(draw.tool);
  }
  function stopDraw() {
    finishCurrent();
    select(null);
    endGesture(null, true);
    draw.active = false;
    draw.history = [];
    $('#app').classList.remove('drawing', 'pen-mode', 'edit-mode', 'erase-mode');
    drawBar.classList.add('hidden');
    $('#btnDraw').classList.remove('active');
    map.doubleClickZoom.enable();
    map.dragging.enable();
    draw.preview.clearLayers();
    hideEraser();
    if (drafts.size) {
      openDraft([...drafts.keys()].pop()); // 마지막 그림을 바로 저장할 수 있게
      toast('저장하지 않은 그림은 새로고침하면 사라져요. [그리기 → 편집]에서 그림을 눌러 저장할 수 있어요.');
    }
  }
  function setTool(t) {
    if (!HINTS[t]) t = 'line';
    if (t !== draw.tool) { finishCurrent(); if (t !== 'select') select(null); }
    draw.tool = t;
    localStorage.setItem('satmap.drawTool', t);
    const noPan = t === 'pen' || t === 'eraser' || t === 'circle';
    $('#app').classList.toggle('pen-mode', noPan);
    $('#app').classList.toggle('edit-mode', t === 'select');
    $('#app').classList.toggle('erase-mode', t === 'eraser');
    if (noPan) map.dragging.disable(); else map.dragging.enable();
    if (t !== 'eraser') hideEraser();
    if (t !== 'select' && current && current.shape) { current = null; renderInfo(); }
    syncDrawBar();
  }

  function resetProgress() {
    draw.pts = []; draw.strokes = []; draw.stroke = null; draw.center = null; draw.livePen = null; draw.cursor = null;
    draw.preview.clearLayers();
  }
  function finishCurrent() {
    let s = null;
    if (draw.tool === 'line' && draw.pts.length >= 2) s = { kind: 'line', points: draw.pts };
    if (draw.tool === 'polygon' && draw.pts.length >= 3) s = { kind: 'polygon', points: draw.pts };
    if (draw.tool === 'pen' && draw.strokes.length) {
      s = { kind: 'pen', points: draw.strokes };
      // 한 번에 그린 선의 끝이 시작점에 닿으면 면적도 계산
      const st = draw.strokes[0];
      if (draw.strokes.length === 1 && st.length >= 8) {
        const a = cp(st[0]), b = cp(st[st.length - 1]);
        const span = pxBounds({ shape: { kind: 'pen', points: [st] } });
        if (a.distanceTo(b) <= 24 && Math.max(span.max.x - span.min.x, span.max.y - span.min.y) > 40) s.closed = true;
      }
    }
    resetProgress();
    if (s) addDraft({ ...curStyle(), ...s });
    if (draw.active) syncDrawBar();
  }

  function measureMarker(latlng, text) {
    return L.marker(latlng, {
      interactive: false, capture: false, keyboard: false,
      icon: L.divIcon({ className: '', iconSize: null, html: `<div class="measure-live">${esc(text)}</div>` }),
    });
  }

  function updatePreview() {
    const g = draw.preview;
    g.clearLayers();
    const st = drawStyle();
    const cur = draw.cursor ? [draw.cursor.lat, draw.cursor.lng] : null;
    const vtx = (p) => L.circleMarker(p, { radius: 5, color: draw.color, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false, capture: false }).addTo(g);
    if (draw.tool === 'line' || draw.tool === 'polygon') {
      const pts = draw.pts;
      if (!pts.length) { if (cur) vtx(cur); return; }
      if (draw.tool === 'polygon') {
        const ring = cur ? [...pts, cur] : pts;
        if (ring.length >= 3) L.polygon(ring, { ...st, fillColor: draw.color, fillOpacity: 0.18 }).addTo(g);
        else L.polyline(ring, st).addTo(g);
        if (ring.length >= 3) measureMarker(ring[ring.length - 1], fmtArea(ringArea(ring))).addTo(g);
      } else {
        L.polyline(pts, st).addTo(g);
        if (cur) L.polyline([pts[pts.length - 1], cur], { ...st, dashArray: '6 8', opacity: 0.7 }).addTo(g);
        const all = cur ? [...pts, cur] : pts;
        const closing = cur && pts.length >= 3 && nearPx(pts[0], cur, 16);
        if (all.length >= 2) measureMarker(all[all.length - 1], closing ? `닫으면 ${fmtArea(ringArea(pts))}` : fmtLen(pathLength(all))).addTo(g);
      }
      pts.forEach(vtx);
      if (cur) vtx(cur);
    }
    if (draw.tool === 'circle' && draw.center) {
      vtx(draw.center);
      if (cur) {
        const r = map.distance(draw.center, cur);
        L.circle(draw.center, { ...st, radius: r, fillColor: draw.color, fillOpacity: 0.15 }).addTo(g);
        L.polyline([draw.center, cur], { ...st, weight: 2, dashArray: '4 6' }).addTo(g);
        measureMarker(cur, `반지름 ${fmtLen(r)}`).addTo(g);
      }
    }
    if (draw.tool === 'text' && cur) vtx(cur);
    if (draw.tool === 'pen') {
      draw.livePen = L.polyline(draw.stroke ? [...draw.strokes, draw.stroke] : draw.strokes, st).addTo(g);
    }
    if (loupe.on) loupeOverlay();
  }

  function nearPx(a, b, px = 14) {
    return cp(a).distanceTo(cp(b)) < px;
  }

  /** 점 찍기 (선 · 도형 · 글자) — 클릭이나 길게 누른 뒤 손을 뗄 때 */
  function drawTap(latlng) {
    const ll = [latlng.lat, latlng.lng];
    const t = draw.tool;
    if (t === 'line' || t === 'polygon') {
      const p = draw.pts;
      if (t === 'line' && p.length >= 3 && nearPx(p[0], ll, 16)) {
        // 선의 끝이 시작점에 닿음 → 도형으로 (면적 계산)
        const s = { kind: 'polygon', points: p, ...curStyle() };
        resetProgress();
        addDraft(s);
        toast('끝이 시작점에 닿아서 도형(면적)으로 계산했어요');
        return;
      }
      if (t === 'line' && p.length >= 2 && nearPx(p[p.length - 1], ll)) { finishCurrent(); return; }
      if (t === 'polygon' && p.length >= 3 && (nearPx(p[0], ll) || nearPx(p[p.length - 1], ll))) { finishCurrent(); return; }
      if (p.length && nearPx(p[p.length - 1], ll, 4)) return; // 같은 점 중복
      p.push(ll);
    } else if (t === 'text') {
      openTextDialog(ll);
    }
    draw.cursor = null;
    updatePreview();
    syncDrawBar();
  }

  map.on('click', (e) => {
    if (!draw.active) return;
    if (draw.tool === 'select') {
      const hit = hitTest(e.containerPoint, coarse() ? 18 : 8);
      select(hit ? hit.key : null);
      return;
    }
    if (draw.tool === 'line' || draw.tool === 'polygon' || draw.tool === 'text') drawTap(e.latlng);
  });
  map.on('mousemove', (e) => {
    if (!draw.active || g.id !== null || !['line', 'polygon', 'circle'].includes(draw.tool)) return;
    if (!draw.pts.length && !draw.center) return;
    draw.cursor = e.latlng;
    updatePreview();
  });

  // 편집 모드: 겹친 그림은 길이·면적 라벨을 눌러 고르기
  const mapEl = map.getContainer();
  mapEl.addEventListener('click', (e) => {
    if (!draw.active || draw.tool !== 'select') return;
    const lab = e.target.closest('.sel-label');
    const sid = lab && lab.querySelector('[data-sid]')?.dataset.sid;
    if (!sid) return;
    e.stopPropagation(); e.preventDefault();
    select(sid);
  }, true);
  mapEl.addEventListener('contextmenu', (e) => { if (draw.active) e.preventDefault(); });

  // ---------- 확대경 (길게 누르기)
  const loupe = { el: $('#loupe'), map: null, tiles: [], name: null, over: null, on: false };
  function showLoupe(x, y, ll) {
    loupe.el.classList.remove('hidden');
    loupe.on = true;
    if (!loupe.map) {
      loupe.map = L.map('loupeMap', {
        zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false,
        doubleClickZoom: false, boxZoom: false, keyboard: false, zoomAnimation: false, fadeAnimation: false,
        markerZoomAnimation: false, inertia: false, maxZoom: 22,
      });
      loupe.over = L.layerGroup().addTo(loupe.map);
    }
    if (loupe.name !== currentLayer) {
      loupe.tiles.forEach((l) => l.remove());
      loupe.tiles = LAYERS[currentLayer].map((l) => L.tileLayer(l._url, { ...l.options, pane: 'tilePane', maxZoom: 22, maxNativeZoom: 19 }).addTo(loupe.map));
      loupe.name = currentLayer;
    }
    loupe.map.invalidateSize();
    moveLoupe(x, y, ll);
  }
  function moveLoupe(x, y, ll) {
    if (!loupe.on) return;
    const S = 132, off = coarse() ? 150 : 110;
    let top = y - off - S / 2;
    if (top < 8) top = y + 50; // 위쪽이 모자라면 손가락 아래에
    const left = Math.max(8, Math.min(innerWidth - S - 8, x - S / 2));
    loupe.el.style.transform = `translate(${left}px, ${top}px)`;
    loupe.map.setView(ll, Math.min(map.getZoom() + 2, 22), { animate: false });
    loupeOverlay();
  }
  function loupeOverlay() {
    if (!loupe.over) return;
    loupe.over.clearLayers();
    const st = { color: draw.color, weight: 3, interactive: false };
    if (draw.pts.length) {
      L.polyline(draw.cursor ? [...draw.pts, [draw.cursor.lat, draw.cursor.lng]] : draw.pts, st).addTo(loupe.over);
      draw.pts.forEach((p) => L.circleMarker(p, { radius: 4, color: draw.color, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(loupe.over));
    }
    if (draw.tool === 'circle' && draw.center && draw.cursor) L.circle(draw.center, { ...st, radius: map.distance(draw.center, draw.cursor), fill: false }).addTo(loupe.over);
  }
  function hideLoupe() { loupe.on = false; loupe.el.classList.add('hidden'); }

  // ---------- 지우개
  const eraserEl = document.createElement('div');
  eraserEl.className = 'eraser-cursor hidden';
  mapEl.appendChild(eraserEl);
  function moveEraser(p) {
    const r = ERASER_R[draw.wi];
    eraserEl.classList.remove('hidden');
    eraserEl.style.width = eraserEl.style.height = r * 2 + 'px';
    eraserEl.style.transform = `translate(${p.x - r}px, ${p.y - r}px)`;
  }
  function hideEraser() { eraserEl.classList.add('hidden'); }
  const er = { last: null, orig: new Map() };
  function erMark(it) {
    if (!er.orig.has(it.key)) er.orig.set(it.key, { saved: it.saved, id: it.id, shape: it.shape, place: it.place, idx: it.saved ? data.places.indexOf(it.place) : -1 });
  }
  /** 펜: 지우개가 지나간 부분만 잘라냄 */
  function erasePen(s, a, b, r) {
    const minx = Math.min(a.x, b.x) - r, maxx = Math.max(a.x, b.x) + r, miny = Math.min(a.y, b.y) - r, maxy = Math.max(a.y, b.y) + r;
    let changed = false;
    const out = [];
    s.points.forEach((st) => {
      const px = st.map(cp);
      const bx = L.bounds(px);
      if (bx.max.x < minx || bx.min.x > maxx || bx.max.y < miny || bx.min.y > maxy) { out.push(st); return; }
      // 점 사이가 넓으면 촘촘하게 나눠서 정확히 자르기
      const dense = [];
      px.forEach((q, i) => {
        if (i) {
          const prev = px[i - 1], len = prev.distanceTo(q), n = Math.floor(len / 3);
          for (let k = 1; k < n; k++) dense.push(L.point(prev.x + (q.x - prev.x) * k / n, prev.y + (q.y - prev.y) * k / n));
        }
        dense.push(q);
      });
      let run = [];
      let cut = false;
      dense.forEach((q) => {
        if (distSeg(q, a, b) <= r) { cut = true; if (run.length >= 2) out.push(run.map(toLL)); run = []; }
        else run.push(q);
      });
      if (!cut) { out.push(st); return; }
      changed = true;
      if (run.length >= 2) out.push(run.map(toLL));
    });
    return changed ? { ...s, points: out, closed: false } : s;
  }
  function eraseAt(a, b) {
    const r = ERASER_R[draw.wi];
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / (r / 2)));
    allItems().forEach((it) => {
      const s = it.shape;
      if (s.kind === 'pen') {
        const ns = erasePen(s, a, b, r);
        if (ns === s) return;
        erMark(it);
        if (!ns.points.length) { erRemove(it); return; }
        if (it.saved) it.place.shape = ns; else drafts.get(it.id).shape = ns;
        if (s.closed) { // 닫힌 펜(면)이 잘리면 선으로 바꿔 그림
          it.layer.remove();
          const nl = shapeLayer(ns).addTo(it.saved ? savedLayer : draftLayer);
          if (it.saved) savedMarkers.set(it.id, nl); else drafts.get(it.id).layer = nl;
        } else it.layer.setLatLngs(ns.points);
        return;
      }
      for (let k = 0; k <= n; k++) {
        const p = L.point(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n);
        if (hitDist(it, p) <= r) { erMark(it); erRemove(it); return; }
      }
    });
  }
  function erRemove(it) {
    it.layer.remove();
    if (it.saved) { data.places.splice(data.places.indexOf(it.place), 1); savedMarkers.delete(it.id); } else drafts.delete(it.id);
    if (draw.sel === it.key) select(null);
    if (current && (current.draftId === it.id || current.id === it.id)) { current = null; renderInfo(); }
  }
  function erEnd() {
    if (!er.orig.size) return;
    const orig = [...er.orig.values()];
    er.orig = new Map();
    let saved = false;
    orig.forEach((o) => {
      if (o.saved) {
        saved = true;
        if (data.places.includes(o.place)) { const [lat, lng] = shapeCenter(o.place.shape); o.place.lat = lat; o.place.lng = lng; }
      } else {
        const d = drafts.get(o.id);
        if (d) { d.layer.remove(); d.layer = draftLayerOf(o.id, d.shape).addTo(draftLayer); }
      }
    });
    if (saved) persist();
    const gone = orig.filter((o) => (o.saved ? !data.places.includes(o.place) : !drafts.has(o.id))).length;
    pushHistory(() => {
      orig.forEach((o) => {
        if (o.saved) {
          o.place.shape = o.shape;
          [o.place.lat, o.place.lng] = shapeCenter(o.shape);
          if (!data.places.includes(o.place)) data.places.splice(Math.min(o.idx, data.places.length), 0, o.place);
        } else {
          if (drafts.has(o.id)) removeDraft(o.id, false);
          addDraft(o.shape, { id: o.id, record: false, quiet: true });
        }
      });
      if (orig.some((o) => o.saved)) persist();
    });
    if (gone) toast(`그림 ${gone}개를 지웠어요 · ↶ 되돌리기로 살릴 수 있어요`);
  }

  // ---------- 포인터 동작: 펜 · 지우개 · 원(끌어서) · 길게 누르기(확대경)
  const g = { id: null, kind: null, x0: 0, y0: 0, cx: 0, cy: 0, moved: false, lp: false, timer: 0, newCenter: false };
  mapEl.addEventListener('pointerdown', (e) => {
    if (!draw.active) return;
    if (!e.isPrimary) { endGesture(null, true); return; } // 두 손가락 → 취소 (확대/축소)
    if (e.button > 0 || e.target.closest('.leaflet-marker-icon, .leaflet-control, .sel-label')) return;
    const t = draw.tool;
    const pt = map.mouseEventToContainerPoint(e);
    const ll = map.containerPointToLatLng(pt);
    Object.assign(g, { id: e.pointerId, kind: null, x0: e.clientX, y0: e.clientY, cx: e.clientX, cy: e.clientY, moved: false, lp: false });
    clearTimeout(g.timer);
    if (t === 'pen' || t === 'eraser' || t === 'circle') {
      e.preventDefault();
      try { mapEl.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    if (t === 'pen') {
      g.kind = 'pen';
      draw.stroke = [[ll.lat, ll.lng]];
      draw.lastPt = pt;
      updatePreview();
    } else if (t === 'eraser') {
      g.kind = 'eraser';
      er.last = pt;
      moveEraser(pt);
      eraseAt(pt, pt);
    } else if (t === 'circle') {
      g.kind = 'circle';
      g.newCenter = !draw.center;
      if (g.newCenter) draw.center = [ll.lat, ll.lng];
      draw.cursor = g.newCenter ? null : ll;
      updatePreview();
      if (g.newCenter) g.timer = setTimeout(() => { if (!g.moved && g.id !== null) { g.lp = true; showLoupe(g.cx, g.cy, L.latLng(draw.center)); } }, LP_MS);
    } else if (t === 'line' || t === 'polygon' || t === 'text') {
      g.kind = 'point';
      g.timer = setTimeout(() => {
        if (g.moved || g.id === null) return;
        g.lp = true;
        map.dragging.disable();
        const cll = map.mouseEventToLatLng({ clientX: g.cx, clientY: g.cy });
        draw.cursor = cll;
        updatePreview();
        showLoupe(g.cx, g.cy, cll);
        if (navigator.vibrate) navigator.vibrate(10);
      }, LP_MS);
    }
  });
  mapEl.addEventListener('pointermove', (e) => {
    if (!draw.active) return;
    if (draw.tool === 'eraser' && e.pointerType === 'mouse') moveEraser(map.mouseEventToContainerPoint(e));
    if (e.pointerId !== g.id || !g.kind) return;
    g.cx = e.clientX; g.cy = e.clientY;
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 8) g.moved = true;
    const pt = map.mouseEventToContainerPoint(e);
    const ll = map.containerPointToLatLng(pt);
    if (g.kind === 'pen') {
      if (pt.distanceTo(draw.lastPt) < 2.5) return;
      draw.lastPt = pt;
      draw.stroke.push([ll.lat, ll.lng]);
      if (draw.livePen) draw.livePen.setLatLngs([...draw.strokes, draw.stroke]);
    } else if (g.kind === 'eraser') {
      moveEraser(pt);
      eraseAt(er.last, pt);
      er.last = pt;
    } else if (g.kind === 'circle') {
      if (g.lp) { draw.center = [ll.lat, ll.lng]; moveLoupe(e.clientX, e.clientY, ll); } // 확대경으로 가운데 맞추기
      else { if (g.moved) clearTimeout(g.timer); draw.cursor = ll; }
      updatePreview();
    } else if (g.kind === 'point') {
      if (g.lp) { draw.cursor = ll; updatePreview(); moveLoupe(e.clientX, e.clientY, ll); }
      else if (g.moved) { clearTimeout(g.timer); g.kind = null; } // 지도 끌기
    }
  });
  function endGesture(e, cancel = false) {
    if (e && e.pointerId !== g.id) return;
    clearTimeout(g.timer);
    const k = g.kind, lp = g.lp, moved = g.moved;
    g.id = null; g.kind = null; g.lp = false;
    const pt = e ? map.mouseEventToContainerPoint(e) : null;
    if (k === 'pen') {
      if (cancel) { draw.stroke = null; updatePreview(); } else endStroke();
    }
    if (k === 'eraser') { er.last = null; erEnd(); if (e && e.pointerType !== 'mouse') hideEraser(); }
    if (k === 'circle') {
      hideLoupe();
      blockClicks(300);
      if (cancel || !pt) { if (g.newCenter) draw.center = null; }
      else if (!lp && draw.center && (moved || !g.newCenter)) {
        const r = map.distance(draw.center, map.containerPointToLatLng(pt));
        if (r > 0.5 && cp(draw.center).distanceTo(pt) > 6) {
          const s = { kind: 'circle', center: draw.center, radius: r, ...curStyle() };
          resetProgress();
          addDraft(s);
        }
      }
      draw.cursor = null;
      updatePreview();
      syncDrawBar();
    }
    if (k === 'point' && lp) {
      hideLoupe();
      map.dragging.enable();
      blockClicks(300);
      draw.cursor = null;
      if (!cancel && pt) drawTap(map.containerPointToLatLng(pt)); else updatePreview();
    }
  }
  mapEl.addEventListener('pointerup', (e) => endGesture(e));
  mapEl.addEventListener('pointercancel', (e) => endGesture(e, true));
  function endStroke() {
    if (!draw.stroke) return;
    if (draw.stroke.length >= 2) draw.strokes.push(draw.stroke);
    else if (draw.stroke.length === 1) draw.strokes.push([draw.stroke[0], draw.stroke[0]]); // 점 찍기
    draw.stroke = null;
    updatePreview();
    syncDrawBar();
  }

  // ---------- 글자 입력 · 고치기
  const tdlg = $('#textDialog');
  let textAt = null;
  let textKey = null;
  function openTextDialog(ll, key = null) {
    textAt = ll; textKey = key;
    const it = itemOf(key);
    $('#textTitle').textContent = it ? '글자 고치기' : '글자 넣기';
    $('#textInput').value = it ? it.shape.text : '';
    tdlg.showModal();
    $('#textInput').focus();
    $('#textInput').select();
  }
  $('#textCancel').addEventListener('click', () => tdlg.close());
  $('#textForm').addEventListener('submit', (e) => {
    const t = $('#textInput').value.trim();
    if (!t) { e.preventDefault(); return; }
    const it = itemOf(textKey);
    if (it) updateShape(it.key, { ...it.shape, text: t.slice(0, 60) });
    else if (textAt) addDraft({ kind: 'text', center: textAt, text: t.slice(0, 60), ...curStyle(), size: WEIGHTS[draw.wi].t });
    textAt = null; textKey = null;
  });

  // ---------- 저장 전 그림
  const labelText = (s) => shapeStats(s)[0][1].replace(/ \(.*\)$/, '');
  function draftLayerOf(id, s) {
    const layer = shapeLayer(s);
    if (s.kind !== 'text' && (s.kind !== 'pen' || s.closed)) {
      layer.bindTooltip(`<span data-sid="d:${id}">${esc(labelText(s))}</span>`, { permanent: true, direction: 'center', className: 'measure-label sel-label' });
    }
    return layer;
  }
  function addDraft(shape, opt = {}) {
    const s = cleanShape(shape);
    if (!s) return null;
    const id = opt.id || uid();
    drafts.set(id, { shape: s, layer: draftLayerOf(id, s).addTo(draftLayer) });
    if (opt.record !== false) pushHistory(() => removeDraft(id, false));
    if (opt.quiet) return id;
    if (draw.active) {
      // 그리는 동안은 카드를 띄우지 않고 도구 막대에 결과만 표시
      draw.lastMsg = `방금 그린 ${SHAPE_LABEL[s.kind]}${s.kind === 'text' ? '' : ': ' + shapeStats(s).map(([k, v]) => `${k} ${v}`).join(', ')}`;
      syncDrawBar();
    } else openDraft(id);
    return id;
  }
  function openDraft(id) {
    const d = drafts.get(id);
    if (!d) return;
    const [lat, lng] = shapeCenter(d.shape);
    tempLayer.clearLayers();
    current = { type: 'temp', draftId: id, shape: d.shape, lat, lng, title: defaultShapeName(d.shape), loading: true };
    renderInfo();
    reverseGeocode(lat, lng).then((a) => {
      if (!current || current.draftId !== id) return;
      current.loading = false;
      if (a) { current.address = a.jibun; current.roadAddress = a.road; current.regionOnly = a.regionOnly; }
      renderInfo();
    });
  }
  function removeDraft(id, record = true) {
    const d = drafts.get(id);
    if (!d) return;
    d.layer.remove();
    drafts.delete(id);
    if (record) pushHistory(() => addDraft(d.shape, { id, record: false, quiet: true }));
    if (draw.sel === 'd:' + id) select(null);
    if (current && current.draftId === id) { current = null; renderInfo(); }
    if (draw.active) syncDrawBar();
  }
  function undoDraw() {
    draw.lastMsg = '';
    if (draw.tool === 'pen' && draw.strokes.length) draw.strokes.pop();
    else if (draw.pts.length) draw.pts.pop();
    else if (draw.center) draw.center = null;
    else if (draw.history.length) { draw.history.pop()(); }
    draw.cursor = null;
    updatePreview();
    syncDrawBar();
  }

  $('#btnDraw').addEventListener('click', () => (draw.active ? stopDraw() : startDraw()));
  $('#drawClose').addEventListener('click', stopDraw);
  $('#drawDone').addEventListener('click', finishCurrent);
  $('#drawUndo').addEventListener('click', undoDraw);
  drawBar.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tool]');
    const c = e.target.closest('[data-color]');
    const w = e.target.closest('[data-wi]');
    if (t) setTool(t.dataset.tool);
    if (c) { draw.color = c.dataset.color; localStorage.setItem('satmap.drawColor', draw.color); }
    if (w) { draw.wi = +w.dataset.wi; localStorage.setItem('satmap.drawWeight', draw.wi); }
    // 편집 중이면 선택한 그림의 색 · 굵기를 바꿈
    const it = itemOf(draw.sel);
    if ((c || w) && draw.tool === 'select' && it) {
      const ns = { ...it.shape, color: draw.color, weight: WEIGHTS[draw.wi].w };
      if (ns.kind === 'text') ns.size = WEIGHTS[draw.wi].t;
      updateShape(it.key, ns);
    }
    if (c || w) { updatePreview(); syncDrawBar(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!draw.active || e.target.closest('input, textarea, select, dialog')) return;
    if (e.key === 'Escape') { if (inProgress()) { resetProgress(); syncDrawBar(); } else if (draw.sel) select(null); else stopDraw(); }
    if (e.key === 'Enter') finishCurrent();
    if ((e.key === 'Delete' || e.key === 'Backspace') && draw.sel) { e.preventDefault(); deleteItem(draw.sel); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoDraw(); }
  });

  // ---------------------------------------------------------------- 한 손가락 확대/축소 (두 번 탭 + 끌기)
  // 두 번째 탭을 누른 채 아래로 끌면 확대, 위로 끌면 축소. 끌지 않고 떼면 한 단계 확대.
  (() => {
    let up = { t: 0, x: 0, y: 0 };
    let down = { t: 0, x: 0, y: 0 };
    let z = null;
    const pinAtFirstTap = { t: 0 };
    map.on('click', () => { pinAtFirstTap.t = Date.now(); });
    mapEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      if (!e.isPrimary) { if (z) finish(true); return; }
      down = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (draw.active && draw.tool !== 'select') return;
      if (e.target.closest('.sel-handle, .sel-actions-wrap') || (draw.active && e.target.closest('.sel-label'))) return;
      if (e.timeStamp - up.t < 320 && Math.hypot(e.clientX - up.x, e.clientY - up.y) < 40) {
        e.stopPropagation(); // Leaflet이 지도를 끌지 않게
        z = { id: e.pointerId, y0: e.clientY, z0: map.getZoom(), pt: map.mouseEventToContainerPoint(e), moved: false };
        try { mapEl.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        // 첫 번째 탭으로 찍힌 핀은 치움 (두 번 탭은 확대 동작)
        if (!draw.active && Date.now() - pinAtFirstTap.t < 600 && current && current.type === 'temp' && !current.shape) closeCard();
      }
    }, true);
    mapEl.addEventListener('pointermove', (e) => {
      if (!z || e.pointerId !== z.id) return;
      e.stopPropagation();
      const dy = e.clientY - z.y0;
      if (Math.abs(dy) > 6) z.moved = true;
      if (!z.moved) return;
      const nz = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z.z0 + dy / 110));
      map.options.zoomSnap = 0;
      map.setZoomAround(z.pt, nz, { animate: false });
    }, true);
    function finish(cancel) {
      const zz = z;
      z = null;
      map.options.zoomSnap = 1;
      blockClicks(400);
      if (!zz || cancel) return;
      if (!zz.moved) map.setZoomAround(zz.pt, Math.min(map.getMaxZoom(), Math.round(zz.z0) + 1));
    }
    mapEl.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      if (z && e.pointerId === z.id) { e.stopPropagation(); finish(false); up = { t: 0, x: 0, y: 0 }; return; }
      // 짧게 두드린 것만 '첫 번째 탭'으로 기억
      if (e.timeStamp - down.t < 250 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) up = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      else up = { t: 0, x: 0, y: 0 };
    }, true);
    mapEl.addEventListener('pointercancel', () => { if (z) finish(true); }, true);
    // Leaflet의 두 번 탭 확대와 겹치지 않게
    mapEl.addEventListener('dblclick', (e) => { if (Date.now() < clickBlockUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  })();

  // ---------------------------------------------------------------- 스크린샷 (지도만)
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Apple SD Gothic Neo", Pretendard, "Noto Sans KR", system-ui, sans-serif';
  const PIN_PATH = 'M15 1.5C7.5 1.5 1.5 7.5 1.5 15c0 10 13.5 23.5 13.5 23.5S28.5 25 28.5 15C28.5 7.5 22.5 1.5 15 1.5z';

  function waitTiles(ms = 4000) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      (function check() {
        const pending = LAYERS[currentLayer].some((l) => l.getContainer() && l.getContainer().querySelector('img.leaflet-tile:not(.leaflet-tile-loaded)'));
        if (!pending || Date.now() - t0 > ms) resolve(); else setTimeout(check, 150);
      })();
    });
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  const flatRings = (a) => (!a.length ? [] : a[0] instanceof L.LatLng ? [a] : a.flatMap(flatRings));

  function drawPathLayer(ctx, l, pt) {
    const o = l.options;
    ctx.save();
    ctx.lineCap = o.lineCap || 'round';
    ctx.lineJoin = o.lineJoin || 'round';
    ctx.beginPath();
    if (l instanceof L.Circle) {
      const c = l.getLatLng();
      const [x, y] = pt(c);
      const r = Math.abs(y - pt(L.latLng(c.lat + l.getRadius() / 111320, c.lng))[1]);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    } else if (l instanceof L.CircleMarker) {
      const [x, y] = pt(l.getLatLng());
      ctx.arc(x, y, l.getRadius(), 0, Math.PI * 2);
    } else {
      const closed = l instanceof L.Polygon;
      flatRings(l.getLatLngs()).forEach((ring) => {
        ring.forEach((ll, i) => { const [x, y] = pt(ll); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        if (closed) ctx.closePath();
      });
    }
    if (o.fill) { ctx.globalAlpha = o.fillOpacity ?? 0.2; ctx.fillStyle = o.fillColor || o.color; ctx.fill('evenodd'); }
    if (o.stroke !== false) {
      ctx.globalAlpha = o.opacity ?? 1;
      ctx.strokeStyle = o.color;
      ctx.lineWidth = o.weight ?? 3;
      if (o.dashArray) ctx.setLineDash(String(o.dashArray).split(/[ ,]+/).map(Number));
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawPin(ctx, x, y, color) {
    ctx.save();
    ctx.translate(x - 15, y - 39);
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    const p = new Path2D(PIN_PATH);
    ctx.fillStyle = color; ctx.fill(p);
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 2.2; ctx.strokeStyle = '#fff'; ctx.stroke(p);
    ctx.beginPath(); ctx.arc(15, 15, 5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
  }
  function drawMapText(ctx, x, y, text, color, size) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, size / 5); ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
    ctx.restore();
  }
  function drawLabelEl(ctx, el, ox, oy) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !el.offsetParent) return;
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    ctx.save();
    rrect(ctx, r.left - ox, r.top - oy, r.width, r.height, Math.min(r.height / 2, parseFloat(cs.borderTopLeftRadius) || 6));
    ctx.fillStyle = cs.backgroundColor; ctx.fill();
    ctx.fillStyle = cs.color;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(el.textContent, r.left - ox + r.width / 2, r.top - oy + r.height / 2 + 0.5);
    ctx.restore();
  }

  /** opts.markup: 그림 포함 여부, opts.crop: {x, y, w, h} 지도 안의 영역(px) */
  async function captureMap(opts = {}) {
    const markup = opts.markup !== false;
    const el = map.getContainer();
    await waitTiles();
    const rect = el.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#1c1c1e'; ctx.fillRect(0, 0, W, H);

    // 1) 지도 타일
    LAYERS[currentLayer].forEach((layer) => {
      const c = layer.getContainer();
      if (!c) return;
      ctx.globalAlpha = layer.options.opacity ?? 1;
      c.querySelectorAll('img.leaflet-tile-loaded').forEach((img) => {
        const r = img.getBoundingClientRect();
        ctx.drawImage(img, r.left - rect.left, r.top - rect.top, r.width + 0.5, r.height + 0.5);
      });
    });
    ctx.globalAlpha = 1;

    // 2) 그림·정확도 원, 3) 핀·글자
    const pt = (ll) => { const p = map.latLngToContainerPoint(ll); return [p.x, p.y]; };
    const paths = [];
    const marks = [];
    map.eachLayer((l) => {
      if (!l.options || l.options.capture === false) return;
      if (!markup && l.options.shape) return;
      if (l instanceof L.Path) paths.push(l);
      else if (l instanceof L.Marker && l.options.capture) marks.push(l);
    });
    paths.forEach((l) => drawPathLayer(ctx, l, pt));
    marks.forEach((m) => {
      const cap = m.options.capture;
      const [x, y] = pt(m.getLatLng());
      if (cap.type === 'pin') drawPin(ctx, x, y, cap.color);
      if (cap.type === 'text') drawMapText(ctx, x, y, cap.text, cap.color, cap.size);
      if (cap.type === 'me') {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = '#007aff'; ctx.fill();
        ctx.restore();
      }
    });

    // 4) 이름표·측정값 라벨
    el.querySelectorAll('.leaflet-tooltip').forEach((t) => { if (markup || !t.classList.contains('sel-label')) drawLabelEl(ctx, t, rect.left, rect.top); });

    // 영역 지정이면 잘라내기
    const out = { canvas: cv, ctx, W, H, dpr };
    let cropCenter = null;
    if (opts.crop) {
      const cr = opts.crop;
      const cx = Math.max(0, Math.round(cr.x)), cy = Math.max(0, Math.round(cr.y));
      const cw = Math.min(W - cx, Math.round(cr.w)), ch = Math.min(H - cy, Math.round(cr.h));
      const c2 = document.createElement('canvas');
      c2.width = cw * dpr; c2.height = ch * dpr;
      const x2 = c2.getContext('2d');
      x2.drawImage(cv, cx * dpr, cy * dpr, cw * dpr, ch * dpr, 0, 0, cw * dpr, ch * dpr);
      x2.scale(dpr, dpr);
      Object.assign(out, { canvas: c2, ctx: x2, W: cw, H: ch });
      cropCenter = map.containerPointToLatLng([cx + cw / 2, cy + ch / 2]);
    }
    return finishShot(out, cropCenter || map.getCenter());
  }

  /** 워터마크(주소·날짜)에 쓸 정보를 한 번만 준비 */
  async function finishShot(base, c) {
    const addr = await Promise.race([reverseGeocode(c.lat, c.lng), new Promise((r) => setTimeout(() => r(null), 1500))]);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return {
      base, c, addr,
      dateStr: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
      name: `satellite-map-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.png`,
    };
  }
  /** 지도 이미지 + (워터마크 켜짐) 주소·날짜 띠 → PNG. 꺼도 지도 출처 표기는 작게 남김 */
  function renderShot(st, watermark) {
    const { canvas: src, W, H, dpr } = st.base;
    const cv = document.createElement('canvas');
    cv.width = src.width; cv.height = src.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(src, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { c, addr, dateStr } = st;
    const narrow = W < 560;
    const attr = currentLayer === 'osm' ? '© OpenStreetMap contributors' : 'Imagery © Esri, Maxar, Earthstar Geographics';
    if (watermark) {
      const line1 = addr ? (addr.road || addr.jibun) : fmtCoord(c.lat, c.lng);
      const line2 = narrow ? dateStr : `${dateStr} · 중심 ${fmtCoord(c.lat, c.lng)}`;
      const g = ctx.createLinearGradient(0, H - 78, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.62)');
      ctx.fillStyle = g; ctx.fillRect(0, H - 78, W, 78);
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      ctx.font = `700 15px ${FONT}`; ctx.fillText(line1, 16, H - 34, W - 32);
      ctx.font = `500 12px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(line2, 16, H - 15, W * 0.6);
    }
    ctx.textAlign = 'right'; ctx.font = `500 10.5px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.75)';
    if (watermark && !narrow) ctx.fillText(attr, W - 14, H - 15, W * 0.38);
    else { // 워터마크를 끄거나 좁은 이미지: 출처만 오른쪽 아래에 작게
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
      ctx.font = `500 9.5px ${FONT}`;
      if (watermark) { ctx.textBaseline = 'top'; ctx.fillText(attr, W - 8, 6, W - 16); } else { ctx.textBaseline = 'bottom'; ctx.fillText(attr, W - 6, H - 4, W - 12); }
      ctx.restore();
    }
    return new Promise((resolve, reject) => {
      try { cv.toBlob((bl) => (bl ? resolve(bl) : reject(new Error('blob'))), 'image/png'); } catch (err) { reject(err); }
    });
  }

  const shotDlg = $('#shotDialog');
  let shotUrl = null;
  let shotFile = null;
  // 촬영 메뉴: 화면 전체 / 영역 지정, 그림 포함 여부
  const shotMenu = $('#shotMenu');
  const shot = { mode: localStorage.getItem('satmap.shotMode') === 'area' ? 'area' : 'full' };
  $('#shotMarkup').checked = localStorage.getItem('satmap.shotMarkup') !== '0';
  function syncShotMenu() {
    $$('#shotMenu [data-mode]').forEach((b) => { b.classList.toggle('active', b.dataset.mode === shot.mode); b.setAttribute('aria-checked', String(b.dataset.mode === shot.mode)); });
    $('#shotModeHint').textContent = shot.mode === 'area' ? '[촬영]을 누른 뒤 지도에서 저장할 영역을 끌어서 골라요.' : '지금 보이는 지도 전체를 이미지로 저장해요.';
  }
  $('#btnShot').addEventListener('click', () => {
    if ($('#btnShot').classList.contains('loading')) return;
    syncShotMenu();
    shotMenu.showModal();
  });
  $$('#shotMenu [data-mode]').forEach((b) => b.addEventListener('click', () => {
    shot.mode = b.dataset.mode;
    localStorage.setItem('satmap.shotMode', shot.mode);
    syncShotMenu();
  }));
  $('#shotMarkup').addEventListener('change', (e) => localStorage.setItem('satmap.shotMarkup', e.target.checked ? '1' : '0'));
  $('#shotMenuCancel').addEventListener('click', () => shotMenu.close());
  $('#shotMenuForm').addEventListener('submit', () => {
    const markup = $('#shotMarkup').checked;
    setTimeout(() => (shot.mode === 'area' ? startCrop(markup) : takeShot({ markup })), 60);
  });

  // 영역 지정: 끌어서 사각형 고르기
  const crop = { el: $('#cropLayer'), box: null, start: null, rect: null, markup: true };
  crop.box = crop.el.querySelector('.crop-box');
  function startCrop(markup) {
    crop.markup = markup; crop.rect = null;
    crop.box.classList.add('hidden');
    crop.el.classList.remove('hidden', 'has-box');
    crop.el.querySelector('[data-crop="ok"]').disabled = true;
    crop.el.querySelector('.crop-hint').textContent = '촬영할 영역을 끌어서 선택하세요';
  }
  function endCrop() { crop.el.classList.add('hidden'); crop.start = null; }
  function drawCropBox(a, b) {
    const m = map.getContainer().getBoundingClientRect();
    const x1 = Math.max(m.left, Math.min(a.x, b.x)), y1 = Math.max(m.top, Math.min(a.y, b.y));
    const x2 = Math.min(m.right, Math.max(a.x, b.x)), y2 = Math.min(m.bottom, Math.max(a.y, b.y));
    Object.assign(crop.box.style, { left: x1 + 'px', top: y1 + 'px', width: Math.max(0, x2 - x1) + 'px', height: Math.max(0, y2 - y1) + 'px' });
    crop.rect = { x: x1 - m.left, y: y1 - m.top, w: x2 - x1, h: y2 - y1 };
    const ok = crop.rect.w >= 40 && crop.rect.h >= 40;
    crop.el.querySelector('[data-crop="ok"]').disabled = !ok;
    crop.el.querySelector('.crop-hint').textContent = ok ? `${Math.round(crop.rect.w)} × ${Math.round(crop.rect.h)} · 다시 끌면 새로 골라요` : '조금 더 크게 골라 주세요';
  }
  crop.el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.crop-bar') || !e.isPrimary) return;
    e.preventDefault();
    crop.el.setPointerCapture(e.pointerId);
    crop.start = { x: e.clientX, y: e.clientY };
    crop.box.classList.remove('hidden');
    crop.el.classList.add('has-box');
    drawCropBox(crop.start, crop.start);
  });
  crop.el.addEventListener('pointermove', (e) => { if (crop.start) drawCropBox(crop.start, { x: e.clientX, y: e.clientY }); });
  crop.el.addEventListener('pointerup', () => { crop.start = null; });
  crop.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-crop]');
    if (!b) return;
    if (b.dataset.crop === 'cancel') endCrop();
    if (b.dataset.crop === 'ok' && crop.rect) { const r = crop.rect; endCrop(); takeShot({ markup: crop.markup, crop: r }); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !crop.el.classList.contains('hidden')) endCrop(); });

  let shotState = null;
  /** 미리보기 갱신 (워터마크 켜기/끄기 바로 반영 → 저장·공유에도 그대로) */
  async function showShot() {
    if (!shotState) return;
    const wm = $('#shotWm').checked;
    const blob = await renderShot(shotState, wm);
    const name = shotState.name;
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotUrl = URL.createObjectURL(blob);
    shotFile = new File([blob], name, { type: 'image/png' });
    $('#shotImg').src = shotUrl;
    $('#shotSave').href = shotUrl;
    $('#shotSave').download = name;
    $('#shotInfo').textContent = `${name} · ${Math.round(blob.size / 1024).toLocaleString()} KB · 워터마크 ${wm ? '켬' : '끔'}`;
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [shotFile] }));
    $('#shotShare').classList.toggle('hidden', !canShare);
  }
  $('#shotWm').addEventListener('change', (e) => {
    localStorage.setItem('satmap.shotWatermark', e.target.checked ? '1' : '0');
    showShot().catch(() => toast('미리보기를 바꾸지 못했어요'));
  });
  shotDlg.addEventListener('close', () => { shotState = null; });

  async function takeShot(opts) {
    const btn = $('#btnShot');
    if (btn.classList.contains('loading')) return;
    btn.classList.add('loading');
    try {
      shotState = await captureMap(opts);
      $('#shotWm').checked = localStorage.getItem('satmap.shotWatermark') !== '0';
      await showShot();
      shotDlg.showModal();
    } catch (err) {
      toast(err && err.name === 'SecurityError' ? '지도 서버가 이미지 저장을 허용하지 않아요. 다른 지도 종류로 바꿔 보세요.' : '스크린샷을 만들지 못했어요');
    } finally {
      btn.classList.remove('loading');
    }
  }
  $('#shotClose').addEventListener('click', () => shotDlg.close());
  $('#shotShare').addEventListener('click', () => {
    navigator.share({ files: [shotFile], title: '위성지도' }).catch(() => {});
  });

  // ---------------------------------------------------------------- 시작
  renderSaved();
  renderSavedMarkers();
  // 휴대폰은 검색바만 보이게 시작 (목록은 필요할 때 펼침)
  if (localStorage.getItem(KEY_KEY)) ensureKakao().catch(() => {});
  else setTimeout(() => openGuide(0), 400);

  // 테스트/디버깅용
  window.__satmap = {
    get data() { return data; }, map, toast, applyKey,
    debug: { drafts: () => [...drafts.values()].map((d) => d.shape), sel: () => draw.sel, hist: () => draw.history.length, pts: () => draw.pts.length },
  };
})();
