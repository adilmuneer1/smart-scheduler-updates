document.getElementById('year').textContent = new Date().getFullYear();
const io = new IntersectionObserver(
  (entries) => entries.forEach((e) => e.isIntersecting && e.target.classList.add('in')),
  { threshold: 0.12 },
);
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

// Top-left back arrow: one step back, or home when there is nothing to go back to.
document.getElementById('go-back').onclick = () => {
  if (history.length > 1 && document.referrer !== '' || location.hash) history.back();
  else window.scrollTo({ top: 0, behavior: 'smooth' });
};
