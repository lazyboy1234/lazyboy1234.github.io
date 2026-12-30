(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const terminal = $('#terminal'),
    study = $('#study'),
    root = document.documentElement;
  const query = $('#query'),
    response = $('#response');
  const format = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  });
  const clock = () => {
    $('#clock').textContent = format.format(new Date());
  };
  clock();
  setInterval(clock, 15000);

  const themeColors = { dark: '#0c0d0f', light: '#f9f9f7' };
  function applyTheme(theme) {
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
    $('#theme').ariaLabel = 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode';
    const color = themeColors[theme] || '#0c0d0f';
    const meta = $('meta[name=theme-color]');
    if (meta.content !== color) meta.content = color;
  }
  function toggleTheme() {
    applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    try {
      localStorage.setItem('cw.theme', root.dataset.theme);
    } catch {
      /* Session-only in restricted contexts. */
    }
  }
  applyTheme(root.dataset.theme);
  $('#theme').onclick = toggleTheme;
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) $('kbd').textContent = 'Ctrl K';
  $('#command').ariaLabel = 'Open commands and navigation, ' + $('kbd').textContent;

  let noticeTimer;
  async function copy(key) {
    const link = $('#' + key);
    const value = link.href;
    const target = terminal.open ? response : $('#notice');
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      const input = document.createElement('textarea');
      const previous = document.activeElement;
      input.value = value;
      input.style.cssText = 'position:fixed;opacity:0;top:0';
      (terminal.open ? terminal : document.body).append(input);
      input.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        /* Show selectable text below. */
      }
      input.remove();
      previous.focus({ preventScroll: true });
    }
    target.textContent = ok
      ? { github: 'GitHub link', profile: 'LinkedIn link' }[key] + ' copied'
      : 'Copy manually: ' + value;
    if (target !== response) {
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(
        () => {
          target.textContent = '';
        },
        ok ? 2200 : 12000,
      );
    }
  }
  for (const btn of all('[data-copy]')) btn.onclick = () => copy(btn.dataset.copy);

  function group(attribute, change) {
    const buttons = all('[' + attribute + ']');
    for (const btn of buttons)
      btn.onclick = () => {
        for (const other of buttons) other.ariaPressed = String(btn === other);
        change(btn.getAttribute(attribute));
      };
  }
  group('data-product', (value) => {
    $('#camp').hidden = value !== 'camp';
    $('#aurelia').hidden = value !== 'aurelia';
  });

  function chart() {
    const set = $('#dataset').value,
      speed = set === 'speed';
    $('#metric').parentElement.hidden = speed;
    const key = speed ? 'latency_ms' : $('#metric').value;
    const data = runs[set].slice().sort((a, b) => a[key] - b[key]);
    $('#chart').replaceChildren(
      ...data.map((item) => {
        const row = document.createElement('li'),
          value = document.createElement('span');
        row.style.setProperty('--w', (item[key] / data.at(-1)[key]) * 100 + '%');
        if (item.flagship) row.className = 'ours';
        value.textContent = item[key].toLocaleString('en-US');
        row.append(value, item.name);
        return row;
      }),
    );
    $('#chart-note').textContent =
      {
        all: '40 runs per tool, including two runs on each task. Browser tool v0.1.0.',
        unseen: '16 runs per tool on eight held-out tasks. Browser tool v0.1.0.',
        speed:
          'Milliseconds for three steps, ten repeats. Browser tool v0.2.0 includes a quiet wait and a change check.',
      }[set] + ' December 2026. Lower is better.';
  }
  let charted = false;
  $('#metric').onchange = $('#dataset').onchange = () => {
    charted = true;
    chart();
  };

  const cards = all('[data-study]');
  const titles = {
    oss: 'Browser benchmark',
    products: 'Browser games',
  };
  study.addEventListener('close', () => {
    if (['#oss', '#products', '#benchmark'].includes(location.hash))
      history.replaceState(null, '', location.pathname + location.search);
  });
  function openStudy(id) {
    if (terminal.open) terminal.close();
    const index = cards.findIndex((button) => button.dataset.study === id);
    const next = cards[(index + 1) % cards.length].dataset.study;
    for (const section of all('.page section')) section.hidden = section.id !== id;
    $('#category').textContent = id === 'oss' ? 'Agent systems' : 'Interactive worlds';
    if (id === 'oss') {
      if (!charted) {
        charted = true;
        chart();
      }
      $('#benchmark').open = true;
    }
    if (id === 'products') $('[data-product=camp]').click();
    $('#study-title').textContent = titles[id];
    $('.next').textContent = 'Next: ' + titles[next] + ' →';
    $('.next').onclick = () => {
      if (Object.hasOwn(titles, location.hash.slice(1)) || location.hash === '#benchmark')
        history.replaceState(null, '', '#' + next);
      openStudy(next);
    };
    if (!study.open) study.showModal();
    study.scrollTop = 0;
    $('#study .dismiss').focus({ preventScroll: true });
  }
  for (const btn of cards) btn.onclick = () => openStudy(btn.dataset.study);
  for (const dialog of [study, terminal]) {
    dialog.querySelector('.dismiss').onclick = () => dialog.close();
    dialog.onclick = (e) => {
      const r = dialog.getBoundingClientRect();
      if (
        e.target === dialog &&
        (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      )
        dialog.close();
    };
  }
  function jump(id) {
    terminal.close();
    const section = $('#' + id);
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    if (location.hash !== '#' + id) history.pushState(null, '', '#' + id);
    section.scrollIntoView();
  }
  function press(control) {
    const button = $('.dock ' + control);
    if (button.hidden) response.textContent = 'The 3D forest is not running.';
    else {
      terminal.close();
      button.click();
    }
  }
  const projects = all('[data-project]').map((link) => {
    const key = link.pathname.split('/').filter(Boolean).at(-1);
    const title = link.textContent.trim();
    const label = key === title.toLowerCase().replaceAll(' ', '-') ? title : title + ' · ' + key;
    return [key === 'aurelia' ? 'play' : 'repo', label, () => location.assign(link.href)];
  });
  const shortcuts = [
    ['clearing', 'Back to the 3D forest', () => jump('top')],
    ['spiral', 'Pause or restart the forest', () => press('[data-spin]')],
    ['pulse', 'Send a pulse through the woods', () => press('[data-pulse]')],
    ['wrapped', 'Explore 2026 T3 Wrapped', () => jump('wrapped')],
    ['projects', 'AI infrastructure and agent systems', () => jump('work')],
    ['benchmark', 'Compare browser tools', () => openStudy('oss')],
    ['worlds', 'Interactive worlds and 3D lab', () => jump('worlds')],
    ['oss', 'Upstream open source', () => jump('upstream')],
    ['products', 'Game notes', () => openStudy('products')],
    ['play', 'Don’t Scream · Camp Relay', () => location.assign($('.play-game').href)],
    ['radio', 'Turn the Camp Relay R-03 in 3D', () => location.assign('radio/')],
    ['glb', 'Download the Camp Relay radio GLB 3D model', () => $('.radio-feature [download]').click()],
    ['roblox', 'Research and 3D tools', () => jump('roblox')],
    ...projects,
    [
      'whoami',
      'About Cody',
      () => {
        response.textContent =
          'Cody Wong, New York, NY. I build AI systems, developer tools, and browser graphics.';
      },
    ],
    ['about', 'About me', () => jump('about')],
    ['contact', 'Jump to contact', () => jump('contact')],
    ['github', 'Copy GitHub URL', () => copy('github')],
    ['linkedin', 'Copy LinkedIn URL', () => copy('profile')],
    [
      'theme',
      'Switch color theme',
      () => {
        toggleTheme();
        response.textContent = 'Theme: ' + root.dataset.theme;
      },
    ],
  ];
  let choices, index;
  function run(choice) {
    if (!choice) return;
    query.value = '';
    filter();
    query.focus();
    choice[2]();
  }
  function select(next) {
    if (!choices.length) return;
    index = (next + choices.length) % choices.length;
    const buttons = all('#commands button');
    query.setAttribute('aria-describedby', 'choice-' + index + ' keyboard');
    buttons.forEach((b, i) => b.classList.toggle('active', i === index));
    buttons[index].scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  function filter() {
    const normalize = (text) => text.toLowerCase().replace(/['’]/g, '').replace(/[-_]/g, ' ');
    const term = normalize(query.value.trim().replace(/^>\s*/, ''));
    choices = shortcuts.filter(([key, label]) => normalize(key + ' ' + label).includes(term));
    query.setAttribute('aria-describedby', 'keyboard');
    response.textContent = choices.length ? '' : 'No command found. Try projects or contact.';
    $('#commands').replaceChildren(
      ...choices.map((choice, i) => {
        const button = document.createElement('button'),
          code = document.createElement('code');
        code.textContent = choice[0];
        button.id = 'choice-' + i;
        button.append(choice[1], code);
        button.onclick = () => run(choice);
        return button;
      }),
    );
    select(0);
  }
  function togglePalette() {
    if (terminal.open) return terminal.close();
    if (study.open) study.close();
    terminal.showModal();
    fitPalette();
    query.value = '';
    filter();
    query.focus();
  }
  // Keep the search field above a mobile software keyboard.
  function fitPalette() {
    if (!terminal.open || !window.visualViewport) return;
    const available = window.visualViewport.height;
    terminal.style.setProperty('--keyboard', Math.max(110, available - 28) + 'px');
    terminal.style.bottom = Math.max(0, innerHeight - available - 2 * window.visualViewport.offsetTop) + 'px';
  }
  window.visualViewport?.addEventListener('resize', fitPalette);
  $('#command').onclick = togglePalette;
  query.oninput = filter;
  query.onkeydown = (event) => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      select(index + (event.key === 'ArrowDown' ? 1 : -1));
    }
  };
  $('form').onsubmit = (event) => {
    event.preventDefault();
    run(choices[index]);
  };
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!event.repeat) togglePalette();
    }
  });
  // Retain direct links from the previous site.
  function route() {
    const id = location.hash.slice(1);
    if (study.open && !Object.hasOwn(titles, id) && id !== 'benchmark') study.close();
    if (Object.hasOwn(titles, id)) openStudy(id);
    else if (id === 'benchmark') {
      openStudy('oss');
      $('#benchmark').open = true;
      $('#benchmark').scrollIntoView({ block: 'center' });
    } else if (id === 'experience' || id === 'skills') $('#about').scrollIntoView();
  }
  window.addEventListener('hashchange', route);
  route();
})();
