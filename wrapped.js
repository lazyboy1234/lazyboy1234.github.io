(() => {
  'use strict';

  const root = document.getElementById('wrapped');
  const find = (selector) => root.querySelector(selector);
  const data = JSON.parse(find('#usage').textContent);
  const { days, models, tokens } = data;
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const panels = [...root.querySelectorAll('[role=tabpanel]')];

  function activate(selected) {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(i === selected));
      panels[i].hidden = i !== selected;
    });
    tabs[selected].focus({ preventScroll: true });
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => activate(i));
    tab.addEventListener('keydown', (event) => {
      const next = {
        ArrowRight: (i + 1) % tabs.length,
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (typeof next === 'number') {
        event.preventDefault();
        activate(next);
      }
    });
  });

  const bars = find('.sticks');
  const slider = find('#scrub');
  const tip = find('#reading');
  const axis = find('.axis');
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const format = (n) => n.toLocaleString('en-US');
  const peak = Math.max(...days.map(([, n]) => n));
  slider.max = days.length - 1;
  slider.value = days.findIndex(([, n]) => n === peak);
  for (const [, n] of days) {
    const bar = document.createElement('i');
    bar.style.height = (n / peak) * 100 + '%';
    bars.append(bar);
  }

  function inspectDay() {
    const i = slider.valueAsNumber;
    const [day, amount] = days[i];
    const date = dateLabel.format(new Date(day + 'T00:00:00Z'));
    const value = format(amount) + ' tokens';
    slider.setAttribute('aria-valuetext', date + ', ' + value);
    tip.querySelector('time').dateTime = day;
    tip.querySelector('time').textContent = date;
    tip.querySelector('strong').textContent = value;
    bars.querySelector('.selected')?.classList.remove('selected');
    bars.children[i].classList.add('selected');
    tip.hidden = false;
    axis.hidden = true;
  }

  function endInspection() {
    bars.querySelector('.selected')?.classList.remove('selected');
    tip.hidden = true;
    axis.hidden = false;
  }
  // The hit area covers the entire chart, including the smallest counts.
  function point(event) {
    const bounds = bars.getBoundingClientRect();
    const i = Math.floor(((event.clientX - bounds.left) / bounds.width) * days.length);
    slider.value = Math.max(0, Math.min(days.length - 1, i));
    inspectDay();
  }
  slider.addEventListener('input', inspectDay);
  slider.addEventListener('focus', inspectDay);
  slider.addEventListener('blur', endInspection);
  slider.addEventListener('pointermove', point);
  slider.addEventListener('pointerdown', (event) => {
    // Use the plotted column, not the platform-specific range thumb inset.
    event.preventDefault();
    slider.focus({ preventScroll: true });
    point(event);
  });
  slider.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch' && !slider.matches(':focus-visible')) endInspection();
  });
  slider.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return endInspection();
    const i = slider.valueAsNumber;
    const next = {
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      Home: 0,
      End: days.length - 1,
    }[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    slider.value = next;
    inspectDay();
  });
  inspectDay();
  endInspection();

  function comparison(list, rows, maximum) {
    for (const [label, n] of rows) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const track = document.createElement('i');
      const value = document.createElement('span');
      name.textContent = label;
      track.style.setProperty('--amount', (100 * n) / maximum + '%');
      value.textContent = n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : (n / 1e6).toFixed(1) + 'M';
      row.title = format(n) + ' tokens';
      row.append(name, track, value);
      list.append(row);
    }
  }

  comparison(find('#models ul'), models, models[0][1]);
  comparison(
    find('#efficiency ul'),
    [
      ['Cached input', tokens.cachedInputTokens],
      ['Uncached input', tokens.uncachedInputTokens],
      ['Cache writes', tokens.cacheCreationTokens],
      ['Output', tokens.outputTokens],
      ['↳ Reasoning', tokens.reasoningTokens],
    ],
    data.total,
  );
  const inputs = data.total - tokens.outputTokens;
  const promptRatio = ((100 * tokens.cachedInputTokens) / inputs).toFixed(1);
  find('#cache-note').textContent =
    'Cache hits: ' +
    promptRatio +
    '% of prompt tokens, ' +
    ((100 * tokens.cachedInputTokens) / data.total).toFixed(1) +
    '% of all tokens. Output includes reasoning.';

  // What if the cache had missed? The saving shrinks in step with the hit rate, and what it no longer covers goes on the bill.
  const drop = find('#hit-rate'), share = 100 * tokens.cachedInputTokens / data.total;
  function reprice() {
    const lost = drop.valueAsNumber / drop.max, hit = (share * (1 - lost)).toFixed(1) + '%', extra = data.savings * lost;
    const sum = '+$' + (extra >= 1000 ? (extra / 1000).toFixed(1) + 'K' : Math.round(extra));
    find('.bill strong').textContent = sum;
    find('.bill span').textContent = lost === 1 ? 'more, with nothing cached' : lost ? 'on top of the real bill' : 'extra: this is the real bill';
    find('.what-if output').textContent = hit;
    find('.what-if').style.setProperty('--lost', lost);
    drop.setAttribute('aria-valuetext', hit + ' cached, ' + sum + ' on the bill');
  }
  drop.addEventListener('input', reprice);
  reprice();
  find('.what-if').hidden = false;

  find('.volume').title = format(data.total) + ' tokens';
  find('.modes').hidden = find('.screens').hidden = false;
})();
