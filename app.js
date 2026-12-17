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
    if (s.kind === 'pen') return [['길이', fmtLen(s.points.reduce((t, st) => t + pathLength(st), 0))]];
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
  /** 도형 → Leaflet 레이어 */
  function shapeLayer(s) {
    const st = { color: s.color, weight: s.weight || 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round', bubblingMouseEvents: false };
    if (s.kind === 'line' || s.kind === 'pen') return L.polyline(s.points, st);
    if (s.kind === 'polygon') return L.polygon(s.points, { ...st, fillColor: s.color, fillOpacity: 0.22 });
    if (s.kind === 'circle') return L.circle(s.center, { ...st, radius: s.radius, fillColor: s.color, fillOpacity: 0.18 });
    if (s.kind === 'text') return L.marker(s.center, { icon: textIcon(s), keyboard: false, capture: { type: 'text', text: s.text, color: s.color, size: s.size } });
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
        lyr.on('click', (e) => { L.DomEvent.stopPropagation(e); if (!draw.active) openSaved(p.id, false); });
        if (p.shape.kind !== 'text') lyr.bindTooltip(esc(p.name), { permanent: true, direction: 'center', className: 'place-label' });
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
        <div class="row"><b>좌표</b><span class="coord">${fmtCoord(c.lat, c.lng)}</span></div>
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

  // ---------- 휴대폰: 아래 카드 (작게 = 이름·주소만 / 끌어올리거나 누르면 크게)
  let cardExpanded = false;
  function setCardExpanded(on, quiet = false) {
    cardExpanded = on;
    const card = $('#infoCard');
    card.classList.toggle('expanded', on);
    const g = $('#infoGrab');
    g.setAttribute('aria-expanded', String(on));
    g.setAttribute('aria-label', on ? '작게 보기' : '자세히 보기');
    if (on && !quiet && isMobile()) setMobileOpen(false); // 크게 펼치면 검색 목록은 접기
    syncPeek();
  }
  /** 목록을 펼칠 때 아래 작은 카드 높이만큼 비워 두기 */
  function syncPeek() {
    const card = $('#infoCard');
    const show = isMobile() && !card.classList.contains('hidden') && !cardExpanded;
    document.documentElement.style.setProperty('--peek-h', show ? card.offsetHeight + 'px' : '0px');
  }
  addEventListener('resize', syncPeek);

  (() => {
    const card = $('#infoCard');
    let y0 = null, dy = 0, moved = false, tapHead = false;
    card.addEventListener('pointerdown', (e) => {
      if (!isMobile() || e.target.closest('button:not(.grabber), a, input')) return;
      tapHead = !cardExpanded || !!e.target.closest('h3, .grabber, .subtitle');
      y0 = e.clientY; dy = 0; moved = false;
      card.setPointerCapture(e.pointerId);
      card.classList.add('dragging');
    });
    card.addEventListener('pointermove', (e) => {
      if (y0 === null) return;
      dy = e.clientY - y0;
      if (Math.abs(dy) > 6) moved = true;
      // 손가락을 따라 살짝 움직임 (위로는 저항감)
      const t = dy < 0 ? -Math.sqrt(-dy) * 3 : dy;
      card.style.translate = `0 ${t}px`;
    });
    const end = () => {
      if (y0 === null) return;
      card.classList.remove('dragging');
      card.style.translate = '';
      y0 = null;
      if (!moved) { if (tapHead) setCardExpanded(!cardExpanded); return; } // 누르기 = 펼치기 / 제목 누르기 = 접기
      if (dy < -30 && !cardExpanded) setCardExpanded(true);
      else if (dy > 30 && cardExpanded) setCardExpanded(false);
      else if (dy > 70 && !cardExpanded) closeCard(); // 작은 카드를 아래로 밀면 닫기
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', () => { y0 = null; card.classList.remove('dragging'); card.style.translate = ''; });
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
      if (pending.draftId) removeDraft(pending.draftId);
      const f = data.folders.find((x) => x.id === folderId);
      if (f) { f.hidden = false; f.collapsed = false; }
      persist();
      toast(`'${name}' 저장됨`);
      openSaved(p.id, false);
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
  const drafts = new Map(); // id -> { shape, layer }
  const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#007aff', '#af52de', '#ffffff'];
  const WEIGHTS = [{ w: 3, t: 16, d: 5 }, { w: 5, t: 22, d: 8 }, { w: 9, t: 30, d: 12 }];
  const HINTS = {
    line: '지도를 눌러 점을 찍어요. 마지막 점을 한 번 더 누르거나 [완료]로 끝내요.',
    polygon: '꼭짓점을 차례로 찍어요. 첫 점을 다시 누르거나 [완료]로 닫아요.',
    circle: '가운데를 누른 다음, 원의 가장자리를 한 번 더 눌러요.',
    pen: '손가락이나 마우스로 자유롭게 그려요. 다 그리면 [완료]를 눌러요. (펜을 쓰는 동안 지도는 확대/축소 버튼으로만 움직여요)',
    text: '글자를 넣을 곳을 눌러요.',
  };
  const draw = {
    active: false, tool: localStorage.getItem('satmap.drawTool') || 'line',
    color: localStorage.getItem('satmap.drawColor') || COLORS[0], wi: +(localStorage.getItem('satmap.drawWeight') ?? 1),
    pts: [], strokes: [], stroke: null, center: null, cursor: null,
    preview: L.layerGroup().addTo(map), livePen: null,
  };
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
    $('#dbHint').textContent = draw.lastMsg && !inProgress() ? `${draw.lastMsg} · 끝내면 저장할 수 있어요` : HINTS[draw.tool];
    $('#drawDone').disabled = !inProgress();
    $('#drawUndo').disabled = !inProgress() && !drafts.size;
  }
  const inProgress = () => draw.pts.length > 0 || draw.strokes.length > 0 || !!draw.center;
  const drawStyle = () => ({ color: draw.color, weight: WEIGHTS[draw.wi].w, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false, capture: false });

  function startDraw() {
    draw.active = true;
    draw.lastMsg = '';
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
    draw.active = false;
    $('#app').classList.remove('drawing', 'pen-mode');
    drawBar.classList.add('hidden');
    $('#btnDraw').classList.remove('active');
    map.doubleClickZoom.enable();
    map.dragging.enable();
    draw.preview.clearLayers();
    if (drafts.size) {
      openDraft([...drafts.keys()].pop()); // 마지막 그림을 바로 저장할 수 있게
      toast('저장하지 않은 그림은 새로고침하면 사라져요. 그림을 누르면 저장할 수 있어요.');
    }
  }
  function setTool(t) {
    if (!HINTS[t]) t = 'line';
    if (t !== draw.tool) finishCurrent();
    draw.tool = t;
    localStorage.setItem('satmap.drawTool', t);
    const pen = t === 'pen';
    $('#app').classList.toggle('pen-mode', pen);
    if (pen) map.dragging.disable(); else map.dragging.enable();
    syncDrawBar();
  }

  function resetProgress() {
    draw.pts = []; draw.strokes = []; draw.stroke = null; draw.center = null; draw.livePen = null;
    draw.preview.clearLayers();
  }
  function finishCurrent() {
    const base = { color: draw.color, weight: WEIGHTS[draw.wi].w };
    let s = null;
    if (draw.tool === 'line' && draw.pts.length >= 2) s = { kind: 'line', points: draw.pts };
    if (draw.tool === 'polygon' && draw.pts.length >= 3) s = { kind: 'polygon', points: draw.pts };
    if (draw.tool === 'pen' && draw.strokes.length) s = { kind: 'pen', points: draw.strokes };
    resetProgress();
    if (s) addDraft({ ...base, ...s });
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
      if (!pts.length) return;
      if (draw.tool === 'polygon') {
        const ring = cur ? [...pts, cur] : pts;
        if (ring.length >= 3) L.polygon(ring, { ...st, fillColor: draw.color, fillOpacity: 0.18 }).addTo(g);
        else L.polyline(ring, st).addTo(g);
        if (ring.length >= 3) measureMarker(ring[ring.length - 1], fmtArea(ringArea(ring))).addTo(g);
      } else {
        L.polyline(pts, st).addTo(g);
        if (cur) L.polyline([pts[pts.length - 1], cur], { ...st, dashArray: '6 8', opacity: 0.7 }).addTo(g);
        const all = cur ? [...pts, cur] : pts;
        if (all.length >= 2) measureMarker(all[all.length - 1], fmtLen(pathLength(all))).addTo(g);
      }
      pts.forEach(vtx);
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
    if (draw.tool === 'pen') {
      draw.livePen = L.polyline(draw.stroke ? [...draw.strokes, draw.stroke] : draw.strokes, st).addTo(g);
    }
  }

  function nearPx(a, b, px = 14) {
    return map.latLngToContainerPoint(a).distanceTo(map.latLngToContainerPoint(b)) < px;
  }

  map.on('click', (e) => {
    if (!draw.active) return;
    const ll = [e.latlng.lat, e.latlng.lng];
    const t = draw.tool;
    if (t === 'line' || t === 'polygon') {
      const p = draw.pts;
      if (t === 'line' && p.length >= 2 && nearPx(p[p.length - 1], ll)) return finishCurrent();
      if (t === 'polygon' && p.length >= 3 && (nearPx(p[0], ll) || nearPx(p[p.length - 1], ll))) return finishCurrent();
      if (p.length && nearPx(p[p.length - 1], ll, 4)) return; // 같은 점 중복
      p.push(ll);
    } else if (t === 'circle') {
      if (!draw.center) draw.center = ll;
      else {
        const r = map.distance(draw.center, ll);
        if (r < 0.5) return;
        const s = { kind: 'circle', center: draw.center, radius: r, color: draw.color, weight: WEIGHTS[draw.wi].w };
        resetProgress();
        addDraft(s);
      }
    } else if (t === 'text') {
      openTextDialog(ll);
    }
    draw.cursor = null;
    updatePreview();
    syncDrawBar();
  });
  map.on('mousemove', (e) => {
    if (!draw.active || draw.tool === 'pen' || draw.tool === 'text') return;
    if (!draw.pts.length && !draw.center) return;
    draw.cursor = e.latlng;
    updatePreview();
  });

  // 펜: 포인터로 자유롭게 그리기
  const mapEl = map.getContainer();
  mapEl.addEventListener('pointerdown', (e) => {
    if (!draw.active || draw.tool !== 'pen' || !e.isPrimary || e.button > 0) return;
    if (e.target.closest('.leaflet-marker-icon, .leaflet-control')) return;
    e.preventDefault();
    try { mapEl.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const ll = map.mouseEventToLatLng(e);
    draw.stroke = [[ll.lat, ll.lng]];
    draw.lastPt = map.mouseEventToContainerPoint(e);
    updatePreview();
  });
  mapEl.addEventListener('pointermove', (e) => {
    if (!draw.stroke || !e.isPrimary) return;
    const cp = map.mouseEventToContainerPoint(e);
    if (cp.distanceTo(draw.lastPt) < 2.5) return;
    draw.lastPt = cp;
    const ll = map.containerPointToLatLng(cp);
    draw.stroke.push([ll.lat, ll.lng]);
    if (draw.livePen) draw.livePen.setLatLngs([...draw.strokes, draw.stroke]);
  });
  const endStroke = (e) => {
    if (!draw.stroke || (e && !e.isPrimary)) return;
    if (draw.stroke.length >= 2) draw.strokes.push(draw.stroke);
    else if (draw.stroke.length === 1) draw.strokes.push([draw.stroke[0], draw.stroke[0]]); // 점 찍기
    draw.stroke = null;
    updatePreview();
    syncDrawBar();
  };
  mapEl.addEventListener('pointerup', endStroke);
  mapEl.addEventListener('pointercancel', endStroke);

  // 글자 입력
  const tdlg = $('#textDialog');
  let textAt = null;
  function openTextDialog(ll) {
    textAt = ll;
    $('#textInput').value = '';
    tdlg.showModal();
    $('#textInput').focus();
  }
  $('#textCancel').addEventListener('click', () => tdlg.close());
  $('#textForm').addEventListener('submit', (e) => {
    const t = $('#textInput').value.trim();
    if (!t) { e.preventDefault(); return; }
    if (textAt) addDraft({ kind: 'text', center: textAt, text: t.slice(0, 60), color: draw.color, weight: WEIGHTS[draw.wi].w, size: WEIGHTS[draw.wi].t });
    textAt = null;
  });

  // 저장 전 그림
  function addDraft(shape) {
    const s = cleanShape(shape);
    if (!s) return;
    const id = uid();
    const layer = shapeLayer(s);
    layer.on('click', (e) => { L.DomEvent.stopPropagation(e); if (!draw.active) openDraft(id); });
    if (s.kind !== 'text' && s.kind !== 'pen') {
      layer.bindTooltip(esc(shapeStats(s)[0][1].replace(/ \(.*\)$/, '')), { permanent: true, direction: 'center', className: 'measure-label' });
    }
    layer.addTo(draftLayer);
    drafts.set(id, { shape: s, layer });
    if (draw.active) {
      // 그리는 동안은 카드를 띄우지 않고 도구 막대에 결과만 표시
      draw.lastMsg = `방금 그린 ${SHAPE_LABEL[s.kind]}${s.kind === 'text' ? '' : ': ' + shapeStats(s).map(([k, v]) => `${k} ${v}`).join(', ')}`;
      syncDrawBar();
    } else openDraft(id);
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
  function removeDraft(id) {
    const d = drafts.get(id);
    if (!d) return;
    d.layer.remove();
    drafts.delete(id);
    if (current && current.draftId === id) { current = null; renderInfo(); }
    if (draw.active) syncDrawBar();
  }
  function undoDraw() {
    draw.lastMsg = '';
    if (draw.tool === 'pen' && draw.strokes.length) draw.strokes.pop();
    else if (draw.pts.length) draw.pts.pop();
    else if (draw.center) draw.center = null;
    else if (drafts.size) { removeDraft([...drafts.keys()].pop()); return; }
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
    if (c) { draw.color = c.dataset.color; localStorage.setItem('satmap.drawColor', draw.color); updatePreview(); syncDrawBar(); }
    if (w) { draw.wi = +w.dataset.wi; localStorage.setItem('satmap.drawWeight', draw.wi); updatePreview(); syncDrawBar(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!draw.active || e.target.closest('input, textarea, select, dialog')) return;
    if (e.key === 'Escape') { if (inProgress()) { resetProgress(); syncDrawBar(); } else stopDraw(); }
    if (e.key === 'Enter') finishCurrent();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoDraw(); }
  });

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

  async function captureMap() {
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
    el.querySelectorAll('.leaflet-tooltip').forEach((t) => drawLabelEl(ctx, t, rect.left, rect.top));

    // 5) 아래쪽 정보: 주소 · 날짜 · 출처
    const c = map.getCenter();
    const addr = await Promise.race([reverseGeocode(c.lat, c.lng), new Promise((r) => setTimeout(() => r(null), 1500))]);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const line1 = addr ? (addr.road || addr.jibun) : fmtCoord(c.lat, c.lng);
    const line2 = `${dateStr} · 중심 ${fmtCoord(c.lat, c.lng)}`;
    const attr = currentLayer === 'osm' ? '© OpenStreetMap contributors' : 'Imagery © Esri, Maxar, Earthstar Geographics';
    const g = ctx.createLinearGradient(0, H - 78, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.62)');
    ctx.fillStyle = g; ctx.fillRect(0, H - 78, W, 78);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.font = `700 15px ${FONT}`; ctx.fillText(line1, 16, H - 34, W - 32);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(line2, 16, H - 15, W * 0.6);
    ctx.textAlign = 'right'; ctx.font = `500 10.5px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillText(attr, W - 14, H - 15, W * 0.38);

    return new Promise((resolve, reject) => {
      try { cv.toBlob((b) => (b ? resolve({ blob: b, name: `satellite-map-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.png` }) : reject(new Error('blob'))), 'image/png'); } catch (err) { reject(err); }
    });
  }

  const shotDlg = $('#shotDialog');
  let shotUrl = null;
  let shotFile = null;
  $('#btnShot').addEventListener('click', async () => {
    const btn = $('#btnShot');
    if (btn.classList.contains('loading')) return;
    btn.classList.add('loading');
    try {
      const { blob, name } = await captureMap();
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      shotUrl = URL.createObjectURL(blob);
      shotFile = new File([blob], name, { type: 'image/png' });
      $('#shotImg').src = shotUrl;
      $('#shotSave').href = shotUrl;
      $('#shotSave').download = name;
      $('#shotInfo').textContent = `${name} · ${Math.round(blob.size / 1024).toLocaleString()} KB`;
      const canShare = !!(navigator.canShare && navigator.canShare({ files: [shotFile] }));
      $('#shotShare').classList.toggle('hidden', !canShare);
      shotDlg.showModal();
    } catch (err) {
      toast(err && err.name === 'SecurityError' ? '지도 서버가 이미지 저장을 허용하지 않아요. 다른 지도 종류로 바꿔 보세요.' : '스크린샷을 만들지 못했어요');
    } finally {
      btn.classList.remove('loading');
    }
  });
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
  window.__satmap = { get data() { return data; }, map, toast, applyKey };
})();
