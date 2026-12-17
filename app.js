const $ = id => document.getElementById(id);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let history = load('history', []), follows = load('follows', []), model = null;

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const link = (url, text) => { const a = el('a', text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; };

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button, section').forEach(x => x.classList.remove('on'));
  b.classList.add('on'); $(b.dataset.t).classList.add('on');
});

/* Gemini */
async function api(url, opts) {
  const r = await fetch(url, opts), j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.status);
  return j;
}
async function pickModel(key) {
  if (model) return model;
  const j = await api('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key } });
  const list = j.models.map(m => m.name).filter(n => /^models\/gemini-[\d.]+-flash$/.test(n));
  list.sort((a, b) => parseFloat(b.split('-')[1]) - parseFloat(a.split('-')[1]));
  if (!list.length) throw new Error('ما لگيت موديل مناسب بهذا المفتاح');
  return model = list[0];
}
async function gemini(contents, system, tools) {
  const key = load('gkey', '');
  if (!key) throw new Error('ضيف مفتاح Gemini من الإعدادات');
  const body = { contents, system_instruction: { parts: [{ text: system }] } };
  if (tools) body.tools = tools;
  const j = await api(`https://generativelanguage.googleapis.com/v1beta/${await pickModel(key)}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body)
  });
  const c = j.candidates?.[0];
  const text = c?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('');
  if (!text) throw new Error('ما وصل جواب، جرّب مرة ثانية');
  return { text, sources: c.groundingMetadata?.groundingChunks?.map(g => g.web).filter(Boolean) || [] };
}

/* Chat */
function system() {
  const base = 'You are Dot, a friendly educational assistant. Reply in the same language and dialect the user writes in (including Iraqi Arabic). Be accurate and say when you are not sure.';
  if ($('mode').value !== 'english') return base;
  return base + ` You are now a dedicated English teacher. Learner level (CEFR): ${$('level').value}. Explain in the learner's own dialect and practise in English. Correct every English mistake gently with the reason. Teach one point at a time with examples, then give a short exercise and wait for the answer. Recap earlier mistakes now and then. Keep the lesson on English.`;
}
function bubble(m) { const d = el('div', m.text, 'msg' + (m.role === 'user' ? ' me' : '')); $('log').append(d); d.scrollIntoView(); return d; }
history.forEach(bubble);
$('clear').onclick = () => { history = []; store('history', history); $('log').replaceChildren(); };
async function send() {
  const text = $('q').value.trim();
  if (!text || $('send').disabled) return;
  $('q').value = ''; $('send').disabled = true;
  const user = { role: 'user', text }; bubble(user);
  const wait = bubble({ role: 'model', text: '…' });
  try {
    const contents = [...history.slice(-20), user].map(m => ({ role: m.role, parts: [{ text: m.text }] }));
    // A public YouTube link is passed as video input so the model can watch it
    const yt = text.match(/https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{11})/);
    if (yt) contents.at(-1).parts.unshift({ file_data: { file_uri: 'https://www.youtube.com/watch?v=' + yt[1] } });
    const r = await gemini(contents, system());
    wait.textContent = r.text;
    history.push(user, { role: 'model', text: r.text }); history = history.slice(-60); store('history', history);
  } catch (e) { wait.textContent = 'خطأ: ' + e.message; $('q').value = text; }
  $('send').disabled = false;
}
$('send').onclick = send;
$('q').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) send(); };

/* YouTube */
function yt(path, params) {
  const key = load('ykey', '');
  if (!key) throw new Error('ضيف مفتاح YouTube من الإعدادات');
  return api(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams({ ...params, key }));
}
const decode = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
function videoCard(id, sn) {
  const c = el('div', '', 'card'), img = el('img');
  img.src = sn.thumbnails?.medium?.url || '';
  c.append(img, el('br'), link('https://youtu.be/' + id, decode(sn.title)), el('br'), el('small', decode(sn.channelTitle)));
  return c;
}
async function uploads(channelId) {
  const j = await yt('playlistItems', { part: 'snippet', playlistId: 'UU' + channelId.slice(2), maxResults: 25 });
  return j.items;
}
async function run(fn) {
  const box = $('vres'); box.replaceChildren(el('div', '…'));
  try { const nodes = await fn(); box.replaceChildren(...(nodes.length ? nodes : [el('div', 'ماكو نتائج')])); }
  catch (e) { box.replaceChildren(el('div', 'خطأ: ' + e.message)); }
}
$('vs').onclick = () => run(async () => {
  const q = $('vq').value.trim() || 'learn English';
  const j = await yt('search', { part: 'snippet', type: 'video', q: q + ' English lesson', maxResults: 12, safeSearch: 'strict', relevanceLanguage: 'en' });
  return j.items.map(i => videoCard(i.id.videoId, i.snippet));
});
$('cs').onclick = () => run(async () => {
  const j = await yt('search', { part: 'snippet', type: 'channel', q: $('vq').value.trim() || 'learn English', maxResults: 8 });
  return j.items.map(i => {
    const c = el('div', '', 'card'), b = el('button', 'شوف فيديوهاتها');
    b.onclick = () => run(async () => (await uploads(i.id.channelId)).map(v => videoCard(v.snippet.resourceId.videoId, v.snippet)));
    c.append(el('b', decode(i.snippet.title)), el('div', decode(i.snippet.description)), b);
    return c;
  });
});

/* Follow and notify */
async function channelId(input) {
  const id = input.match(/UC[\w-]{22}/)?.[0];
  if (id) return id;
  const handle = input.match(/@[^/?\s]+/)?.[0];
  if (!handle) throw new Error('اكتب @اسم_القناة أو رابطها');
  const j = await yt('channels', { part: 'id', forHandle: decodeURIComponent(handle) });
  if (!j.items?.length) throw new Error('ما لگيت القناة');
  return j.items[0].id;
}
async function notify(title, url) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification('Dot', { body: title, icon: 'icon.svg', data: url });
  else try { new Notification('Dot', { body: title }); } catch {}
}
async function checkOne(f) {
  if (f.type === 'yt') {
    const items = await uploads(f.channel);
    const fresh = items.filter(v => !f.seen.includes(v.snippet.resourceId.videoId) && v.snippet.title.toLowerCase().includes(f.key.toLowerCase()));
    for (const v of fresh) {
      f.url = 'https://youtu.be/' + v.snippet.resourceId.videoId;
      f.result = 'نزل: ' + decode(v.snippet.title);
      await notify(f.result, f.url);
    }
    f.seen = [...items.map(v => v.snippet.resourceId.videoId), ...f.seen].slice(0, 200);
  } else if (!f.done) {
    // Web follows use a search tool; at most one check every 6 hours to save quota
    if (f.last && Date.now() - f.last < 6 * 3600e3) return;
    const r = await gemini([{ role: 'user', parts: [{ text: `Today is ${new Date().toDateString()}. Search the web: has this been released yet? "${f.name}". Start your answer with YES, NO or UNSURE, then one short sentence in the language of the request. Say YES only if an official source confirms it is out now.` }] }], 'You verify releases carefully and never guess.', [{ google_search: {} }]);
    f.result = r.text; f.url = r.sources[0]?.uri || '';
    if (/^\W*YES\b/i.test(r.text) && r.sources.length) { f.done = true; await notify('نزل: ' + f.name, f.url); }
  }
  f.last = Date.now();
}
let checking = false;
async function checkAll(force) {
  if (checking) return; checking = true;
  for (const f of [...follows]) {
    if (force) f.last = 0;
    try { await checkOne(f); } catch (e) { f.result = 'خطأ: ' + e.message; }
  }
  store('follows', follows); renderFollows(); checking = false;
}
function renderFollows() {
  $('flist').replaceChildren(...follows.map(f => {
    const c = el('div', '', 'card'), del = el('button', 'حذف');
    del.onclick = () => { follows = follows.filter(x => x !== f); store('follows', follows); renderFollows(); };
    c.append(el('b', f.name), el('div', f.result || 'لسه ماكو شي جديد'));
    if (f.url?.startsWith('https://')) c.append(link(f.url, 'افتح المصدر'), el('br'));
    c.append(del); return c;
  }));
}
$('fadd').onclick = async () => {
  const name = $('fname').value.trim(); if (!name) return;
  const f = { type: $('ftype').value, name, key: $('fkey').value.trim(), seen: [] };
  try {
    if (f.type === 'yt') {
      f.channel = await channelId(name);
      f.seen = (await uploads(f.channel)).map(v => v.snippet.resourceId.videoId); // only notify for later uploads
    }
    follows.push(f); store('follows', follows); $('fname').value = $('fkey').value = ''; renderFollows();
  } catch (e) { alert(e.message); }
};
$('fcheck').onclick = () => checkAll(true);
$('perm').onclick = async () => {
  if (!('Notification' in window)) return alert('هذا المتصفح ما يدعم الإشعارات. على آيفون ضيف التطبيق للشاشة الرئيسية أول.');
  alert(await Notification.requestPermission() === 'granted' ? 'تفعّلت' : 'ما تفعّلت');
};

/* Settings and startup */
$('gkey').value = load('gkey', ''); $('ykey').value = load('ykey', '');
$('save').onclick = () => { store('gkey', $('gkey').value.trim()); store('ykey', $('ykey').value.trim()); model = null; $('status').textContent = 'انحفظت ✓'; };
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
renderFollows(); checkAll();
setInterval(checkAll, 30 * 60e3);
