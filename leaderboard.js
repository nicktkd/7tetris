// Network requests run outside the game loop. A failed request never blocks play.
(() => {
  const $ = id => document.getElementById(id);
  const dialog = $('ranking');
  const card = $('rank-card');
  const form = $('rank-form');
  const fmt = number => number.toLocaleString('uk-UA');
  let nickname = '';
  try { nickname = localStorage.getItem('dtd-nickname') || ''; } catch {}
  let clientPromise, sessionPromise, current, period = 'today', view = 0;

  function client() {
    if (!clientPromise) {
      clientPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm')
        .then(({createClient}) => createClient('https://jglgvoaumperkqoirslf.supabase.co',
          'sb_publishable_L-CNrehJHPXRgGMGxtqCOQ_Ii96x7t6'))
        .catch(error => { clientPromise = null; throw error; });
    }
    return clientPromise;
  }
  async function begin() {
    const db = await client();
    if (!sessionPromise) {
      sessionPromise = (async () => {
        const {data, error} = await db.auth.getSession();
        if (error) throw error;
        if (!data.session) {
          const login = await db.auth.signInAnonymously();
          if (login.error) throw login.error;
        }
      })().finally(() => { sessionPromise = null; });
    }
    await sessionPromise;
    const {data, error} = await db.rpc('dtd_start');
    if (error) throw error;
    return data;
  }
  function start() {
    current = {id: begin().catch(() => null), points: null, saved: false, busy: false};
  }
  function finish(points) {
    if (!current) return;
    current.points = points;
    card.textContent = nickname ? '🏆 Зберігаємо результат…' : '🏆 Додати результат у рейтинг ›';
    if (nickname) save(current, nickname);
  }
  async function board(selected) {
    const db = await client();
    const {data, error} = await db.rpc('dtd_board', {period: selected});
    if (error) throw error;
    return data;
  }
  async function save(run, nick) {
    if (run.busy || run.saved) return;
    run.busy = true;
    if (run === current) $('rank-save').disabled = true;
    try {
      const id = await run.id;
      if (!id) throw Error('offline');
      const db = await client();
      const {error} = await db.rpc('dtd_finish', {run_id: id, score: run.points, nick});
      if (error) throw error;
      run.saved = true;
      nickname = nick;
      try { localStorage.setItem('dtd-nickname', nick); } catch {}
      if (run !== current) return;
      form.hidden = true;
      card.textContent = '🏆 Результат у рейтингу ›';
      if (dialog.open) refresh();
      const {me, cutoff} = await board('today');
      if (run === current && me) {
        card.textContent = '🏆 Ти №' + me.place + ' сьогодні' +
          (me.place > 10 ? ' · До топ-10 ще ' + fmt(cutoff - me.points + 1) + ' оч.' : ' · Відкрити рейтинг ›');
      }
    } catch {
      if (run === current && !run.saved) {
        const id = await run.id;
        card.textContent = id ? '🏆 Повторити збереження ›' : '🏆 Відкрити рейтинг ›';
        if (dialog.open) $('rank-message').textContent = id ? 'Не вдалося зберегти. Спробуй ще раз.' : 'Партія почалась без зв’язку з рейтингом.';
      }
    } finally {
      run.busy = false;
      if (run === current) $('rank-save').disabled = false;
    }
  }
  async function refresh() {
    const request = ++view;
    $('rank-today').setAttribute('aria-pressed', String(period === 'today'));
    $('rank-all').setAttribute('aria-pressed', String(period === 'all'));
    $('rank-list').replaceChildren();
    $('rank-message').textContent = 'Завантаження…';
    try {
      const {top, me} = await board(period);
      if (request !== view) return;
      for (const row of top) {
        const entry = document.createElement('li');
        const name = document.createElement('span');
        const points = document.createElement('strong');
        name.textContent = row.place + '. ' + row.nickname;
        points.textContent = fmt(row.points);
        if (row.mine) entry.className = 'rank-mine';
        entry.append(name, points);
        $('rank-list').append(entry);
      }
      $('rank-message').textContent = me ? 'Твоє місце — №' + me.place + ' · ' + fmt(me.points) + ' оч.' :
        top.length ? '' : 'Поки що немає результатів.';
    } catch {
      if (request === view) $('rank-message').textContent = 'Рейтинг тимчасово недоступний.';
    }
  }
  async function open(run) {
    period = 'today';
    form.hidden = true;
    if (!dialog.open) dialog.showModal();
    refresh();
    if (run && !run.saved && await run.id && dialog.open && run === current && !run.saved) {
      $('rank-nick').value = nickname;
      form.hidden = false;
    }
  }
  $('rank-intro').onclick = () => open(null);
  card.onclick = () => open(current);
  $('rank-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { view++; });
  $('rank-today').onclick = () => { period = 'today'; refresh(); };
  $('rank-all').onclick = () => { period = 'all'; refresh(); };
  form.onsubmit = event => {
    event.preventDefault();
    const nick = $('rank-nick').value.trim();
    if (nick && current && current.points !== null) save(current, nick);
  };
  window.dtdRanking = {start, finish};
})();
