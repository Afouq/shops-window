import { shops, pid, omr, esc, STATUSES, trackPhone, readyText, notifyOk, notifyEnable, notify, applyShopInfo, BUILTIN, PREFIX } from './menu.js?v=46';
import { SHOPS, firebaseConfig, firebaseReady, ADMIN_EMAILS, validEmail } from './config.js?v=43';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const $ = id => document.getElementById(id);
let auth, db, A, F, me = null, isAdmin = false, isOwner = false, myShop = null, cur = null, unsub = [];

if (!firebaseReady) { $('notReady').hidden = false; }
else init().catch(e => { console.error(e); $('notReady').hidden = false; });

async function init() {
  const { initializeApp } = await import(FB + 'firebase-app.js');
  A = await import(FB + 'firebase-auth.js');
  F = await import(FB + 'firebase-firestore.js');
  const app = initializeApp(firebaseConfig);
  auth = A.getAuth(app); db = F.getFirestore(app);
  A.onAuthStateChanged(auth, onUser);

  $('lf').addEventListener('submit', async e => {
    e.preventDefault(); $('lmsg').textContent = '';
    try { await A.signInWithEmailAndPassword(auth, $('le').value.trim(), $('lp').value); }
    catch (er) { $('lmsg').textContent = 'الإيميل أو كلمة المرور غلط.'; }
  });
  $('signup').onclick = async () => {
    $('lmsg').textContent = '';
    if (!$('le').value || $('lp').value.length < 6) return $('lmsg').textContent = 'اكتب الإيميل وكلمة مرور 6 أحرف أو أكثر، وبعدها اضغط هنا.';
    try { await A.createUserWithEmailAndPassword(auth, $('le').value.trim(), $('lp').value); }
    catch (er) { $('lmsg').textContent = er.code === 'auth/email-already-in-use' ? 'هذا الإيميل عنده حساب، اضغط دخول.' : 'ما قدرنا نسوي الحساب.'; }
  };
  $('forgot').onclick = async () => {
    if (!$('le').value) return $('lmsg').textContent = 'اكتب إيميلك أول.';
    try { await A.sendPasswordResetEmail(auth, $('le').value.trim()); $('lmsg').textContent = 'أرسلنا رابط تغيير كلمة المرور لإيميلك.'; }
    catch (er) { $('lmsg').textContent = 'ما قدرنا نرسل الرابط.'; }
  };
  $('google').onclick = async () => {
    $('lmsg').textContent = '';
    try { await A.signInWithPopup(auth, new A.GoogleAuthProvider()); }
    catch (er) {
      if (er.code === 'auth/popup-blocked' || er.code === 'auth/operation-not-supported-in-this-environment') A.signInWithRedirect(auth, new A.GoogleAuthProvider());
      else if (er.code !== 'auth/popup-closed-by-user' && er.code !== 'auth/cancelled-popup-request') $('lmsg').textContent = 'ما قدرنا ندخل بحساب Google.';
    }
  };
  $('out').onclick = () => A.signOut(auth);
  $('bigClose').onclick = () => $('big').close();
}

async function onUser(u) {
  unsub.forEach(f => f()); unsub = [];
  me = u; $('out').hidden = !u; $('who').textContent = u ? u.email : '';
  ['login', 'noRole', 'dash'].forEach(id => $(id).hidden = true);
  if (!u) { $('login').hidden = false; return; }
  // المسؤولة الأساسية ثابتة في القواعد، والمسؤولين الإضافيين تضيفهم هي من اللوحة (admins/{إيميل})
  const em = (u.email || '').toLowerCase();
  isOwner = ADMIN_EMAILS.map(x => x.toLowerCase()).includes(em);
  isAdmin = isOwner;
  if (!isAdmin && u.emailVerified) { try { isAdmin = (await F.getDoc(F.doc(db, 'admins', em))).exists(); } catch (e) {} }
  myShop = null;
  try { const sn = await F.getDocs(F.collection(db, 'shops')); const info = {}; sn.forEach(d => info[d.id] = d.data()); applyShopInfo(info); } catch (e) {}
  if (!isAdmin) {
    try { const r = await F.getDoc(F.doc(db, 'roles', u.email)); myShop = r.exists() ? r.data().shop : null; } catch (e) {}
    if (!myShop) { $('noRole').hidden = false; return; }
  }
  $('dash').hidden = false;
  $('adminBox').hidden = !isAdmin;
  const allowed = isAdmin ? shops : shops.filter(s => s.id === myShop && !s.collab);
  if (!allowed.length) { $('dash').hidden = true; $('noRole').hidden = false; return; }
  drawTabs(allowed);
  $('shopTabs').onclick = e => { const b = e.target.closest('button'); if (b) openShop(b.dataset.shop); };
  if (isAdmin) setupAdmin();
  openShop(allowed[0].id);
}

function drawTabs(list) {
  $('shopTabs').innerHTML = list.map(s => `<button type="button" class="alt" data-shop="${s.id}">${esc(s.name)}${s.hidden ? ' (مخفي)' : ''}</button>`).join('');
  document.querySelectorAll('#shopTabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.shop === cur));
}

let shopUnsub = [];
function openShop(sid) {
  shopUnsub.forEach(f => f()); shopUnsub = [];
  cur = sid;
  document.querySelectorAll('#shopTabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.shop === sid));
  const s = shops.find(x => x.id === sid);
  $('collabBox').hidden = !s.collab;
  if (s.collab) {
    shopUnsub.push(F.onSnapshot(F.doc(db, 'settings', 'collab'), d => { $('collabOn').checked = d.exists() && d.data().on === true; }));
    $('collabOn').onchange = async () => {
      try { await F.setDoc(F.doc(db, 'settings', 'collab'), { on: $('collabOn').checked }); $('cmsg').textContent = 'انحفظ ✓'; }
      catch (e) { $('cmsg').textContent = 'ما انحفظ.'; }
    };
  }

  // بيانات المحل
  shopUnsub.push(F.onSnapshot(F.doc(db, 'shops', sid), d => {
    const v = { ...SHOPS[sid], ...(d.exists() ? d.data() : {}) };
    $('se').value = v.email || ''; $('st').value = v.transfer || '';
    savedExtra = Array.isArray(v.emails) ? v.emails : [];
    const mute = Array.isArray(v.mute) ? v.mute : [];
    $('seGet').checked = !mute.includes((v.email || '').toLowerCase());
    $('seMore').innerHTML = ''; savedExtra.forEach(e => addEmailBox(e, !mute.includes(e)));
    $('seHint').textContent = sid === 'collab' ? 'اللي عليه صح «توصله الطلبات» يوصله إيميل بكل طلب تعاون جديد.' : 'كل إيميل هنا يقدر يدخل لوحة هذا المحل (بيانات المحل والمنيو والطلبات). واللي عليه صح «توصله الطلبات» يوصله إيميل بكل طلب جديد.';
    $('sDel').checked = v.delivery === true; $('delWrap').hidden = !$('sDel').checked; $('sFee').value = v.delivery === true ? (v.deliveryFee ?? 0) : ''; $('sDelNote').value = v.deliveryNote || '';
    $('sDel').onchange = () => { $('delWrap').hidden = !$('sDel').checked; };
    $('sIg').checked = v.igReceipt === true; $('igWrap').hidden = sid === 'collab';
    $('sName').value = v.name || s.name; $('sHandle').value = v.handle || s.handle || ''; $('sAbout').value = typeof v.about === 'string' ? v.about : (s.about || ''); $('sBio').value = (Array.isArray(v.bio) ? v.bio : (s.bio || [])).join('\n');
    $('emailWarn').hidden = validEmail(v.email);
    const t = s.theme || {}, hex = c => /^#[0-9a-fA-F]{6}$/.test(c || '');
    ['c1', 'c2', 'c3'].forEach(k => $('s' + k).value = hex(v[k]) ? v[k] : (t[k] || '#ffffff'));
    logoData = v.logo || null; showLogo();
    $('vOn').checked = v.vac === true; $('vFrom').value = v.vacFrom || ''; $('vTo').value = v.vacTo || ''; $('vMsg').value = v.vacMsg || '';
  }));
  $('vacWrap').hidden = sid === 'collab';
  // أكواد الخصم: coupons/{المحل}_{الكود}
  const kCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const todayK = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  let coupons = [];
  const drawCoupons = () => {
    $('kList').innerHTML = coupons.length ? coupons.sort((a, b) => a.code.localeCompare(b.code)).map(c => {
      const ended = (c.exp && c.exp < todayK()) || (c.maxUses && (c.used || 0) >= c.maxUses);
      return `<div class="kc"><span><b dir="ltr" class="${c.active === false || ended ? 'off' : ''}">${esc(c.code)}</b> · ${c.type === 'pct' ? `${c.value}%` : omr(c.value)}<br><small>استخدم ${c.used || 0}${c.maxUses ? ` من ${c.maxUses}` : ' مرة'}${c.exp ? ` · ينتهي بعد ${esc(c.exp)}` : ''}${c.minTotal ? ` · للطلب ${omr(c.minTotal)} أو أكثر` : ''}${ended ? ' · انتهى' : c.active === false ? ' · موقوف' : ''}</small></span>
        <span class="row" style="gap:6px"><button type="button" class="alt" data-ktoggle="${esc(c.code)}">${c.active === false ? 'شغّله' : 'أوقفه'}</button><button type="button" class="del" data-kdel="${esc(c.code)}">احذف</button></span></div>`;
    }).join('') : '<p>ما في أكواد للحين.</p>';
  };
  shopUnsub.push(F.onSnapshot(F.query(F.collection(db, 'coupons'), F.where('shop', '==', sid)), snap => {
    coupons = []; snap.forEach(d => coupons.push(d.data())); drawCoupons();
  }, e => { console.error(e); $('kList').innerHTML = '<p>ما قدرنا نجيب الأكواد. تأكدي إن القواعد الجديدة منشورة.</p>'; }));
  $('kf').onsubmit = async e => {
    e.preventDefault();
    const code = kCode($('kCode').value), type = $('kType').value, value = Number($('kVal').value), exp = $('kExp').value;
    const maxUses = $('kMax').value ? Math.floor(Number($('kMax').value)) : 0, minTotal = $('kMin').value ? Number($('kMin').value) : 0;
    $('kCode').value = code;
    if (code.length < 3) return $('kmsg').textContent = 'الكود لازم 3 حروف أو أرقام على الأقل.';
    if (!(value > 0) || (type === 'pct' && value > 100)) return $('kmsg').textContent = type === 'pct' ? 'النسبة لازم من 1 لين 100.' : 'اكتبي مبلغ الخصم.';
    if (exp && exp < todayK()) return $('kmsg').textContent = 'تاريخ الانتهاء لازم يكون اليوم أو بعده.';
    if (coupons.some(c => c.code === code)) return $('kmsg').textContent = 'هذا الكود موجود، احذفيه أول أو اختاري كود ثاني.';
    try {
      await F.setDoc(F.doc(db, 'coupons', sid + '_' + code), { shop: sid, code, type, value: Math.round(value * 1000) / 1000, exp: exp || '', expTs: exp ? F.Timestamp.fromDate(new Date(exp + 'T23:59:59+04:00')) : null, maxUses, minTotal: Math.round(minTotal * 1000) / 1000, used: 0, active: true });
      $('kmsg').textContent = `انضاف الكود ${code} ✓`; $('kf').reset();
    } catch (er) { console.error(er); $('kmsg').textContent = 'ما انحفظ. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'; }
  };
  $('kList').onclick = async e => {
    const tg = e.target.closest('[data-ktoggle]'), dl = e.target.closest('[data-kdel]');
    try {
      if (tg) { const c = coupons.find(x => x.code === tg.dataset.ktoggle); await F.updateDoc(F.doc(db, 'coupons', sid + '_' + c.code), { active: c.active === false }); }
      if (dl && confirm(`تحذفين الكود ${dl.dataset.kdel}؟`)) await F.deleteDoc(F.doc(db, 'coupons', sid + '_' + dl.dataset.kdel));
    } catch (er) { console.error(er); alert('ما انحفظ. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'); }
  };
  // وضع الإجازة
  $('vf').onsubmit = async e => {
    e.preventDefault();
    const on = $('vOn').checked, from = $('vFrom').value, to = $('vTo').value, msg = $('vMsg').value.trim().slice(0, 150);
    const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
    if (on && !to) return $('vmsg').textContent = 'اختاري يوم الرجوع.';
    if (on && to <= (from || today)) return $('vmsg').textContent = 'يوم الرجوع لازم يكون بعد يوم البداية.';
    const email = $('se').value.trim(), transfer = $('st').value.trim();
    if (!validEmail(email) || !transfer) return $('vmsg').textContent = 'احفظي بيانات المحل فوق أول (الإيميل ورقم التحويل).';
    const ts = d => d ? F.Timestamp.fromDate(new Date(d + 'T00:00:00+04:00')) : null;
    try {
      await F.setDoc(F.doc(db, 'shops', sid), { email, transfer, vac: on, vacFrom: from, vacTo: to, vacMsg: msg, vacFromTs: ts(from), vacToTs: ts(to) }, { merge: true });
      $('vmsg').textContent = on ? `انحفظ ✓ الطلبات متوقفة لين يوم ${to}.` : 'انحفظ ✓ المحل يستقبل الطلبات.';
    } catch (er) { console.error(er); $('vmsg').textContent = 'ما انحفظ. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'; }
  };
  let logoData = null;
  const showLogo = () => { const src = logoData || s.logo; $('slogo').hidden = !src; if (src) $('slogo').src = src; $('slogoRm').hidden = !logoData; };
  $('slogoIn').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    $('smsg').textContent = 'جاري تجهيز الشعار...';
    try { logoData = await logoImg(f); showLogo(); $('smsg').textContent = 'اضغط «احفظ» عشان ينحفظ الشعار.'; }
    catch (er) { $('smsg').textContent = 'الصورة كبيرة أو ما تنقرا، جرب صورة ثانية.'; }
  };
  $('slogoRm').onclick = () => { logoData = null; showLogo(); $('smsg').textContent = 'اضغط «احفظ» عشان ينشال الشعار.'; };
  $('sf').onsubmit = async e => {
    e.preventDefault();
    const email = $('se').value.trim(), transfer = $('st').value.trim();
    if (!validEmail(email)) return $('smsg').textContent = 'اكتب إيميل صحيح.';
    const emails = [...$('seMore').querySelectorAll('input[type=email]')].map(i => i.value.trim().toLowerCase()).filter(Boolean);
    if (emails.some(e => !validEmail(e))) return $('smsg').textContent = 'في إيميل إضافي مكتوب غلط، صححيه أو احذفيه.';
    const extra = [...new Set(emails)].filter(e => e !== email.toLowerCase()).slice(0, 4);
    // الإيميلات اللي البائعة شالت منها «توصله الطلبات»
    const mute = [...(!$('seGet').checked ? [email.toLowerCase()] : []), ...[...$('seMore').children].filter(d => !d.querySelector('input[type=checkbox]').checked).map(d => d.querySelector('input[type=email]').value.trim().toLowerCase()).filter(e => extra.includes(e))];
    if (!transfer) return $('smsg').textContent = 'اكتب رقم التحويل.';
    const name = $('sName').value.trim().slice(0, 40), handle = $('sHandle').value.trim().replace(/^@/, '').slice(0, 30), about = $('sAbout').value.trim().slice(0, 100);
    const bio = $('sBio').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4).map(x => x.slice(0, 80));
    if (!name) return $('smsg').textContent = 'اكتبي اسم المحل.';
    const delivery = $('sDel').checked, deliveryFee = Math.round((Number($('sFee').value) || 0) * 1000) / 1000, deliveryNote = $('sDelNote').value.trim().slice(0, 100);
    if (delivery && !(deliveryFee >= 0 && deliveryFee <= 50)) return $('smsg').textContent = 'رسوم التوصيل لازم تكون من 0 إلى 50 ريال.';
    if (handle && !/^[A-Za-z0-9._]+$/.test(handle)) return $('smsg').textContent = 'حساب انستجرام فيه حروف إنجليزية وأرقام ونقطة و _ بس.';
    try {
      await F.setDoc(F.doc(db, 'shops', sid), { email, transfer, logo: logoData, c1: $('sc1').value, c2: $('sc2').value, c3: $('sc3').value, name, handle, about, bio, emails: extra, mute, delivery, deliveryFee: delivery ? deliveryFee : 0, deliveryNote, igReceipt: sid !== 'collab' && $('sIg').checked && !!(handle || s.handle) }, { merge: true });
      const note = sid === 'collab' ? '' : await syncAccess(sid, savedExtra, extra);
      $('smsg').textContent = 'انحفظ ✓' + note;
    }
    catch (er) { $('smsg').textContent = 'ما انحفظ. تأكد إن حسابك مربوط بهذا المحل، وإن قواعد قاعدة البيانات الجديدة منشورة.'; }
  };

  // المنيو: الأطباق في Firestore (dishes)، وأول مرة تنسخ من المنيو الأصلي
  let dishes = [], dirty = new Set(), seeded = false;
  const drawProds = () => {
    if (!dishes.length && s.products.length && !seeded) { $('prods').innerHTML = '<p>جاري تجهيز المنيو...</p>'; return; }
    $('prods').innerHTML = dishes.map((d, idx) => {
      const avail = d.available !== false, limit = !!d.limit, sold = !!d.soldOut || (limit && (d.qty ?? 0) <= 0);
      const tag = !avail ? '<span class="tag off">غير متوفر اليوم</span>' : sold ? '<span class="tag off">نفذ</span>' : limit ? `<span class="tag">باقي ${d.qty}</span>` : '<span class="tag">متوفر</span>';
      return `<div class="prod" data-id="${esc(d.id)}">
        <div><img src="${d.img ? esc(d.img) : ''}" alt="" ${d.img ? '' : 'style="background:var(--sun)"'}><label class="sw" style="margin:6px 0 0;font-size:14px;cursor:pointer">📷 صورة<input type="file" accept="image/*" data-photo="1" hidden></label></div>
        <div>
          <h3>${esc(d.name)} ${tag}</h3>
          <label>اسم الطبق</label><input type="text" data-f="name" value="${esc(d.name)}" maxlength="80">
          <label>وصف قصير (اختياري)</label><input type="text" data-f="note" value="${esc(d.note || '')}" maxlength="120">
          <label>الأحجام والأسعار (بالريال)</label>
          <div data-sizes="1">${(d.v || []).map(v => sizeRow(v)).join('')}</div>
          <button type="button" class="alt" data-addsize="1">+ حجم</button>
          ${(() => { const k = splitOpts(d); return `
          <label>إلزامي: مكونات الطبق، ما يختارها المشتري وتطلع له «يحتوي هذا الطبق على» (بينها فاصلة)</label>
          <input type="text" data-has="1" placeholder="مثل باني بوري، ورق عنب" value="${esc(k.has.join('، '))}">
          <label>ليس إلزامي: المشتري يختار منها اللي يبي أو ما يختار شي (بينها فاصلة)</label>
          <input type="text" data-opt="1" placeholder="مثل رمان، بطاطس عمان" value="${esc(k.opt.join('، '))}">
          <label>إلزامي باختيار: المشتري لازم يختار من خيارين أو أكثر. حدد كم يختار، ولو تبي يقدر يزيد اكتب سعر كل خيار زيادة</label>
          <div data-groups="1">${k.pick.map(g => groupRow(g)).join('')}</div>
          <button type="button" class="alt" data-addgroup="1">+ إلزامي باختيار (مثل الصوص)</button>`; })()}
          <label>إضافات بسعر (اختياري)</label>
          <div data-extras="1">${(d.x || []).map(x => extraRow(x)).join('')}</div>
          <button type="button" class="alt" data-addextra="1">+ إضافة بسعر</button>
          <div class="row" style="margin-top:10px"><button type="button" data-save="1">احفظ التعديلات</button><span class="msg" data-msg="1"></span></div>
          <hr style="border:0;border-top:1px dashed var(--line);margin:12px 0">
          <label class="sw"><input type="checkbox" data-k="available" ${avail ? 'checked' : ''}>متوفر اليوم</label>
          <label class="sw"><input type="checkbox" data-k="limit" ${limit ? 'checked' : ''}>كمية محددة</label>
          <span ${limit ? '' : 'hidden'}><input class="qty" type="number" min="0" step="1" data-k="qty" value="${d.qty ?? 0}" aria-label="الكمية"></span>
          <div class="row" style="margin-top:6px">${d.soldOut ? '<button type="button" class="alt" data-sold="0">رجّعه متوفر</button>' : '<button type="button" class="red" data-sold="1">نفذ</button>'}
            <button type="button" class="alt" data-move="-1" ${idx ? '' : 'disabled'} aria-label="لفوق">↑</button><button type="button" class="alt" data-move="1" ${idx < dishes.length - 1 ? '' : 'disabled'} aria-label="لتحت">↓</button>
            <button type="button" class="alt" data-del="1">احذف الطبق</button></div>
        </div></div>`;
    }).join('') + '<div class="row" style="padding-top:14px;border-top:1px solid var(--line)"><button type="button" data-new="1">+ أضف طبق جديد</button></div>';
  };
  const sizeRow = v => `<div class="row" data-size="1" data-l="${esc(v.l || '')}" data-p0="${v.p ?? ''}" style="margin:4px 0"><input type="text" data-st="1" placeholder="الحجم (مثل صغير)" value="${esc(v.t || '')}" style="flex:2 1 140px"><input type="number" data-sp="1" min="0" step="0.001" placeholder="السعر" value="${v.p ?? ''}" style="flex:1 1 90px"><button type="button" class="alt" data-rm="1" aria-label="احذف">×</button></div>`;
  const extraRow = x => `<div class="row" data-extra="1" style="margin:4px 0"><input type="text" data-xt="1" placeholder="الإضافة (مثل صوص زيادة)" value="${esc(x.t || '')}" style="flex:2 1 140px"><input type="number" data-xp="1" min="0" step="0.001" placeholder="السعر" value="${x.p ?? ''}" style="flex:1 1 90px"><button type="button" class="alt" data-rm="1" aria-label="احذف">×</button></div>`;
  const groupRow = g => `<div class="row" data-group="1" style="margin:4px 0"><input type="text" data-gt="1" placeholder="العنوان (مثل الصوص)" value="${esc(g.t || '')}" style="flex:1 1 120px"><input type="text" data-gi="1" placeholder="الخيارات، بينها فاصلة (مثل بستاشيو، شوكليت)" value="${esc((g.i || []).join('، '))}" style="flex:2 1 200px"><input type="number" data-gn="1" min="1" step="1" placeholder="كم يختار" title="كم خيار يختار المشتري" value="${g.n || 1}" style="flex:0 1 90px"><input type="number" data-gx="1" min="0" step="0.001" placeholder="سعر كل زيادة" title="لو تبي المشتري يقدر يختار أكثر، اكتب سعر كل خيار زيادة. فاضي يعني ما يقدر يزيد" value="${g.xp || ''}" style="flex:0 1 120px"><button type="button" class="alt" data-rm="1" aria-label="احذف">×</button></div>`;
  // تقسيم خيارات الطبق للخانات الثلاث (والأطباق القديمة: الإلزامي من المنيو الأصلي لو البائع ما حدده)
  const splitOpts = d => {
    const base = s.products.find((p, i) => pid(sid, i) === d.id);
    const has = [], opt = [], pick = [];
    (d.o || []).forEach(g => {
      const r = 'r' in g ? (g.r || []) : (((base?.o || []).find(b => b.t === g.t)?.r) || []);
      (g.i || []).forEach(x => { if (r.includes(x)) { if (!has.includes(x)) has.push(x); } });
      const free = (g.i || []).filter(x => !r.includes(x));
      if (g.one) { if (free.length) pick.push({ t: g.t, i: free, n: g.n, xp: g.xp }); }
      else free.forEach(x => { if (!opt.includes(x)) opt.push(x); });
    });
    return { has, opt, pick };
  };

  async function seed() {
    seeded = true;
    const batch = F.writeBatch(db);
    s.products.forEach((p, i) => batch.set(F.doc(db, 'dishes', pid(sid, i)), {
      shop: sid, order: i, name: p.name, note: p.note || '', img: p.img || null, v: p.v, o: p.o || [], x: [],
      available: true, limit: false, qty: 0, soldOut: false
    }));
    try { await batch.commit(); } catch (e) { console.error(e); $('prods').innerHTML = '<p>ما قدرنا نجهز المنيو. تأكدي إن القواعد الجديدة منشورة.</p>'; }
  }
  shopUnsub.push(F.onSnapshot(F.query(F.collection(db, 'dishes'), F.where('shop', '==', sid)), snap => {
    dishes = []; snap.forEach(d => dishes.push({ id: d.id, ...d.data() }));
    dishes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!dishes.length && !seeded && s.products.length) { seed(); return; }
    if (!dirty.size) drawProds();
  }, e => { console.error(e); $('prods').innerHTML = '<p>ما قدرنا نجيب المنيو. تأكدي إن القواعد الجديدة منشورة.</p>'; }));
  drawProds();

  const card = el => el.closest('.prod');
  const patch = async (id, data) => { try { await F.updateDoc(F.doc(db, 'dishes', id), data); return true; } catch (er) { console.error(er); alert('ما انحفظ التغيير. تأكد إن إيميلك مضاف كبائع لهذا المحل.'); return false; } };
  const collect = c => {
    const name = c.querySelector('[data-f=name]').value.trim();
    const note = c.querySelector('[data-f=note]').value.trim();
    const v = [...c.querySelectorAll('[data-size]')].map(r => {
      const t = r.querySelector('[data-st]').value.trim(), raw = r.querySelector('[data-sp]').value, pr = Math.round(parseFloat(raw) * 1000) / 1000;
      if (raw === '' || isNaN(pr) || pr < 0) return null;
      const keepL = r.dataset.l && String(pr) === String(parseFloat(r.dataset.p0));
      return { t, p: pr, l: keepL ? r.dataset.l : pr.toFixed(3) };
    });
    const list = el => el.value.split(/[،,]/).map(x => x.trim()).filter(Boolean);
    const has = list(c.querySelector('[data-has]')), opt = list(c.querySelector('[data-opt]')).filter(x => !has.includes(x));
    const o = [
      ...(has.length ? [{ t: 'مكونات الطبق', i: has, r: has }] : []),
      ...(opt.length ? [{ t: 'اختياراتك', i: opt, r: [] }] : []),
      ...[...c.querySelectorAll('[data-group]')].map(r => ({ t: r.querySelector('[data-gt]').value.trim(), i: list(r.querySelector('[data-gi]')), r: [], one: true, n: Math.max(1, Math.round(+r.querySelector('[data-gn]').value || 1)), xp: Math.max(0, Math.round((+r.querySelector('[data-gx]').value || 0) * 1000) / 1000) })).filter(g => g.t && g.i.length)
    ];
    const x = [...c.querySelectorAll('[data-extra]')].map(r => {
      const t = r.querySelector('[data-xt]').value.trim(), pr = Math.round(parseFloat(r.querySelector('[data-xp]').value) * 1000) / 1000;
      return t ? (isNaN(pr) || pr < 0 ? null : { t, p: pr }) : undefined;
    }).filter(e => e !== undefined);
    return { name, note, v, o, x };
  };

  $('prods').oninput = e => { const c = card(e.target); if (c && !e.target.dataset.k && !e.target.dataset.photo) dirty.add(c.dataset.id); };
  $('prods').onchange = async e => {
    const t = e.target, c = card(t); if (!c) return;
    const id = c.dataset.id;
    if (t.dataset.photo) {
      const f = t.files[0]; if (!f) return;
      const msg = c.querySelector('[data-msg]'); msg.textContent = 'جاري رفع الصورة...';
      t.value = '';
      let url;
      try { url = await shrink(f, 600, 180000); }
      catch (er) { msg.textContent = 'ما قدرنا نقرا الصورة. جرب صورة ثانية بصيغة JPG أو PNG، أو صوّر الشاشة وارفعها.'; return; }
      if (await patch(id, { img: url })) {
        const im = c.querySelector('.prod > div > img'); if (im) { im.src = url; im.removeAttribute('style'); }
        msg.textContent = 'انحفظت الصورة ✓ وتغيّرت في الموقع';
      } else msg.textContent = 'ما انحفظت الصورة.';
      return;
    }
    if (!t.dataset.k) return;
    if (t.dataset.k === 'qty') patch(id, { qty: Math.max(0, parseInt(t.value || '0', 10) || 0), soldOut: false });
    else patch(id, { [t.dataset.k]: t.checked });
  };
  $('prods').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.new) {
      const order = dishes.length ? Math.max(...dishes.map(d => d.order ?? 0)) + 1 : 0;
      try { await F.setDoc(F.doc(F.collection(db, 'dishes')), { shop: sid, order, name: 'طبق جديد', note: '', img: null, v: [{ t: '', p: 0, l: '0.000' }], o: [], x: [], available: false, limit: false, qty: 0, soldOut: false }); }
      catch (er) { alert('ما قدرنا نضيف الطبق.'); }
      return;
    }
    const c = card(b); if (!c) return;
    const id = c.dataset.id, d = dishes.find(x => x.id === id);
    if (b.dataset.addsize) { c.querySelector('[data-sizes]').insertAdjacentHTML('beforeend', sizeRow({})); dirty.add(id); }
    else if (b.dataset.addextra) { c.querySelector('[data-extras]').insertAdjacentHTML('beforeend', extraRow({})); dirty.add(id); }
    else if (b.dataset.addgroup) { c.querySelector('[data-groups]').insertAdjacentHTML('beforeend', groupRow({})); dirty.add(id); }
    else if (b.dataset.rm) { b.parentElement.remove(); dirty.add(id); }
    else if (b.dataset.save) {
      const v = collect(c), msg = c.querySelector('[data-msg]');
      if (!v.name) return msg.textContent = 'اكتب اسم الطبق.';
      if (!v.v.length || v.v.includes(null)) return msg.textContent = 'كل حجم يحتاج سعر صحيح.';
      if (v.v.length > 1 && v.v.some(x => !x.t)) return msg.textContent = 'لما يكون في أكثر من حجم، اكتب اسم كل حجم.';
      if (v.x.includes(null)) return msg.textContent = 'كل إضافة تحتاج سعر صحيح.';
      try { await F.updateDoc(F.doc(db, 'dishes', id), v); dirty.delete(id); msg.textContent = 'انحفظ ✓'; if (!dirty.size) drawProds(); }
      catch (er) { console.error(er); msg.textContent = 'ما انحفظ.'; }
    }
    else if (b.dataset.sold) patch(id, { soldOut: b.dataset.sold === '1' });
    else if (b.dataset.del) {
      if (!confirm('تحذف «' + d.name + '» من المنيو؟')) return;
      try { await F.deleteDoc(F.doc(db, 'dishes', id)); dirty.delete(id); } catch (er) { alert('ما انحذف.'); }
    }
    else if (b.dataset.move) {
      const i = dishes.indexOf(d), j = i + +b.dataset.move, other = dishes[j]; if (!other) return;
      const batch = F.writeBatch(db);
      batch.update(F.doc(db, 'dishes', d.id), { order: other.order ?? j });
      batch.update(F.doc(db, 'dishes', other.id), { order: d.order ?? i });
      try { await batch.commit(); } catch (er) { alert('ما انحفظ الترتيب.'); }
    }
  };

  // الطلبات (والبائع يشوف طلبات التعاون بعد)
  const lists = {};
  // ملخص المبيعات: طلبات المحل نفسه، وطلبات التعاون في سطر لحالها
  const drawSales = () => {
    const now = new Date(), day = now.toDateString(), mon = now.getFullYear() + '-' + now.getMonth();
    const at = o => o.createdAt ? new Date(o.createdAt.seconds * 1000) : null;
    const sum = l => l.reduce((a, o) => a + (Number(o.total) || 0), 0);
    const own = lists[sid] || [];
    const today = own.filter(o => at(o)?.toDateString() === day);
    const month = own.filter(o => { const d = at(o); return d && d.getFullYear() + '-' + d.getMonth() === mon; });
    const top = {};
    month.forEach(o => (o.items || []).forEach(x => { const t = top[x.name] ||= { q: 0, m: 0 }; t.q += Number(x.q) || 0; t.m += (Number(x.p) || 0) * (Number(x.q) || 0); }));
    const best = Object.entries(top).sort((a, b) => b[1].q - a[1].q).slice(0, 5);
    const collab = sid !== 'collab' ? (lists.collab || []).filter(o => { const d = at(o); return d && d.getFullYear() + '-' + d.getMonth() === mon; }) : [];
    const card = (t, l) => `<div class="stat"><small>${t}</small><b>${omr(sum(l))}</b><br><small>${l.length} طلب</small></div>`;
    $('sales').innerHTML = own.length || collab.length ? `<div class="stats">${card('اليوم', today)}${card('هذا الشهر', month)}${card('من البداية', own)}</div>
      ${best.length ? `<b>أكثر الأطباق طلبًا هذا الشهر</b><ol class="top">${best.map(([n, t]) => `<li>${esc(n)}: ${t.q} · ${omr(t.m)}</li>`).join('')}</ol>` : '<p>ما في طلبات هذا الشهر للحين.</p>'}
      ${collab.length ? `<p>وطلبات التعاون هذا الشهر: ${collab.length} طلب بمجموع ${omr(sum(collab))} (مشتركة بين المحلين).</p>` : ''}
      <p><small>المبالغ من الطلبات اللي وصلت الموقع، وتشمل الطلبات اللي للحين ما تأكد دفعها.</small></p>` : '<p>ما في طلبات للحين.</p>';
    drawCust(own, at, day, mon);
  };
  // إحصائيات العملاء: من الطلبات نفسها، والزبون يتعرف برقم هاتفه
  let cp = 'month';
  const drawCust = (own, at, day, mon) => {
    if (!own.length) { $('cust').innerHTML = '<p>ما في طلبات للحين.</p>'; return; }
    const key = o => String(o.phone || '').replace(/\D/g, '').slice(-8);
    const inP = o => { const d = at(o); return cp === 'all' || (d && (cp === 'today' ? d.toDateString() === day : d.getFullYear() + '-' + d.getMonth() === mon)); };
    const first = {}, all = {};
    own.forEach(o => { const k = key(o), t = at(o)?.getTime() ?? 0; if (!k) return; all[k] = (all[k] || 0) + 1; if (first[k] == null || t < first[k].t) first[k] = { t, o }; });
    const per = {};
    own.filter(inP).forEach(o => { const k = key(o); if (!k) return; const r = per[k] ||= { n: 0, m: 0, name: String(o.name || '').trim().split(/\s+/)[0] }; r.n++; r.m += Number(o.total) || 0; });
    const ks = Object.keys(per), nw = ks.filter(k => inP(first[k].o)).length, ret = ks.filter(k => all[k] > 1).length;
    const top = ks.map(k => [k, per[k]]).sort((a, b) => b[1].n - a[1].n || b[1].m - a[1].m).slice(0, 5);
    const lbl = { today: 'اليوم', month: 'هذا الشهر', all: 'من البداية' };
    const stat = (t, v, n) => `<div class="stat"><small>${t}</small><b>${v}</b>${n ? `<br><small>${n}</small>` : ''}</div>`;
    $('cust').innerHTML = `<div class="cp" role="group" aria-label="الفترة">${Object.entries(lbl).map(([k, v]) => `<button type="button" class="alt" data-cp="${k}" aria-pressed="${cp === k}">${v}</button>`).join('')}</div>
      ${ks.length ? `<div class="stats">${stat('العملاء', ks.length)}${stat('عملاء جدد', nw, 'أول طلب لهم في هذه الفترة')}${stat('عملاء رجعوا', ret, 'طلبوا أكثر من مرة')}${stat('نسبة الرجوع', Math.round(ret / ks.length * 100) + '%')}</div>
      <b>أكثر العملاء طلبًا (${lbl[cp]})</b><ol class="top">${top.map(([k, r]) => `<li>${esc(r.name || 'زبون')} <span dir="ltr">••••${esc(k.slice(-3))}</span>: ${r.n} ${r.n === 1 ? 'طلب' : r.n === 2 ? 'طلبين' : 'طلبات'} · ${omr(r.m)}</li>`).join('')}</ol>` : `<p>ما في طلبات ${lbl[cp]}.</p>`}
      <p><small>الحساب من طلبات محلك بس، والزبون يتعرف برقم هاتفه. يطلع الاسم الأول وآخر 3 أرقام بس.</small></p>`;
  };
  const paintNotif = () => {
    const on = localStorage.getItem('luqma-notify') === '1' && notifyOk() && Notification.permission === 'granted';
    $('notifBtn').textContent = on ? 'التنبيهات شغالة (اضغطي لإيقافها)' : 'شغّلي تنبيهات الطلبات';
    if (!notifyOk()) { $('notifBtn').disabled = true; $('notifNote').textContent = 'هذا المتصفح ما يدعم التنبيهات. في الآيفون تشتغل بعد إضافة الموقع للشاشة الرئيسية.'; }
  };
  paintNotif();
  $('notifBtn').onclick = async () => {
    if (localStorage.getItem('luqma-notify') === '1' && Notification.permission === 'granted') { localStorage.removeItem('luqma-notify'); return paintNotif(); }
    const r = await notifyEnable();
    if (r === 'granted') { localStorage.setItem('luqma-notify', '1'); notify('التنبيهات شغالة ✓', 'بيجيك تنبيه بكل طلب جديد والصفحة مفتوحة.', 'seller.html', 'test'); }
    else $('notifNote').textContent = 'التنبيهات مقفلة من المتصفح. افتحيها من إعدادات الموقع في المتصفح.';
    paintNotif();
  };
  $('cust').onclick = e => { const b = e.target.closest('[data-cp]'); if (b) { cp = b.dataset.cp; drawOrders(); } };
  // اختيار الساعة بنظام 12 ساعة مع AM / PM، ويتخزن 16:00
  const tpick = (attr, val) => {
    const m = /^(\d{2}):(\d{2})$/.exec(val || ''), h = m ? +m[1] : null, mi = m ? m[2] : '00';
    const h12 = h == null ? '' : String(h % 12 || 12), ap = h != null && h >= 12 ? 'PM' : 'AM';
    const mins = [...new Set(['00', '15', '30', '45', mi])].sort();
    return `<span class="tp" ${attr}><select data-th aria-label="الساعة"><option value="">--</option>${Array.from({ length: 12 }, (_, i) => String(i + 1)).map(x => `<option ${x === h12 ? 'selected' : ''}>${x}</option>`).join('')}</select>:<select data-tm aria-label="الدقايق">${mins.map(x => `<option ${x === mi ? 'selected' : ''}>${x}</option>`).join('')}</select><select data-tp aria-label="صباحًا أو مساءً">${['AM', 'PM'].map(x => `<option ${x === ap ? 'selected' : ''}>${x}</option>`).join('')}</select></span>`;
  };
  const tval = wrap => {
    const h = wrap.querySelector('[data-th]').value; if (!h) return '';
    let n = +h % 12; if (wrap.querySelector('[data-tp]').value === 'PM') n += 12;
    return String(n).padStart(2, '0') + ':' + wrap.querySelector('[data-tm]').value;
  };
  const picked = new Set();
  let bulkNote = '';
  // البائعة تحذف طلبات محلها، والمسؤولة تحذف الكل (طلبات التعاون للمسؤولة بس)
  const canDel = o => isAdmin || (o.shop === sid && o.shop !== 'collab');
  // الحذف نهائي: الطلب ووثيقة المتابعة وتقييماته
  const delOrders = async l => {
    for (let k = 0; k < l.length; k += 80) {
      const b = F.writeBatch(db);
      l.slice(k, k + 80).forEach(o => {
        (o.pids || []).forEach(p => b.delete(F.doc(db, 'ratings', p, 'r', o.id)));
        if (o.phone && o.no) b.delete(F.doc(db, 'track', trackPhone(o.phone), 'o', o.no));
        b.delete(F.doc(db, 'orders', o.id));
      });
      await b.commit();
    }
  };
  // طلب «وصل الطلب» من أكثر من ساعتين وما تغيّرت حالته
  const isStale = o => (o.status || 'new') === 'new' && o.createdAt && Date.now() - o.createdAt.seconds * 1000 > 2 * 3600e3;
  const reminded = new Set(JSON.parse(sessionStorage.getItem('luqma-reminded') || '[]'));
  const remind = () => {
    if (localStorage.getItem('luqma-notify') !== '1') return;
    const l = (lists[sid] || []).filter(o => isStale(o) && !reminded.has(o.id)); if (!l.length) return;
    l.forEach(o => reminded.add(o.id)); sessionStorage.setItem('luqma-reminded', JSON.stringify([...reminded]));
    notify('طلبات تنتظر تحديث', `${l.length} ${l.length === 1 ? 'طلب' : l.length === 2 ? 'طلبين' : 'طلبات'} حالتها «وصل الطلب» من أكثر من ساعتين.`, 'seller.html', 'stale');
  };
  shopUnsub.push(() => clearInterval(remindT));
  const remindT = setInterval(() => { remind(); drawOrders(); }, 10 * 60e3);
  const drawOrders = () => {
    drawSales();
    remind();
    const list = Object.values(lists).flat();
    list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    const day = new Date().toDateString();
    const bar = list.length ? `<div class="bulk"><b>تغيير أكثر من طلب مرة وحدة</b>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><button type="button" class="alt" data-pickall="today">اختار طلبات اليوم</button><button type="button" class="alt" data-pickall="all">اختار الكل</button><button type="button" class="alt" data-pickall="none">شيل الاختيار</button></div>
      <div class="row" style="gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap"><span>المختارة (<b id="pickN">${picked.size}</b>) تصير:</span><select id="bulkSt"><option value="">بدون تغيير الحالة</option>${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${k === 'ready' ? 'selected' : ''}>${v}</option>`).join('')}</select><span>ويكون جاهز الساعة</span>${tpick('id="bulkRd"', '')}<button type="button" id="bulkGo">غيّر</button></div><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="del" id="bulkDel">احذف المختارة</button><span class="msg" id="bulkMsg">${esc(bulkNote)}</span></div></div>` : '';
    $('orders').innerHTML = list.length ? bar + list.map(o => `<div class="order">
      <div class="otop"><label class="pick"><input type="checkbox" data-pick="${esc(o.id)}" data-day="${o.createdAt && new Date(o.createdAt.seconds * 1000).toDateString() === day ? 1 : 0}" ${picked.has(o.id) ? 'checked' : ''}> اختيار</label>${canDel(o) ? `<button type="button" class="del" data-delone="${esc(o.id)}">احذف الطلب</button>` : ''}</div>
      <b>طلب <span dir="ltr">${esc(o.no)}</span></b>${isStale(o) ? ' <span class="stale">ينتظر تحديث</span>' : ''}${o.shop === 'collab' && sid !== 'collab' ? ' <span class="tag">تعاون</span>' : ''} · ${o.createdAt ? esc(new Date(o.createdAt.seconds * 1000).toLocaleString('ar-OM')) : ''}<br>
      ${esc(o.name)} · <a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a>${o.email ? ` · <span dir="ltr">${esc(o.email)}</span>` : ''}
      <ul>${(o.items || []).map(x => `<li>${x.q} × ${esc(x.name)}${x.vt ? ' (' + esc(x.vt) + ')' : ''}${x.opts?.length ? ' [' + esc(x.opts.join(' / ')) + ']' : ''} = ${omr(x.p * x.q)}</li>`).join('')}</ul>
      ${o.coupon ? `<small>كود الخصم <b dir="ltr">${esc(o.coupon)}</b>: −${omr(o.discount)} (قبل الخصم ${omr(o.subtotal)})</small><br>` : ''}
      ${o.fulfil === 'delivery' ? `<small><b>توصيل</b> (${omr(o.deliveryFee || 0)}): ${esc(o.address || '')}</small><br>` : o.fulfil === 'pickup' ? '<small>استلام من البيت</small><br>' : ''}
      <b>المجموع: ${omr(o.total)}</b> · ${o.pay === 'transfer' ? 'الإيصال مرفوع' : 'الإيصال في انستجرام'}
      <div class="row" style="margin-top:6px;align-items:center;gap:8px"><label for="st-${esc(o.id)}">حالة الطلب</label><select id="st-${esc(o.id)}" data-status="${esc(o.id)}" data-shop="${esc(o.shop)}" data-no="${esc(o.no)}" data-phone="${esc(o.phone)}">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${(o.status || 'new') === k ? 'selected' : ''}>${v}</option>`).join('')}</select><span>يكون جاهز الساعة</span>${tpick(`data-ready="${esc(o.id)}" id="rd-${esc(o.id)}"`, o.ready)}<span class="msg" data-smsg="${esc(o.id)}"></span></div>
      ${o.receipt ? `<img src="${o.receipt}" alt="إيصال الدفع" data-big="1">` : ''}
    </div>`).join('') : '<p>ما في طلبات للحين.</p>';
  };
  // تنبيه بالطلب الجديد (بعد أول تحميل)، وإذا الزبون طلب قبل
  const loaded = new Set(), seen = new Set();
  const watch = shopId => shopUnsub.push(F.onSnapshot(F.query(F.collection(db, 'orders'), F.where('shop', '==', shopId)), snap => {
    const prev = Object.values(lists).flat();
    lists[shopId] = []; snap.forEach(d => lists[shopId].push({ id: d.id, ...d.data() }));
    if (loaded.has(shopId) && localStorage.getItem('luqma-notify') === '1') snap.docChanges().forEach(ch => {
      if (ch.type !== 'added' || seen.has(ch.doc.id)) return;
      seen.add(ch.doc.id);
      const o = ch.doc.data(), k = String(o.phone || '').slice(-8), again = prev.some(x => String(x.phone || '').slice(-8) === k);
      notify(`طلب جديد ${o.no || ''}${shopId === 'collab' ? ' (تعاون)' : ''}`, `${String(o.name || '').split(' ')[0]} · ${omr(o.total)}${again ? ' · زبون رجع يطلب' : ''} · ينتظر التأكيد`, 'seller.html', 'order-' + ch.doc.id);
    });
    loaded.add(shopId);
    drawOrders();
  }, e => { console.error(e); if (shopId === sid) $('orders').innerHTML = '<p>ما قدرنا نجيب الطلبات.</p>'; }));
  watch(sid);
  // طلبات التعاون للمحلين الأصليين بس
  if (sid === 'cookiezu' || sid === 'rudsfork') watch('collab');
  // يغيّر الحالة و/أو وقت الجاهزية في الطلب وفي متابعة المشتري
  const setStatus = (b, o, patch) => {
    if (typeof patch === 'string') patch = { status: patch };
    b.update(F.doc(db, 'orders', o.id), patch);
    b.set(F.doc(db, 'track', trackPhone(o.phone), 'o', o.no), { no: o.no, shop: o.shop, status: patch.status || o.status || 'new', ...('ready' in patch ? { ready: patch.ready } : {}), at: F.serverTimestamp() }, { merge: true });
  };
  $('orders').onchange = async e => {
    const pk = e.target.closest('input[data-pick]');
    if (pk) { pk.checked ? picked.add(pk.dataset.pick) : picked.delete(pk.dataset.pick); $('pickN').textContent = picked.size; return; }
    if (e.target.closest('#bulkRd')) return;
    const rd = e.target.closest('.tp[data-ready]');
    if (rd) {
      const v = tval(rd);
      const m = $('orders').querySelector(`[data-smsg="${rd.dataset.ready}"]`); m.textContent = 'جاري الحفظ...';
      try { const b = F.writeBatch(db); setStatus(b, Object.values(lists).flat().find(o => o.id === rd.dataset.ready), { ready: v }); await b.commit(); m.textContent = v ? `انحفظ: ${readyText(v)} ✓` : 'انشال الوقت ✓'; }
      catch (er) { console.error(er); m.textContent = 'ما انحفظ. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'; }
      return;
    }
    const sel = e.target.closest('select[data-status]'); if (!sel) return;
    const m = $('orders').querySelector(`[data-smsg="${sel.dataset.status}"]`), status = sel.value;
    m.textContent = 'جاري الحفظ...';
    try {
      const b = F.writeBatch(db);
      setStatus(b, Object.values(lists).flat().find(o => o.id === sel.dataset.status), status);
      await b.commit(); m.textContent = 'انحفظ ✓';
    } catch (er) { console.error(er); m.textContent = 'ما انحفظ. تأكد إن قواعد قاعدة البيانات الجديدة منشورة.'; }
  };
  $('orders').onclick = async e => {
    const i = e.target.closest('img[data-big]'); if (i) { $('bigImg').src = i.src; $('big').showModal(); return; }
    const pa = e.target.closest('[data-pickall]');
    if (pa) {
      picked.clear();
      $('orders').querySelectorAll('input[data-pick]').forEach(c => { c.checked = pa.dataset.pickall === 'all' || (pa.dataset.pickall === 'today' && c.dataset.day === '1'); if (c.checked) picked.add(c.dataset.pick); });
      $('pickN').textContent = picked.size;
      if (pa.dataset.pickall === 'today' && !picked.size) $('bulkMsg').textContent = 'ما في طلبات اليوم.';
      return;
    }
    const d1 = e.target.closest('[data-delone]');
    if (d1) {
      const o = Object.values(lists).flat().find(x => x.id === d1.dataset.delone); if (!o) return;
      if (!confirm(`تحذفين الطلب ${o.no}؟ الحذف نهائي وما يرجع.`)) return;
      d1.disabled = true;
      try { await delOrders([o]); picked.delete(o.id); bulkNote = `انحذف الطلب ${o.no} ✓`; drawOrders(); }
      catch (er) { console.error(er); d1.disabled = false; alert('ما انحذف. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'); }
      return;
    }
    if (e.target.closest('#bulkDel')) {
      const all = Object.values(lists).flat(), sel = all.filter(o => picked.has(o.id));
      if (!sel.length) return $('bulkMsg').textContent = 'اختاري طلب واحد على الأقل.';
      const ok = sel.filter(canDel), skip = sel.length - ok.length;
      if (!ok.length) return $('bulkMsg').textContent = 'طلبات التعاون تحذفها المسؤولة بس.';
      if (!confirm(`تحذفين ${ok.length} ${ok.length === 1 ? 'طلب' : ok.length === 2 ? 'طلبين' : 'طلبات'}؟ الحذف نهائي وما يرجع.${skip ? `\n(${skip} من طلبات التعاون ما بتنحذف، تحذفها المسؤولة.)` : ''}`)) return;
      $('bulkMsg').textContent = 'جاري الحذف...';
      try { await delOrders(ok); ok.forEach(o => picked.delete(o.id)); bulkNote = `انحذف ${ok.length} ${ok.length === 1 ? 'طلب' : ok.length === 2 ? 'طلبين' : 'طلبات'} ✓`; drawOrders(); }
      catch (er) { console.error(er); $('bulkMsg').textContent = 'ما انحذف. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'; }
      return;
    }
    if (e.target.closest('#bulkGo')) {
      const all = Object.values(lists).flat(), sel = all.filter(o => picked.has(o.id)), status = $('bulkSt').value, ready = tval($('bulkRd'));
      if (!sel.length) return $('bulkMsg').textContent = 'اختاري طلب واحد على الأقل.';
      if (!status && !ready) return $('bulkMsg').textContent = 'اختاري حالة أو وقت.';
      const patch = { ...(status ? { status } : {}), ...(ready ? { ready } : {}) };
      $('bulkMsg').textContent = 'جاري الحفظ...';
      try {
        for (let k = 0; k < sel.length; k += 200) { const b = F.writeBatch(db); sel.slice(k, k + 200).forEach(o => setStatus(b, o, patch)); await b.commit(); }
        picked.clear(); bulkNote = `تغيّرت ${sel.length} طلبات${status ? ` إلى «${STATUSES[status]}»` : ''}${ready ? `، وتكون جاهزة ${readyText(ready)}` : ''} ✓`; drawOrders();
      } catch (er) { console.error(er); $('bulkMsg').textContent = 'ما انحفظ. تأكدي إن قواعد قاعدة البيانات الجديدة منشورة.'; }
    }
  };
}

// عداد الزوار للمسؤولين: اليوم والشهر والكل، وزيارات صفحة كل متجر
async function drawVisits() {
  const d = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10), m = d.slice(0, 7);
  const get = async id => { try { const x = await F.getDoc(F.doc(db, 'visits', id)); return x.exists() ? (x.data().n || 0) : 0; } catch (e) { return null; } };
  const [t, mo, all] = await Promise.all([get('d-' + d), get('m-' + m), get('total')]);
  if (t === null) { $('visitTop').innerHTML = '<p>العداد يشتغل بعد نشر القواعد الجديدة.</p>'; $('visitShops').innerHTML = ''; return; }
  const box = (k, v) => `<div style="flex:1 1 120px;border:2px solid var(--ink);border-radius:14px;padding:10px;text-align:center"><div style="font-size:26px;font-weight:800">${v}</div><small>${k}</small></div>`;
  $('visitTop').innerHTML = box('اليوم', t) + box('هذا الشهر', mo) + box('من البداية', all);
  const list = shops.filter(s => !s.collab), nums = await Promise.all(list.map(async s => [await get('s-' + s.id + '-' + m), await get('s-' + s.id)]));
  $('visitShops').innerHTML = '<b>زيارات صفحة كل متجر</b>' + list.map((s, k) => `<div class="row" style="border-top:1px solid var(--line);padding:6px 0"><span style="flex:1"><bdi>${esc(s.name)}</bdi></span><span>هذا الشهر ${nums[k][0] ?? 0} · من البداية ${nums[k][1] ?? 0}</span></div>`).join('');
}

function setupAdmin() {
  drawVisits(); $('visitRefresh').onclick = () => drawVisits();
  const fillShops = () => { const v = $('rs').value; $('rs').innerHTML = shops.filter(s => !s.collab).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join(''); if (v) $('rs').value = v; };
  fillShops();
  // المتاجر: تتحدث في اللوحة أول ما تنضاف أو تتغير
  unsub.push(F.onSnapshot(F.collection(db, 'shops'), snap => {
    const info = {}; snap.forEach(d => info[d.id] = d.data()); applyShopInfo(info);
    drawTabs(shops); fillShops();
    const mine = shops.filter(s => s.custom);
    $('shopList').innerHTML = mine.length ? mine.map(s => `<div class="row" style="border-top:1px solid var(--line);padding:8px 0;gap:8px;flex-wrap:wrap"><span style="flex:1 1 160px"><b><bdi>${esc(s.name)}</bdi></b> · <span dir="ltr">${esc(s.prefix)}-0001</span><br><a href="./?shop=${s.id}" target="_blank" rel="noopener" dir="ltr">?shop=${esc(s.id)}</a></span><label class="sw"><input type="checkbox" data-hide="${s.id}" ${s.hidden ? 'checked' : ''}>مخفي من الموقع</label></div>`).join('') : '<p>ما في متاجر مضافة للحين.</p>';
  }));
  $('shopList').onchange = async e => {
    const c = e.target.closest('input[data-hide]'); if (!c) return;
    try { await F.updateDoc(F.doc(db, 'shops', c.dataset.hide), { hidden: c.checked }); $('nmsg').textContent = 'انحفظ ✓'; }
    catch (er) { c.checked = !c.checked; $('nmsg').textContent = 'ما انحفظ. تأكدي إن القواعد الجديدة منشورة.'; }
  };
  $('nf').onsubmit = async e => {
    e.preventDefault();
    const name = $('nName').value.trim().slice(0, 40), id = $('nId').value.trim().toLowerCase(), prefix = $('nPre').value.trim().toUpperCase();
    const transfer = $('nTr').value.trim(), handle = $('nIg').value.trim().replace(/^@/, '');
    if (!name) return $('nmsg').textContent = 'اكتبي اسم المتجر.';
    if (!/^[a-z0-9]{3,20}$/.test(id)) return $('nmsg').textContent = 'رابط المتجر: من 3 إلى 20 حرف إنجليزي صغير أو رقم، بدون مسافات.';
    if (BUILTIN.includes(id) || shops.some(s => s.id === id)) return $('nmsg').textContent = 'هذا الرابط مستخدم، اختاري غيره.';
    if (!/^[A-Z]{1,3}$/.test(prefix)) return $('nmsg').textContent = 'حروف أرقام الطلبات: من حرف إلى 3 حروف إنجليزية.';
    if (Object.values(PREFIX).includes(prefix) || shops.some(s => s.prefix === prefix)) return $('nmsg').textContent = 'هذي الحروف لمتجر ثاني، اختاري غيرها.';
    if (!/^[0-9]{1,19}$/.test(transfer)) return $('nmsg').textContent = 'اكتبي رقم التحويل أرقام بس.';
    if (handle && !/^[A-Za-z0-9._]{1,30}$/.test(handle)) return $('nmsg').textContent = 'حساب انستجرام فيه حروف إنجليزية وأرقام ونقطة و _ بس.';
    $('nmsg').textContent = 'جاري الإضافة...';
    try {
      await F.setDoc(F.doc(db, 'shops', id), { custom: true, name, prefix, transfer, email: '', handle, created: F.serverTimestamp() });
      $('nmsg').textContent = `انضاف ✓ صفحته: afouq.github.io/luqma/?shop=${id} . أضيفي إيميل البائعة تحت تحت «البائعين»، وأطباقه من تبويبه فوق.`;
      $('nf').reset();
    } catch (er) { console.error(er); $('nmsg').textContent = 'ما انضاف. تأكدي إن القواعد الجديدة منشورة.'; }
  };

  // المسؤولين: المسؤولة الأساسية بس تضيف وتحذف
  $('admWrap').hidden = false;
  $('admForm').hidden = !isOwner;
  unsub.push(F.onSnapshot(F.collection(db, 'admins'), snap => {
    const rows = [ADMIN_EMAILS[0]]; snap.forEach(d => { if (!rows.includes(d.id)) rows.push(d.id); });
    $('admList').innerHTML = rows.map((e, k) => `<div class="row" style="border-top:1px solid var(--line);padding:8px 0"><span style="flex:1" dir="ltr">${esc(e)}</span>${k === 0 ? '<span>المسؤولة الأساسية</span>' : isOwner ? `<button type="button" class="alt" data-adel="${esc(e)}">احذف</button>` : ''}</div>`).join('');
  }, () => {}));
  $('admForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('admEmail').value.trim().toLowerCase();
    if (!validEmail(email)) return $('amsg').textContent = 'اكتبي إيميل صحيح.';
    if (ADMIN_EMAILS.map(x => x.toLowerCase()).includes(email)) return $('amsg').textContent = 'هذا إيميلش، وهو مسؤول من الأساس.';
    try { await F.setDoc(F.doc(db, 'admins', email), { at: F.serverTimestamp() }); $('amsg').textContent = 'انضاف ✓ يدخل بحساب Google بنفس الإيميل.'; $('admEmail').value = ''; }
    catch (er) { console.error(er); $('amsg').textContent = 'ما انضاف. تأكدي إن القواعد الجديدة منشورة.'; }
  };
  $('admList').onclick = async e => {
    const b = e.target.closest('button[data-adel]'); if (!b) return;
    if (!confirm('تشيلين ' + b.dataset.adel + ' من المسؤولين؟')) return;
    try { await F.deleteDoc(F.doc(db, 'admins', b.dataset.adel)); } catch (er) { $('amsg').textContent = 'ما انحذف.'; }
  };
  unsub.push(F.onSnapshot(F.collection(db, 'roles'), snap => {
    const rows = []; snap.forEach(d => rows.push([d.id, d.data().shop]));
    $('roles').innerHTML = rows.length ? rows.map(([e, s]) => `<div class="row" style="border-top:1px solid var(--line);padding:8px 0"><span style="flex:1" dir="ltr">${esc(e)}</span><span>${esc(shops.find(x => x.id === s)?.name || s)}</span><button type="button" class="alt" data-del="${esc(e)}">احذف</button></div>`).join('') : '<p>ما في بائعين للحين.</p>';
  }));
  $('rf').onsubmit = async e => {
    e.preventDefault();
    const email = $('re').value.trim().toLowerCase();
    if (!validEmail(email)) return $('rmsg').textContent = 'اكتبي إيميل صحيح.';
    try { await F.setDoc(F.doc(db, 'roles', email), { shop: $('rs').value }); $('rmsg').textContent = 'انضاف ✓'; $('re').value = ''; }
    catch (er) { $('rmsg').textContent = 'ما انضاف. تأكدي إن إيميلك مكتوب في القواعد.'; }
  };
  $('roles').onclick = async e => {
    const b = e.target.closest('button[data-del]'); if (!b) return;
    if (!confirm('تحذفين ' + b.dataset.del + '؟')) return;
    try { await F.deleteDoc(F.doc(db, 'roles', b.dataset.del)); } catch (er) {}
  };
}

// الشعار: نحافظ على وضوحه (PNG لو صغير، وإلا JPEG بجودة عالية)، أقصى 512 بكسل
function logoImg(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      // الشعار يطلع في دائرة: لو الصورة عريضة أو طويلة نكملها مربع بلون خلفيتها، عشان يطلع كامل
      let w = img.width, h = img.height, max = 512;
      const sq = Math.max(w, h) / Math.min(w, h) > 1.1, side0 = Math.round(Math.max(w, h) * (sq ? 1.18 : 1));
      const r = Math.min(1, max / side0); w = Math.round(w * r); h = Math.round(h * r);
      const side = Math.round(side0 * r), c = document.createElement('canvas');
      c.width = sq ? side : w; c.height = sq ? side : h;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
      if (sq) {
        const t = document.createElement('canvas'); t.width = 1; t.height = 1; const tx = t.getContext('2d');
        tx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1); const [cr, cg, cb, ca] = tx.getImageData(0, 0, 1, 1).data;
        x.fillStyle = ca < 20 ? '#ffffff' : `rgb(${cr},${cg},${cb})`; x.fillRect(0, 0, side, side);
        x.drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
      } else x.drawImage(img, 0, 0, w, h);
      let out = c.toDataURL('image/png');
      if (out.length > 300000) { let q = 0.95; out = c.toDataURL('image/jpeg', q); while (out.length > 300000 && q > 0.6) { q -= 0.05; out = c.toDataURL('image/jpeg', q); } }
      URL.revokeObjectURL(img.src);
      out.length > 350000 ? rej(new Error('big')) : res(out);
    };
    img.onerror = () => rej(new Error('img'));
    img.src = URL.createObjectURL(file);
  });
}

// الإيميلات الإضافية تدخل لوحة المحل نفسه: نضيف لها ربط بالمحل (roles)، ولما تنشال نشيله
let savedExtra = [];
async function syncAccess(sid, before, after) {
  const mine = (me.email || '').toLowerCase(), taken = [];
  // كل مرة تنحفظ نتأكد إن كل الإيميلات مربوطة (حتى اللي انضافت قبل هذي الميزة)
  for (const e of after) {
    try {
      if (isAdmin) { const r = await F.getDoc(F.doc(db, 'roles', e)); if (r.exists() && r.data().shop !== sid) { taken.push(e); continue; } if (r.exists()) continue; }
      await F.setDoc(F.doc(db, 'roles', e), { shop: sid });
    } catch (er) { if (!before.includes(e)) taken.push(e); }
  }
  for (const e of before.filter(x => !after.includes(x) && x !== mine)) {
    try { const r = isAdmin ? await F.getDoc(F.doc(db, 'roles', e)) : null; if (!r || (r.exists() && r.data().shop === sid)) await F.deleteDoc(F.doc(db, 'roles', e)); } catch (er) {}
  }
  return taken.length ? ` (هذي الإيميلات توصلها الطلبات، بس ما انربطت بلوحة المحل لأنها مربوطة من قبل: ${taken.join('، ')})` : '';
}

// إيميلات إضافية للطلبات
function addEmailBox(val, gets = true) {
  const box = $('seMore');
  if (box.children.length >= 4) return;
  const d = document.createElement('div'); d.className = 'row'; d.style.cssText = 'gap:8px;margin-top:8px;flex-wrap:wrap';
  d.innerHTML = `<input type="email" maxlength="100" dir="ltr" placeholder="name@gmail.com" style="flex:1 1 200px" aria-label="إيميل إضافي"><label class="sw"><input type="checkbox">توصله الطلبات</label><button type="button" class="alt" aria-label="احذف الإيميل">احذف</button>`;
  d.querySelector('input').value = typeof val === 'string' ? val : '';
  d.querySelector('input[type=checkbox]').checked = gets !== false;
  d.querySelector('button').onclick = () => { d.remove(); $('seAdd').hidden = false; };
  box.appendChild(d); $('seAdd').hidden = box.children.length >= 4;
  if (typeof val !== 'string') d.querySelector('input[type=email]').focus();
}
$('seAdd').onclick = () => addEmailBox(null, true);

// تصغير الصورة قبل حفظها في Firestore
function shrink(file, max, limit) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (Math.max(w, h) > max) { const r = max / Math.max(w, h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      let q = 0.8, out = c.toDataURL('image/jpeg', q);
      while (out.length > limit && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      URL.revokeObjectURL(img.src);
      out.length > limit * 1.5 ? rej(new Error('big')) : res(out);
    };
    img.onerror = () => rej(new Error('img'));
    img.src = URL.createObjectURL(file);
  });
}
