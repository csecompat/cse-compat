// csecompat.com. No build step: edit this file and deploy.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const base = new URL('.', document.currentScript.src);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------- Copy buttons ---------- */
  // From a diff, take the new code: drop removed lines and the +/- marks.
  const newCode = (pre) => $$('.ln', pre).filter((l) => !l.classList.contains('del')).map((l) => {
    const c = l.cloneNode(true);
    $('.vh', c)?.remove();
    return c.textContent.slice(2).trimEnd();
  }).join('\n').trim();
  $$('.copy').forEach((btn) => btn.addEventListener('click', async () => {
    const pre = $('pre:not([hidden])', btn.closest('.code, .panel')), label = btn.dataset.label ||= btn.textContent;
    try { await navigator.clipboard.writeText(pre.classList.contains('diff') ? newCode(pre) : pre.textContent); btn.textContent = 'Copied'; }
    catch { btn.textContent = 'Select the text to copy it'; }
    await wait(1600);
    btn.textContent = label;
  }));

  /* ---------- Tabs ---------- */
  $$('[role="tablist"]').forEach((list) => {
    const tabs = $$('[role="tab"]', list);
    const choose = (tab) => tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => choose(t));
      t.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = tabs[(i + step + tabs.length) % tabs.length];
        choose(next);
        next.focus();
      });
    });
  });

  if (!$('#req')) return; // The rest is for the front page.

  /* ---------- Menu shows where you are ---------- */
  const links = $$('.top nav a[href^="#"]');
  const where = () => {
    const line = innerHeight * .4;
    const now = $$('main > section').filter((s) => s.getBoundingClientRect().top <= line).pop();
    links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${now?.id}`));
  };
  addEventListener('scroll', where, { passive: true });
  where();

  /* ---------- Days left, on the visitor's own calendar ---------- */
  const d = new Date();
  const days = Math.round((Date.UTC(2027, 0, 1) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days < 0) {
    $('#h1').textContent = 'Google Custom Search has closed. Your code can stay.';
    $('#when').textContent = 'which closed on 1 January 2027';
  } else $('#when').textContent = days === 0 ? 'which closes today' : days === 1 ? 'which closes tomorrow' : `which closes in ${days} days`;

  /* ---------- Try it ---------- */
  const input = $('#q'), send = $('#send'), reads = $('#reads'), json = $('#json'), stat = $('#stat'), hint = $('#hint');
  let busy = false, extra = null, path = '/customsearch/v1';

  // A pasted Google URL is read here, in the browser. Its key is dropped and never sent.
  const readUrl = (text) => {
    const m = text.match(/(?:www|customsearch)\.googleapis\.com(\/customsearch\/v1(?:\/siterestrict)?)\/?\?([^"'`<>\n]+)/i);
    if (!m) return false;
    const p = new URLSearchParams(m[2].replace(/&amp;/g, '&').replace(/\s+-{1,2}\w.*$/, '').trim()); // drop curl flags
    const q = p.get('q') || '', had = p.has('key');
    ['q', 'key', 'alt', 'callback'].forEach((k) => p.delete(k));
    path = m[1].toLowerCase();
    extra = { cx: 'demo', ...Object.fromEntries(p) };
    input.value = q;
    hint.textContent = !q ? 'That URL has no search in it. Type one to send it.' : had ? 'Read from your URL. Your Google key was removed and is never sent.' : 'Read from your URL.';
    return true;
  };
  input.addEventListener('paste', (e) => {
    if (!readUrl(e.clipboardData?.getData('text') || '')) return;
    e.preventDefault();
    if (input.value) run();
  });
  input.addEventListener('input', () => {
    if (/googleapis\.com\/customsearch/i.test(input.value)) readUrl(input.value);
    else if (!input.value) { extra = null; path = '/customsearch/v1'; }
    if (!extra) hint.textContent = '';
  });

  const note = (title, text = '') => { reads.innerHTML = `<div class="err"><b>${esc(title)}</b><p>${esc(text)}</p></div>`; };
  const show = (data, status) => {
    json.textContent = JSON.stringify(data, null, 2);
    json.scrollTop = 0;
    stat.textContent = status;
    if (data.error) return note(`${data.error.code} ${data.error.status || ''}`, data.error.message);
    if (!data.items?.length) return note('Nothing matched.', 'Try fewer words.');
    reads.innerHTML = data.items.map((it) => `<a class="hit" href="${/^https?:/i.test(it.link) ? esc(it.link) : '#try'}" target="_blank" rel="noopener nofollow"><span class="t">${esc(it.title)}</span><span class="s">${esc(it.snippet || '')}</span><span class="d">${esc(it.displayLink || '')}</span></a>`).join('');
  };
  fetch(new URL('example.json', base)).then((r) => r.json()).then((e) => { if (!busy && !json.textContent) show(e.ok, 'Example answer'); }).catch(() => {});

  const run = async () => {
    const q = input.value.trim();
    if (busy) return;
    if (!q) { hint.textContent = 'Type something to search for.'; input.focus(); return; }
    busy = true;
    [reads, json, send].forEach((el) => el.setAttribute('aria-busy', 'true'));
    send.innerHTML = '<span class="spin"></span>Sending';
    const t = performance.now();
    try {
      const r = await fetch(`${path}?${new URLSearchParams({ num: '3', cx: 'demo', ...extra, key: 'demo', q })}`);
      const data = await r.json();
      if (!data.items && !data.error && !data.kind) throw new Error('not the endpoint');
      show(data, `Live answer in ${((performance.now() - t) / 1000).toFixed(1)} seconds`);
    } catch {
      json.textContent = '';
      stat.textContent = 'No answer';
      note('Your search didn’t get an answer.', 'Try again in a minute.');
    }
    busy = false;
    [reads, json, send].forEach((el) => el.removeAttribute('aria-busy'));
    send.textContent = 'Send';
  };
  $('#req').addEventListener('submit', (e) => { e.preventDefault(); run(); });
})();
