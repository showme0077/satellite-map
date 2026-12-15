/* 카카오 API 키 발급 가이드 (팝업)
   - 카카오디벨로퍼스 공식 문서(2026년 기준 콘솔) 순서를 따름
   - 화면 그림은 실제 콘솔을 단순화해 다시 그린 것 */
(() => {
  'use strict';

  const CONSOLE = 'https://developers.kakao.com/console/app';
  const HOME = 'https://developers.kakao.com';
  const DOC_MAP = 'https://developers.kakao.com/docs/ko/kakaomap/common';
  const DOC_KEY = 'https://developers.kakao.com/docs/ko/app-setting/app';
  const DOC_WEB = 'https://apis.map.kakao.com/web/guide/';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const origin = () => (location.protocol === 'file:' ? 'file://' : location.origin);
  const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

  // ---------------------------------------------------------------- 그림 조각
  const n = (num) => `<span class="m-num">${num}</span>`;
  const frame = (url, nav, body, opts = {}) => `
    <div class="mock${opts.cls ? ' ' + opts.cls : ''}" aria-hidden="true">
      <div class="m-bar"><i></i><i></i><i></i><span class="m-url">${esc(url)}</span></div>
      ${nav ? `<div class="m-nav"><b class="m-logo">kakao developers</b>${nav}</div>` : ''}
      <div class="m-body">${body}</div>
    </div>`;
  const navItems = (hl) => ['앱', '문서', '도구', '데브톡'].map((t) => `<span class="m-navi${t === hl ? ' hl' : ''}">${t}${t === hl ? n(1) : ''}</span>`).join('');
  const sideMenu = (hl) => `
    <div class="m-side">
      <div class="m-side-app"><span class="m-appicon"></span><b>위성지도</b></div>
      <div class="m-side-g">앱</div>
      <div class="m-side-i">일반</div>
      <div class="m-side-i${hl === 'key' ? ' hl' : ''}">플랫폼 키${hl === 'key' ? n(1) : ''}</div>
      <div class="m-side-i">어드민 키</div>
      <div class="m-side-i">제품 링크 관리</div>
      <div class="m-side-g">카카오 로그인</div>
      <div class="m-side-g${hl === 'map' ? ' open' : ''}">카카오맵</div>
      <div class="m-side-i${hl === 'map' ? ' hl' : ''}">사용 설정${hl === 'map' ? n(1) : ''}</div>
      <div class="m-side-g">통계</div>
    </div>`;

  // ---------------------------------------------------------------- 단계
  const STEPS = [
    {
      title: '카카오디벨로퍼스에 로그인',
      mock: () => frame('developers.kakao.com', `${navItems()}<span class="m-sp"></span><span class="m-login hl">로그인${n(1)}</span>`, `
        <div class="m-hero"><div class="m-line w60 dark"></div><div class="m-line w40"></div></div>
        <div class="m-modal small">
          <div class="m-h">개발자 등록</div>
          <div class="m-line w80"></div><div class="m-line w60"></div>
          <div class="m-btnrow"><span class="m-btn primary hl">회원가입${n(2)}</span></div>
        </div>`),
      body: `
        <ol>
          <li>아래 <b>카카오디벨로퍼스 열기</b>를 눌러 사이트에 들어가요.</li>
          <li>오른쪽 위 <b>[로그인]</b> ① 을 눌러 평소 쓰는 <b>카카오계정</b>으로 로그인해요.</li>
          <li>처음이라면 개발자 등록 화면이 나와요. 약관에 동의하고 <b>[회원가입]</b> ② 을 누르면 개발자 계정이 만들어져요.</li>
        </ol>
        <p class="tip">${ic('star')}<span>휴대폰이라면 <b>카카오디벨로퍼스 앱</b>으로도 같은 작업을 할 수 있어요. 컴퓨터 브라우저가 가장 편해요.</span></p>`,
      links: [[HOME, '카카오디벨로퍼스 열기']],
    },
    {
      title: '앱 만들기 시작',
      mock: () => frame('developers.kakao.com/console/app', navItems('앱'), `
        <div class="m-row between"><div class="m-h">전체 앱</div><span class="m-btn primary hl">+ 앱 생성${n(2)}</span></div>
        <div class="m-cards">
          <div class="m-card ghost"><div class="m-line w60"></div><div class="m-line w40"></div></div>
          <div class="m-card ghost"><div class="m-line w50"></div><div class="m-line w30"></div></div>
          <div class="m-card ghost"><div class="m-line w40"></div><div class="m-line w30"></div></div>
        </div>`),
      body: `
        <ol>
          <li>맨 위 메뉴에서 <b>[앱]</b> ① 을 눌러 <b>앱 관리 페이지</b>로 가요.</li>
          <li>전체 앱 목록 오른쪽 위의 <b>[앱 생성]</b> ② 을 눌러요.</li>
        </ol>
        <p class="tip">${ic('star')}<span>이미 만들어 둔 앱이 있다면 새로 만들지 않고 그 앱을 눌러 <b>3단계</b>를 건너뛰어도 돼요.</span></p>`,
      links: [[CONSOLE, '앱 관리 페이지 열기']],
    },
    {
      title: '앱 정보 입력하고 저장',
      mock: () => frame('developers.kakao.com/console/app', navItems('앱').replace(n(1), ''), `
        <div class="m-modal">
          <div class="m-h">앱 생성</div>
          <div class="m-field"><label>앱 아이콘</label><span class="m-btn">이미지 업로드</span></div>
          <div class="m-field hl"><label>앱 이름 <em>(필수)</em></label><div class="m-input">위성지도</div>${n(1)}</div>
          <div class="m-field hl"><label>회사명 <em>(필수)</em></label><div class="m-input">홍길동</div>${n(2)}</div>
          <div class="m-field hl"><label>카테고리 <em>(필수)</em></label><div class="m-input select">여행</div>${n(3)}</div>
          <div class="m-field"><label>앱 대표 도메인</label><div class="m-input">${esc(origin())}</div></div>
          <div class="m-check hl"><span class="m-box">✓</span>운영정책을 위반하지 않는 앱입니다.${n(4)}</div>
          <div class="m-btnrow"><span class="m-btn">취소</span><span class="m-btn primary hl">저장${n(5)}</span></div>
        </div>`, { cls: 'tall' }),
      body: `
        <ol>
          <li><b>앱 이름</b> ① : 아무 이름이나 괜찮아요. 예) 위성지도</li>
          <li><b>회사명</b> ② : 개인이라면 <b>본인 이름</b>이나 닉네임을 적어도 돼요.</li>
          <li><b>카테고리</b> ③ : 가장 가까운 분류를 골라요. 예) 여행, 라이프스타일</li>
          <li><b>앱 대표 도메인</b>은 선택이에요. 적는다면 이 페이지 주소 <code>${esc(origin())}</code> 를 넣으면 돼요.</li>
          <li>운영정책 확인란 ④ 에 체크하고 <b>[저장]</b> ⑤ 을 누르면 앱이 만들어져요.</li>
        </ol>
        <p class="tip">${ic('star')}<span>앱을 만들면 <b>JavaScript 키</b>가 자동으로 하나 생겨요. 따로 키를 추가할 필요는 없어요.</span></p>`,
      links: [[CONSOLE, '앱 관리 페이지 열기']],
    },
    {
      title: '카카오맵 사용 설정 켜기',
      mock: () => frame('developers.kakao.com/console/app/…/kakaomap', '', `
        <div class="m-split">${sideMenu('map')}
          <div class="m-main">
            <div class="m-h">카카오맵 사용 설정</div>
            <div class="m-card">
              <div class="m-row between"><span>상태</span><span class="m-toggle on hl"><i></i>${n(2)}</span></div>
              <div class="m-line w80"></div><div class="m-line w60"></div>
            </div>
            <div class="m-badge">카카오맵 무료 쿼터</div>
          </div>
        </div>`, { cls: 'console' }),
      body: `
        <ol>
          <li>방금 만든 앱을 눌러 들어간 뒤, 왼쪽 메뉴에서 <b>[카카오맵] → [사용 설정]</b> ① 을 눌러요.</li>
          <li><b>[상태]</b>를 <b>ON</b> ② 으로 바꿔요. 저장 버튼이 보이면 눌러 주세요.</li>
        </ol>
        <p class="warn">${ic('location')}<span><b>꼭 켜야 해요.</b> 이걸 끄면 키가 맞아도 지도 검색이 동작하지 않아요.
        무료 사용량은 <b>내 카카오 개발자 계정에서 카카오맵을 처음 켠 앱 1개</b>에만 주어져요. 이미 다른 앱에서 켠 적이 있다면 그 앱의 키를 쓰는 게 좋아요.</span></p>`,
      links: [[CONSOLE, '앱 관리 페이지 열기'], [DOC_MAP, '공식 문서: 카카오맵']],
    },
    {
      title: 'JavaScript 키 찾기',
      mock: () => frame('developers.kakao.com/console/app/…/platform-key', '', `
        <div class="m-split">${sideMenu('key')}
          <div class="m-main">
            <div class="m-h">플랫폼 키</div>
            <div class="m-cols">
              <div><div class="m-sub">REST API 키</div><div class="m-card"><b><span class="m-tag">대표</span>Default Rest API Key</b><div class="m-key">a2e3••••••••45</div></div></div>
              <div><div class="m-sub">JavaScript 키</div><div class="m-card hl"><b><span class="m-tag">대표</span>Default JS Key</b><div class="m-key">395d••••••••00</div>${n(2)}</div></div>
              <div class="m-hide-sm"><div class="m-sub">네이티브 앱 키</div><div class="m-card"><b><span class="m-tag">대표</span>Default Native AppKey</b><div class="m-key">3a38••••••••8b</div></div></div>
            </div>
          </div>
        </div>`, { cls: 'console' }),
      body: `
        <ol>
          <li>왼쪽 메뉴 <b>[앱] → [플랫폼 키]</b> ① 를 눌러요.</li>
          <li>가운데 <b>JavaScript 키</b> 칸의 <b>Default JS Key</b> ② 카드를 눌러 <b>키 설정</b> 화면으로 들어가요.</li>
        </ol>
        <p class="warn">${ic('location')}<span><b>REST API 키가 아니라 JavaScript 키</b>를 써야 해요. 지도 SDK에 REST API 키를 넣으면 오류가 나요.</span></p>`,
      links: [[CONSOLE, '앱 관리 페이지 열기'], [DOC_KEY, '공식 문서: 플랫폼 키']],
    },
    {
      title: '이 사이트 주소(도메인) 등록',
      mock: () => frame('developers.kakao.com/console/app/…/platform-key/js', '', `
        <div class="m-form">
          <div class="m-field"><label>JavaScript 키</label><div class="m-key big">395d••••••••••••••••00 <span class="m-copy">⧉</span></div></div>
          <div class="m-field"><label>키 이름 <em>(필수)</em></label><div class="m-input">Default JS Key</div></div>
          <div class="m-field hl"><label>JavaScript SDK 도메인</label>
            <div class="m-row"><div class="m-input grow">${esc(origin())}</div><span class="m-btn square">+</span></div>${n(1)}</div>
          <div class="m-field"><label>카카오 로그인 리다이렉트 URI</label><div class="m-input muted">https://example.com/oauth</div></div>
          <div class="m-btnrow"><span class="m-btn primary hl">저장${n(2)}</span></div>
        </div>`, { cls: 'tall' }),
      body: () => `
        <ol>
          <li><b>JavaScript SDK 도메인</b> 칸 ① 에 아래 주소를 붙여넣고 <b>[+]</b>를 눌러 추가해요.</li>
        </ol>
        <div class="copy-row">
          <code id="gOrigin">${esc(origin())}</code>
          <button type="button" class="btn-capsule" data-g="copy-origin">${ic('copy')}주소 복사</button>
        </div>
        <ol start="2">
          <li>아래쪽 <b>[저장]</b> ② 을 눌러요. 반영까지 몇 분 걸릴 수 있어요.</li>
        </ol>
        <p class="tip">${ic('star')}<span><b>주소만</b> 넣어요. 뒤의 경로(<code>/satellite-map/</code>)는 빼요.
        http와 https는 하나만 등록해도 둘 다 돼요. 컴퓨터에서 테스트할 때는 <code>http://localhost:8080</code>도 추가해 두면 편해요.</span></p>
        ${location.protocol === 'file:' ? '<p class="warn">' + ic('location') + '<span>지금은 파일을 직접 연 상태(file://)예요. 웹 주소(https://…)로 열어야 정상 동작해요.</span></p>' : ''}`,
      links: [[CONSOLE, '앱 관리 페이지 열기']],
    },
    {
      title: '키 복사해서 여기에 붙여넣기',
      mock: () => `
        <div class="mock-pair" aria-hidden="true">
          ${frame('developers.kakao.com/…/platform-key/js', '', `
            <div class="m-field hl"><label>JavaScript 키</label><div class="m-key big">395d••••••••••00 <span class="m-copy">⧉</span></div>${n(1)}</div>
            <div class="m-line w80"></div><div class="m-line w60"></div>`, { cls: 'half' })}
          <div class="m-arrow">→</div>
          <div class="mock half app">
            <div class="m-app-sheet">
              <div class="m-h center">카카오 API 설정</div>
              <div class="m-field hl"><label>JavaScript 키</label><div class="m-input">395d…00</div>${n(2)}</div>
              <span class="m-btn tint">저장 후 적용</span>
            </div>
          </div>
        </div>`,
      body: () => `
        <ol>
          <li>키 설정 화면 맨 위 <b>JavaScript 키</b> 옆의 복사 버튼 ① 을 눌러 키를 복사해요.</li>
          <li>아래 칸 ② 에 붙여넣고 <b>[적용]</b>을 누르면 끝이에요.</li>
        </ol>
        <form class="apply-box" data-g="apply">
          <label class="field"><span>JavaScript 키</span>
            <input id="gKey" autocomplete="off" spellcheck="false" placeholder="복사한 JavaScript 키를 붙여넣으세요" value="${esc(localStorage.getItem('satmap.kakaoKey') || '')}" />
          </label>
          <button type="submit" class="btn-capsule tinted">${ic('star')}적용</button>
        </form>
        <p id="gStatus" class="footnote"></p>
        <details class="trouble">
          <summary>검색이 안 될 때 확인할 것</summary>
          <ul>
            <li><b>카카오맵 사용 설정</b>이 <b>ON</b>인지 (4단계)</li>
            <li><b>JavaScript SDK 도메인</b>에 <code>${esc(origin())}</code> 가 정확히 들어갔는지 (6단계)</li>
            <li>REST API 키나 네이티브 앱 키가 아니라 <b>JavaScript 키</b>를 넣었는지 (5단계)</li>
            <li>설정을 막 바꿨다면 몇 분 뒤 <b>새로고침</b>해서 다시 시도</li>
            <li>그래도 안 되면 앱 관리 페이지의 <b>[통계] → [쿼터]</b>에서 사용량이 초과되지 않았는지 확인</li>
          </ul>
        </details>
        <p class="footnote">키는 이 브라우저에만 저장되고 다른 곳으로 보내지지 않아요.</p>`,
      links: [[CONSOLE, '앱 관리 페이지 열기'], [DOC_WEB, '공식 지도 API 가이드']],
    },
  ];

  // ---------------------------------------------------------------- 팝업
  const dlg = document.createElement('dialog');
  dlg.id = 'guideDialog';
  dlg.className = 'glass glass-panel sheet guide';
  dlg.setAttribute('aria-labelledby', 'gTitle');
  dlg.innerHTML = `
    <div class="g-wrap">
      <header class="g-head">
        <div>
          <p class="g-eyebrow">카카오 API 키 발급 가이드</p>
          <h2 id="gTitle"></h2>
        </div>
        <button type="button" class="icon-btn g-close" data-g="close" aria-label="닫기">${ic('x')}</button>
      </header>
      <nav class="g-steps" aria-label="단계"></nav>
      <div class="g-content">
        <figure class="g-figure"></figure>
        <div class="g-text"></div>
        <div class="g-links"></div>
      </div>
      <footer class="g-foot">
        <button type="button" class="btn-capsule" data-g="prev">이전</button>
        <span class="g-count"></span>
        <button type="button" class="btn-capsule tinted" data-g="next">다음</button>
      </footer>
    </div>`;
  document.body.appendChild(dlg);

  let step = 0;
  const $ = (s) => dlg.querySelector(s);

  function render() {
    const s = STEPS[step];
    $('#gTitle').textContent = `${step + 1}. ${s.title}`;
    $('.g-steps').innerHTML = STEPS.map((x, i) => `<button type="button" class="g-dot${i === step ? ' active' : ''}${i < step ? ' done' : ''}" data-step="${i}" aria-label="${i + 1}단계: ${esc(x.title)}" title="${esc(x.title)}">${i < step ? '✓' : i + 1}</button>`).join('');
    $('.g-figure').innerHTML = s.mock() + '<figcaption>실제 화면을 알아보기 쉽게 단순화한 그림이에요. 메뉴 위치와 이름은 카카오디벨로퍼스 공식 문서를 따랐어요.</figcaption>';
    $('.g-text').innerHTML = typeof s.body === 'function' ? s.body() : s.body;
    $('.g-links').innerHTML = (s.links || []).map(([href, label]) => `<a class="btn-capsule" href="${href}" target="_blank" rel="noopener">${ic('external')}${esc(label)}</a>`).join('');
    $('.g-count').textContent = `${step + 1} / ${STEPS.length}`;
    $('[data-g="prev"]').disabled = step === 0;
    const next = $('[data-g="next"]');
    next.textContent = step === STEPS.length - 1 ? '닫기' : '다음';
    next.classList.toggle('tinted', step !== STEPS.length - 1);
    $('.g-content').scrollTop = 0;
    if (step === STEPS.length - 1) setTimeout(() => dlg.querySelector('#gKey')?.focus(), 50);
  }

  function open(at = 0) {
    step = Math.max(0, Math.min(STEPS.length - 1, at));
    render();
    document.querySelectorAll('dialog[open]').forEach((d) => d !== dlg && d.close());
    if (!dlg.open) dlg.showModal();
  }

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) return dlg.close(); // 바깥(배경) 클릭
    const g = e.target.closest('[data-g]')?.dataset.g;
    const dot = e.target.closest('[data-step]');
    if (dot) { step = +dot.dataset.step; render(); return; }
    if (g === 'close') dlg.close();
    if (g === 'prev' && step > 0) { step--; render(); }
    if (g === 'next') { if (step < STEPS.length - 1) { step++; render(); } else dlg.close(); }
    if (g === 'copy-origin') {
      const t = origin();
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(
        () => window.__satmap?.toast?.('주소를 복사했어요: ' + t),
        () => window.prompt('아래 주소를 복사하세요', t),
      );
    }
  });

  dlg.addEventListener('submit', (e) => {
    if (e.target.dataset.g !== 'apply') return;
    e.preventDefault();
    const key = dlg.querySelector('#gKey').value.trim();
    const st = dlg.querySelector('#gStatus');
    if (!/^[A-Za-z0-9]{20,64}$/.test(key)) {
      st.textContent = '키 모양이 올바르지 않아요. 공백 없이 영문·숫자로 된 키 전체를 다시 복사해서 붙여넣어 주세요.';
      st.className = 'footnote error';
      return;
    }
    st.textContent = '연결하는 중…';
    st.className = 'footnote';
    window.__satmap.applyKey(key).then(() => {
      dlg.close();
    }).catch(() => {
      st.innerHTML = '연결하지 못했어요. 아래 <b>검색이 안 될 때 확인할 것</b>을 살펴봐 주세요.';
      st.className = 'footnote error';
      dlg.querySelector('details.trouble').open = true;
    });
  });

  // 키보드: ← →
  dlg.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowRight' && step < STEPS.length - 1) { step++; render(); }
    if (e.key === 'ArrowLeft' && step > 0) { step--; render(); }
  });

  window.satmapGuide = { open };
})();
