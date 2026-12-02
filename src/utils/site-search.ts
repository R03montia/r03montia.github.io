type SearchItem = { url: string; title: string; tag?: boolean };
type PagefindResult = { data: () => Promise<{ url: string; meta?: { title?: string } }> };
type Pagefind = { search: (query: string) => Promise<{ results: PagefindResult[] }> };
type TagEntry = { tag: string };

const indexes = new Map<string, Promise<Pagefind>>();
let tagsPromise: Promise<TagEntry[]> | undefined;

const loadIndex = (path: string) => {
  let index = indexes.get(path);
  if (!index) {
    index = (import(/* @vite-ignore */ path) as Promise<Pagefind>).catch((error) => {
      indexes.delete(path);
      throw error;
    });
    indexes.set(path, index);
  }
  return index;
};

const loadTags = () => {
  tagsPromise ??= fetch('/tags.json', { cache: 'force-cache' })
    .then((response) => {
      if (!response.ok) throw new Error('Could not load tags');
      return response.json() as Promise<TagEntry[]>;
    })
    .catch(() => {
      tagsPromise = undefined;
      return [];
    });
  return tagsPromise;
};

const titleScore = (title: string, query: string) => {
  const text = title.toLowerCase();
  const needle = query.toLowerCase();
  if (text === needle) return 3;
  if (text.startsWith(needle)) return 2;
  return text.includes(needle) ? 1 : 0;
};

const highlightTitle = (element: HTMLElement, title: string, query: string) => {
  const terms = [...new Set(query.split(/\s+/))].filter(Boolean)
    .sort((a, b) => b.length - a.length).slice(0, 5);
  if (!terms.length) {
    element.textContent = title;
    return;
  }
  const pattern = new RegExp(terms.map((term) => term.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('|'), 'gi');
  let offset = 0;
  for (const match of title.matchAll(pattern)) {
    const index = match.index ?? 0;
    element.append(title.slice(offset, index));
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    element.append(mark);
    offset = index + match[0].length;
  }
  element.append(title.slice(offset));
};

let cleanup: (() => void) | undefined;

const bindSearch = () => {
  if (cleanup) return;
  const input = document.querySelector<HTMLInputElement>('#site-search');
  const panel = document.getElementById('search-results');
  const list = document.getElementById('search-options');
  const status = document.getElementById('search-status');
  const wrapper = input?.parentElement;
  if (!input || !panel || !list || !status || !wrapper) return;

  const inside = input.dataset.searchScope === 'inside';
  const indexPath = inside ? '/inside-pagefind/pagefind.js' : '/pagefind/pagefind.js';
  const empty = '没有匹配的结果，换个关键词试试';
  const unavailable = '搜索暂时不可用，请稍后重试';
  const events = new AbortController();
  const { signal } = events;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let options: HTMLAnchorElement[] = [];
  let selected = -1;

  const clearSelection = () => {
    options[selected]?.setAttribute('aria-selected', 'false');
    selected = -1;
    input.removeAttribute('aria-activedescendant');
  };

  const render = (items: SearchItem[], query: string, message = '') => {
    clearSelection();
    options = items.map((item, index) => {
      const option = document.createElement('a');
      option.id = 'search-option-' + index;
      option.href = item.url;
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      if (item.tag) option.classList.add('sr-tag');
      const title = document.createElement('span');
      title.className = 'sr-title';
      highlightTitle(title, item.title, query);
      option.append(title);
      return option;
    });
    list.replaceChildren(...options);
    list.inert = false;
    list.removeAttribute('aria-busy');
    input.setAttribute('aria-expanded', String(options.length > 0));
    panel.classList.toggle('open', options.length > 0 || Boolean(message));
    status.textContent = message;
  };

  const close = () => {
    revision++;
    clearTimeout(timer);
    render([], '');
  };

  const beginUpdate = () => {
    clearTimeout(timer);
    clearSelection();
    list.inert = true;
    list.setAttribute('aria-busy', 'true');
    return ++revision;
  };

  const queue = () => {
    const rawQuery = input.value.trim();
    const query = inside ? rawQuery : rawQuery.replace(/^#/, '').trim();
    if (!query) {
      close();
      return;
    }
    const current = beginUpdate();

    timer = setTimeout(async () => {
      const tags = inside ? [] : await loadTags();
      if (current !== revision) return;
      const match = tags.find(({ tag }) => tag.toLowerCase() === query.toLowerCase());
      const direct: SearchItem[] = match
        ? [{ url: '/tag/' + encodeURIComponent(match.tag) + '/', title: '#' + match.tag + ' · 标签直达', tag: true }]
        : [];

      try {
        const pagefind = await loadIndex(indexPath);
        if (current !== revision) return;
        const { results } = await pagefind.search(query);
        if (current !== revision) return;
        const raw = await Promise.all(results.slice(0, 12).map((result) => result.data()));
        if (current !== revision) return;
        const items = raw
          .filter(({ url }) => url.startsWith(inside ? '/inside/' : '/blog/') && (inside || url !== '/blog/'))
          .map(({ url, meta }) => ({ url, title: meta?.title ?? url }));
        if (!inside) items.sort((a, b) => titleScore(b.title, query) - titleScore(a.title, query));
        const matches = [...direct, ...items.slice(0, 8)];
        render(matches, query, matches.length ? '' : empty);
      } catch {
        if (current === revision) render(direct, query, direct.length ? '' : unavailable);
      }
    }, 200);
  };

  input.addEventListener('input', (event) => {
    if (!(event as InputEvent).isComposing) queue();
  }, { signal });
  input.addEventListener('compositionstart', beginUpdate, { signal });
  input.addEventListener('compositionend', queue, { signal });
  input.addEventListener('focus', () => {
    if (input.value && !panel.classList.contains('open')) queue();
  }, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && (input.value || panel.classList.contains('open'))) {
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      close();
    } else if (event.key === 'Enter' && selected >= 0) {
      event.preventDefault();
      options[selected].click();
    } else if (!list.inert && options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      options[selected]?.setAttribute('aria-selected', 'false');
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = selected < 0 && direction < 0 ? options.length - 1 : selected + direction;
      selected = (next + options.length) % options.length;
      const option = options[selected];
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
  }, { signal });
  document.addEventListener('click', (event) => {
    if (!wrapper.contains(event.target as Node)) close();
  }, { signal });
  document.addEventListener('focusin', (event) => {
    if (!wrapper.contains(event.target as Node)) close();
  }, { signal });
  cleanup = () => {
    events.abort();
    input.value = '';
    close();
    cleanup = undefined;
  };
};

bindSearch();
document.addEventListener('astro:before-swap', () => cleanup?.());
document.addEventListener('astro:after-swap', bindSearch);
