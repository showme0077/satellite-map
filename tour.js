/* =====================================================================
   기능 둘러보기 (툴팁 투어)
   - 화면의 실제 버튼을 하나씩 비추고 옆에 말풍선으로 설명
   - ? 버튼으로 언제든 다시 보기, 처음 방문 시 한 번 자동으로 표시
   - ← → / Enter 로 이동, Esc 로 닫기
   ===================================================================== */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const app = $('#app');
  const DONE_KEY = 'satmap.tourDone';
  const isMobile = () => matchMedia('(max-width: 760px)').matches;

  // where: 'panel' = 검색 패널이 보여야 함, 'map' = 지도가 보여야 함 (휴대폰에서 패널 닫기)
  const STEPS = [
    {
      title: '위성지도에 오신 걸 환영해요 👋',
      body: '주소나 장소를 검색해서 위성사진으로 보고, 저장하고, 지도 위에 그리고 재고, 이미지로 남길 수 있어요.<br>주요 기능을 차례로 짚어 드릴게요.',
      center: true,
    },
    {
      el: '#searchForm', where: 'panel', tab: 'results',
      title: '주소 · 장소 검색',
      body: '도로명·지번 주소나 <b>장소 이름</b>(예: 서울역, 판교 카페)을 입력하고 Enter를 누르세요.<br>결과를 누르면 그 위치로 이동해요.',
    },
    {
      el: '.tabs', where: 'panel',
      title: '검색결과 · 저장목록',
      body: '검색한 결과와 내가 저장한 장소·그림을 탭으로 오가며 볼 수 있어요. 숫자는 항목 개수예요.',
    },
    {
      el: '.saved-toolbar', where: 'panel', tab: 'saved',
      title: '폴더로 정리하기',
      body: '<b>새 폴더</b>를 만들고, 항목을 끌어서 폴더 사이로 옮길 수 있어요.<br>폴더의 👁 버튼으로 지도에서 숨기기, 오른쪽 버튼으로 <b>백업 내보내기 · 불러오기</b>(JSON).',
    },
    {
      el: '#savedFilter', where: 'panel', tab: 'saved',
      title: '저장목록에서 찾기',
      body: '저장한 이름·주소·메모로 바로 찾아요. 항목을 누르면 그 위치로 이동하고 <b>실제 주소</b>를 보여 줘요.',
    },
    {
      el: () => (isMobile() ? '#btnCloseSidebar' : '#btnCollapse'), where: 'panel', tab: 'results',
      title: '패널 접기 · 펴기',
      body: () => (isMobile()
        ? '검색결과·저장목록을 펼치거나 접어요.<br>검색창을 누르면 자동으로 펼쳐지고, 지도를 누르거나 장소를 고르면 접혀요.'
        : '패널을 접어 지도를 넓게 보세요. 접으면 <b>왼쪽 위 버튼</b>으로 다시 펼칠 수 있고, 상태는 기억돼요.'),
    },
    {
      el: '.layer-switch', where: 'map',
      title: '지도 종류',
      body: '<b>위성+라벨</b>(도로·지명 표시), <b>위성</b>(사진만), <b>일반</b>(오픈스트리트맵) 중에서 골라요.',
    },
    {
      el: '.label-toggle', where: 'map',
      title: '이름 표시',
      body: '지도 위에 저장한 장소·그림의 <b>이름표</b>를 보이거나 숨겨요.',
    },
    {
      el: '#btnLocate', where: 'map',
      title: '내 위치',
      body: '누르면 현재 위치로 이동하고 따라가요. 다시 누르면 꺼져요.<br>처음엔 브라우저가 <b>위치 권한</b>을 물어봐요.',
    },
    {
      el: '#btnDraw', where: 'map',
      title: '그리기 · 재기',
      body: '<b>선</b>(거리), <b>도형</b>(면적·평), <b>원</b>(끌어서 그리기), <b>펜</b>, <b>글자</b>를 그려요. 길게 누르면 <b>확대경</b>으로 정확한 위치를 골라요.<br><b>편집</b>에서 그림을 눌러 ✥ 옮기기 · 🗑 지우기 · T 글자 고치기, <b>지우개</b>로 문질러 지워요. 그린 건 저장해서 폴더에 넣을 수 있어요.',
    },
    {
      el: '#btnShot', where: 'map',
      title: '스크린샷',
      body: '<b>화면 전체</b> 또는 끌어서 고른 <b>영역</b>만 이미지(PNG)로 저장해요. 그림을 넣을지 뺄지도 고를 수 있고, 아래쪽에 주소와 날짜가 찍혀요.',
    },
    {
      el: '.zoom-ctl', where: 'map',
      title: '확대 · 축소',
      body: '마우스 휠이나 두 손가락으로도 확대·축소할 수 있어요.',
    },
    {
      el: '#map', where: 'map', spot: 'point',
      title: '지도를 눌러 보세요',
      body: '아무 곳이나 누르면 그 위치의 <b>주소 카드</b>가 떠요.<br>카드의 <b>저장</b>으로 이름을 바꿔 저장하고, <b>복사</b>로 주소·좌표를 복사해요.<br>휴대폰에서는 <b>두 번 탭한 채 위아래로 끌면</b> 한 손으로 확대·축소돼요.',
    },
    {
      el: '#btnSettings', where: 'panel', tab: 'results',
      title: '설정 · 카카오 API 키',
      body: '검색에 쓰는 <b>카카오 JavaScript 키</b>를 넣거나 바꿔요.<br>키가 없다면 그림으로 된 발급 가이드를 따라 해 보세요.',
      action: { label: '키 발급 가이드 열기', run: () => window.satmapGuide && window.satmapGuide.open(0) },
    },
    {
      el: '#btnGuide', where: 'panel',
      title: '다 둘러봤어요 🎉',
      body: '이 <b>?</b> 버튼을 누르면 언제든 이 안내를 다시 볼 수 있어요.',
    },
  ];

  // ---------- DOM
  const root = document.createElement('div');
  root.className = 'tour hidden';
  root.innerHTML = `
    <div class="tour-shade"></div>
    <div class="tour-spot"></div>
    <div class="tour-tip glass glass-panel" role="dialog" aria-modal="true" aria-labelledby="tourTitle" aria-describedby="tourBody">
      <i class="tour-arrow"></i>
      <div class="tour-head">
        <span class="tour-count" id="tourCount"></span>
        <button type="button" class="icon-btn tour-x" data-t="close" aria-label="안내 닫기"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
      <h3 id="tourTitle"></h3>
      <p id="tourBody"></p>
      <button type="button" class="btn-plain tour-action hidden" data-t="action"></button>
      <div class="tour-dots" aria-hidden="true"></div>
      <menu>
        <button type="button" class="btn-capsule" data-t="prev">이전</button>
        <button type="button" class="btn-capsule tinted" data-t="next">다음</button>
      </menu>
    </div>`;
  document.body.appendChild(root);
  const tip = root.querySelector('.tour-tip');
  const spot = root.querySelector('.tour-spot');
  const arrow = root.querySelector('.tour-arrow');

  let i = 0;
  let steps = [];
  let saved = null;     // 투어 전 화면 상태 (끝나면 되돌림)
  let lastFocus = null;

  const val = (v) => (typeof v === 'function' ? v() : v);
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  function setTab(name) {
    const b = document.querySelector(`.tab[data-tab="${name}"]`);
    if (b && !b.classList.contains('active')) b.click();
  }

  /** 단계에 맞게 화면 준비 (패널 열기/닫기, 탭 전환) */
  function prepare(s) {
    if (s.where === 'panel') {
      if (isMobile()) app.classList.add('sidebar-open');
      else app.classList.remove('sidebar-collapsed');
    } else if (s.where === 'map' && isMobile()) {
      app.classList.remove('sidebar-open');
    }
    if (s.tab) setTab(s.tab);
  }

  function open(start = 0) {
    if (document.querySelector('dialog[open]')) return;
    saved = {
      collapsed: app.classList.contains('sidebar-collapsed'),
      open: app.classList.contains('sidebar-open'),
      tab: (document.querySelector('.tab.active') || {}).dataset?.tab || 'results',
    };
    // 휴대폰에서 숨겨진 요소(확대 버튼 등)는 render()에서 건너뜀
    steps = isMobile() ? STEPS.filter((s) => s.el !== '.zoom-ctl') : STEPS.slice();
    i = Math.max(0, Math.min(start, steps.length - 1));
    lastFocus = document.activeElement;
    root.classList.remove('hidden');
    app.classList.add('touring');
    requestAnimationFrame(() => root.classList.add('show'));
    render(1);
  }

  function close(done = true) {
    if (root.classList.contains('hidden')) return;
    root.classList.remove('show');
    app.classList.remove('touring');
    setTimeout(() => root.classList.add('hidden'), 250);
    if (saved) {
      app.classList.toggle('sidebar-collapsed', saved.collapsed);
      if (isMobile()) app.classList.toggle('sidebar-open', saved.open);
      setTab(saved.tab);
    }
    if (done) localStorage.setItem(DONE_KEY, '1');
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  function targetOf(s) {
    if (s.center) return null;
    const sel = val(s.el);
    return typeof sel === 'string' ? document.querySelector(sel) : sel;
  }

  /** 보이지 않는 단계는 건너뛰기 */
  function render(dir = 1) {
    let guard = steps.length;
    while (guard-- > 0) {
      const s = steps[i];
      prepare(s);
      if (s.center || visible(targetOf(s))) break;
      i += dir;
      if (i < 0 || i >= steps.length) { i = Math.max(0, Math.min(i, steps.length - 1)); dir = -dir; }
    }
    const s = steps[i];
    tip.querySelector('#tourTitle').innerHTML = s.title;
    tip.querySelector('#tourBody').innerHTML = val(s.body);
    tip.querySelector('#tourCount').textContent = `${i + 1} / ${steps.length}`;
    const act = tip.querySelector('[data-t=action]');
    act.classList.toggle('hidden', !s.action);
    if (s.action) act.textContent = s.action.label;
    tip.querySelector('[data-t=prev]').disabled = i === 0;
    tip.querySelector('[data-t=next]').textContent = i === steps.length - 1 ? '완료' : (i === 0 ? '시작하기' : '다음');
    tip.querySelector('.tour-dots').innerHTML = steps.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    tip.classList.remove('pop'); void tip.offsetWidth; tip.classList.add('pop');
    // 패널이 움직이는 애니메이션이 끝난 뒤 자리 잡기
    place();
    clearTimeout(render.t);
    render.t = setTimeout(place, 420);
    setTimeout(() => tip.querySelector('[data-t=next]').focus({ preventScroll: true }), 30);
  }

  /** 비추는 영역과 말풍선 위치 계산 */
  function place() {
    if (root.classList.contains('hidden')) return;
    const s = steps[i];
    const vw = innerWidth, vh = innerHeight, m = 12;
    const el = targetOf(s);
    let r;
    if (!el) {
      r = null;
    } else if (s.spot === 'point') {
      const mr = el.getBoundingClientRect();
      // 지도 가운데(패널 오른쪽 영역)의 한 점
      const sb = document.querySelector('#sidebar').getBoundingClientRect();
      const left = !isMobile() && !app.classList.contains('sidebar-collapsed') ? sb.right : mr.left;
      const cx = (left + mr.right) / 2, cy = mr.top + mr.height * 0.42;
      r = { left: cx - 36, top: cy - 36, width: 72, height: 72, right: cx + 36, bottom: cy + 36, round: true };
    } else {
      const b = el.getBoundingClientRect();
      const pad = 6;
      r = { left: b.left - pad, top: b.top - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
      r.right = r.left + r.width; r.bottom = r.top + r.height;
      r.radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12, r.height / 2) + pad;
    }

    if (r) {
      Object.assign(spot.style, {
        left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
        borderRadius: r.round ? '50%' : r.radius + 'px', opacity: 1,
      });
      spot.classList.toggle('pulse', !!r.round);
    } else {
      Object.assign(spot.style, { left: vw / 2 + 'px', top: vh / 2 + 'px', width: '0px', height: '0px', opacity: 0 });
    }

    const tw = Math.min(340, vw - m * 2);
    tip.style.width = tw + 'px';
    const th = tip.offsetHeight;
    let x, y, side = 'none';
    if (!r) {
      x = (vw - tw) / 2; y = (vh - th) / 2;
    } else {
      const gap = 14;
      const room = { bottom: vh - r.bottom, top: r.top, right: vw - r.right, left: r.left };
      const fits = {
        bottom: room.bottom >= th + gap + m,
        top: room.top >= th + gap + m,
        right: room.right >= tw + gap + m,
        left: room.left >= tw + gap + m,
      };
      // 위아래 우선 (좁은 화면), 넓은 패널 요소는 오른쪽
      const order = r.height > vh * 0.5 || (r.left < vw * 0.3 && !isMobile() && r.width < vw * 0.35)
        ? ['right', 'bottom', 'top', 'left'] : ['bottom', 'top', 'left', 'right'];
      side = order.find((k) => fits[k]) || 'inside';
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (side === 'bottom') { x = cx - tw / 2; y = r.bottom + gap; }
      else if (side === 'top') { x = cx - tw / 2; y = r.top - gap - th; }
      else if (side === 'right') { x = r.right + gap; y = cy - th / 2; }
      else if (side === 'left') { x = r.left - gap - tw; y = cy - th / 2; }
      else { x = (vw - tw) / 2; y = vh - th - m; }
      x = Math.max(m, Math.min(x, vw - tw - m));
      y = Math.max(m, Math.min(y, vh - th - m));
      // 화살표는 대상 쪽으로
      if (side === 'bottom' || side === 'top') arrow.style.left = Math.max(22, Math.min(cx - x, tw - 22)) + 'px', arrow.style.top = '';
      if (side === 'left' || side === 'right') arrow.style.top = Math.max(22, Math.min(cy - y, th - 22)) + 'px', arrow.style.left = '';
    }
    tip.dataset.side = side;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  // ---------- 이벤트
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const t = b.dataset.t;
    if (t === 'close') close(true);
    else if (t === 'prev' && i > 0) { i--; render(-1); }
    else if (t === 'next') { if (i < steps.length - 1) { i++; render(1); } else close(true); }
    else if (t === 'action') { const s = steps[i]; close(true); setTimeout(() => s.action.run(), 260); }
  });
  document.addEventListener('keydown', (e) => {
    if (root.classList.contains('hidden')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (i < steps.length - 1) { i++; render(1); } }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (i > 0) { i--; render(-1); } }
    else if (e.key === 'Tab') { // 말풍선 안에서만 포커스 이동
      const f = [...tip.querySelectorAll('button:not([disabled]):not(.hidden)')];
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }, true);
  addEventListener('resize', () => place());

  // ? 버튼 → 기능 둘러보기
  const help = $('#btnGuide');
  const fresh = help.cloneNode(true); // 기존(키 가이드) 연결을 바꿈
  fresh.title = '기능 둘러보기';
  fresh.setAttribute('aria-label', '기능 둘러보기');
  help.replaceWith(fresh);
  fresh.addEventListener('click', () => open(0));

  // 처음 방문: 키가 있으면 바로, 없으면 키 가이드를 닫은 뒤에 한 번
  function maybeAuto() {
    if (localStorage.getItem(DONE_KEY)) return;
    if (document.querySelector('dialog[open]')) return;
    open(0);
  }
  const gd = document.querySelector('#guideDialog');
  if (gd) gd.addEventListener('close', () => setTimeout(maybeAuto, 350));
  setTimeout(maybeAuto, 900);

  window.satmapTour = { open, close };
})();
