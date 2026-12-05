/* 페이지 공통 동작: 메뉴, 진행 막대, 나타나기, 숫자 세기, 주소 복사. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 모바일 메뉴 */
  const btn = $('.menu-btn'), menu = $('#menu');
  const closeMenu = () => { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', () => {
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
  });
  $$('a', menu).forEach((a) => a.addEventListener('click', closeMenu));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  /* 머리 테두리와 진행 막대 */
  const top = $('.top'), bar = $('.progress span');
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    const y = window.scrollY, max = document.documentElement.scrollHeight - innerHeight;
    top.classList.toggle('is-scrolled', y > 8);
    bar.style.setProperty('--p', max > 0 ? Math.min(1, y / max).toFixed(4) : 0);
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  /* 지금 보는 구역을 메뉴에 표시 */
  const links = new Map($$('.menu a[href^="#"]').map((a) => [a.getAttribute('href').slice(1), a]));
  const secObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      links.forEach((a) => a.classList.remove('is-here'));
      const a = links.get(e.target.id);
      if (a && !a.classList.contains('menu-cta')) a.classList.add('is-here');
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  links.forEach((_, id) => { const el = document.getElementById(id); if (el) secObs.observe(el); });

  /* 숫자 세기 */
  const fmt = new Intl.NumberFormat('ko-KR');
  function countUp(el) {
    const to = +el.dataset.count;
    if (reduceMotion || to === 0) { el.textContent = fmt.format(to); return; }
    const dur = 1300, t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt.format(Math.round(to * e));
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = '0';
    requestAnimationFrame(step);
  }

  /* 나타나기 */
  const rvObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      $$('[data-count]', e.target).forEach(countUp);
      rvObs.unobserve(e.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  $$('.rv').forEach((el) => rvObs.observe(el));

  /* 주소 복사 */
  const toast = $('.toast-msg');
  let toastTimer = 0;
  const say = (msg) => {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  };
  $$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      say('메일 주소를 복사했습니다');
    } catch {
      say(b.dataset.copy);
    }
  }));

  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
})();
