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

  // ---------------------------------------------------------------- 저장 데이터
  function defaultData() {
    return { folders: [{ id: 'default', name: '기본', collapsed: false, hidden: false }], places: [] };
  }
  function loadData() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY));
      if (d && Array.isArray(d.folders) && Array.isArray(d.places)) {
        if (!d.folders.length) d.folders = defaultData().folders;
        return d;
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
    const left = isMobile() ? 0 : sb.getBoundingClientRect().right;
    return { left, bottom: 220, top: 70, right: 70 };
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
      const m = L.marker([p.lat, p.lng], { icon: ICON_SAVED, title: p.name })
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
    L.marker([lat, lng], { icon: ICON_TEMP }).addTo(tempLayer);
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
    if (fly) focusPoint([p.lat, p.lng]);
    current = { type: 'saved', id: p.id, lat: p.lat, lng: p.lng, title: p.name, memo: p.memo,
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
    if (!c) { card.classList.add('hidden'); return; }
    const folder = c.type === 'saved' ? data.folders.find((f) => f.id === data.places.find((p) => p.id === c.id)?.folderId) : null;
    $('#infoBody').innerHTML = `
      <h3>${c.type === 'saved' ? ic('pin') : ''}<span>${esc(c.title || '선택한 위치')}</span></h3>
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
  }

  $('#infoBody').addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act || !current) return;
    const c = current;
    if (act === 'save') openSaveDialog({ name: c.title, lat: c.lat, lng: c.lng, address: c.address, roadAddress: c.roadAddress });
    if (act === 'edit') editPlace(c.id);
    if (act === 'del') deletePlace(c.id);
    if (act === 'kakao') window.open(c.url, '_blank', 'noopener');
    if (act === 'copy') {
      const text = c.roadAddress || c.address || fmtCoord(c.lat, c.lng);
      navigator.clipboard?.writeText(text).then(() => toast('복사했습니다: ' + text), () => toast(text));
    }
  });
  $('#infoClose').addEventListener('click', () => { current = null; tempLayer.clearLayers(); renderInfo(); });

  // 지도 클릭 → 그 지점 주소 조회
  map.on('click', (e) => {
    const { lat, lng } = e.latlng;
    tempLayer.clearLayers();
    L.marker([lat, lng], { icon: ICON_TEMP }).addTo(tempLayer);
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

  function openSaveDialog(loc) {
    pending = { mode: 'new', ...loc };
    $('#saveTitle').textContent = '장소 저장';
    $('#saveName').value = loc.name && loc.name !== '선택한 위치' ? loc.name : '';
    $('#saveMemo').value = '';
    $('#saveNewFolder').value = '';
    fillFolderSelect(localStorage.getItem('satmap.lastFolder'));
    $('#saveAddr').textContent = [loc.roadAddress, loc.address].filter(Boolean).join(' / ') || fmtCoord(loc.lat, loc.lng);
    dlg.showModal();
    $('#saveName').select();
  }

  function editPlace(id) {
    const p = data.places.find((x) => x.id === id);
    if (!p) return;
    pending = { mode: 'edit', id };
    $('#saveTitle').textContent = '저장 정보 수정';
    $('#saveName').value = p.name;
    $('#saveMemo').value = p.memo || '';
    $('#saveNewFolder').value = '';
    fillFolderSelect(p.folderId);
    $('#saveAddr').textContent = [p.roadAddress, p.address].filter(Boolean).join(' / ') || fmtCoord(p.lat, p.lng);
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
      data.places.push(p);
      const f = data.folders.find((x) => x.id === folderId);
      if (f) { f.hidden = false; f.collapsed = false; }
      persist();
      toast(`'${name}' 저장됨`);
      openSaved(p.id, false);
    } else {
      const p = data.places.find((x) => x.id === pending.id);
      if (p) { p.name = name; p.folderId = folderId; p.memo = memo; }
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
    const match = (p) => !q || [p.name, p.address, p.roadAddress, p.memo].some((s) => (s || '').toLowerCase().includes(q));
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
                <span class="lead saved">${ic('pin')}</span>
                <div class="main">
                  <div class="title">${esc(p.name)}</div>
                  <div class="sub">${esc(p.roadAddress || p.address || fmtCoord(p.lat, p.lng))}</div>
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
      box.insertAdjacentHTML('afterbegin', '<p class="empty">검색 결과나 지도에서 ☆ 저장을 눌러<br />장소를 모아 보세요.</p>');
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
        const pts = data.places.filter((p) => p.folderId === f.id).map((p) => [p.lat, p.lng]);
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
    doSearch($('#searchInput').value);
  });
  $('#btnMore').addEventListener('click', loadMore);

  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  function closeSidebarOnMobile() { if (isMobile()) $('#app').classList.remove('sidebar-open'); }
  $('#btnToggleSidebar').addEventListener('click', () => $('#app').classList.toggle('sidebar-open'));
  $('#btnCloseSidebar').addEventListener('click', () => $('#app').classList.remove('sidebar-open'));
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
        meMarker = L.marker([lat, lng], { icon: ME_ICON, zIndexOffset: 1000, title: '내 위치' })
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

  // ---------------------------------------------------------------- 시작
  renderSaved();
  renderSavedMarkers();
  if (isMobile()) $('#app').classList.add('sidebar-open');
  if (localStorage.getItem(KEY_KEY)) ensureKakao().catch(() => {});
  else setTimeout(() => openGuide(0), 400);

  // 테스트/디버깅용
  window.__satmap = { get data() { return data; }, map, toast, applyKey };
})();
