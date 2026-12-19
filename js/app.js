/* Student app (GitHub Pages). Server calls go only through rpc(). Text is inserted with textContent, never innerHTML. */
(function () {
  'use strict';

  var CFG = window.OC_CONFIG || {};
  var LS = window.localStorage;
  var GRACE_MS = 15000;          // same as the server
  var SAVE_EVERY_MS = 30000;
  var queue = OCOffline.createQueue(LS, 'oc_queue');
  var app = document.getElementById('app');
  var statusBar = document.getElementById('status');
  var timers = [];
  var flushing = false;
  var CONTENT = window.OCContent;
  var lang = LS.getItem('oc_lang') === 'en' ? 'en' : 'ar';   // content language; the app chrome stays Arabic
  var reRender = null;                                      // redraws the current screen after a language change

  // ---------- helpers ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }
  function render(nodes) { app.textContent = ''; nodes.forEach(function (n) { if (n) app.appendChild(n); }); }
  function card(kids, cls) { return el('div', { class: 'card ' + (cls || '') }, Array.isArray(kids) ? kids : [kids]); }
  function toast(msg, isErr) {
    var t = el('div', { class: 'toast' + (isErr ? ' err' : ''), role: 'status' }, [msg]);
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 4200);
  }
  function errText(e) { return (e && e.error) ? e.error : 'حدث خطأ غير متوقع'; }
  function jget(key, def) {
    try { var v = LS.getItem(key); return v === null ? def : JSON.parse(v); } catch (e) { return def; }
  }
  function jset(key, v) { LS.setItem(key, JSON.stringify(v)); }
  function token() { return LS.getItem('oc_token') || ''; }
  function attemptKey(id) { return 'oc_att_' + id; }
  function getAttempt(id) { return jget(attemptKey(id), null); }
  function saveAttempt(a) { jset(attemptKey(a.exam_id), a); }
  function clearTimers() { timers.forEach(clearInterval); timers = []; }
  function fmtClock(sec) {
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return (h ? h + ':' : '') + p(m) + ':' + p(s);
  }
  function setStatus() {
    statusBar.textContent = navigator.onLine ? '' : 'غير متصل بالإنترنت: الاختبارات المحفوظة على جهازك تعمل، والتسليم يُرسل عند الاتصال';
  }
  function saveSession(r) { LS.setItem('oc_token', r.token); jset('oc_student', r.student); }

  // ---------- server calls ----------
  function rpc(action, payload, tok) {
    if (!CFG.API_URL || /REPLACE_WITH/.test(CFG.API_URL)) {
      return Promise.reject({ code: 'not_configured', error: 'لم يُضبط عنوان الخادم بعد (config.js)' });
    }
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, payload: payload || {}, token: tok || '' })
    }).then(function (r) { return r.text(); }, function () {
      throw { code: 'network', error: 'لا يوجد اتصال بالإنترنت', network: true };
    }).then(function (txt) {
      var j;
      try { j = JSON.parse(txt); } catch (e) { throw { code: 'internal', error: 'رد غير صالح من الخادم' }; }
      if (!j.ok) throw j;
      return j.data;
    });
  }

  function handleAuthError(e) {
    if (e && e.code === 'auth') {
      LS.removeItem('oc_token'); LS.removeItem('oc_student');
      showLogin();
      return true;
    }
    return false;
  }

  // ---------- boot ----------
  function registerSW() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  function boot() {
    setStatus();
    registerSW();
    rpc('me', {}, token()).then(function (me) {
      if (me.teacher) return render([card('هذه صفحة الطلاب. افتح لوحة المعلم من رابط المعلم الخاص بك.')]);
      if (me.student) { jset('oc_student', me.student); return home(); }
      LS.removeItem('oc_token');
      return showLogin(me.announcement);
    }).catch(function (e) {
      if (e.network && token() && jget('oc_student', null)) return home();     // offline: work from the device
      if (e.code === 'not_configured') return render([card(e.error, 'bad')]);
      if (e.network) return render([card('لا يوجد اتصال، ولا توجد جلسة محفوظة. اتصل بالإنترنت مرة واحدة لتسجيل الدخول.')]);
      LS.removeItem('oc_token');
      showLogin();
    });
  }

  // ---------- login ----------
  function showLogin(announcement) {
    var u1 = el('input', { type: 'text', maxlength: '30', autocomplete: 'username', placeholder: 'اسم المستخدم', 'aria-label': 'اسم المستخدم' });
    var p1 = el('input', { type: 'password', maxlength: '128', autocomplete: 'current-password', placeholder: 'كلمة المرور', 'aria-label': 'كلمة المرور' });
    var b1 = el('button', { onclick: function () {
      b1.disabled = true;
      rpc('loginPassword', { username: u1.value, password: p1.value }).then(function (r) {
        saveSession(r); home();
      }).catch(function (e) { toast(errText(e), true); b1.disabled = false; });
    } }, ['دخول']);

    var u2 = el('input', { type: 'text', maxlength: '30', placeholder: 'اسم المستخدم', 'aria-label': 'اسم المستخدم للكود' });
    var c2 = el('input', { type: 'text', maxlength: '14', autocomplete: 'one-time-code', placeholder: 'XXXXX-XXXXX', 'aria-label': 'كود الدخول', style: 'letter-spacing:2px;text-transform:uppercase' });
    var b2 = el('button', { class: 'ghost', onclick: function () {
      b2.disabled = true;
      rpc('loginCode', { username: u2.value, code: c2.value }).then(function (r) {
        saveSession(r); home();
      }).catch(function (e) { toast(errText(e), true); b2.disabled = false; });
    } }, ['دخول بالكود']);

    var rn = el('input', { type: 'text', maxlength: '60', placeholder: 'الاسم الكامل', 'aria-label': 'الاسم الكامل' });
    var rc = el('input', { type: 'text', maxlength: '40', placeholder: 'الفصل', 'aria-label': 'الفصل' });
    var ru = el('input', { type: 'text', maxlength: '30', placeholder: 'اسم المستخدم (إنجليزي)', 'aria-label': 'اسم المستخدم الجديد' });
    var rp = el('input', { type: 'password', maxlength: '128', autocomplete: 'new-password', placeholder: 'كلمة المرور (8 أحرف على الأقل)', 'aria-label': 'كلمة المرور الجديدة' });
    var rp2 = el('input', { type: 'password', maxlength: '128', autocomplete: 'new-password', placeholder: 'أعد كتابة كلمة المرور', 'aria-label': 'تأكيد كلمة المرور' });
    var rb = el('button', { class: 'ok', onclick: function () {
      if (rp.value !== rp2.value) return toast('كلمتا المرور غير متطابقتين', true);
      rb.disabled = true;
      rpc('register', { name: rn.value, class_name: rc.value, username: ru.value, password: rp.value }).then(function () {
        render([card('تم إرسال طلبك. سيفتح لك المعلم الحساب، ثم تدخل بنفس اسم المستخدم وكلمة المرور.')]);
      }).catch(function (e) { toast(errText(e), true); rb.disabled = false; });
    } }, ['إرسال طلب التسجيل']);

    render([
      announcement ? card(announcement, 'warn') : null,
      card([el('h3', null, ['الدخول بحسابك']), el('div', { class: 'row' }, [u1, p1, b1])]),
      card([el('h3', null, ['لديك كود من المعلم؟']), el('div', { class: 'row' }, [u2, c2, b2])]),
      card([el('h3', null, ['ليس لديك حساب؟ اطلب حساباً']),
            el('div', { class: 'grid2' }, [rn, rc, ru, rp, rp2]),
            el('p', { class: 'muted' }, ['سيراجع المعلم طلبك قبل فتح الاختبارات.']), rb])
    ]);
  }

  function logout() {
    var pending = queue.list().length;
    if (pending && !window.confirm('لديك تسليمات لم تُرسل بعد. ستُرسل عند تسجيل الدخول بنفس الحساب. متابعة الخروج؟')) return;
    rpc('logout', {}, token()).catch(function () {}).then(function () {
      LS.removeItem('oc_token'); LS.removeItem('oc_student'); LS.removeItem('oc_exams');
      for (var i = LS.length - 1; i >= 0; i--) {
        var k = LS.key(i);
        if (k && k.indexOf('oc_att_') === 0) {
          var a = jget(k, null);
          if (!a || a.state !== 'pending') LS.removeItem(k);   // remove decrypted questions from shared devices
        }
      }
      showLogin();
    });
  }

  // ---------- home and exam list ----------
  function home() {
    var student = jget('oc_student', {});
    reRender = home;
    render([
      card([el('div', { class: 'row', style: 'justify-content:space-between' }, [
        el('strong', null, [student.name || '']),
        el('span', { class: 'muted' }, [student.class_name || '']),
        el('a', { href: 'lessons/organic_chemistry_lessons.html' }, ['📚 الدروس']),
        el('button', { class: 'ghost', onclick: logout }, ['خروج'])
      ])]),
      el('div', { id: 'list' }, ['جارٍ تحميل الاختبارات…']),
      el('div', { id: 'content' })
    ]);
    loadExams();
    loadContent();
    flushQueue();
  }

  // Teacher content (sections). Online: fetched fresh and cached. Offline: the last cached copy.
  function loadContent() {
    fetch('content/sections.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('content'); return r.json(); })
      .then(function (doc) { jset('oc_content', doc); return doc; })
      .catch(function () { return jget('oc_content', null); })
      .then(function (doc) { showContent(doc); });
  }

  function showContent(doc) {
    var box = document.getElementById('content');
    if (!box || !doc || !Array.isArray(doc.sections) || !doc.sections.length || !CONTENT) return;
    box.textContent = '';
    box.appendChild(el('h2', null, [lang === 'en' ? 'Lesson content from the teacher' : 'محتوى إضافي من المعلم']));
    doc.sections.forEach(function (sec) { box.appendChild(CONTENT.sectionNode(sec, lang)); });
  }

  // Language toggle (Arabic / English) for the lesson content and questions.
  function setLang(next) {
    lang = next === 'en' ? 'en' : 'ar';
    LS.setItem('oc_lang', lang);
    var b = document.getElementById('langBtn');
    if (b) b.textContent = lang === 'en' ? 'العربية' : 'English';
    if (reRender) reRender();
  }

  function loadExams() {
    rpc('st.listExams', {}, token()).then(function (list) {
      jset('oc_exams', list);
      syncContent(list);
      showExamList(list, false);
    }).catch(function (e) {
      if (e.network) return showExamList(jget('oc_exams', []), true);
      if (!handleAuthError(e)) { var box = document.getElementById('list'); if (box) box.textContent = errText(e); }
    });
  }

  function showExamList(list, offline) {
    var box = document.getElementById('list');
    if (!box) return;
    box.textContent = '';
    if (offline) box.appendChild(card('أنت غير متصل. تظهر الاختبارات المحفوظة على جهازك.', 'warn'));
    if (!list.length) return box.appendChild(card('لا توجد اختبارات حالياً.'));
    list.forEach(function (e) { box.appendChild(examCard(e)); });
  }

  function examCard(e) {
    var local = getAttempt(e.id);
    var action = null, note = null;
    if (local && local.state === 'open') action = el('button', { onclick: function () { openExam(e.id); } }, ['متابعة']);
    else if (local && local.state === 'pending') note = 'التسليم محفوظ وبانتظار الإرسال عند الاتصال';
    else if ((local && local.state === 'submitted') || (e.attempt && e.attempt.status !== 'in_progress')) {
      action = el('button', { class: 'ghost', onclick: function () { showResult(e.id); } }, ['النتيجة']);
    } else if (e.state === 'open') action = el('button', { class: 'ok', onclick: function () { openExam(e.id); } }, ['ابدأ الاختبار']);
    else action = el('button', { disabled: 'disabled' }, [e.state === 'upcoming' ? 'لم يبدأ بعد' : 'مغلق']);
    return card([
      el('h3', { style: 'margin:0' }, [e.title]),
      e.description ? el('p', { class: 'muted' }, [e.description]) : null,
      el('p', { class: 'muted' }, ['المدة: ' + e.duration_min + ' دقيقة']),
      note ? el('p', { class: 'muted' }, [note]) : null,
      action
    ]);
  }

  // Downloads the encrypted bundles for new or updated exams, so they work offline.
  function syncContent(list) {
    fetch('manifest.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
      if (!m || !m.exams) return;
      var have = jget('oc_bundles', {});
      var jobs = list.filter(function (e) {
        var v = m.exams[String(e.id)];
        return v && have[String(e.id)] !== v;
      }).map(function (e) {
        var v = m.exams[String(e.id)];
        return fetch('exams/' + e.id + '.json?v=' + encodeURIComponent(v)).then(function (r) {
          if (r.ok) have[String(e.id)] = v;
        });
      });
      return Promise.all(jobs).then(function () { jset('oc_bundles', have); });
    }).catch(function () {});
  }

  // ---------- exams ----------
  function openExam(id) {
    var a = getAttempt(id);
    if (a && a.state === 'open') {
      if (Date.now() > a.deadline + GRACE_MS) return submitAttempt(a, 'auto');
      return showAttempt(a);
    }
    if (a && (a.state === 'pending' || a.state === 'submitted')) return showResult(id);
    if (!navigator.onLine) return toast('اتصل بالإنترنت لبدء الاختبار', true);
    startExam(id);
  }

  function loadBundle(id, version, keyB64) {
    return fetch('exams/' + id + '.json?v=' + encodeURIComponent(version))
      .then(function (r) {
        if (!r.ok) throw { error: 'تعذّر تنزيل الاختبار، تأكد من الاتصال' };
        return r.json();
      })
      .then(function (file) {
        if (Number(file.version) !== Number(version)) throw { error: 'نسخة الاختبار المحفوظة لا تطابق الخادم، أعد المحاولة بعد لحظات' };
        return OCBundle.decryptBundle(file, keyB64);
      })
      .then(function (bundle) {
        var byId = {};
        bundle.questions.forEach(function (q) { byId[q.id] = q; });
        return byId;
      }, function (e) {
        if (e && e.error) throw e;
        throw { error: 'تعذّر فك تشفير الاختبار' };
      });
  }

  function startExam(id) {
    render([card('جارٍ بدء الاختبار…')]);
    rpc('st.start', { exam_id: id }, token()).then(function (r) {
      if (r.finished) return showResult(id);
      return loadBundle(id, r.bundle_version, r.key_b64).then(function (byId) {
        var questions = r.order.map(function (qid) { return byId[qid]; }).filter(Boolean);
        if (questions.length !== r.order.length) throw { error: 'نسخة الاختبار لا تطابق الأسئلة، اتصل بالمعلم' };
        var a = {
          exam_id: id, attempt_id: r.attempt_id, title: r.title,
          deadline: Date.now() + r.remaining_seconds * 1000,
          order: r.order, answers: r.answers || {}, questions: questions,
          state: 'open', offlineSeen: false
        };
        saveAttempt(a);
        showAttempt(a);
      });
    }).catch(function (e) {
      if (!handleAuthError(e)) { toast(errText(e), true); home(); }
    });
  }

  function showAttempt(a) {
    clearTimers();
    reRender = function () { showAttempt(a); };
    var clock = el('strong', null, ['--:--']);
    var note = el('div', { class: 'muted' }, []);
    var items = a.questions.map(function (q, idx) {
      var group = el('div', { class: 'card' }, [
        el('div', { class: 'muted' }, ['سؤال ' + (idx + 1) + (q.category ? ' — ' + q.category : '')])
      ].concat(CONTENT.blockNodes(q.q, lang, 'stem')));
      q.choices.forEach(function (c, ci) {
        var input = el('input', { type: 'radio', name: 'q' + q.id, value: String(ci), style: 'margin-inline-end:8px' });
        if (a.answers[q.id] === ci) input.checked = true;
        input.addEventListener('change', function () { a.answers[q.id] = ci; saveAttempt(a); saveSoon(a); });
        group.appendChild(el('label', { class: 'opt' + (a.answers[q.id] === ci ? ' sel' : '') }, [input].concat(CONTENT.blockNodes(c, lang))));
      });
      return group;
    });
    var submit = el('button', { class: 'ok', onclick: function () {
      if (!window.confirm('تسليم الاختبار الآن؟ أجبت عن ' + Object.keys(a.answers).length + ' سؤالاً.')) return;
      submitAttempt(a, 'manual');
    } }, ['تسليم الاختبار']);
    render([
      card([el('div', { class: 'row', style: 'justify-content:space-between' }, [
        el('strong', null, [a.title]), el('span', null, ['الوقت: ']), clock, submit]), note], 'sticky'),
      el('div', null, items)
    ]);
    timers.push(setInterval(function () {
      if (!navigator.onLine) { a.offlineSeen = true; saveAttempt(a); }
      var left = Math.max(0, Math.round((a.deadline - Date.now()) / 1000));
      clock.textContent = fmtClock(left);
      note.textContent = navigator.onLine ? '' : 'غير متصل: إجاباتك محفوظة على الجهاز';
      if (left === 0) submitAttempt(a, 'auto');
    }, 1000));
    timers.push(setInterval(function () { saveSoon(a); }, SAVE_EVERY_MS));
  }

  // Saves answers on the server while online. Offline, the device copy is the source of truth until submit.
  function saveSoon(a) {
    if (!navigator.onLine || a.state !== 'open') return;
    rpc('st.save', { attempt_id: a.attempt_id, answers: a.answers }, token()).catch(function () {});
  }

  // Submission always goes through the outbox, so it survives a lost connection.
  // reason 'auto' (time ran out) reports the deadline as the submit time; the server accepts it inside the window.
  function submitAttempt(a, reason) {
    if (a.state !== 'open') return;
    clearTimers();
    var at = reason === 'auto' ? Math.min(Date.now(), a.deadline) : Date.now();
    var queued = !!(a.offlineSeen || !navigator.onLine);
    a.state = 'pending';
    saveAttempt(a);
    queue.add({
      key: 'submit:' + a.attempt_id,
      action: 'st.submit',
      payload: { attempt_id: a.attempt_id, answers: a.answers, queued: queued, client_submitted_at: at }
    });
    render([card('جارٍ إرسال التسليم…')]);
    flushQueue().then(function () { showResult(a.exam_id); });
  }

  // Sends queued actions in order. "Already submitted" and "too late" are final answers and remove the item.
  function sendItem(item) {
    return rpc(item.action, item.payload, token()).then(function () { return { ok: true }; }, function (e) {
      if (e.network) throw e;
      if (e.code === 'closed' || e.code === 'expired') return { ok: false, final: true };
      throw e;
    });
  }

  function refreshAttemptStates() {
    var pending = queue.list().map(function (x) { return x.key; });
    for (var i = 0; i < LS.length; i++) {
      var k = LS.key(i);
      if (k && k.indexOf('oc_att_') === 0) {
        var a = jget(k, null);
        if (a && a.state === 'pending' && pending.indexOf('submit:' + a.attempt_id) < 0) {
          a.state = 'submitted';
          jset(k, a);
        }
      }
    }
  }

  function flushQueue() {
    if (flushing || !token() || !queue.list().length || !navigator.onLine) return Promise.resolve();
    flushing = true;
    return queue.flush(sendItem).then(function (res) {
      refreshAttemptStates();
      if (res.sent) toast('تم إرسال ' + res.sent + ' عملية محفوظة');
      if (res.dropped.length) toast('تعذّر إرسال ' + res.dropped.length + ' تسليم، راجع المعلم', true);
    }).then(function () { flushing = false; }, function () { flushing = false; });
  }

  function showResult(id) {
    var a = getAttempt(id);
    reRender = function () { showResult(id); };
    function back() { return el('button', { class: 'ghost', onclick: home }, ['العودة إلى الاختبارات']); }
    if (!navigator.onLine) return render([card('أنت غير متصل. ستظهر النتيجة بعد الاتصال.'), back()]);
    rpc('st.result', { exam_id: id }, token()).then(function (r) {
      var head = card([
        el('h2', { style: 'margin:0' }, [r.title]),
        el('p', { style: 'font-size:28px' }, [r.score + ' / ' + r.total + ' (' + r.percent + '%)']),
        r.released ? null : el('p', { class: 'muted' }, ['سيعرض المعلم الإجابات الصحيحة وطرق الحل عند إعلانها.'])
      ]);
      var items = r.items.map(function (it) {
        var kids = [el('div', { class: 'muted' }, ['سؤال ' + it.no])].concat(CONTENT.blockNodes(it.q, lang, 'stem'));
        it.choices.forEach(function (c, ci) {
          var cls = 'opt';
          if (r.released) { if (ci === it.answer) cls += ' right'; else if (ci === it.choice) cls += ' wrong'; }
          else if (ci === it.choice) cls += ' sel';
          kids.push(el('div', { class: cls }, CONTENT.blockNodes(c, lang)));
        });
        if (r.released) {
          kids.push(el('p', { class: it.correct ? 'good' : 'bad' }, [it.choice === null ? 'لم تُجب' : (it.correct ? 'إجابة صحيحة' : 'إجابة خاطئة')]));
          CONTENT.pickList(it.solution, lang).forEach(function (s) { kids.push(el('p', { class: 'muted' }, [s])); });
        }
        return card(kids);
      });
      render([head].concat(items, [back()]));
    }).catch(function (e) {
      if (handleAuthError(e)) return;
      render([card(a && a.state === 'pending' ? 'التسليم محفوظ وبانتظار الإرسال عند الاتصال.' : errText(e)), back()]);
    });
  }

  function initLang() {
    var b = document.getElementById('langBtn');
    if (!b) return;
    b.textContent = lang === 'en' ? 'العربية' : 'English';
    b.addEventListener('click', function () { setLang(lang === 'en' ? 'ar' : 'en'); });
  }

  window.addEventListener('online', function () { setStatus(); flushQueue(); });
  window.addEventListener('offline', setStatus);
  window.addEventListener('load', function () { initLang(); boot(); });
})();
