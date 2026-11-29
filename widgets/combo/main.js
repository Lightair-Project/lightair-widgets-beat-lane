// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Beat Lane's theme (lane colours, plates, glow), its icons and its judgement words.
var BL = (function () {
  var root = document.documentElement;
  var PAL = {
    neon: ['#FF4D8D', '#FFD23F', '#3DFFB0', '#3DB8FF'],
    sunrise: ['#FF6B4A', '#FFB347', '#FFE66D', '#7BE0AD'],
    arcade: ['#B26BFF', '#FF4D8D', '#3DFFB0', '#3DB8FF']
  };
  var L = PAL.neon;
  function num(v, d) { v = +v; return isFinite(v) && v === v ? v : d; }
  function theme(f) {
    L = PAL[f.palette] || PAL.neon;
    var set = function (k, v) { root.style.setProperty(k, v); };
    for (var i = 0; i < 4; i++) set('--l' + (i + 1), L[i]);
    set('--plate', 'linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px) 0 0/25% 100%,rgba(11,12,22,' + (num(f.plateOpacity, 92) / 100) + ')');
    set('--ac', f.accent || '#FFD23F');
    set('--fs', String(num(f.textSize, 100) / 100));
    set('--g', String(num(f.glow, 10)));
  }
  Kit.onFields(theme);

  var P = {
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    rec: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
    mod: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
    vip: '<path d="M12 2l9 10-9 10L3 12z"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'
  };
  P.sub = P.note; P.host = P.rec;
  function icon(name, cls, style) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"' + (style ? ' style="' + style + '"' : '') + '>' + (P[name] || '') + '</svg>';
  }
  // which lane (colour 0 to 3) an event kind lands in, and its judgement
  var LANE = { follow: 0, sub: 1, paid: 2, cheer: 3, raid: 0, redeem: 1 };
  var JUDGE = { follow: 'good', sub: 'great', paid: 'perfect', cheer: 'perfect', raid: 'great', redeem: 'good' };
  function lane(k) { return LANE[k] == null ? 0 : LANE[k]; }
  function colour(i) { return L[i % 4]; }
  function judgeColour(j) { return { perfect: L[1], great: L[2], good: L[3], miss: L[0] }[j] || L[1]; }
  function word(j) {
    var f = Kit.fields();
    return { perfect: f.wordPerfect || 'Perfect', great: f.wordGreat || 'Great', good: f.wordGood || 'Good', miss: f.wordMiss || 'Miss' }[j] || '';
  }
  function months(e) { var m = /(\d+)/.exec(Kit.amount(e) || ''); return m ? +m[1] : 0; }
  return { icon: icon, lane: lane, colour: colour, judgement: function (k) { return JUDGE[k] || 'good'; }, judgeColour: judgeColour, word: word, months: months };
})();

// Beat Lane combo: every emote chat sends adds to the combo; the word says how fast they came
// (Perfect, Great, Good). With no emote for a while the combo breaks (Miss) and starts again.
// The meter drains until it breaks. The combo and the best are kept in Lightair's storage.
var s = { combo: 0, best: 0, word: 'good', left: 1, at: 0 }, lastWord = null, counted = {};
function load() {
  s.combo = +Kit.get('combo', 0) || 0; s.best = +Kit.get('best', 0) || 0; s.word = Kit.get('word', 'good') || 'good';
  var l = Kit.get('left', 1); s.left = l == null ? 1 : +l; s.at = +Kit.get('at', 0) || 0;
}
function save() { Kit.put('combo', s.combo); Kit.put('best', s.best); Kit.put('word', s.word); Kit.put('left', s.left); Kit.put('at', s.at); }
function breakMs() { return Math.max(0, +Kit.fields().breakSeconds || 0) * 1000; }
function leftNow() {
  var b = breakMs();
  if (!b || !s.at) return s.left;
  return Math.max(0, s.left - (Date.now() - s.at) / b);
}
function draw() {
  var f = Kit.fields(), jw = document.getElementById('jw'), l = leftNow();
  jw.textContent = BL.word(s.word); jw.style.color = BL.judgeColour(s.word);
  if (lastWord !== s.word + s.combo) { jw.classList.remove('pop'); void jw.offsetWidth; jw.classList.add('pop'); lastWord = s.word + s.combo; }
  document.getElementById('cn').textContent = s.combo;
  document.getElementById('cl').textContent = f.comboLabel || '';
  document.getElementById('best').textContent = (f.bestLabel || '') + ' ' + s.best;
  var mf = document.getElementById('mf'), b = breakMs();
  if (b && s.combo > 0 && s.at) {
    mf.classList.add('drain');
    mf.style.transition = 'none'; mf.style.transform = 'scaleX(' + l + ')';
    void mf.offsetWidth;
    mf.style.transition = 'transform ' + (l * b / 1000) + 's linear'; mf.style.transform = 'scaleX(0)';
  } else {
    mf.classList.toggle('drain', false);
    mf.style.transition = 'none'; mf.style.transform = 'scaleX(' + (b && !s.combo ? 0 : l) + ')';
  }
}
function check() {
  var b = breakMs();
  if (b && s.combo > 0 && s.at && leftNow() <= 0) { s.combo = 0; s.word = 'miss'; s.left = 0; save(); draw(); }
}
lightair.on('event', function (e) {
  if (Kit.kind(e) !== 'message' || counted[e.id]) return;
  counted[e.id] = true;
  var n = (e.fragments || []).filter(function (x) { return x.type === 'emote'; }).length;
  if (!n) return;
  n = Math.min(n, Math.max(1, +Kit.fields().perMessage || 3));
  var now = Date.now(), gap = s.combo > 0 && s.at ? now - s.at : 99999;
  s.word = gap <= 2500 ? 'perfect' : gap <= 5000 ? 'great' : 'good';
  s.combo += n; if (s.combo > s.best) s.best = s.combo;
  s.left = 1; s.at = now;
  save(); lastWord = null; draw();
});
lightair.on('button', function (b) { if (b === 'reset') { s = { combo: 0, best: 0, word: 'good', left: 1, at: 0 }; save(); draw(); } });
lightair.on('load', function () { load(); check(); draw(); });
lightair.on('storage', function () { load(); draw(); });
Kit.onFields(draw);
setInterval(check, 500);
