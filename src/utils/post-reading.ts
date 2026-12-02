let stopTracking: (() => void) | undefined;

const trackReading = () => {
  stopTracking?.();
  const fill = document.querySelector<HTMLElement>('.progress-fill');
  if (!fill) return;

  const headings = new Map<HTMLElement, HTMLAnchorElement[]>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')) {
    const heading = document.getElementById(link.dataset.tocLink ?? '');
    if (!heading) continue;
    const links = headings.get(heading) ?? [];
    links.push(link);
    headings.set(heading, links);
  }

  let active: HTMLElement | undefined;
  const update = () => {
    const { scrollHeight, clientHeight, scrollTop } = document.documentElement;
    const total = scrollHeight - clientHeight;
    const progress = total > 0 ? Math.max(0, Math.min(1, scrollTop / total)) : 0;
    fill.style.transform = `scaleX(${progress})`;

    let current: HTMLElement | undefined;
    for (const heading of headings.keys()) {
      if (heading.getBoundingClientRect().top > 96) break;
      current = heading;
    }
    if (current === active) return;
    if (active) headings.get(active)?.forEach((link) => link.removeAttribute('aria-current'));
    if (current) headings.get(current)?.forEach((link) => link.setAttribute('aria-current', 'location'));
    active = current;
  };

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  stopTracking = () => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    stopTracking = undefined;
  };
  update();
};

trackReading();
document.addEventListener('astro:before-swap', () => stopTracking?.());
document.addEventListener('astro:page-load', trackReading);
