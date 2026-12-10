document.getElementById('year').textContent = new Date().getFullYear();

// Fade sections in as they scroll into view.
const io = new IntersectionObserver(
  (entries) => entries.forEach((e) => e.isIntersecting && e.target.classList.add('in')),
  { threshold: 0.12 },
);
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

// Top-left back arrow: one step back, or to the top when there is nothing to go back to.
document.getElementById('go-back').onclick = () => {
  if ((history.length > 1 && document.referrer !== '') || location.hash) history.back();
  else window.scrollTo({ top: 0, behavior: 'smooth' });
};

// Phone menu.
const menu = document.getElementById('menu');
const menuBtn = document.getElementById('menu-btn');
const setMenu = (open) => {
  menu.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
};
menuBtn.onclick = () => setMenu(!menu.classList.contains('open'));
// Close the menu first, then scroll: closing it changes the layout and would cancel the jump.
menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
  const target = a.hash && document.querySelector(a.hash);
  const wasOpen = menu.classList.contains('open');
  setMenu(false);
  if (!target || !wasOpen) return;
  e.preventDefault();
  requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.pushState(null, '', a.hash);
  });
}));

// Industry tabs.
const tabs = [...document.querySelectorAll('.itab')];
const panels = [...document.querySelectorAll('.ipanel')];
const showIndustry = (ind) => {
  for (const t of tabs) {
    const on = t.dataset.ind === ind;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
  }
  for (const p of panels) p.hidden = p.dataset.ind !== ind;
};
tabs.forEach((t, i) => {
  t.onclick = () => showIndustry(t.dataset.ind);
  t.onkeydown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    showIndustry(next.dataset.ind);
  };
});

// Header gets a solid background after scrolling.
const nav = document.querySelector('.nav');
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 10);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();
