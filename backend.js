/* Sincro: liga o editor ao Supabase (login, projetos, banco, arquivos e tempo real).
   Expõe o mesmo formato que o editor usa dentro do Claude: window.claude.use(nome). */
(function () {
  const SUPA_URL = 'https://ayjjtkiqaccalaiqnktk.supabase.co';
  const SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF5amp0a2lxYWNjYWxhaXFua3RrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1NjY4MDAsImV4cCI6MjExMzE0MjgwMH0.LbTCgB-rZdEGSfrRbtxsrsSLFPyazp4LipuNCie3pRk';
  const BUCKET = 'media';
  window.__maxUpload = 50 * 1024 * 1024 - 65536;
  window.__localFirst = true;
  window.__assetUrl = id => SUPA_URL + '/storage/v1/object/public/' + BUCKET + '/' + id.split('/').map(encodeURIComponent).join('/');

  const sb = window.supabase.createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 20);
  const COLORS = ['#ff4566', '#3fb8ff', '#41d39a', '#ffb020', '#b57bff', '#ff7a3d'];
  let UID = null, P = null, PROJ = null, MYNAME = '';

  /* ---------- pequenas janelas ---------- */
  const css = document.createElement('style');
  css.textContent = `.sx-ov{position:fixed;inset:0;background:rgba(5,6,9,.75);display:grid;place-items:center;z-index:70;padding:16px}
  .sx-card{background:var(--p);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:20px;width:min(460px,100%);box-shadow:0 20px 60px rgba(0,0,0,.5);max-height:90vh;overflow:auto}
  .sx-card h2{margin:0 0 6px;font-size:20px}.sx-card p{margin:0 0 14px;color:var(--mut)}
  .sx-row{display:flex;gap:8px;margin-top:12px}.sx-row input{flex:1}
  .sx-list{display:flex;flex-direction:column;gap:6px;margin:10px 0}
  .sx-list button{justify-content:space-between;text-align:left;min-height:44px;width:100%}
  .sx-list small{color:var(--mut);font-weight:500}
  .sx-link{font-size:13px;background:var(--p2);border:1px solid var(--line);border-radius:8px;padding:8px 10px;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
  .sx-err{color:#ffb35c}`;
  document.head.appendChild(css);
  function modal(html, onOpen) {
    const ov = document.createElement('div'); ov.className = 'sx-ov';
    ov.innerHTML = `<div class="sx-card" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(ov); onOpen && onOpen(ov); return ov;
  }
  function errorBox(msg) {
    modal(`<h2>Não deu para abrir o Sincro</h2><p class="sx-err">${esc(msg)}</p><div class="sx-row"><button class="pri" onclick="location.reload()">Tentar de novo</button></div>`);
  }
  function askName() {
    return new Promise(res => {
      const ov = modal(`<h2>Como você quer aparecer?</h2><p>Esse nome aparece para quem edita com você e no chat.</p>
        <form class="sx-row"><input type="text" maxlength="40" placeholder="Seu nome" required autocomplete="nickname"><button class="pri">Entrar</button></form>`);
      const f = ov.querySelector('form'), i = f.querySelector('input'); i.focus();
      f.onsubmit = e => { e.preventDefault(); const v = i.value.trim().slice(0, 40); if (!v) return; ov.remove(); res(v); };
    });
  }

  /* ---------- projetos ---------- */
  function parseHash() { const h = new URLSearchParams(location.hash.slice(1)); return { p: h.get('p'), k: h.get('k') }; }
  async function myProjects() {
    const { data, error } = await sb.from('projects').select('id,name,created_at,owner').order('created_at', { ascending: false });
    if (error) throw error; return data || [];
  }
  async function createProject(name) {
    const { data, error } = await sb.rpc('create_project', { p_name: name || 'Meu projeto' });
    if (error) throw error; return data;
  }
  function chooseProject(list, note) {
    return new Promise(res => {
      const ov = modal(`<h2>Seus projetos</h2>${note ? `<p class="sx-err">${esc(note)}</p>` : '<p>Escolha um projeto ou crie um novo.</p>'}
        <div class="sx-list">${list.map(p => `<button data-id="${esc(p.id)}"><span>${esc(p.name)}</span><small>${new Date(p.created_at).toLocaleDateString('pt-BR')}</small></button>`).join('') || '<p>Você ainda não tem projetos.</p>'}</div>
        <form class="sx-row"><input type="text" maxlength="80" placeholder="Nome do novo projeto"><button class="pri">Criar projeto</button></form>`);
      ov.querySelector('.sx-list').onclick = e => { const b = e.target.closest('button'); if (b) { ov.remove(); res(b.dataset.id); } };
      ov.querySelector('form').onsubmit = async e => {
        e.preventDefault(); const name = e.target.querySelector('input').value.trim() || 'Meu projeto';
        try { const id = await createProject(name); ov.remove(); res(id); } catch (err) { alertInline(ov, err.message); }
      };
    });
  }
  function alertInline(ov, msg) { let p = ov.querySelector('.sx-err'); if (!p) { p = document.createElement('p'); p.className = 'sx-err'; ov.querySelector('.sx-card').appendChild(p); } p.textContent = msg; }
  async function pickProject() {
    const { p, k } = parseHash();
    let note = '';
    if (p && k) {
      const { data, error } = await sb.rpc('join_project', { p_id: p, p_code: k });
      if (!error && data) { history.replaceState(null, '', '#p=' + p); return p; }
      note = 'Esse convite não vale mais. Peça um link novo para quem te convidou.';
    } else if (p) {
      const { data } = await sb.from('projects').select('id').eq('id', p).maybeSingle();
      if (data) return p;
      note = 'Você não participa desse projeto. Peça um convite.';
    }
    let last = null; try { last = localStorage.getItem('sincro-last'); } catch (e) {}
    const list = await myProjects();
    if (!note && last && list.some(x => x.id === last)) return last;
    if (!note && list.length === 1) return list[0].id;
    if (!note && !list.length) return await createProject('Meu primeiro projeto');
    return await chooseProject(list, note);
  }

  const ready = (async () => {
    let { data: { session } } = await sb.auth.getSession();
    if (!session) {
      const r = await sb.auth.signInAnonymously();
      if (r.error) throw new Error('O login anônimo está desligado no Supabase. Ligue em Authentication → Sign In / Providers → "Allow anonymous sign-ins".');
      session = r.data.session;
    }
    UID = session.user.id;
    const { data: pr } = await sb.from('profiles').select('name').eq('id', UID).maybeSingle();
    MYNAME = pr?.name || '';
    if (!MYNAME) { MYNAME = await askName(); await sb.from('profiles').upsert({ id: UID, name: MYNAME }); }
    P = await pickProject();
    history.replaceState(null, '', '#p=' + P);
    try { localStorage.setItem('sincro-last', P); } catch (e) {}
    const { data: pj } = await sb.from('projects').select('id,name,invite_code,owner').eq('id', P).single();
    PROJ = pj;
    const pn = document.querySelector('#pname'); if (pn && pj && pj.name) pn.value = pj.name;
    addHeaderButtons();
    addEventListener('hashchange', () => { const h = parseHash(); if (h.p && h.p !== P) location.reload(); });
    return true;
  })();
  ready.catch(e => errorBox(e.message || String(e)));

  /* ---------- botões no topo ---------- */
  function addHeaderButtons() {
    const anchor = $('#faces'); if (!anchor || $('#sxInvite')) return;
    const mk = (id, label, svg) => { const b = document.createElement('button'); b.id = id; b.innerHTML = svg + `<span class="lt">${label}</span>`; b.title = label; return b; };
    const proj = mk('sxProjects', 'Projetos', '<svg class="i" viewBox="0 0 24 24"><path d="M3 7h6l2 2h10v10H3z"/></svg>');
    const inv = mk('sxInvite', 'Convidar', '<svg class="i" viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/></svg>');
    anchor.before(proj, inv);
    inv.onclick = () => {
      const link = location.origin + location.pathname + '#p=' + P + '&k=' + PROJ.invite_code;
      const ov = modal(`<h2>Convidar para editar</h2><p>Quem abrir este link entra no projeto <b>${esc(PROJ.name)}</b> e pode editar junto com você.</p>
        <div class="sx-link">${esc(link)}</div><div class="sx-row"><button id="sxCopy" class="pri">Copiar link</button><button id="sxClose">Fechar</button></div>`);
      ov.querySelector('#sxClose').onclick = () => ov.remove();
      ov.querySelector('#sxCopy').onclick = async e => {
        try { await navigator.clipboard.writeText(link); e.target.textContent = 'Copiado!'; } catch (err) { e.target.textContent = 'Selecione e copie o link acima'; }
      };
    };
    proj.onclick = async () => {
      const id = await chooseProject(await myProjects());
      if (id !== P) { location.hash = 'p=' + id; location.reload(); }
    };
  }

  /* ---------- banco (docs) ---------- */
  const cache = {}, loaders = {}, subs = new Set();
  let chan = null;
  const DEL = '__del';
  const isDel = d => !d || d[DEL] === true;
  function snapDoc(id, data, pending) {
    const live = data && !isDel(data);
    return { id, exists: !!live, data: () => live ? JSON.parse(JSON.stringify(data)) : undefined, metadata: { fromCache: false, hasPendingWrites: !!pending } };
  }
  function ensureChannel() {
    if (chan) return;
    chan = sb.channel('docs:' + P)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'project_id=eq.' + P }, pl => {
        const r = pl.new; if (!r || !r.col) return;
        const m = cache[r.col]; if (!m) return;
        const had = m.has(r.id) && !isDel(m.get(r.id));
        if (isDel(r.data)) { if (!had) return; const old = m.get(r.id); m.delete(r.id); emit(r.col, [{ type: 'removed', id: r.id, old }]); }
        else { if (JSON.stringify(m.get(r.id)) === JSON.stringify(r.data)) return; m.set(r.id, r.data); emit(r.col, [{ type: had ? 'modified' : 'added', id: r.id }]); }
      }).subscribe();
  }
  function load(col) {
    if (!loaders[col]) loaders[col] = (async () => {
      ensureChannel();
      const { data, error } = await sb.from('docs').select('id,data').eq('project_id', P).eq('col', col);
      if (error) throw error;
      const m = cache[col] || (cache[col] = new Map());
      for (const r of data) if (!isDel(r.data)) m.set(r.id, r.data);
    })();
    return loaders[col];
  }
  function viewOf(s) {
    let arr = [...(cache[s.col] || new Map()).entries()].map(([id, d]) => ({ id, d }));
    if (s.order) { const [f, dir] = s.order; arr.sort((a, b) => ((a.d[f] ?? 0) > (b.d[f] ?? 0) ? 1 : (a.d[f] ?? 0) < (b.d[f] ?? 0) ? -1 : 0) * (dir === 'desc' ? -1 : 1)); }
    else arr.sort((a, b) => a.id < b.id ? -1 : 1);
    if (s.limit) arr = arr.slice(0, s.limit);
    return arr;
  }
  function emit(col, changes, pending) {
    for (const s of subs) {
      if (s.col !== col) continue;
      if (s.id) { if (changes.some(c => c.id === s.id)) s.cb(snapDoc(s.id, cache[col].get(s.id), pending)); continue; }
      const docs = viewOf(s).map(x => snapDoc(x.id, x.d));
      const dc = changes.map(c => ({ type: c.type, doc: snapDoc(c.id, c.type === 'removed' ? c.old : cache[col].get(c.id), pending) }));
      s.cb({ docs, size: docs.length, empty: !docs.length, docChanges: () => dc, metadata: { fromCache: false, hasPendingWrites: !!pending } });
    }
  }
  const dbErr = e => ({ code: /quota|limit/i.test(e?.message || '') ? 'quota_exceeded' : /permission|policy|rls/i.test(e?.message || '') ? 'invalid_argument' : 'unavailable', message: e?.message || 'erro' });
  async function write(col, id, data) {
    const m = cache[col] || (cache[col] = new Map());
    const had = m.has(id); const old = m.get(id);
    if (isDel(data)) { if (had) { m.delete(id); emit(col, [{ type: 'removed', id, old }], true); } }
    else { m.set(id, data); emit(col, [{ type: had ? 'modified' : 'added', id }], true); }
    const { error } = await sb.from('docs').upsert({ project_id: P, col, id, data, updated_by: UID, updated_at: new Date().toISOString() });
    if (error) throw dbErr(error);
    if (col === 'meta' && id === 'project' && data.name) sb.from('projects').update({ name: String(data.name).slice(0, 80) }).eq('id', P).then(() => { if (PROJ) PROJ.name = data.name; });
  }
  function docRef(col, id) {
    return {
      id, path: col + '/' + id,
      async get() { await load(col); return snapDoc(id, cache[col].get(id)); },
      set: data => write(col, id, JSON.parse(JSON.stringify(data))),
      async update(data) { await load(col); const cur = cache[col].get(id); if (!cur) throw { code: 'invalid_argument', message: 'não existe' }; return write(col, id, { ...cur, ...data }); },
      delete: () => write(col, id, { [DEL]: true }),
      onSnapshot(cb, onErr) {
        const s = { col, id, cb }; subs.add(s);
        load(col).then(() => cb(snapDoc(id, cache[col].get(id))), e => onErr && onErr(dbErr(e)));
        return () => subs.delete(s);
      }
    };
  }
  function query(col, order, limit) {
    return {
      orderBy: (f, dir) => query(col, [f, dir || 'asc'], limit),
      limit: n => query(col, order, n),
      where: () => query(col, order, limit),
      async get() { await load(col); const docs = viewOf({ col, order, limit }).map(x => snapDoc(x.id, x.d)); return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } }; },
      onSnapshot(cb, onErr) {
        const s = { col, cb, order, limit }; subs.add(s);
        load(col).then(() => {
          const docs = viewOf(s).map(x => snapDoc(x.id, x.d));
          cb({ docs, size: docs.length, empty: !docs.length, docChanges: () => docs.map(d => ({ type: 'added', doc: d })), metadata: { fromCache: false, hasPendingWrites: false } });
        }, e => onErr && onErr(dbErr(e)));
        return () => subs.delete(s);
      },
      doc: id => docRef(col, id || rid()),
      async add(data) { const r = docRef(col, rid()); await r.set(data); return r; }
    };
  }
  const split = p => { const a = p.split('/'); return a; };
  const db = {
    doc: path => { const [c, i] = split(path); return docRef(c, i); },
    collection: path => query(split(path)[0])
  };

  /* ---------- arquivos ---------- */
  const assets = {
    async upload(blob) {
      const type = blob.type || 'application/octet-stream';
      const ext = ((blob.name || '').split('.').pop() || type.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      const path = P + '/' + rid() + '.' + ext;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
      if (error) throw { code: /size|large/i.test(error.message) ? 'too_large' : 'unavailable', message: /size|large/i.test(error.message) ? 'arquivo maior que 50 MB' : error.message };
      return { id: path, url: window.__assetUrl(path), sizeBytes: blob.size, contentType: type };
    },
    async delete(id) { await sb.storage.from(BUCKET).remove([id]); },
    async list() { return { assets: [], usage: {} }; }
  };

  /* ---------- presença (quem está aqui) ---------- */
  let roomObj = null;
  function makeRoom() {
    const key = rid(); let mine = { uid: UID }; let peers = []; const cbs = new Set(); let t = null, live = false;
    const ch = sb.channel('room:' + P, { config: { presence: { key } } });
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      peers = Object.entries(st).map(([k, arr]) => { const p = arr[arr.length - 1] || {}; return Object.freeze({ peer: k, by: p.uid || null, isMe: p.uid === UID, sameTab: k === key, kind: 'viewer', guest: false, presence: Object.freeze({ ...p }), updatedAt: Date.now() }); });
      for (const f of cbs) f({ peers, joined: [], left: [], updated: [] });
    }).subscribe(s => { if (s === 'SUBSCRIBED') { live = true; ch.track(mine); } });
    const push = () => { if (t) return; t = setTimeout(() => { t = null; if (live) ch.track(mine); }, 120); };
    return {
      presence(patch) { for (const k in patch) { if (patch[k] === null) delete mine[k]; else mine[k] = patch[k]; } push(); return Promise.resolve(); },
      onPeers(fn) { cbs.add(fn); setTimeout(() => fn({ peers, joined: peers, left: [], updated: [] }), 0); return () => cbs.delete(fn); },
      peers: () => peers, connected: () => live, onConnection(fn) { setTimeout(() => fn(live), 0); return () => {}; },
      emit: () => Promise.resolve(), on: () => () => {}
    };
  }

  /* ---------- quem sou eu ---------- */
  const names = {};
  const user = {
    id: async () => UID,
    me: async () => ({ id: UID, color: COLORS[parseInt(UID.replace(/-/g, '').slice(0, 6), 16) % COLORS.length], name: MYNAME }),
    can: async () => true, canEdit: async () => true, isOwner: async () => PROJ && PROJ.owner === UID,
    async profiles(ids) {
      const need = ids.filter(i => i && !(i in names));
      if (need.length) { const { data } = await sb.from('profiles').select('id,name').in('id', need); for (const i of need) names[i] = ''; for (const r of data || []) names[r.id] = r.name; }
      const out = {}; for (const i of ids) out[i] = { name: names[i] || '' }; return out;
    }
  };

  window.claude = {
    async use(name) {
      try { await ready; } catch (e) { return null; }
      if (name === 'db') return db;
      if (name === 'assets') return assets;
      if (name === 'user') return user;
      if (name === 'room') return roomObj || (roomObj = makeRoom());
      return null;
    }
  };
})();
