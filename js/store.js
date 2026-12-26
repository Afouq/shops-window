import { shops, pid, omr, esc, STATUSES, trackPhone, readyText, notifyOk, notifyEnable, notify, applyShopInfo, PREFIX } from './menu.js?v=46';
import { SHOPS, firebaseConfig, firebaseReady, EMAILJS, emailReady, validEmail } from './config.js?v=43';


const SITE = 'لقمة هنية';
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
let db = null, fs = null, A = null, auth = null, user = null, profile = null;
let live = {}; // shopId -> أطباق من لوحة البائع (Firestore)
let stock = {}; // dish id -> {available, limit, qty, soldOut}
let shopInfo = {}; // id -> {email, transfer} من لوحة البائع
let collabOn = false;
const conf = sid => ({ ...SHOPS[sid], ...(shopInfo[sid] || {}) });

// ---------- Firebase (اختياري: يشتغل لما تتعبى الإعدادات) ----------
async function initFirebase() {
  if (!firebaseReady) return;
  const { initializeApp } = await import(FB + 'firebase-app.js');
  fs = await import(FB + 'firebase-firestore.js');
  const app = initializeApp(firebaseConfig);
  // نحفظ نسخة من البيانات في المتصفح، فالمرة الجاية تطلع المنيو والشعارات الجديدة على طول
  try { db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
  catch (e) { db = fs.getFirestore(app); }
  // حساب المشتري (اختياري): يحفظ بياناته ويشوف طلباته، وما له أي صلاحية في لوحة البائعين
  A = await import(FB + 'firebase-auth.js');
  auth = A.getAuth(app);
  A.onAuthStateChanged(auth, async u => {
    const same = (user?.uid || null) === (u?.uid || null);
    user = u; profile = null;
    if (u) { try { const d = await fs.getDoc(fs.doc(db, 'customers', u.uid)); profile = d.exists() ? d.data() : null; } catch (e) {} }
    const dlg = document.getElementById('cart');
    if (same) return;
    if (dlg.open && document.getElementById('co')) drawCheckout(document.getElementById('co').dataset.sid);
    else if (dlg.open && document.getElementById('ct').textContent === 'السلة') drawCart();
  });
  fs.onSnapshot(fs.collection(db, 'dishes'), snap => {
    live = {}; stock = {};
    snap.forEach(d => { const x = { id: d.id, ...d.data() }; (live[x.shop] ||= []).push(x); stock[d.id] = x; });
    Object.values(live).forEach(l => l.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
    dishesLoaded = true; render();
  }, () => { dishesLoaded = true; render(); });
  fs.onSnapshot(fs.doc(db, 'settings', 'collab'), d => { collabOn = d.exists() && d.data().on === true; render(); });
  countVisit();
  fs.onSnapshot(fs.collection(db, 'shops'), snap => {
    shopInfo = {}; snap.forEach(d => shopInfo[d.id] = d.data()); applyShopInfo(shopInfo); shopsLoaded = true; resolveShop(); paintNames(); applyTheme(); render();
  }, () => { shopsLoaded = true; resolveShop(); render(); });
}

// عداد الزوار: مرة وحدة لكل متصفح في اليوم (بتوقيت مسقط)، وزيارة صفحة المتجر تنحسب لحالها
function countVisit() {
  try {
    const d = todayOM(), m = d.slice(0, 7), inc = { n: fs.increment(1) }, b = fs.writeBatch(db);
    let any = false; const done = [];
    if (localStorage.getItem('luqma-visit') !== d) {
      ['total', 'd-' + d, 'm-' + m].forEach(id => b.set(fs.doc(db, 'visits', id), inc, { merge: true }));
      done.push('luqma-visit'); any = true;
    }
    if (askedShop && /^[a-z0-9]{3,20}$/.test(askedShop) && localStorage.getItem('luqma-visit-' + askedShop) !== d) {
      ['s-' + askedShop, 's-' + askedShop + '-' + m].forEach(id => b.set(fs.doc(db, 'visits', id), inc, { merge: true }));
      done.push('luqma-visit-' + askedShop); any = true;
    }
    // نعلّم الزيارة بس لما تنحفظ، عشان لو القواعد للحين ما انتشرت تنحسب المرة الجاية
    if (any) b.commit().then(() => done.forEach(k => localStorage.setItem(k, d))).catch(() => {});
  } catch (e) {}
}

// أسماء المحلات في الشريط فوق وعنوان الصفحة
function paintNames() {
  const nav = document.querySelector('nav .wrap'), list = shops.filter(s => !s.collab && !s.hidden);
  nav.querySelectorAll('a[href^="?shop="]').forEach(a => { if (!list.some(s => '?shop=' + s.id === a.getAttribute('href'))) a.remove(); });
  let after = nav.querySelector('a.brand');
  list.forEach(s => {
    let a = nav.querySelector(`a[href="?shop=${s.id}"]`);
    if (!a) { a = document.createElement('a'); a.href = '?shop=' + s.id; a.dir = 'auto'; after.after(a); }
    a.textContent = s.name; a.toggleAttribute('aria-current', s.id === only); if (s.id === only) a.setAttribute('aria-current', 'page');
    after = a;
  });
  const f = document.querySelector('footer p'); if (f) f.textContent = SITE + ' · ' + list.map(s => s.name).join(' و ');
  if (only) document.title = shops.find(s => s.id === only).name + ' · ' + SITE;
}

// وضع الإجازة: من يوم البداية لين يوم الرجوع (بتوقيت مسقط)، ويرجع الطلب تلقائي يوم الرجوع
const todayOM = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
function vacOf(sid) {
  const i = shopInfo[sid] || {}, d = todayOM();
  if (i.vac !== true || !/^\d{4}-\d{2}-\d{2}$/.test(i.vacTo || '') || d >= i.vacTo || (i.vacFrom && d < i.vacFrom)) return null;
  return { to: i.vacTo, msg: i.vacMsg || '' };
}
const dayText = ymd => new Date(ymd + 'T12:00:00+04:00').toLocaleDateString('ar-OM', { weekday: 'long', day: 'numeric', month: 'long' });
// التوصيل: البائعة تحدد في لوحتها إذا فيه توصيل وكم رسومه، أو الاستلام من البيت بس
const fulfilOf = sid => { const c = conf(sid), fee = Number(c.deliveryFee); return { known: typeof c.delivery === 'boolean', del: c.delivery === true, fee: fee >= 0 && fee <= 50 ? Math.round(fee * 1000) / 1000 : 0, note: typeof c.deliveryNote === 'string' ? c.deliveryNote : '' }; };
const fulfilNote = sid => { const f = fulfilOf(sid); return !f.known ? '' : `<p class="ful">${f.del ? `التوصيل متوفر${f.fee ? `، رسومه ${omr(f.fee)}` : ' مجانًا'}${f.note ? ` (${esc(f.note)})` : ''}، أو الاستلام من البيت.` : 'الاستلام من البيت بس، ما فيه توصيل.'}</p>`; };
const vacNote = sid => { const v = vacOf(sid); return v ? `<div class="vac" role="status"><b>المطبخ في إجازة مؤقتة، ويرجع يستقبل الطلبات يوم ${esc(dayText(v.to))}.</b>${v.msg ? `<br>${esc(v.msg)}` : ''}</div>` : ''; };

// حالة المنتج من لوحة البائع
function state(id) {
  const s = stock[id];
  if (!s) return { ok: true };
  if (s.available === false) return { ok: false, why: 'غير متوفر اليوم' };
  if (s.soldOut) return { ok: false, why: 'نفذ' };
  if (s.limit && (s.qty ?? 0) <= 0) return { ok: false, why: 'نفذ' };
  if (s.limit) return { ok: true, left: s.qty };
  return { ok: true };
}

// أطباق المحل: من لوحة البائع، وإذا ما في شي نستخدم المنيو الأصلي
// الخيارات الأساسية (دايمًا موجودة): من لوحة البائع، وإذا البائع للحين ما حددها ناخذها من المنيو الأصلي
const withFixed = (s, d) => {
  if (!(d.o || []).some(g => !('r' in g))) return d;
  const base = s.products.find((p, i) => pid(s.id, i) === d.id);
  return { ...d, o: d.o.map(g => 'r' in g ? g : { ...g, r: ((base?.o || []).find(b => b.t === g.t)?.r || []).filter(x => (g.i || []).includes(x)) }) };
};
const ready = d => (d.v || []).some(v => Number(v.p) > 0);
const productsOf = s => live[s.id]?.length ? live[s.id].filter(ready).map(d => withFixed(s, d)) : s.products.map((p, i) => ({ ...p, id: pid(s.id, i) }));
const findDish = (sid, id) => productsOf(shops.find(x => x.id === sid)).find(p => p.id === id);

// ---------- السلة ----------
let cart = [];
try { cart = JSON.parse(localStorage.getItem('luqma-cart') || '[]'); } catch (e) {}
if (!Array.isArray(cart)) cart = [];
const save = () => { try { localStorage.setItem('luqma-cart', JSON.stringify(cart)); } catch (e) {} };
const inCart = id => cart.filter(x => x.pid === id).reduce((a, b) => a + b.q, 0);

const card = (s, p) => {
  const id = p.id, st = vacOf(s.id) ? { ok: false, why: 'المطبخ في إجازة' } : state(id);
  return `<article class="card${st.ok ? '' : ' off'}"><div class="pic"><img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy"></div><div class="body"><h3>${esc(p.name)}</h3><div class="stars" data-stars="${esc(id)}"></div>${p.note ? `<div>${esc(p.note)}</div>` : ''}
  ${(p.v || []).length > 1 ? `<div class="opts"><div>${p.v.map((v, j) => `<label><input type="radio" name="v-${id}" value="${j}" ${j ? '' : 'checked'}>${esc(v.t)} = <b>${esc(v.l)}</b></label>`).join('')}</div></div>` : `<div class="price">${esc(p.v[0].l)}${p.v[0].t ? ' ' + esc(p.v[0].t) : ''}</div>`}
  ${(() => { const req = (p.o || []).flatMap(g => g.i.filter(x => (g.r || []).includes(x))); return req.length ? `<div class="has">يحتوي هذا الطبق على: ${req.map(esc).join('، ')}</div>` : ''; })()}
      ${(() => { const html = (p.o || []).map((g, k) => { const free = g.i.filter(x => !(g.r || []).includes(x)); return free.length ? (() => { const n = Math.max(1, +g.n || 1), xp = Number(g.xp) || 0, radio = g.one && n === 1 && !xp, title = g.t === 'اختياراتك' && !g.one ? '' : esc(g.t); return `<div class="opts">${title || g.one ? `<b>${title}${g.one ? ` (اختار ${n === 1 ? 'واحد' : n}${xp ? `، وكل زيادة +${xp.toFixed(3)}` : ''})` : ''}</b>` : ''}<div>${free.map(x => `<label><input type="${radio ? 'radio' : 'checkbox'}" ${radio ? `name="g-${esc(id)}-${k}"` : ''} data-g="${k}" value="${esc(x)}">${esc(x)}</label>`).join('')}</div></div>`; })() : ''; }).join(''); return html ? `<div class="picks"><b class="ph">اختياراتك:</b>${html}</div>` : ''; })()}
  ${(p.x || []).length ? `<div class="opts"><b>إضافات</b><div>${p.x.map((x, m) => `<label><input type="checkbox" data-x="${m}">${esc(x.t)} <b>+${Number(x.p).toFixed(3)}</b></label>`).join('')}</div></div>` : ''}
  ${st.ok ? (st.left != null ? `<div class="stock">باقي ${st.left}</div>` : '') : `<div class="stock">${st.why}</div>`}
  <button type="button" data-add="${s.id}:${esc(id)}" ${st.ok ? '' : 'disabled'}>${st.ok ? 'أضف للسلة' : st.why}</button></div></article>`;
};

// صفحة محل واحد بهويته: ?shop=cookiezu أو ?shop=rudsfork
// المتاجر الجديدة تجي من قاعدة البيانات، فننتظرها قبل ما نعرض صفحتها
const askedShop = new URLSearchParams(location.search).get('shop');
let only = null, shopsLoaded = false, dishesLoaded = false, waitOver = !firebaseReady;
// ما نعرض المنيو القديم المكتوب في الكود قبل ما توصل بيانات اللوحة (أقصى 8 ثواني)
setTimeout(() => { waitOver = true; render(); }, 8000);
function resolveShop() {
  const s0 = shops.find(s => s.id === askedShop && !s.collab && !s.hidden);
  only = s0 ? askedShop : null;
  if (only) { document.documentElement.dataset.shop = only; document.title = s0.name + ' · ' + SITE; }
  else delete document.documentElement.dataset.shop;
}
resolveShop();
document.querySelectorAll('nav a[href^="?shop="]').forEach(a => { if (a.getAttribute('href') === '?shop=' + only) a.setAttribute('aria-current', 'page'); });
// ألوان المحل وشعاره: من لوحة البائع، وإذا ما حددها نستخدم الافتراضي
const isHex = c => /^#[0-9a-fA-F]{6}$/.test(c || '');
const logoOf = s => (shopInfo[s.id] || {}).logo || s.logo;
function applyTheme() {
  if (!only) return;
  const s = shops.find(x => x.id === only), i = shopInfo[only] || {}, t = s.theme || {}, r = document.documentElement.style;
  ['c1', 'c2', 'c3'].forEach(k => r.setProperty('--' + k, isHex(i[k]) ? i[k] : (t[k] || '')));
}
applyTheme();
const shopHero = s => `<header class="band shophero"><div class="wrap">${logoOf(s) ? `<img src="${esc(logoOf(s))}" alt="شعار ${esc(s.name)}">` : ''}<h1><bdi>${esc(s.name)}</bdi></h1>${s.handle ? `<div class="handle" dir="ltr">@${esc(s.handle)}</div>` : ''}${(s.bio || []).map(b => `<p>${esc(b)}</p>`).join('')}${fulfilNote(s.id)}${vacNote(s.id)}${s.url ? `<a class="ig" href="${s.url}" target="_blank" rel="noopener">حساب المحل في انستجرام</a>` : ''}</div></header>`;
function render() { renderInner(); paintStars(); loadStars(); }
function renderInner() {
  const cl = document.getElementById('collabLink'); if (cl) cl.hidden = !(collabOn && productsOf(shops.find(s => s.collab)).length);
  if (!waitOver && !(shopsLoaded && dishesLoaded)) { document.getElementById('shops').innerHTML = '<section class="band"><div class="wrap"><p class="loading" style="text-align:center;padding:60px 0">لحظة، نجهّز المنيو...</p></div></section>'; count(); return; }
  if (only) { const s = shops.find(x => x.id === only); document.getElementById('shops').innerHTML = shopHero(s) + `<section class="band shop" id="${s.id}"><div class="wrap"><div class="grid">${productsOf(s).map(p => card(s, p)).join('')}</div></div></section>`; count(); return; }
  document.getElementById('shops').innerHTML = shops.filter(s => !s.hidden && (!s.collab || (collabOn && productsOf(s).length))).map(s => `
  <section class="band shop" id="${s.id}"><div class="wrap">
    <div class="shophead"><div>${logoOf(s) ? `<img class="logo" src="${esc(logoOf(s))}" alt="شعار ${esc(s.name)}">` : ''}<h2><bdi>${esc(s.name)}</bdi></h2>${s.handle ? `<div class="handle">@${esc(s.handle)}</div>` : ''}${s.about ? `<p class="about">${esc(s.about)}</p>` : ''}${fulfilNote(s.id)}${vacNote(s.id)}</div>
    ${s.collab ? '' : `<a class="ig" href="?shop=${s.id}">صفحة المحل</a>`}${s.url ? `<a class="ig" href="${s.url}" target="_blank" rel="noopener">حساب المحل في انستجرام</a>` : ''}</div>
    <div class="grid">${productsOf(s).map(p => card(s, p)).join('')}</div>
  </div></section>`).join('');
  count();
}
const count = () => { document.getElementById('count').textContent = cart.reduce((a, b) => a + b.q, 0); save(); };

function add(sid, id, el) {
  const p = findDish(sid, id), st = vacOf(sid) ? { ok: false } : state(id);
  if (!p) return false;
  if (!st.ok) return false;
  if (st.left != null && inCart(id) >= st.left) { alertIn(el, `الكمية المتوفرة ${st.left} بس`); return false; }
  const j = +(el.querySelector(`input[name="v-${id}"]:checked`)?.value || 0), v = p.v[j];
  // إلزامي باختيار: لازم يختار العدد اللي حدده البائع، والزيادة بسعر لو البائع سمح
  let more = 0;
  for (const [k, g] of (p.o || []).entries()) {
    if (!g.one || !g.i.some(x => !(g.r || []).includes(x))) continue;
    const n = Math.max(1, +g.n || 1), xp = Number(g.xp) || 0, c = el.querySelectorAll(`input[data-g="${k}"]:checked`).length;
    if (c < n) { alertIn(el, n === 1 ? `اختار ${g.t} أول` : `اختار ${n} من ${g.t}`); return false; }
    if (c > n && !xp) { alertIn(el, `تقدر تختار ${n} بس من ${g.t}`); return false; }
    more += (c - n) * xp;
  }
  const opts = (p.o || []).map((g, k) => { const c = [...el.querySelectorAll(`input[data-g="${k}"]:checked`)].map(x => x.value); const n = Math.max(1, +g.n || 1), xp = Number(g.xp) || 0; return c.length ? g.t + ': ' + c.join('، ') + (g.one && xp && c.length > n ? ` (${c.length - n} زيادة +${((c.length - n) * xp).toFixed(3)})` : '') : ''; }).filter(Boolean);
  const ex = [...el.querySelectorAll('input[data-x]:checked')].map(x => (p.x || [])[+x.dataset.x]).filter(Boolean);
  if (ex.length) opts.push('إضافات: ' + ex.map(x => x.t + ' +' + Number(x.p).toFixed(3)).join('، '));
  const price = Math.round((v.p + more + ex.reduce((a, x) => a + Number(x.p), 0)) * 1000) / 1000;
  const key = [sid, id, j, ...opts].join('|');
  const same = cart.find(x => x.key === key);
  if (same) same.q++; else cart.push({ key, pid: id, sid, name: p.name, vt: v.t, p: price, opts, q: 1 });
  count();
  return true;
}
function alertIn(el, msg) { let n = el.querySelector('.stock'); if (!n) { n = document.createElement('div'); n.className = 'stock'; el.querySelector('.body').insertBefore(n, el.querySelector('.body button')); } n.textContent = msg; }

const line = x => `${x.q} × ${x.name}${x.vt ? ' (' + x.vt + ')' : ''}${x.opts.length ? ' [' + x.opts.join(' / ') + ']' : ''} = ${omr(x.p * x.q)}`;
const total = l => l.reduce((a, x) => a + x.p * x.q, 0);

function drawCart() {
  const b = document.getElementById('cartBody');
  document.getElementById('ct').textContent = 'السلة';
  const mine = user ? `<div class="acts" style="margin-bottom:10px"><button type="button" data-mine="1">طلباتي</button><button type="button" data-logout="1">خروج من حسابي</button></div>` : '';
  if (!cart.length) { b.innerHTML = mine + '<p>السلة فاضية. أضف منتجات من صفحة المحل.</p>'; return; }
  b.innerHTML = shops.map(s => {
    const l = cart.filter(x => x.sid === s.id); if (!l.length) return '';
    return `<h3><bdi>${esc(s.name)}</bdi></h3>${l.map(x => `<div class="row"><span>${esc(x.name)}${x.vt ? `<small>${esc(x.vt)}</small>` : ''}${x.opts.map(o => `<small>${esc(o)}</small>`).join('')}</span><div class="qty"><button type="button" data-dec="${esc(x.key)}" aria-label="أنقص">−</button><b>${x.q}</b><button type="button" data-inc="${esc(x.key)}" aria-label="زد">+</button></div><span class="price">${omr(x.p * x.q)}</span></div>`).join('')}
    <p><b>المجموع: ${omr(total(l))}</b></p>
    <div class="acts"><button type="button" data-checkout="${s.id}">إتمام الطلب من ${esc(s.name)}</button></div>`;
  }).filter(Boolean).join('<hr>');
  if (mine) b.insertAdjacentHTML('afterbegin', mine);
}

async function drawMine() {
  const b = document.getElementById('cartBody');
  document.getElementById('ct').textContent = 'طلباتي';
  b.innerHTML = '<p>جاري التحميل...</p>';
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'orders'), fs.where('uid', '==', user.uid)));
    const l = []; snap.forEach(d => l.push(d.data()));
    l.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    b.innerHTML = (l.length ? l.map(o => `<div class="row"><span><b dir="ltr">${esc(o.no)}</b><small>${o.createdAt ? esc(new Date(o.createdAt.seconds * 1000).toLocaleString('ar-OM')) : ''} · <bdi>${esc((shops.find(s => s.id === o.shop) || {}).name || '')}</bdi></small>${(o.items || []).map(x => `<small>${x.q} × ${esc(x.name)}</small>`).join('')}</span><span></span><span class="price">${omr(o.total)}<small>${esc(STATUSES[o.status] || STATUSES.new)}</small></span></div>`).join('') : '<p>ما عندك طلبات للحين.</p>') + '<div class="acts" style="margin-top:12px"><button type="button" data-back="1">رجوع للسلة</button></div>';
  } catch (e) { b.innerHTML = '<p>ما قدرنا نجيب طلباتك.</p><div class="acts"><button type="button" data-back="1">رجوع للسلة</button></div>'; }
}

// ---------- إتمام الطلب ----------
// أكواد الخصم: coupons/{المحل}_{الكود}
let coupon = null; // الكود المطبّق في صفحة الطلب
const r3 = n => Math.round(n * 1000) / 1000;
const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
const discountOf = (sub, c) => !c ? 0 : r3(Math.min(sub, c.type === 'pct' ? sub * c.value / 100 : c.value));
// يرجع رسالة الخطأ، أو فاضي لو الكود صالح
function couponProblem(c, sid, sub) {
  if (!c || c.shop !== sid || c.active === false) return 'هذا الكود ليس صالح لهذا المحل.';
  if (c.expTs && c.expTs.toMillis() <= Date.now()) return 'هذا الكود انتهى.';
  if (c.maxUses && (c.used || 0) >= c.maxUses) return 'هذا الكود خلص عدد مرات استخدامه.';
  if (c.minTotal && sub < c.minTotal) return `هذا الكود يشتغل لما يكون الطلب ${omr(c.minTotal)} أو أكثر.`;
  return '';
}
function paintCoupon(sid) {
  const l = cart.filter(x => x.sid === sid), sub = r3(total(l)), d = discountOf(sub, coupon), amt = document.getElementById('payAmt');
  const fee = feeNow(sid);
  if (amt) amt.textContent = omr(r3(sub - d + fee)) + (fee ? ` (فيها التوصيل ${omr(fee)})` : '');
  const box = document.getElementById('cpLine');
  if (box) box.innerHTML = coupon ? `الكود <b dir="ltr">${esc(coupon.code)}</b>: خصم ${omr(d)} · المجموع بعد الخصم <b>${omr(r3(sub - d))}</b> <button type="button" class="alt" data-uncoupon="${sid}" style="min-height:32px;padding:0 10px;border-radius:999px;border:2px solid var(--ink);background:transparent;color:var(--ink);font:700 13px Tajawal,sans-serif;cursor:pointer">شيل الكود</button>` : '';
}
// رسوم التوصيل لو الزبون اختار التوصيل
function feeNow(sid) { const f = document.getElementById('co'), fu = fulfilOf(sid); return f && f.ful && f.ful.value === 'delivery' && fu.del ? fu.fee : 0; }
async function applyCoupon(sid) {
  const msg = document.getElementById('cpMsg'), code = cleanCode(document.getElementById('cCode').value);
  document.getElementById('cCode').value = code;
  if (code.length < 3) return msg.textContent = 'اكتب الكود صح.';
  if (!db) return msg.textContent = 'لحظة، الموقع للحين يتحمّل. جرب بعد ثواني.';
  msg.textContent = 'جاري التأكد...';
  try {
    const d = await fs.getDoc(fs.doc(db, 'coupons', sid + '_' + code));
    const c = d.exists() ? d.data() : null, sub = r3(total(cart.filter(x => x.sid === sid)));
    const p = c ? couponProblem(c, sid, sub) : 'هذا الكود غير موجود.';
    if (p) { coupon = null; msg.textContent = p; }
    else { coupon = { ...c, code }; msg.textContent = '✓ انطبق الكود'; }
  } catch (e) { console.warn(e); coupon = null; msg.textContent = e.code === 'permission-denied' ? 'أكواد الخصم للحين ما اشتغلت في الموقع.' : 'ما قدرنا نتأكد من الكود، حاول مرة ثانية.'; }
  paintCoupon(sid);
}

// رقم الهاتف: أرقام بس، 8 بالضبط بعد +968، ويقول كم باقي
function phoneOnly(inp) {
  let hint = inp.parentElement.nextElementSibling;
  if (!hint || !hint.classList.contains('phint')) { hint = document.createElement('small'); hint.className = 'phint'; inp.parentElement.after(hint); }
  const upd = () => {
    inp.value = inp.value.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '').slice(0, 8);
    const n = inp.value.length;
    hint.textContent = n === 8 ? '✓ 8 أرقام' : n ? `باقي ${8 - n} ${8 - n === 1 ? 'رقم' : 8 - n === 2 ? 'رقمين' : 'أرقام'} (الرقم لازم 8 أرقام)` : 'الرقم لازم 8 أرقام';
  };
  inp.addEventListener('input', upd); upd();
}
function drawCheckout(sid) {
  const s = shops.find(x => x.id === sid), l = cart.filter(x => x.sid === sid);
  if (vacOf(sid)) { document.getElementById('ct').textContent = 'إتمام الطلب'; document.getElementById('cartBody').innerHTML = vacNote(sid) + '<p>تقدر تطلب من هذا المحل لما يرجع من الإجازة.</p><div class="acts"><button type="button" data-back="1">رجوع للسلة</button></div>'; return; }
  const num = conf(sid).transfer || 'يضاف قريبًا';
  coupon = null;
  document.getElementById('ct').textContent = 'إتمام الطلب';
  document.getElementById('cartBody').innerHTML = `
  <form id="co" novalidate data-sid="${sid}">
    <div class="box"><b><bdi>${esc(s.name)}</bdi></b> · ${l.reduce((a, b) => a + b.q, 0)} منتج · <b>${omr(total(l))}</b></div>
    ${!firebaseReady ? '' : user ? `<div class="box">داخل بحساب <bdi dir="ltr">${esc(user.email)}</bdi> · <button type="button" class="alt" data-logout="1" style="min-height:36px;padding:0 12px;border-radius:999px;border:2px solid var(--ink);background:transparent;color:var(--ink);font:700 14px Tajawal,sans-serif;cursor:pointer">خروج</button></div>` : `
    <label class="f">كيف تبي تكمل؟</label>
    <div class="pay">
      <label><input type="radio" name="mode" value="guest" checked><span>أكمل كزائر</span></label>
      <label><input type="radio" name="mode" value="account"><span>ادخل بحسابي أو سوّي حساب جديد (تنحفظ بياناتك وتشوف طلباتك)</span></label>
    </div>
    <div class="box" id="acct" hidden>
      <div class="acts"><button type="button" data-google="1" style="flex:1">الدخول بحساب Google</button></div>
      <p style="text-align:center;margin:8px 0">أو بالإيميل وكلمة المرور</p>
      <input type="email" id="aEmail" placeholder="الإيميل" dir="ltr" autocomplete="email" style="width:100%;min-height:46px;margin-bottom:8px;padding:8px 12px;border:2px solid var(--ink);border-radius:12px;font:16px Tajawal,sans-serif;background:var(--card);color:var(--ink)">
      <input type="password" id="aPass" placeholder="كلمة المرور (6 أحرف أو أكثر)" autocomplete="current-password" style="width:100%;min-height:46px;padding:8px 12px;border:2px solid var(--ink);border-radius:12px;font:16px Tajawal,sans-serif;background:var(--card);color:var(--ink)">
      <p class="err" id="aMsg"></p>
      <div class="acts"><button type="button" data-signin="1">دخول</button><button type="button" data-signup="1">حساب جديد</button></div>
    </div>`}
    <label class="f" for="cName">الاسم</label>
    <input type="text" id="cName" autocomplete="name" required maxlength="60" value="${esc(profile?.name || '')}">
    <label class="f" for="cEmail">الإيميل</label>
    <input type="email" id="cEmail" autocomplete="email" required maxlength="100" dir="ltr" value="${esc(user?.email || '')}" ${user ? 'readonly' : ''}>
    <label class="f" for="cPhone">رقم الهاتف</label>
    <div class="tel"><span>+968</span><input type="tel" id="cPhone" inputmode="numeric" maxlength="8" minlength="8" pattern="[0-9]{8}" placeholder="9XXXXXXX" required autocomplete="tel-national" value="${esc((profile?.phone || '').replace('+968', ''))}"></div>
    ${(() => { const fu = fulfilOf(sid); return fu.del ? `<label class="f">طريقة الاستلام</label>
    <div class="pay">
      <label><input type="radio" name="ful" value="pickup" checked><span>أستلم من البيت</span></label>
      <label><input type="radio" name="ful" value="delivery"><span>توصيل${fu.fee ? ` (+${omr(fu.fee)})` : ' (مجاني)'}${fu.note ? ` · ${esc(fu.note)}` : ''}</span></label>
    </div>
    <div id="addrWrap" hidden><label class="f" for="cAddr">عنوان التوصيل (المنطقة والشارع ورقم البيت)</label><textarea id="cAddr" rows="2" maxlength="200" style="width:100%;padding:8px 12px;border:2px solid var(--ink);border-radius:12px;font:16px Tajawal,sans-serif;background:var(--card);color:var(--ink)"></textarea></div>` : fu.known ? `<label class="f">طريقة الاستلام</label><div class="box">الاستلام من البيت بس.</div>` : ''; })()}
    <label class="f">طريقة الدفع</label>
    ${conf(sid).igReceipt === true && shops.find(x => x.id === sid)?.url ? `<div class="pay">
      <label><input type="radio" name="pay" value="transfer" checked><span>تحويل على رقم المحل وأرفع صورة الإيصال هنا</span></label>
      <label><input type="radio" name="pay" value="instagram"><span>تحويل وأرسل الإيصال لحساب المحل في انستجرام</span></label>
    </div>` : `<div class="box">تحويل على رقم المحل، وترفع صورة الإيصال هنا.</div>
    <input type="hidden" name="pay" value="transfer">`}
    <label class="f" for="cCode">كود الخصم (اختياري)</label>
    <div class="row" style="display:flex;gap:8px"><input type="text" id="cCode" dir="ltr" maxlength="20" autocomplete="off" style="flex:1;text-transform:uppercase"><button type="button" data-coupon="${sid}" style="min-height:46px;padding:0 20px;border-radius:999px;border:2px solid var(--ink);background:var(--ink);color:var(--bg);font:700 16px Tajawal,sans-serif;cursor:pointer">طبّق</button></div>
    <p class="err" id="cpMsg" style="margin:4px 0"></p><div id="cpLine"></div>
    <div class="box">حوّل <b id="payAmt">${omr(total(l))}</b> على رقم المحل: <b class="num">${esc(num)}</b></div>
    <div id="rWrap">
      <label class="f" for="cReceipt">صورة إيصال الدفع</label>
      <input type="file" id="cReceipt" accept="image/*" required>
      <img id="rPrev" alt="" hidden>
    </div>
    <p class="err" id="coErr"></p>
    <div class="acts"><button type="submit" id="coBtn">أرسل الطلب</button><button type="button" data-back="1">رجوع للسلة</button></div>
  </form>`;
  const f = document.getElementById('co');
  f.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { document.getElementById('acct').hidden = f.mode.value !== 'account'; }));
  const phone = document.getElementById('cPhone');
  phoneOnly(phone);
  f.querySelectorAll('input[name=ful]').forEach(r => r.addEventListener('change', () => {
    document.getElementById('addrWrap').hidden = f.ful.value !== 'delivery'; paintCoupon(sid);
  }));
  f.querySelectorAll('input[name=pay]').forEach(r => r.addEventListener('change', () => {
    const up = f.pay.value === 'transfer';
    document.getElementById('rWrap').hidden = !up; document.getElementById('cReceipt').required = up;
  }));
  const rIn = document.getElementById('cReceipt');
  rIn.addEventListener('change', () => {
    const file = rIn.files[0], img = document.getElementById('rPrev');
    if (file) { img.src = URL.createObjectURL(file); img.hidden = false; } else img.hidden = true;
  });
  f.addEventListener('submit', e => { e.preventDefault(); submitOrder(sid, f); });
}

// تصغير صورة الإيصال عشان تنحفظ في Firestore (أقل من 700KB)
function compress(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height, max = 1100;
      if (Math.max(w, h) > max) { const r = max / Math.max(w, h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      let q = 0.7, out = c.toDataURL('image/jpeg', q);
      while (out.length > 700000 && q > 0.2) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      if (out.length > 700000) { c.width = w / 2; c.height = h / 2; c.getContext('2d').drawImage(img, 0, 0, w / 2, h / 2); out = c.toDataURL('image/jpeg', 0.6); }
      URL.revokeObjectURL(img.src); res(out);
    };
    img.onerror = () => rej(new Error('img'));
    img.src = URL.createObjectURL(file);
  });
}

const orderNo = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}${p(d.getMonth() + 1)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
};

async function submitOrder(sid, f) {
  const err = document.getElementById('coErr'), btn = document.getElementById('coBtn');
  const name = f.cName.value.trim(), ph = f.cPhone.value.replace(/\D/g, '');
  // إرسال الإيصال في انستجرام بس لو البائعة مفعلته لمحلها
  const pay = f.pay.value === 'instagram' && conf(sid).igReceipt === true ? 'instagram' : 'transfer';
  const file = f.cReceipt.files[0];
  const email = f.cEmail.value.trim();
  if (!name) return err.textContent = 'اكتب اسمك';
  if (!validEmail(email)) return err.textContent = 'اكتب إيميل صحيح';
  if (!/^\d{8}$/.test(ph)) return err.textContent = 'رقم الهاتف لازم 8 أرقام';
  const fu = fulfilOf(sid), delivery = fu.del && f.ful && f.ful.value === 'delivery', addr = delivery ? f.cAddr.value.trim().slice(0, 200) : '';
  if (delivery && addr.length < 5) return err.textContent = 'اكتب عنوان التوصيل';
  if (pay === 'transfer' && !file) return err.textContent = 'ارفع صورة إيصال الدفع';
  if (pay === 'transfer' && !db) return err.textContent = 'لحظة، الموقع للحين يتحمّل. جرب بعد ثواني.';
  err.textContent = ''; btn.disabled = true; btn.textContent = 'جاري الإرسال...';
  const l = cart.filter(x => x.sid === sid);
  const order = {
    no: orderNo(), shop: sid, name, email, phone: '+968' + ph, pay,
    items: l.map(x => ({ pid: x.pid, name: x.name, vt: x.vt, opts: x.opts, q: x.q, p: x.p })),
    pids: [...new Set(l.map(x => x.pid))],
    total: Math.round(total(l) * 1000) / 1000, status: 'new',
    fulfil: delivery ? 'delivery' : 'pickup', ...(delivery ? { address: addr, deliveryFee: fu.fee } : {})
  };
  if (user && db) order.uid = user.uid;
  try {
    if (db) {
      order.receipt = pay === 'transfer' ? await compress(file) : null;
      let oRef = null;
      await fs.runTransaction(db, async t => {
        // تنقيص الكمية للمنتجات اللي لها كمية محددة
        const need = {};
        l.forEach(x => need[x.pid] = (need[x.pid] || 0) + x.q);
        const refs = Object.keys(need).map(id => [id, fs.doc(db, 'dishes', id)]);
        const nm = id => (l.find(x => x.pid === id) || {}).name || '';
        // كل القراءات أول، بعدين الكتابة
        const snaps = [];
        for (const [id, r] of refs) snaps.push([id, r, await t.get(r)]);
        const cRef = fs.doc(db, 'counters', sid), cSnap = await t.get(cRef);
        const kRef = coupon ? fs.doc(db, 'coupons', sid + '_' + coupon.code) : null, kSnap = kRef ? await t.get(kRef) : null;
        const ups = [];
        for (const [id, r, sn] of snaps) {
          const d = sn.exists() ? sn.data() : null;
          if (d && (d.available === false || d.soldOut)) throw new Error('غير متوفر: ' + nm(id));
          if (d && d.limit) {
            if ((d.qty ?? 0) < need[id]) throw new Error('الكمية ما تكفي: ' + nm(id));
            ups.push([r, { qty: d.qty - need[id] }]);
          }
        }
        // كود الخصم: نتأكد منه مرة ثانية ونحسب استخدامه
        delete order.coupon; delete order.discount; delete order.subtotal; order.total = r3(total(l));
        if (kRef) {
          const k = kSnap.exists() ? kSnap.data() : null, sub = r3(total(l)), p = k ? couponProblem(k, sid, sub) : 'كود الخصم غير موجود.';
          if (p) throw new Error(p);
          const disc = discountOf(sub, k);
          Object.assign(order, { coupon: coupon.code, subtotal: sub, discount: disc, total: r3(sub - disc) });
          ups.push([kRef, { used: (k.used || 0) + 1 }]);
        }
        if (order.deliveryFee) order.total = r3(order.total + order.deliveryFee);
        ups.forEach(([r, v]) => t.update(r, v));
        // رقم طلب تسلسلي لكل محل: C-0001، R-0001، T-0001 للتعاون، والمتاجر الجديدة بالحروف اللي اختارتها المسؤولة
        const n = (cSnap.exists() ? cSnap.data().n : 0) + 1;
        t.set(cRef, { n });
        order.no = (PREFIX[sid] || shops.find(x => x.id === sid)?.prefix || 'X') + '-' + String(n).padStart(4, '0');
        oRef = fs.doc(fs.collection(db, 'orders'));
        t.set(oRef, { ...order, createdAt: fs.serverTimestamp() });
      });
      // متابعة الطلب: لو القواعد الجديدة للحين ما انتشرت، الطلب يمشي عادي
      fs.setDoc(fs.doc(db, 'track', trackPhone(order.phone), 'o', order.no), { no: order.no, shop: sid, status: 'new', at: fs.serverTimestamp(), oid: oRef.id,
        items: [...new Map(l.map(x => [x.pid, { pid: x.pid, name: x.name }])).values()] }).catch(e => console.warn('track', e));
    }
    if (user && db) fs.setDoc(fs.doc(db, 'customers', user.uid), { name, phone: '+968' + ph }).then(() => profile = { name, phone: '+968' + ph }).catch(() => {});
    await sendEmails(order);
    cart = cart.filter(x => x.sid !== sid); count();
    showInvoice(order, new Date());
  } catch (e) {
    console.error(e);
    err.textContent = e.message && !/permission|network|firebase/i.test(e.message) ? e.message : 'ما قدرنا نرسل الطلب، حاول مرة ثانية.';
    btn.disabled = false; btn.textContent = 'أرسل الطلب';
  }
}

function invoiceText(o, when) {
  const s = shops.find(x => x.id === o.shop);
  return `فاتورة ${SITE}\nرقم الطلب: ${o.no}\nالتاريخ: ${when.toLocaleString('ar-OM')}\nالمحل: ${s.name}\nالاسم: ${o.name}\nالإيميل: ${o.email}\nالهاتف: ${o.phone}\n` +
    o.items.map(x => '- ' + line(x)).join('\n') +
    (o.coupon ? `\nقبل الخصم: ${omr(o.subtotal)}\nكود الخصم ${o.coupon}: -${omr(o.discount)}` : '') +
    (o.fulfil === 'delivery' ? `\nتوصيل: ${omr(o.deliveryFee || 0)}\nالعنوان: ${o.address}` : o.fulfil === 'pickup' ? '\nالاستلام: من البيت' : '') +
    `\nالمجموع: ${omr(o.total)}\nالدفع: ${o.pay === 'transfer' ? 'تحويل، الإيصال مرفوع في الموقع' : 'تحويل، الإيصال يرسل في انستجرام'}`;
}

// الفاتورة توصل للبائع بس عن طريق EmailJS، والمشتري يحفظها صورة من الشاشة
let sent = { seller: false };
async function sendEmails(o) {
  sent = { seller: false };
  if (!emailReady) return;
  const shopName = shops.find(s => s.id === o.shop).name, inv = invoiceText(o, new Date());
  let emailjs;
  try { ({ default: emailjs } = await import('https://cdn.jsdelivr.net/npm/@emailjs/browser@4.4.1/+esm')); } catch (e) { return; }
  const send = (to, subject) => emailjs.send(EMAILJS.serviceId, EMAILJS.templateId,
    { to_email: to, subject, shop_name: shopName, order_no: o.no, invoice: inv, site_name: SITE },
    { publicKey: EMAILJS.publicKey }).then(() => true).catch(e => { console.warn('email', e); return false; });
  // الطلب يوصل لإيميلات المحل اللي عليها «توصله الطلبات»، وطلب التعاون يوصل للمحلين ثنينهم ولإيميل التعاون (كل إيميل = رسالة من حصة EmailJS)
  const to = [...new Set((o.shop === 'collab' ? ['collab', 'cookiezu', 'rudsfork'] : [o.shop]).flatMap(id => { const c = conf(id), mute = Array.isArray(c.mute) ? c.mute : []; return [c.email, ...(Array.isArray(c.emails) ? c.emails.slice(0, 4) : [])].filter(validEmail).map(e => e.toLowerCase()).filter(e => !mute.includes(e)); }))];
  const res = await Promise.all(to.map(e => send(e, `طلب جديد ${o.no} - ${SITE}`)));
  sent = { seller: res.some(Boolean) };
}

// صورة الفاتورة: نرسمها على canvas وننزلها PNG
async function saveInvoiceImage(o, when) {
  const note = document.getElementById('invNote'), btn = document.getElementById('invImg');
  btn.disabled = true;
  try {
    try { await document.fonts.ready; } catch (e) {}
    const s = shops.find(x => x.id === o.shop), W = 900, P = 48, F = 'Tajawal, sans-serif';
    const cv = document.createElement('canvas'), c = cv.getContext('2d');
    const wrap = (t, font, max) => { c.font = font; const out = []; let cur = ''; String(t).split(' ').forEach(w => { const n = cur ? cur + ' ' + w : w; if (c.measureText(n).width > max && cur) { out.push(cur); cur = w; } else cur = n; }); if (cur) out.push(cur); return out; };
    const rows = [];
    const add = (t, font, color = '#3b2219', gap = 10, max = W - 2 * P) => wrap(t, font, max).forEach((l, i, a) => rows.push({ t: l, font, color, gap: i === a.length - 1 ? gap : 4 }));
    add(SITE, `700 44px Lalezar, ${F}`, '#4a2c21', 6);
    add('فاتورة الطلب', `700 26px ${F}`, '#6e5248', 22);
    [['رقم الطلب', o.no], ['التاريخ', when.toLocaleString('ar-OM')], ['المحل', s.name], ['الاسم', o.name], ['الهاتف', o.phone]].forEach(([k, v]) => add(`${k}: ${v}`, `400 26px ${F}`, '#3b2219', 8));
    rows.push({ line: true, gap: 18 });
    o.items.forEach(x => {
      add(`${x.q} × ${x.name}${x.vt ? ' (' + x.vt + ')' : ''} = ${omr(x.p * x.q)}`, `700 26px ${F}`, '#3b2219', 4);
      if (x.opts?.length) add(x.opts.join(' / '), `400 22px ${F}`, '#6e5248', 4);
      rows[rows.length - 1].gap = 14;
    });
    rows.push({ line: true, gap: 18 });
    if (o.coupon) { add(`قبل الخصم: ${omr(o.subtotal)}`, `400 24px ${F}`, '#3b2219', 4); add(`كود الخصم ${o.coupon}: −${omr(o.discount)}`, `400 24px ${F}`, '#3b2219', 10); }
    if (o.fulfil === 'delivery') { add(`توصيل: ${omr(o.deliveryFee || 0)}`, `400 24px ${F}`, '#3b2219', 4); add(`العنوان: ${o.address}`, `400 24px ${F}`, '#3b2219', 10); }
    else if (o.fulfil === 'pickup') add('الاستلام: من البيت', `400 24px ${F}`, '#3b2219', 10);
    add(`المجموع: ${omr(o.total)}`, `700 32px ${F}`, '#4a2c21', 10);
    add(o.pay === 'transfer' ? 'الدفع: تحويل، والإيصال وصل للمحل.' : 'الدفع: تحويل، والإيصال يرسل للمحل في انستجرام.', `400 24px ${F}`, '#3b2219', 10);
    const lh = r => r.line ? 2 : parseInt(r.font.match(/(\d+)px/)[1]) * 1.35;
    cv.width = W; cv.height = P * 2 + rows.reduce((a, r) => a + lh(r) + r.gap, 0);
    c.fillStyle = '#f7efe3'; c.fillRect(0, 0, W, cv.height);
    c.fillStyle = '#e8b4b8'; c.fillRect(0, 0, W, 14);
    c.direction = 'rtl'; c.textAlign = 'right'; c.textBaseline = 'top';
    let y = P;
    rows.forEach(r => {
      if (r.line) { c.fillStyle = '#ead9c8'; c.fillRect(P, y, W - 2 * P, 2); }
      else { c.font = r.font; c.fillStyle = r.color; c.fillText(r.t, W - P, y); }
      y += lh(r) + r.gap;
    });
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const name = `فاتورة-${o.no}.png`, file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `فاتورة ${o.no}` }); note.textContent = 'اختار «حفظ الصورة» عشان تنحفظ في الصور.'; return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    note.textContent = 'نزلت صورة الفاتورة ✓ لو ما لقيتها، صوّر الشاشة.';
  } catch (e) { console.warn(e); note.textContent = 'ما قدرنا ننزل الصورة، صوّر الشاشة بدالها.'; }
  finally { btn.disabled = false; }
}

function showInvoice(o, when) {
  const s = shops.find(x => x.id === o.shop);
  document.getElementById('ct').textContent = 'فاتورة الطلب';
  const txt = invoiceText(o, when);
  document.getElementById('cartBody').innerHTML = `
  <div class="inv">
    <p><span class="badge">${db ? 'انرسل الطلب' : 'الفاتورة جاهزة'}</span></p>
    <h3>${SITE}</h3>
    <p>رقم الطلب: <b dir="ltr">${esc(o.no)}</b><br>التاريخ: ${esc(when.toLocaleString('ar-OM'))}<br>المحل: <bdi>${esc(s.name)}</bdi><br>الاسم: ${esc(o.name)}<br>الإيميل: <bdi dir="ltr">${esc(o.email)}</bdi><br>الهاتف: <bdi dir="ltr">${esc(o.phone)}</bdi></p>
    <table><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th></tr></thead><tbody>
    ${o.items.map(x => `<tr><td>${esc(x.name)}${x.vt ? ' (' + esc(x.vt) + ')' : ''}${x.opts.length ? '<br><small>' + esc(x.opts.join(' / ')) + '</small>' : ''}</td><td>${x.q}</td><td>${omr(x.p * x.q)}</td></tr>`).join('')}
    </tbody></table>
    ${o.coupon ? `<p>قبل الخصم: ${omr(o.subtotal)}<br>كود الخصم <b dir="ltr">${esc(o.coupon)}</b>: −${omr(o.discount)}</p>` : ''}${o.fulfil === 'delivery' ? `<p>توصيل: ${omr(o.deliveryFee || 0)}<br>العنوان: ${esc(o.address)}</p>` : o.fulfil === 'pickup' ? '<p>الاستلام: من البيت</p>' : ''}<p><b>المجموع: ${omr(o.total)}</b></p>
    <p>${o.pay === 'transfer' ? 'الدفع: تحويل، والإيصال وصل للمحل.' : 'الدفع: تحويل. ارسل صورة الإيصال وهذي الفاتورة للمحل في انستجرام.'}</p>
    <div class="acts noprint">
      <button type="button" id="invImg">نزّل الفاتورة كصورة</button>
      <button type="button" id="invCopy">انسخ الفاتورة</button>
      ${o.pay === 'instagram' && s.url ? `<a class="ig" href="${s.url}" target="_blank" rel="noopener">افتح حساب المحل</a>` : ''}
    </div>
    <p class="note noprint" id="invNote"><b>احفظ صورة فاتورتك، ما بتوصلك على الإيميل.</b> المحل يتواصل معك على رقمك، وتقدر تتابع حالة طلبك من «تتبع طلبي» فوق برقم هاتفك.</p>
  </div>`;
  document.getElementById('invImg').onclick = () => saveInvoiceImage(o, when);
  document.getElementById('invCopy').onclick = () => navigator.clipboard.writeText(txt)
    .then(() => document.getElementById('invNote').textContent = 'انسخت الفاتورة.')
    .catch(() => document.getElementById('invNote').textContent = 'ما قدرنا ننسخ، صوّر الشاشة بدالها.');
}

// ---------- الأزرار ----------
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  if (d.add) { const k = d.add.indexOf(':'), sid = d.add.slice(0, k), id = d.add.slice(k + 1); if (add(sid, id, t.closest('.card'))) { t.textContent = 'انضاف ✓'; setTimeout(() => t.textContent = 'أضف للسلة', 1200); } }
  if (d.inc || d.dec) {
    const x = cart.find(c => c.key === (d.inc || d.dec));
    if (x) {
      if (d.inc) { const st = state(x.pid); if (st.left != null && inCart(x.pid) >= st.left) return; x.q++; }
      else { x.q--; if (x.q < 1) cart = cart.filter(c => c !== x); }
    }
    count(); drawCart();
  }
  if (d.checkout) drawCheckout(d.checkout);
  if (d.mine && user) drawMine();
  if (d.logout && auth) A.signOut(auth);
  if ((d.google || d.signin || d.signup) && !auth) { const m = document.getElementById('aMsg'); if (m) m.textContent = 'لحظة، الموقع للحين يتحمّل. جرب بعد ثواني.'; }
  if (d.google && auth) A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch(er => {
    if (er.code === 'auth/popup-blocked') A.signInWithRedirect(auth, new A.GoogleAuthProvider());
    else if (!/popup-closed|cancelled-popup/.test(er.code || '')) document.getElementById('aMsg').textContent = 'ما قدرنا ندخل بحساب Google.';
  });
  if ((d.signin || d.signup) && auth) {
    const em = document.getElementById('aEmail').value.trim(), pw = document.getElementById('aPass').value, msg = document.getElementById('aMsg');
    if (!validEmail(em) || pw.length < 6) { msg.textContent = 'اكتب إيميل صحيح وكلمة مرور 6 أحرف أو أكثر.'; return; }
    msg.textContent = '';
    (d.signup ? A.createUserWithEmailAndPassword(auth, em, pw) : A.signInWithEmailAndPassword(auth, em, pw)).catch(er => {
      msg.textContent = er.code === 'auth/email-already-in-use' ? 'هذا الإيميل عنده حساب، اضغط دخول.' : d.signup ? 'ما قدرنا نسوي الحساب.' : 'الإيميل أو كلمة المرور غلط.';
    });
  }
  if (d.back) drawCart();
  if (d.track) trackLookup();
  if (d.rate) rateDish(e.target.closest('[data-rate]'));
  if (d.watch) watchOrders(d.watch, t);
  if (d.coupon) applyCoupon(d.coupon);
  if (d.uncoupon) { coupon = null; document.getElementById('cpMsg').textContent = ''; document.getElementById('cCode').value = ''; paintCoupon(d.uncoupon); }
});
const dlg = document.getElementById('cart');
document.getElementById('cartBtn').onclick = () => { drawCart(); dlg.showModal(); };
// تتبع طلبي: المشتري يكتب رقم هاتفه اللي طلب به، ويشوف حالة طلباته
function drawTrack() {
  document.getElementById('ct').textContent = 'تتبع طلبي';
  document.getElementById('cartBody').innerHTML = `<form id="tf" novalidate>
    <label class="f" for="tPh">رقم الهاتف اللي طلبت به</label>
    <div class="tel"><span>+968</span><input type="tel" id="tPh" inputmode="numeric" maxlength="8" minlength="8" pattern="[0-9]{8}" placeholder="9XXXXXXX"></div>
    <p class="err" id="tMsg"></p>
    <div class="acts"><button type="button" data-track="1">شوف طلباتي</button></div>
    <div id="tOut"></div></form>`;
  document.getElementById('tf').onsubmit = e => { e.preventDefault(); trackLookup(); };
  phoneOnly(document.getElementById('tPh'));
}
async function trackLookup() {
  const msg = document.getElementById('tMsg'), out = document.getElementById('tOut');
  const ph = document.getElementById('tPh').value.replace(/\D/g, '');
  out.innerHTML = '';
  if (ph.length !== 8) return msg.textContent = 'رقم الهاتف لازم 8 أرقام.';
  if (!db) return msg.textContent = 'لحظة، الموقع للحين يتحمّل. جرب بعد ثواني.';
  msg.textContent = 'جاري البحث...';
  try {
    const snap = await fs.getDocs(fs.collection(db, 'track', trackPhone(ph), 'o'));
    const l = []; snap.forEach(d => l.push(d.data()));
    if (!l.length) { msg.textContent = 'ما لقينا طلبات بهذا الرقم. تأكد إنه نفس الرقم اللي كتبته في الطلب.'; return; }
    l.sort((x, y) => (y.at?.seconds || 0) - (x.at?.seconds || 0));
    msg.textContent = '';
    out.innerHTML = l.slice(0, 10).map(t => {
      const s = shops.find(x => x.id === t.shop);
      const rate = t.status === 'done' && t.oid && Array.isArray(t.items) ? `<div class="rate"><b>قيّم طلبك:</b>${t.items.map(x => `<div class="rrow"><span>${esc(x.name)}</span>${rated(t.oid, x.pid) ? '<span>شكرًا على تقييمك ✓</span>' : `<span class="rs" role="group" aria-label="تقييم ${esc(x.name)}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-rate="${n}" data-oid="${esc(t.oid)}" data-pid="${esc(x.pid)}" aria-label="${n} من 5">★</button>`).join('')}</span>`}</div>`).join('')}</div>` : '';
      return `<div class="box" style="margin-top:10px"><b dir="ltr">${esc(t.no)}</b> · <bdi>${esc(s ? s.name : '')}</bdi><br>الحالة: <b>${esc(STATUSES[t.status] || STATUSES.new)}</b>${readyText(t.ready) && !['done', 'cancelled'].includes(t.status) ? `<br>يكون جاهز: <b>${esc(readyText(t.ready))}</b>` : ''}${t.at ? `<br><small>آخر تحديث: ${esc(new Date(t.at.seconds * 1000).toLocaleString('ar-OM'))}</small>` : ''}${rate}</div>`;
    }).join('') + (notifyOk() ? `<div class="acts" style="margin-top:12px"><button type="button" class="alt" data-watch="${ph}">${watching === trackPhone(ph) ? 'التنبيهات شغالة لطلباتك ✓' : 'نبهني لما تتغير حالة طلبي'}</button></div><p class="note"><small>التنبيه يوصلك والموقع مفتوح في الجوال، حتى لو كنت في تطبيق ثاني.</small></p>` : '');
  } catch (e) { console.warn(e); msg.textContent = e.code === 'permission-denied' ? 'متابعة الطلب للحين ما اشتغلت في الموقع. تواصل مع المحل.' : 'ما قدرنا نجيب حالة الطلب، حاول مرة ثانية.'; }
}
// تنبيه المشتري لما تتغير حالة طلبه (والموقع مفتوح)
let watching = null, watchUnsub = null;
async function watchOrders(ph, btn) {
  const r = await notifyEnable();
  if (r !== 'granted') { btn.textContent = 'التنبيهات مقفلة من المتصفح'; return; }
  const key = trackPhone(ph); if (watchUnsub) watchUnsub();
  let first = true; watching = key;
  watchUnsub = fs.onSnapshot(fs.collection(db, 'track', key, 'o'), snap => {
    if (!first) snap.docChanges().forEach(ch => {
      const t = ch.doc.data();
      if (ch.type === 'modified') notify(`طلبك ${t.no}`, `صار: ${STATUSES[t.status] || ''}${readyText(t.ready) && !['done', 'cancelled'].includes(t.status) ? ' · يكون جاهز ' + readyText(t.ready) : ''}`, './?track=1', 'track-' + t.no);
    });
    first = false;
  }, e => console.warn(e));
  btn.textContent = 'التنبيهات شغالة لطلباتك ✓';
  notify('التنبيهات شغالة ✓', 'بيجيك تنبيه لما تتغير حالة طلبك.', './?track=1', 'test');
}

// التقييم: نجمة من 1 لـ 5 لكل طبق، مرة وحدة لكل طلب
const ratedKey = 'luqma-rated';
const rated = (oid, p) => (JSON.parse(localStorage.getItem(ratedKey) || '[]')).includes(oid + '/' + p);
async function rateDish(btn) {
  const { oid, pid: p } = btn.dataset, n = Number(btn.dataset.rate), row = btn.closest('.rrow');
  row.querySelectorAll('button').forEach(b => b.disabled = true);
  const done = msg => { const l = JSON.parse(localStorage.getItem(ratedKey) || '[]'); l.push(oid + '/' + p); localStorage.setItem(ratedKey, JSON.stringify(l.slice(-200))); row.lastElementChild.outerHTML = `<span>${msg}</span>`; delete stars[p]; };
  try { await fs.setDoc(fs.doc(db, 'ratings', p, 'r', oid), { s: n, at: fs.serverTimestamp() }); done('شكرًا على تقييمك ✓'); loadStars(); }
  catch (e) { console.warn(e); if (e.code === 'permission-denied') done('قيّمت هذا الطبق من قبل، أو التقييم للحين ما اشتغل'); else row.querySelectorAll('button').forEach(b => b.disabled = false); }
}
// متوسط النجوم تحت كل طبق
var stars = {}, starsBusy = false;
async function loadStars() {
  if (!stars || !db || starsBusy || !fs.getAggregateFromServer) return;
  const ids = [...document.querySelectorAll('[data-stars]')].map(e => e.dataset.stars).filter(id => !(id in stars));
  if (!ids.length) return;
  starsBusy = true;
  await Promise.all([...new Set(ids)].map(async id => {
    try { const a = await fs.getAggregateFromServer(fs.collection(db, 'ratings', id, 'r'), { n: fs.count(), a: fs.average('s') }); stars[id] = a.data(); }
    catch (e) { stars[id] = { n: 0 }; }
  }));
  starsBusy = false;
  paintStars();
}
function paintStars() {
  if (!stars) return;
  document.querySelectorAll('[data-stars]').forEach(e => {
    const r = stars[e.dataset.stars];
    e.textContent = r && r.n ? `★ ${Number(r.a).toFixed(1)} (${r.n} ${r.n === 1 ? 'تقييم' : r.n === 2 ? 'تقييمين' : r.n <= 10 ? 'تقييمات' : 'تقييم'})` : '';
  });
}
document.getElementById('trackBtn').onclick = () => { drawTrack(); dlg.showModal(); };
if (new URLSearchParams(location.search).has('track')) { drawTrack(); dlg.showModal(); }
document.getElementById('closeCart').onclick = () => dlg.close();

render();
initFirebase().catch(e => { console.warn('firebase', e); waitOver = true; render(); });
