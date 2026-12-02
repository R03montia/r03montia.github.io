const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

document.addEventListener('astro:after-swap', () => {
  if (reducedMotion.matches) return;
  document.getElementById('main-content')?.animate(
    { opacity: [0.94, 1] },
    { duration: 100, easing: 'ease-out' },
  );
});
