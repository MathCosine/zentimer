/* pip — clock, timer, breaks and alarms. No accounts, no network, nothing but localStorage. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    body: document.body,
    clock: $('clock'), clockTime: $('clockTime'), clockSecs: $('clockSecs'), meridiem: $('meridiem'),
    dateLabel: $('dateLabel'), zoneLabel: $('zoneLabel'),
    timerDoing: $('timerDoing'),
    pot: $('potNow'), sill: $('sill'), countdown: $('countdown'), input: $('durationInput'), phase: $('phase'),
    presets: $('presets'), startPause: $('startPause'), reset: $('reset'),
    minus: $('minus'), plus: $('plus'),
    stats: $('stats'),
    alarmList: $('alarmList'), alarmAdd: $('alarmAdd'), alarmInput: $('alarmInput'),
    soundBtn: $('soundBtn'), notifyBtn: $('notifyBtn'), gardenBtn: $('gardenBtn'),
    themeBtn: $('themeBtn'), fullBtn: $('fullBtn'), settingsBtn: $('settingsBtn'),
    countUp: $('countUp'), zenBtn: $('zenBtn'), zenExit: $('zenExit'),
    ringOverlay: $('ringOverlay'), ringTime: $('ringTime'), ringHeading: $('ringHeading'),
    ringDismiss: $('ringDismiss'),
    syncStatus: $('syncStatus'), authFace: $('authFace'), authForm: $('authForm'),
    authAccount: $('authAccount'), authWho: $('authWho'), authOut: $('authOut'),
    alarmBtn: $('alarmBtn'), alarmPop: $('alarmPop'), alarmNote: $('alarmNote'),
    menuBtn: $('menuBtn'), menuPop: $('menuPop'), syncDot: $('syncDot'),
    bar: document.querySelector('.bar')
  };

  var MIN = 60000, HOUR = 3600000, DAY = 86400000;
  var MIN_DURATION = 5000, MAX_DURATION = 12 * HOUR;
  var KEY_STATE = 'pip.state.v1', KEY_STATS = 'pip.stats.v1', KEY_ALARMS = 'pip.alarms.v1';
  var OLD_KEYS = { state: 'zen.state.v1', stats: 'zen.stats.v1', alarms: 'zen.alarms.v1' };

  var settings = {
    hour12: false, sound: true, notify: false, theme: 'auto',
    countUp: true,                      // the clock counts up today's study, from zero each day, with no end
    version: 2,                         // 2: counting up became how pip starts (see restore)
    textSize: 'large',                  // a step up from the browser's own size: small labels were too small
    focusMs: 30 * MIN, breakMs: 10 * MIN,
    presets: [15, 30, 45, 60, 90, 120],
    dayStart: 5 * 60, dayEnd: 24 * 60,
    freeFrom: 15 * 60 + 30, weekendFrom: 9 * 60,   // when homework can start
    capWork: 330, capPractice: 240,     // when a day is asking too much

  };
  /* seed: what this session is growing (it decides the plant), and grown: how
     long it has been focused on, which decides how far it gets */
  var timer = { mode: 'focus', duration: settings.focusMs, remaining: settings.focusMs, endAt: null, status: 'idle',
    seed: null, grown: 0, luck: 1 };
  var stats = { day: dayKey(), sessions: 0, focused: 0 };
  var alarms = [];

  var working = null;        // the block this session is being logged against
  var lastAccrual = Date.now();
  var lastSave = 0;
  var wakeLock = null;
  var audio = null;
  var painted = {};
  var said = {};

  /* ---------- storage ---------- */

  function read(key, fallbackKey) {
    try {
      var raw = localStorage.getItem(key);
      if (raw === null && fallbackKey) raw = localStorage.getItem(fallbackKey);
      return JSON.parse(raw || 'null');
    } catch (e) { return null; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  function save() {
    lastSave = Date.now();
    write(KEY_STATE, {
      settings: settings, mode: timer.mode,
      duration: timer.duration, remaining: timer.remaining,
      endAt: timer.endAt, status: timer.status, lastAccrual: lastAccrual,
      seed: timer.seed, grown: timer.grown, luck: timer.luck
    });
    write(KEY_STATS, stats);
    write(KEY_ALARMS, alarms);
  }

  /* The same day the planner is on, so a session finished at half past twelve
     is filed with the evening it belonged to rather than the morning after. */
  function dayKey(d) {
    if (window.Store) return Store.dayKey(d);
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* ---------- formatting ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function clockFace(ms) {
    var total = Math.max(0, Math.round(ms / 1000));
    var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function humanSpan(ms) {
    var mins = Math.floor(ms / MIN);
    if (mins < 60) return mins + 'm';
    return Math.floor(mins / 60) + 'h ' + pad(mins % 60) + 'm';
  }

  function timeOfDay(when) {
    var d = new Date(when);
    var h = d.getHours(), suffix = '';
    if (settings.hour12) { suffix = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; }
    return (settings.hour12 ? h : pad(h)) + ':' + pad(d.getMinutes()) + suffix;
  }

  function untilLabel(ms) {
    if (ms <= 0) return 'now';
    if (ms < MIN) return 'in ' + Math.ceil(ms / 1000) + 's';
    var mins = Math.ceil(ms / MIN);
    if (mins < 60) return 'in ' + mins + 'm';
    return 'in ' + Math.floor(mins / 60) + 'h ' + pad(mins % 60) + 'm';
  }

  /* a length: 25, 50:00, 1h30, 90m, 45s, 1:05:00 */
  function parseDuration(raw) {
    var text = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!text) return null;

    var colons = text.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (colons) {
      var a = +colons[1], b = +colons[2], c = colons[3] === undefined ? null : +colons[3];
      return c === null ? (a * MIN + b * 1000) : (a * HOUR + b * MIN + c * 1000);
    }

    var hoursMinutes = text.match(/^(\d+(?:\.\d+)?)h(\d+(?:\.\d+)?)(?:m|min)?$/);
    if (hoursMinutes) return parseFloat(hoursMinutes[1]) * HOUR + parseFloat(hoursMinutes[2]) * MIN;

    var units = text.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?:in)?)?(?:(\d+(?:\.\d+)?)s(?:ec)?)?$/);
    if (units && (units[1] || units[2] || units[3])) {
      return parseFloat(units[1] || 0) * HOUR + parseFloat(units[2] || 0) * MIN + parseFloat(units[3] || 0) * 1000;
    }

    if (/^\d+(\.\d+)?$/.test(text)) return parseFloat(text) * MIN;
    return null;
  }

  /* a moment: 16:30, 4:30pm, 930, 18 — or a length ("45m"), meaning that far from now */
  function parseMoment(raw) {
    var text = String(raw || '').trim().toLowerCase().replace(/[\s.]/g, '');
    if (!text) return null;

    var clock = text.match(/^(\d{1,2}):(\d{2})(am|pm)?$/) || text.match(/^(\d{1,2})(am|pm)$/);
    if (clock) {
      var h = +clock[1];
      var m = clock[2] && /^\d+$/.test(clock[2]) ? +clock[2] : 0;
      var meridiem = clock[3] || (clock[2] && !/^\d+$/.test(clock[2]) ? clock[2] : '');
      return atClock(h, m, meridiem);
    }

    var compact = text.match(/^(\d{3,4})(am|pm)?$/);
    if (compact) {
      var digits = compact[1];
      return atClock(+digits.slice(0, digits.length - 2), +digits.slice(-2), compact[2] || '');
    }

    var bare = text.match(/^(\d{1,2})$/);
    if (bare) return atClock(+bare[1], 0, '');

    var span = parseDuration(text);
    return span ? Date.now() + span : null;
  }

  function atClock(h, m, meridiem) {
    if (m > 59) return null;
    if (meridiem) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (meridiem === 'pm' ? 12 : 0);
    } else if (h > 23) return null;

    var d = new Date();
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= Date.now()) d.setTime(d.getTime() + DAY);   // already gone — tomorrow, then
    return d.getTime();
  }

  /* Counting up, the clock is the day's study: it starts at zero each day
     and runs whenever you are focusing, with no end you have to pick, and
     every half hour (PLANT_EVERY) the plant that has been growing goes into
     the garden and a new one is planted, without stopping. It is how pip
     starts; count up again turns it off, for a session of a length. Underneath it is
     a twelve hour session, so pausing, finishing, the break after it, and
     the garden all work as they do for any other. */
  function counting() { return settings.countUp && timer.mode === 'focus'; }
  function focusLength() { return settings.countUp ? MAX_DURATION : settings.focusMs; }
  var PLANT_EVERY = 30 * MIN;

  function clampDuration(ms) {
    return Math.min(MAX_DURATION, Math.max(MIN_DURATION, Math.round(ms)));
  }

  /* ---------- today ---------- */

  function rollDay() {
    var today = dayKey();
    if (stats.day !== today) stats = { day: today, sessions: 0, focused: 0 };
  }

  // how long today has been spent focusing, to the moment
  function todayFocused(now) {
    rollDay();
    var running = timer.status === 'running' && timer.mode === 'focus' && timer.endAt;
    return stats.focused + (running ? Math.max(0, Math.min(now, timer.endAt) - lastAccrual) : 0);
  }

  function accrue(now) {
    // only time spent focusing counts; breaks are not study
    if (timer.status !== 'running' || timer.mode !== 'focus' || !timer.endAt) { lastAccrual = now; return; }
    var upTo = Math.min(now, timer.endAt);
    if (upTo > lastAccrual) { rollDay(); stats.focused += upTo - lastAccrual; timer.grown += upTo - lastAccrual; }
    lastAccrual = now;
  }

  /* ---------- timer ---------- */

  function rememberLength(ms) {
    if (timer.mode === 'break') settings.breakMs = ms; else settings.focusMs = ms;
  }

  function setDuration(ms, restart) {
    var value = clampDuration(ms);
    rememberLength(value);
    timer.duration = value;
    if (timer.status === 'running') {
      if (!restart) { save(); render(); return; }
      timer.endAt = Date.now() + value;
      timer.remaining = value;
    } else {
      timer.status = 'idle';
      timer.endAt = null;
      timer.remaining = value;
    }
    save(); render();
  }

  function adjust(deltaMs) {
    if (counting()) return;                   // no end to move
    var now = Date.now();
    var value = clampDuration(timer.duration + deltaMs);
    rememberLength(value);
    timer.duration = value;
    if (timer.status === 'running') {
      timer.endAt = Math.max(now + 1000, timer.endAt + deltaMs);
      timer.remaining = timer.endAt - now;
    } else {
      timer.status = 'idle';
      timer.endAt = null;
      timer.remaining = value;
    }
    save(); render();
  }

  /* whatever the timeline says is happening right now */
  function assignment() {
    if (!window.Store) return null;
    var block = Store.currentBlock();
    if (!block || block.calendar) return null;     // a calendar event is not a study session
    var task = block.taskId ? Store.taskById(block.taskId) : null;
    return { blockId: block.id, taskId: task ? task.id : null, title: block.title || (task ? task.title : 'block') };
  }

  function bankTime() {
    if (!working) return;
    Store.logTime(working.taskId, working.blockId, Date.now() - working.since);
    working = null;
  }

  function start() {
    var now = Date.now();
    if (timer.status === 'done' || timer.remaining <= 0) timer.remaining = timer.duration;
    timer.endAt = now + timer.remaining;
    timer.status = 'running';
    lastAccrual = now;
    said = {};
    if (timer.mode === 'focus') {
      working = assignment();
      if (working) working.since = now;
      // a new seed for a new session; a paused one carries on growing the same plant
      if (!timer.seed) sow(now);
    }
    unlockAudio();
    requestWakeLock();
    save(); render();
  }

  // a new seed in the pot (and the luck it grows with is the week's, as it is now)
  function sow(now) {
    timer.seed = 'p' + now.toString(36) + Math.random().toString(36).slice(2, 7);
    timer.grown = 0;
    timer.luck = window.Garden && Garden.luck ? Garden.luck(now) : 1;
  }

  /* Counting up, a plant that has grown for half an hour goes into the garden
     and a new seed goes in, the clock carrying on. Away for a while with it
     running, it catches up: a plant for each stretch, said once. */
  function ripen(now) {
    if (!counting() || timer.status !== 'running' || !timer.seed) return;
    var every = PLANT_EVERY, grew = 0;
    while (timer.grown >= every && grew < 48) {
      var extra = timer.grown - every;
      timer.grown = every;
      harvest(working ? working.title : '', grew > 0);
      rollDay();
      stats.sessions += 1;
      sow(now);
      timer.grown = extra;
      grew++;
    }
    if (!grew) return;
    potKey = '';
    if (window.Motion && el.pot) Motion.burst(el.pot, '#7fb07a');
    save(); renderStats();
  }

  function pause() {
    var now = Date.now();
    accrue(now);
    timer.remaining = Math.max(0, timer.endAt - now);
    timer.endAt = null;
    timer.status = 'paused';
    bankTime();
    releaseWakeLock();
    save(); render();
  }

  function toggle() {
    if (timer.status === 'running') pause(); else start();
  }

  /* back to a fresh session; during a break this ends the break early. A
     session stopped short still grows what it grew, if it was long enough
     to grow anything. */
  function reset(quiet) {
    accrue(Date.now());
    var task = working ? working.title : '';
    if (timer.mode === 'focus') harvest(task, quiet === true);
    timer.mode = 'focus';
    timer.duration = focusLength();
    timer.remaining = timer.duration;
    timer.endAt = null;
    timer.status = 'idle';
    said = {};
    bankTime();
    releaseWakeLock();
    save(); render();
  }

  function complete(quiet) {
    var finished = timer.mode;
    said = {};
    if (finished === 'focus') accrue(Date.now());
    var task = working ? working.title : '';
    bankTime();
    if (finished === 'focus') {
      harvest(task, quiet);
      rollDay();
      stats.sessions += 1;
      // straight into the break, so the rest is taken rather than skipped
      timer.mode = 'break';
      timer.duration = settings.breakMs;
      timer.remaining = settings.breakMs;
      timer.endAt = Date.now() + settings.breakMs;
      timer.status = 'running';
      lastAccrual = Date.now();
    } else {
      timer.mode = 'focus';
      timer.duration = focusLength();
      timer.remaining = timer.duration;
      timer.endAt = null;
      timer.status = 'idle';
      releaseWakeLock();
    }
    if (!quiet) {
      chime(finished === 'focus' ? 'focus' : 'break');
      notify(finished === 'focus' ? 'session complete' : 'break over',
             finished === 'focus' ? humanSpan(settings.breakMs) + ' break now' : 'ready when you are');
    }
    save(); render();
  }

  /* The session's plant goes into the garden, grown as far as the session
     went -- and if it is the week's fifth, five plants become a tree. */
  function harvest(task, quiet) {
    var seed = timer.seed, mins = timer.grown / MIN, luck = timer.luck;
    timer.seed = null;
    timer.grown = 0;
    timer.luck = 1;
    if (!seed || !window.Garden || !window.Plants) return null;
    var got = Garden.add({ seed: seed, mins: mins, kind: Plants.kindFor(seed, mins, luck), task: task });
    if (!got || quiet || !window.Motion) return got;
    var tier = Plants.tierOf(got.plant.kind);
    if (got.tree) {
      Motion.confetti();
      Motion.toast('five plants grew into ' + Garden.called(got.tree.kind, Plants.treeTier(got.tree.kind)),
        { label: 'see it', run: function () { Garden.open('garden'); } }, { tone: 'happy', ms: 7000 });
    } else {
      if (tier === 'legendary') Motion.confetti();
      Motion.toast((tier === 'rare' || tier === 'legendary' ? '✨ ' : '') + Garden.called(got.plant.kind, tier) + ', ' +
        humanSpan(got.plant.mins * MIN) + ' tall — into your garden',
        { label: 'garden', run: function () { Garden.open('garden'); } }, { tone: 'happy', ms: tier === 'common' ? 6000 : 8000 });
    }
    return got;
  }

  /* What this session's plant is, so far: every fifteen minutes focused is a
     roll for something rarer, so it can turn into another plant as it grows. */
  function focusedNow(now) {
    return timer.grown + (timer.status === 'running' ? Math.max(0, Math.min(now, timer.endAt || now) - lastAccrual) : 0);
  }
  function growingKind(now) {
    return timer.seed ? Plants.kindFor(timer.seed, focusedNow(now) / MIN, timer.luck) : Plants.pick('next');
  }

  /* When it turns rarer while you watch: a small burst, and a word. Not on
     the first look after a reload -- only when it happens. */
  var seen = { seed: null, tier: 0 };
  function noticeTurn(kind) {
    var tier = Plants.TIERS.indexOf(Plants.tierOf(kind));
    var was = seen.seed === timer.seed ? seen.tier : tier;
    seen = { seed: timer.seed, tier: tier };
    if (tier <= was || timer.status !== 'running' || !window.Motion) return;
    Motion.burst(el.pot, ['#a9c8a6', '#7fb07a', '#7aa3d6', '#e2c25a'][tier]);
    Motion.toast((tier >= 2 ? '✨ ' : '') + 'it’s turning ' + Plants.tierOf(kind) + ' — ' + Garden.called(kind, 'common'),
      null, { tone: 'happy', ms: 5000 });
  }

  /* ---------- alarms ---------- */

  function addAlarm(at) {
    if (!at) return false;
    if (alarms.some(function (a) { return Math.abs(a.at - at) < MIN; })) return false;  // already set
    alarms.push({ id: 'a' + at + Math.random().toString(36).slice(2, 6), at: at, ringing: false });
    alarms.sort(function (a, b) { return a.at - b.at; });
    unlockAudio();
    save(); renderAlarms(Date.now(), true);
    return true;
  }

  function removeAlarm(id) {
    alarms = alarms.filter(function (a) { return a.id !== id; });
    save(); renderAlarms(Date.now(), true);
  }

  var RECALL_EVERY = 6000, RECALLS = 20;    // keeps ringing for two minutes unless dismissed

  function checkAlarms(now) {
    var changed = false;
    alarms.forEach(function (alarm) {
      if (now < alarm.at) return;
      if (!alarm.ringing) {
        alarm.ringing = true;
        alarm.calls = 1;
        alarm.lastCall = now;
        changed = true;
        chime('alarm');
        notify('alarm', timeOfDay(alarm.at));
      } else if ((alarm.calls || 1) < RECALLS && now - (alarm.lastCall || now) >= RECALL_EVERY) {
        alarm.calls = (alarm.calls || 1) + 1;
        alarm.lastCall = now;
        chime('alarm');
      }
    });
    if (changed) save();
  }

  function anyRinging() {
    return alarms.some(function (a) { return a.ringing; });
  }

  function dismissRinging() {
    alarms = alarms.filter(function (a) { return !a.ringing; });
    save();
    renderAlarms(Date.now(), true);
    render();
  }

  function syncRingOverlay() {
    var ringing = alarms.filter(function (a) { return a.ringing; });
    var on = ringing.length > 0;
    if (el.ringOverlay.hidden === !on) return;          // already in the right state
    el.ringOverlay.hidden = !on;
    el.body.classList.toggle('is-ringing', on);
    if (on) {
      paint(el.ringTime, 'textContent', timeOfDay(ringing[0].at));
      paint(el.ringHeading, 'textContent', ringing.length > 1 ? ringing.length + ' alarms!' : 'alarm!');
      el.ringDismiss.focus();
    }
  }

  /* ---------- sound ---------- */

  function unlockAudio() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audio) audio = new Ctx();
      if (audio.state === 'suspended') audio.resume();
      return audio;
    } catch (e) { return null; }
  }

  var CHIMES = {
    focus: { notes: [660, 880, 1046], gap: 0.13, decay: 1.1, level: 0.14, voices: 1 },
    break: { notes: [880, 660, 587], gap: 0.15, decay: 1.2, level: 0.14, voices: 1 },
    blip:  { notes: [880], gap: 0.1, decay: 0.35, level: 0.12, voices: 1 },
    // two tones, back and forth, doubled and detuned so it carries across a room
    alarm: { notes: [988, 1319, 988, 1319, 988, 1319], gap: 0.16, decay: 0.4, level: 0.3, voices: 2 }
  };

  function chime(kind) {
    if (!settings.sound) return;
    var ctx = unlockAudio();
    if (!ctx) return;
    var shape = CHIMES[kind] || CHIMES.focus;
    var begin = ctx.currentTime + 0.04;
    shape.notes.forEach(function (freq, i) {
      var at = begin + i * shape.gap;
      for (var v = 0; v < shape.voices; v++) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq * (v ? 1.006 : 1);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(shape.level / shape.voices, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + shape.decay);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + shape.decay + 0.05);
      }
    });
  }

  function notify(title, body) {
    if (!settings.notify) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try { new Notification('pip — ' + title, { body: body, silent: true }); }
    catch (e) { /* some browsers require a service worker */ }
  }

  /* ---------- screen wake lock ---------- */

  function requestWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* not allowed — no matter */ });
  }

  function releaseWakeLock() {
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
  }

  /* ---------- render ---------- */

  function paint(node, prop, value) {
    var key = node.id + '.' + prop;
    if (painted[key] === value) return;
    painted[key] = value;
    node[prop] = value;
  }

  var dateFormatter = null, lastMinute = -1;

  function renderClock(now) {
    var d = new Date(now);
    var h = d.getHours(), meridiem = '';
    if (settings.hour12) { meridiem = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; }
    paint(el.clockTime, 'textContent', (settings.hour12 ? h : pad(h)) + ':' + pad(d.getMinutes()));
    paint(el.clockSecs, 'textContent', pad(d.getSeconds()));
    paint(el.meridiem, 'textContent', meridiem);

    // the date and the zone only ever change on a minute boundary
    if (d.getMinutes() === lastMinute) return;
    lastMinute = d.getMinutes();

    if (!dateFormatter) {
      try {
        dateFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      } catch (e) { dateFormatter = { format: function (x) { return x.toDateString(); } }; }
    }
    paint(el.dateLabel, 'textContent', dateFormatter.format(d).toLowerCase());
    renderZone(d);
    if (window.Plan) Plan.tick();
  }

  function renderZone(d) {
    var zone = '', offset = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      new Intl.DateTimeFormat(undefined, { timeZoneName: 'shortOffset' }).formatToParts(d)
        .forEach(function (part) { if (part.type === 'timeZoneName') offset = part.value; });
    } catch (e) { /* older browsers */ }
    if (!offset) {
      var mins = -d.getTimezoneOffset();
      var rest = Math.abs(mins) % 60;
      offset = 'GMT' + (mins < 0 ? '-' : '+') + Math.floor(Math.abs(mins) / 60) + (rest ? ':' + pad(rest) : '');
    }
    var label = zone ? zone.split('/').pop().replace(/_/g, ' ').toLowerCase() + ' · ' + offset.toLowerCase() : offset;
    paint(el.zoneLabel, 'textContent', label);
  }

  /* The plant in the pot: this session's, grown as far as the time focused
     so far; between sessions, a seed waiting; in a break, the one just grown.
     Redrawn only when it has actually grown a little, not every frame. */
  var potKey = '';
  function paintRing(now) {
    if (!el.pot || !window.Plants) return;
    var kind, seed, g, label;
    if (timer.mode === 'break') {
      var last = window.Garden && Garden.last();
      seed = last ? last.id : 'rest';
      kind = last ? last.kind : Plants.pick(seed);
      g = last ? Plants.growthFor(last.mins) : 0;
      label = last ? 'your ' + Plants.name(kind) + ', grown' : 'an empty pot';
    } else {
      seed = timer.seed || 'next';
      kind = growingKind(now);
      g = timer.seed ? Plants.growthFor(focusedNow(now) / MIN) : 0;
      label = timer.seed ? Plants.name(kind) + ', growing' : 'a seed, ready to grow';
      if (timer.seed && window.Garden) noticeTurn(kind);
    }
    var key = seed + ':' + kind + ':' + Math.round(g * 250);
    if (key === potKey) return;
    potKey = key;
    el.pot.innerHTML = Plants.svg({ kind: kind, seed: seed, g: g, label: label });
    el.pot.dataset.kind = kind;
    el.pot.dataset.tier = Plants.tierOf(kind);
  }

  var frame = 0;

  function animateRing() {
    frame = timer.status === 'running' ? requestAnimationFrame(animateRing) : 0;
    paintRing(Date.now());
  }

  function syncRingAnimation() {
    if (timer.status === 'running' && !frame) frame = requestAnimationFrame(animateRing);
  }

  var PHASES = {
    focus: { idle: 'ready', running: 'focusing', paused: 'paused', done: 'done' },
    break: { idle: 'break', running: 'break time', paused: 'break paused', done: 'break over' }
  };

  function renderTimer(now) {
    var remaining = timer.status === 'running' ? timer.endAt - now : timer.remaining;
    var overtime = timer.status === 'done' && timer.endAt ? Math.max(0, now - timer.endAt) : 0;
    var up = counting();
    var shown = up ? todayFocused(now) : Math.max(0, remaining);

    paint(el.countdown, 'textContent', timer.status === 'done' && !up
      ? (overtime >= 1000 ? '+' + clockFace(overtime) : '0:00')
      : clockFace(shown));
    el.countdown.title = up ? 'Today\u2019s study, counting up \u2014 a new plant every half hour' : 'Click to set the length';

    paintRing(now);

    if (el.body.dataset.status !== timer.status) el.body.dataset.status = timer.status;
    if (el.body.dataset.mode !== timer.mode) el.body.dataset.mode = timer.mode;

    paint(el.phase, 'textContent', up && timer.status === 'idle' ? 'today' : PHASES[timer.mode][timer.status]);
    if (up) paint(el.stats, 'textContent', upLine(now));

    var doing = timer.mode === 'focus' ? (working || assignment()) : null;
    var growing = '';
    if (window.Plants) {
      var last = window.Garden && Garden.last();
      growing = timer.mode === 'break' ? (last ? 'your ' + Plants.name(last.kind) + ' is in the garden' : '')
        : timer.seed ? 'growing ' + (function (k) { return Garden.called(k, Plants.tierOf(k)); })(growingKind(Date.now()))
        : 'a seed, ready to grow';
    }
    paint(el.timerDoing, 'textContent', doing ? doing.title : growing);

    var labels = { idle: 'start', running: 'pause', paused: 'resume', done: 'again' };
    paint(el.startPause, 'textContent', labels[timer.status]);

    paint(el.reset, 'textContent', timer.mode === 'break' ? 'end break'
      : up && timer.status !== 'idle' ? 'finish' : 'reset');
    var resettable = timer.status !== 'idle' || timer.mode === 'break';
    el.reset.classList.toggle('is-gone', !resettable);
    el.reset.setAttribute('aria-hidden', resettable ? 'false' : 'true');
    el.reset.tabIndex = resettable ? 0 : -1;

    var title = anyRinging() ? 'alarm · pip'
      : timer.status === 'running'
      ? clockFace(shown) + (timer.mode === 'break' ? ' break · pip' : ' · pip')
      : timer.status === 'paused' ? 'paused · pip' : 'pip';
    if (document.title !== title) document.title = title;

    drawPresets();

  }


  // plants grown today, counted again only when the garden or the day changes
  var grownKey = '', grownCount = 0;
  function grownToday() {
    if (!window.Garden) return 0;
    var today = dayKey(), key = today + ':' + Garden.count();
    if (key !== grownKey) {
      grownKey = key;
      grownCount = Garden.thisWeek().plants.filter(function (p) { return p.day === today; }).length;
    }
    return grownCount;
  }

  /* Counting up, the line under the clock says when the next plant is due
     (the clock itself says how long today has been). */
  function upLine(now) {
    var every = PLANT_EVERY;
    if (!timer.seed || timer.status === 'idle') return 'a new plant every half hour of study';
    var left = Math.max(0, every - focusedNow(now));
    // (and how many today, where there is room to say it)
    var roomy = !window.matchMedia || window.matchMedia('(min-width: 600px)').matches;
    var grown = roomy ? grownToday() : 0;
    return 'next plant in ' + (left < MIN ? 'under a minute' : humanSpan(Math.ceil(left / MIN) * MIN)) +
      (grown ? ' · ' + grown + (grown === 1 ? ' plant' : ' plants') + ' today' : '');
  }

  function renderStats() {
    rollDay();
    var sessions = stats.sessions + (stats.sessions === 1 ? ' session' : ' sessions');
    var text;
    if (stats.sessions === 0 && stats.focused < MIN) text = 'no sessions yet — soon!';
    else if (stats.sessions === 0) text = humanSpan(stats.focused) + ' focused';    // the first, still going
    else if (stats.focused < MIN) text = sessions + ' done';
    else text = sessions + ' · ' + humanSpan(stats.focused) + ' focused';
    paint(el.stats, 'textContent', counting() ? upLine(Date.now()) : text);

    if (window.Garden) Garden.paintSill(el.sill);
  }

  var alarmSignature = '';

  function renderAlarms(now, force) {
    var signature = alarms.map(function (a) {
      return a.id + ':' + (a.ringing ? 'ring' : untilLabel(a.at - now));
    }).join('|') + '|' + settings.hour12;
    if (!force && signature === alarmSignature) return;
    alarmSignature = signature;

    el.alarmList.textContent = '';
    alarms.forEach(function (alarm) {
      var item = document.createElement('li');
      item.className = 'alarm' + (alarm.ringing ? ' is-ringing' : '');

      var face = document.createElement('button');
      face.type = 'button';
      face.className = 'alarm-face';
      face.dataset.id = alarm.id;
      face.title = alarm.ringing ? 'Dismiss' : 'Alarm at ' + timeOfDay(alarm.at);

      var when = document.createElement('span');
      when.className = 'alarm-when';
      when.textContent = timeOfDay(alarm.at);

      var note = document.createElement('span');
      note.className = 'alarm-in';
      note.textContent = alarm.ringing ? 'ringing!' : untilLabel(alarm.at - now);

      face.appendChild(when);
      face.appendChild(note);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'alarm-x';
      remove.dataset.remove = alarm.id;
      remove.setAttribute('aria-label', 'Remove the ' + timeOfDay(alarm.at) + ' alarm');
      remove.textContent = '×';

      item.appendChild(face);
      item.appendChild(remove);
      el.alarmList.appendChild(item);
    });

    el.alarmAdd.textContent = alarms.length ? '+ another' : '+ alarm';
    var next = alarms[0];
    el.alarmNote.hidden = !next;
    el.alarmNote.textContent = next ? (next.ringing ? '!' : timeOfDay(next.at)) : '';
    el.alarmBtn.classList.toggle('is-on', !!next);
    el.alarmBtn.classList.toggle('is-ringing', alarms.some(function (a) { return a.ringing; }));
  }

  function render() {
    var now = Date.now();
    renderClock(now);
    renderTimer(now);
    syncRingAnimation();
    renderStats();
    renderAlarms(now);
    syncRingOverlay();
  }

  /* ---------- loop ---------- */

  function tick() {
    var now = Date.now();
    checkAlarms(now);
    if (timer.status === 'running') {
      accrue(now);
      ripen(now);
      timer.remaining = timer.endAt - now;
      if (timer.remaining <= 0) { complete(false); return; }
      if (now - lastSave > 10000) save();
    }
    render();
  }

  setInterval(tick, 200);

  /* ---------- editing the length ---------- */

  function beginEdit() {
    if (timer.status === 'running') return;
    if (counting()) {
      // no length to type: show the lengths instead, which is how you go back to one
      clearTimeout(settingDone);
      el.bar.classList.add('is-setting');
      settingDone = setTimeout(function () { el.bar.classList.remove('is-setting'); }, 4000);
      return;
    }
    el.input.value = clockFace(timer.duration);
    el.countdown.hidden = true;
    el.input.hidden = false;
    clearTimeout(settingDone);
    el.bar.classList.add('is-setting');
    el.input.focus();
    el.input.select();
  }

  function endEdit(commit) {
    if (el.input.hidden) return;
    if (commit) {
      var parsed = parseDuration(el.input.value);
      if (parsed) setDuration(parsed, false);
    }
    el.input.hidden = true;
    el.countdown.hidden = false;
    // the lengths stay a moment, so a tap on one of them still lands
    clearTimeout(settingDone);
    settingDone = setTimeout(function () { el.bar.classList.remove('is-setting'); }, 4000);
    render();
  }

  var settingDone = 0;

  el.countdown.addEventListener('click', beginEdit);
  el.input.addEventListener('blur', function () { endEdit(true); });
  el.input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); endEdit(true); }
    if (event.key === 'Escape') { event.preventDefault(); endEdit(false); }
  });

  /* ---------- adding an alarm ---------- */

  function beginAlarm() {
    if (el.alarmPop.hidden) openPop('alarm', true);
    el.alarmInput.value = '';
    el.alarmInput.hidden = false;
    el.alarmAdd.hidden = true;
    el.alarmInput.focus();
  }

  function endAlarm(commit) {
    if (el.alarmInput.hidden) return;
    if (commit) addAlarm(parseMoment(el.alarmInput.value));
    el.alarmInput.hidden = true;
    el.alarmAdd.hidden = false;
  }

  el.alarmAdd.addEventListener('click', beginAlarm);
  el.alarmInput.addEventListener('blur', function () { endAlarm(true); });
  el.alarmInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); endAlarm(true); }
    if (event.key === 'Escape') { event.preventDefault(); endAlarm(false); }
  });

  el.alarmList.addEventListener('click', function (event) {
    var remove = event.target.closest('[data-remove]');
    var face = event.target.closest('.alarm-face');
    var id = remove ? remove.dataset.remove : face ? face.dataset.id : null;
    if (!id) return;
    var target = alarms.filter(function (a) { return a.id === id; })[0];
    removeAlarm(id);                          // tapping an alarm dismisses it
    render();
  });

  el.ringDismiss.addEventListener('click', dismissRinging);
  el.ringOverlay.addEventListener('click', function (event) {
    if (event.target === el.ringOverlay) dismissRinging();
  });

  /* ---------- controls ---------- */

  el.startPause.addEventListener('click', toggle);
  /* Counting up, the button beside start finishes the session: its plant goes
     into the garden and the break begins. Too short to grow anything, it is
     just a reset. */
  function resetOrFinish() {
    if (counting() && timer.status !== 'idle') {
      accrue(Date.now());
      if (timer.grown >= (window.Garden ? Garden.LEAST : 5) * MIN) { complete(false); return; }
    }
    reset();
  }

  el.reset.addEventListener('click', resetOrFinish);
  el.minus.addEventListener('click', function () { adjust(-5 * MIN); });
  el.plus.addEventListener('click', function () { adjust(5 * MIN); });

  var presetsDrawn = '';
  function drawPresets() {
    var want = settings.presets.join(',');
    if (want !== presetsDrawn) {
      presetsDrawn = want;
      el.presets.textContent = '';
      settings.presets.forEach(function (mins) {
        var button = document.createElement('button');
        button.type = 'button';
        button.dataset.min = mins;
        button.textContent = mins;
        el.presets.appendChild(button);
      });
    }
    Array.prototype.forEach.call(el.presets.children, function (button) {
      var active = !settings.countUp && Math.round(settings.focusMs / MIN) === +button.dataset.min;
      button.setAttribute('aria-current', active ? 'true' : 'false');
    });
    el.countUp.setAttribute('aria-pressed', String(!!settings.countUp));
    var tip = settings.countUp ? 'Counting up today\u2019s study, a new plant every half hour \u2014 tap for a session of a set length'
      : 'Count up today\u2019s study instead, with no end: a new plant every half hour';
    if (el.countUp.title !== tip) el.countUp.title = tip;
    document.body.classList.toggle('counting-up', !!settings.countUp);
  }

  el.countUp.addEventListener('click', function () {
    if (timer.mode === 'focus' && timer.status !== 'idle') {
      if (window.Motion) Motion.toast('finish or reset this session first');
      return;
    }
    settings.countUp = !settings.countUp;
    if (timer.mode === 'focus') {
      timer.duration = focusLength();
      timer.remaining = timer.duration;
    }
    save(); render();
  });

  /* Everything the settings page is allowed to change, and nothing else. */
  function wirePanel() {
    if (!window.Panel) return;
    Panel.init({
      presets: function () { return settings.presets.slice(); },
      setPresets: function (list) {
        settings.presets = list.map(function (n) { return Math.max(1, Math.min(600, Math.round(n))); }).slice(0, 8);
        save(); render();
      },
      breakMs: function () { return settings.breakMs; },
      setBreakMs: function (ms) { settings.breakMs = Math.max(MIN, Math.min(2 * HOUR, ms)); save(); render(); },

      sound: function () { return settings.sound; },
      setSound: function (on) {
        settings.sound = !!on;
        el.soundBtn.setAttribute('aria-pressed', String(settings.sound));
        if (settings.sound) { unlockAudio(); chime('blip'); }
        save();
      },
      notify: function () { return settings.notify; },
      setNotify: function (on) {
        if (!on) { settings.notify = false; el.notifyBtn.setAttribute('aria-pressed', 'false'); save(); return; }
        askToNotify();
      },

      theme: function () { return settings.theme; },
      setTheme: function (value) { settings.theme = value; applyTheme(); save(); },
      textSize: function () { return settings.textSize; },
      setTextSize: function (value) {
        settings.textSize = TEXT_SIZES[value] ? value : 'large';
        applyTextSize();
        save();
        if (window.Plan) Plan.render();       // the timeline measures itself in the new size
      },

      hour12: function () { return settings.hour12; },
      setHour12: function (on) {
        settings.hour12 = !!on;
        painted = {}; lastMinute = -1;
        if (window.Plan) Plan.setHour12(settings.hour12);
        save(); render();
      },

      dayStart: function () { return settings.dayStart; },
      dayEnd: function () { return settings.dayEnd; },
      setDay: function (start, end) {
        settings.dayStart = start;
        settings.dayEnd = end;
        if (window.Plan) {
          Plan.setDay(start, end);
          if (window.Store) Store.setDayStart(start);
          settings.dayStart = Plan.dayStart();
          settings.dayEnd = Plan.dayEnd();
        }
        save();
      },

      freeFrom: function () { return { weekday: settings.freeFrom, weekend: settings.weekendFrom }; },
      setFreeFrom: function (weekday, weekend) {
        if (typeof weekday === 'number') settings.freeFrom = Math.max(0, Math.min(1380, weekday));
        if (typeof weekend === 'number') settings.weekendFrom = Math.max(0, Math.min(1380, weekend));
        if (window.Plan) Plan.setFreeFrom(settings.freeFrom, settings.weekendFrom);
        save();
      },

      setLoad: function (work, practice) {
        settings.capWork = work;
        settings.capPractice = practice;
        if (window.Plan) Plan.setCaps(work, practice);
        save();
      },

      exportData: exportData,
      importData: importData,
      openSync: function () { Panel.show(false); openPop('menu', true); },
      syncStatus: function () { return el.syncStatus ? el.syncStatus.textContent : 'local only'; }
    });
  }

  el.presets.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-min]');
    if (!button) return;
    var length = +button.dataset.min * MIN;
    if (settings.countUp) {
      if (timer.mode === 'focus' && timer.status !== 'idle') {
        if (window.Motion) Motion.toast('finish this session first \u2014 then pick a length');
        return;
      }
      settings.countUp = false;
    }
    if (timer.mode === 'break') {
      // choose the next session length without cutting the break short
      settings.focusMs = clampDuration(length);
      save(); render();
    } else {
      setDuration(length, true);
    }
  });

  el.clock.addEventListener('click', function () {
    settings.hour12 = !settings.hour12;
    painted = {};
    lastMinute = -1;
    if (window.Plan) Plan.setHour12(settings.hour12);
    save(); render();
  });

  el.soundBtn.addEventListener('click', function () {
    settings.sound = !settings.sound;
    el.soundBtn.setAttribute('aria-pressed', String(settings.sound));
    if (settings.sound) { unlockAudio(); chime('blip'); }
    save();
  });

  function askToNotify() {
    if (!('Notification' in window)) return;
    Notification.requestPermission().then(function (result) {
      settings.notify = result === 'granted';
      el.notifyBtn.setAttribute('aria-pressed', String(settings.notify));
      save();
      if (window.Panel) Panel.refresh();
    });
  }

  el.notifyBtn.addEventListener('click', function () {
    if (!('Notification' in window)) return;
    if (settings.notify) {
      settings.notify = false;
      el.notifyBtn.setAttribute('aria-pressed', 'false');
      save();
      return;
    }
    askToNotify();
  });

  // the garden: from the menu, the plant, or the row of this week's plants
  [el.gardenBtn, el.pot, el.sill].forEach(function (button) {
    if (!button) return;
    button.addEventListener('click', function () {
      if (button === el.pot && zen()) return;
      openPop('menu', false);
      if (window.Garden) Garden.open();
    });
  });

  /* The two buttons in the top corner each open a small panel just under
     themselves: the alarms, and everything else -- who you are, then the
     switches. One at a time; a click anywhere else, or Escape, puts it away. */
  var POPS = {
    alarm: { btn: el.alarmBtn, pop: el.alarmPop },
    menu:  { btn: el.menuBtn,  pop: el.menuPop }
  };
  var openedAt = 0;

  function openPop(name, force) {
    var want = POPS[name];
    var open = typeof force === 'boolean' ? force : want.pop.hidden;
    Object.keys(POPS).forEach(function (other) {
      if (other === name) return;
      POPS[other].pop.hidden = true;
      POPS[other].btn.setAttribute('aria-expanded', 'false');
    });
    want.pop.hidden = !open;
    want.btn.setAttribute('aria-expanded', String(open));
    if (open) {
      openedAt = Date.now();
      if (name === 'menu') renderSync();
      if (window.Motion) Motion.place(want.pop, want.btn);
    }
  }

  function closePops() {
    var any = false;
    Object.keys(POPS).forEach(function (name) {
      if (!POPS[name].pop.hidden) { any = true; openPop(name, false); }
    });
    return any;
  }

  Object.keys(POPS).forEach(function (name) {
    POPS[name].btn.addEventListener('click', function (event) {
      event.stopPropagation();
      openPop(name);
    });
    POPS[name].pop.addEventListener('click', function (event) { event.stopPropagation(); });
  });

  // the menu's rows do their thing and the menu gets out of the way
  ['settingsBtn', 'fullBtn'].forEach(function (id) {
    el[id].addEventListener('click', function () { openPop('menu', false); });
  });

  document.addEventListener('click', function () {
    if (Date.now() - openedAt < 60) return;     // the click that opened it, still on its way up
    closePops();
  });

  window.addEventListener('resize', function () {
    Object.keys(POPS).forEach(function (name) {
      if (!POPS[name].pop.hidden && window.Motion) Motion.place(POPS[name].pop, POPS[name].btn);
    });
  });

  function renderSync() {
    var status = Store.remote.status();
    var baked = Store.remote.configured();
    var waiting = Store.pending();
    var email = Store.remote.email();
    var inside = Store.remote.signedIn();

    el.authForm.hidden = inside;
    el.authAccount.hidden = !inside;
    paint(el.authWho, 'textContent', inside ? email || 'this account' : 'your desk, everywhere');
    // the first letter of who you are, as the account page draws it
    paint(el.authFace, 'textContent', inside ? (email || '?').charAt(0).toUpperCase() : '');
    el.authFace.classList.toggle('is-out', !inside);
    var text = status === 'synced'
      ? (waiting ? '✓ synced · ' + waiting + ' waiting' : '✓ synced')
      : status === 'syncing' ? 'syncing…'
      : status === 'signed out' ? 'only on this browser'
      : status === 'connecting' ? 'connecting…'
      : status === 'off' ? (baked ? 'starting…' : 'only on this browser')
      : status;
    // the database is a version behind this page: whoever runs it needs to know
    if (inside && window.Sync && Sync.behind && Sync.behind().length) text += ' \u00b7 the database needs supabase/schema.sql run again';
    paint(el.syncStatus, 'textContent', text);
    var dot = !inside ? '' : status === 'synced' ? (waiting ? 'is-waiting' : 'is-synced')
      : status === 'syncing' || status === 'connecting' ? 'is-waiting' : 'is-trouble';
    el.syncDot.className = 'tool-dot ' + dot;
    el.menuBtn.title = 'Settings and your account' + (inside ? ' \u00b7 ' + text.replace(/^\u2713 /, '') : '');
  }

  el.authOut.addEventListener('click', function () {
    Store.remote.signOut().then(function () {
      paint(el.syncStatus, 'textContent', 'signed out — this browser keeps its own copy');
      renderSync();
    });
  });

  function exportData() {
    var blob = new Blob([Store.exportJSON()], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'pip-' + Store.dayKey() + '.json';
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
  }

  function importData() {
    var text = window.prompt('Paste a pip export');
    if (!text) return;
    try { Store.importJSON(text); if (window.Motion) Motion.toast('imported'); }
    catch (err) { if (window.Motion) Motion.toast('that did not look like an export'); }
  }

  function effectiveTheme() {
    if (settings.theme !== 'auto') return settings.theme;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function applyTheme() {
    if (settings.theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', settings.theme);
    el.themeBtn.setAttribute('aria-pressed', String(effectiveTheme() === 'dark'));
  }

  /* Everything in the app is sized from the root, so one number makes all of
     it bigger together -- the words and the room around them -- rather than
     cramming larger text into the same boxes. A percentage, so whatever size
     the browser itself is set to is the starting point. */
  /* ...but only as far as the screen has room for. A 300-pixel phone cannot
     hold the timer, the day and the tag tiles at a bigger size -- the tiles
     end up with no height at all -- so the size grows with the width: as it
     always was at 320px, the full step up from about 375px, which is most
     phones. */
  var TEXT_SIZES = {
    normal: '100%',
    large: 'clamp(100%, calc(100% + (100vw - 320px) * 0.036), 112.5%)',
    larger: 'clamp(100%, calc(100% + (100vw - 320px) * 0.073), 125%)'
  };

  function applyTextSize() {
    document.documentElement.style.fontSize = TEXT_SIZES[settings.textSize] || TEXT_SIZES.large;
  }

  // following the system: the menu's switch says what is showing now
  if (window.matchMedia) {
    var scheme = window.matchMedia('(prefers-color-scheme: dark)');
    var follow = function () { if (settings.theme === 'auto') applyTheme(); };
    if (scheme.addEventListener) scheme.addEventListener('change', follow);
    else if (scheme.addListener) scheme.addListener(follow);
  }

  el.themeBtn.addEventListener('click', function () {
    settings.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
    applyTheme();
    save();
  });

  /* Focus mode: the timer alone, filling the screen -- the plant, the time,
     what it is for, start. Full screen as well where the browser allows it,
     and leaving full screen (Esc does that before the page ever hears it)
     leaves focus mode with it. */
  var zenFull = false;
  function zen() { return document.body.classList.contains('zen'); }

  function setZen(on) {
    on = !!on;
    if (zen() === on) return;
    closePops();
    document.body.classList.toggle('zen', on);
    if (on) {
      if (window.Garden) Garden.close();
      var root = document.documentElement;
      if (root.requestFullscreen && !document.fullscreenElement) {
        zenFull = true;
        Promise.resolve(root.requestFullscreen()).catch(function () { zenFull = false; });
      }
      el.zenExit.focus({ preventScroll: true });
    } else {
      var wasFull = zenFull;
      zenFull = false;
      if (wasFull && document.fullscreenElement && document.exitFullscreen) {
        Promise.resolve(document.exitFullscreen()).catch(function () {});
      }
      el.zenBtn.focus({ preventScroll: true });
    }
    render();
  }

  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && zenFull) { zenFull = false; setZen(false); }
  });

  el.fullBtn.addEventListener('click', function () { setZen(!zen()); });
  el.zenBtn.addEventListener('click', function () { setZen(true); });
  el.zenExit.addEventListener('click', function () { setZen(false); });

  document.addEventListener('keydown', function (event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    var tag = (event.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;

    if (anyRinging() && (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      dismissRinging();
      return;
    }
    if (event.key === 'Escape' && closePops()) return;
    if (event.key === 'Escape' && zen()) { setZen(false); return; }

    switch (event.key) {
      case ' ': case 'Spacebar':
        event.preventDefault(); toggle(); break;
      case 'Enter':
        if (document.activeElement === document.body) { event.preventDefault(); toggle(); }
        break;
      case 'r': case 'R': resetOrFinish(); break;
      case 'a': case 'A': event.preventDefault(); beginAlarm(); break;
      case 'e': case 'E': event.preventDefault(); beginEdit(); break;
      case 'g': case 'G': if (window.Garden) Garden.open(); break;
      case 'f': case 'F': el.fullBtn.click(); break;
      case 's': case 'S': el.soundBtn.click(); break;
      case 't': case 'T': el.themeBtn.click(); break;
      case ',': el.settingsBtn.click(); break;
      case 'ArrowUp': event.preventDefault(); adjust(MIN); break;
      case 'ArrowDown': event.preventDefault(); adjust(-MIN); break;
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { accrue(Date.now()); save(); }
    else { if (timer.status === 'running') requestWakeLock(); render(); }
  });

  window.addEventListener('pagehide', function () { accrue(Date.now()); save(); });

  /* ---------- restore ---------- */

  (function restore() {
    var storedStats = read(KEY_STATS, OLD_KEYS.stats);
    if (storedStats && storedStats.day) {
      stats = { day: storedStats.day, sessions: storedStats.sessions || 0, focused: storedStats.focused || 0 };
      rollDay();
    }

    var storedAlarms = read(KEY_ALARMS, OLD_KEYS.alarms);
    if (storedAlarms && storedAlarms.length) {
      var cutoff = Date.now() - HOUR;   // anything older than an hour has had its moment
      alarms = storedAlarms.filter(function (a) { return a && a.at > cutoff; })
        .map(function (a) { return { id: a.id, at: a.at, ringing: a.at <= Date.now(), calls: RECALLS, lastCall: Date.now() }; })
        .sort(function (a, b) { return a.at - b.at; });
    }

    var stored = read(KEY_STATE, OLD_KEYS.state);
    if (stored) {
      if (stored.settings) {
        settings.hour12 = !!stored.settings.hour12;
        settings.sound = stored.settings.sound !== false;
        settings.notify = !!stored.settings.notify;
        settings.theme = stored.settings.theme || 'auto';
        settings.countUp = !!stored.settings.countUp;
        /* Counting up the day is how pip starts now, so a desk from before
           it starts that way too -- once, and not in the middle of a
           session (it waits for the next time it is opened between them). */
        if ((stored.settings.version || 1) < 2) {
          var midway = stored.mode !== 'break' && stored.status && stored.status !== 'idle';
          if (midway) settings.version = 1; else settings.countUp = true;
        }
        if (TEXT_SIZES[stored.settings.textSize]) settings.textSize = stored.settings.textSize;
        if (Array.isArray(stored.settings.presets) && stored.settings.presets.length) {
          settings.presets = stored.settings.presets
            .map(function (n) { return Math.max(1, Math.min(600, Math.round(+n) || 30)); })
            .slice(0, 8);
        }
        if (typeof stored.settings.capWork === 'number') settings.capWork = stored.settings.capWork;
        if (typeof stored.settings.capPractice === 'number') settings.capPractice = stored.settings.capPractice;
        if (typeof stored.settings.dayStart === 'number') settings.dayStart = stored.settings.dayStart;
        if (typeof stored.settings.dayEnd === 'number') settings.dayEnd = stored.settings.dayEnd;
        if (typeof stored.settings.breakMs === 'number') settings.breakMs = stored.settings.breakMs;
        if (typeof stored.settings.freeFrom === 'number') settings.freeFrom = stored.settings.freeFrom;
        if (typeof stored.settings.weekendFrom === 'number') settings.weekendFrom = stored.settings.weekendFrom;
        settings.focusMs = clampDuration(stored.settings.focusMs || stored.duration || settings.focusMs);
        settings.breakMs = clampDuration(stored.settings.breakMs || settings.breakMs);
      }
      timer.mode = stored.mode === 'break' ? 'break' : 'focus';
      timer.duration = clampDuration(stored.duration || settings.focusMs);
      timer.remaining = typeof stored.remaining === 'number' ? stored.remaining : timer.duration;
      timer.endAt = stored.endAt || null;
      timer.status = stored.status || 'idle';
      timer.seed = typeof stored.seed === 'string' ? stored.seed : null;
      timer.grown = typeof stored.grown === 'number' ? stored.grown : 0;
      timer.luck = typeof stored.luck === 'number' ? Math.max(1, Math.min(1.6, stored.luck)) : 1;
      lastAccrual = stored.lastAccrual || Date.now();

      var now = Date.now();
      if (timer.status === 'running' && timer.endAt) {
        if (now >= timer.endAt) {
          accrue(now);
          // it ran out while the page was closed
          if (now - timer.endAt > HOUR) reset(true);
          else complete(true);
        }
      } else if (timer.status === 'running') {
        timer.status = 'paused';
      }
      if (timer.status === 'done' && timer.endAt && now - timer.endAt > HOUR) reset(true);
    }
    // between sessions, the next one is the kind the settings say: counting up has no end to reach
    if (timer.mode === 'focus' && timer.status === 'idle') {
      timer.duration = focusLength();
      timer.remaining = timer.duration;
    }

    if (settings.notify && (!('Notification' in window) || Notification.permission !== 'granted')) {
      settings.notify = false;
    }

    applyTheme();
    applyTextSize();
    // before anything asks what day it is
    if (window.Store) Store.setDayStart(settings.dayStart);
    if (window.Plan) {
      Plan.init({ hour12: settings.hour12 });   // before the first render reaches into it
      Plan.setDay(settings.dayStart, settings.dayEnd);
      Plan.setCaps(settings.capWork, settings.capPractice);
      Plan.setFreeFrom(settings.freeFrom, settings.weekendFrom);
    }
    // your calendar's events join the day; when they change, so does the plan
    if (window.Calendar) {
      Calendar.init();
      Calendar.onChange(function () { if (window.Plan) Plan.render(); });
    }
    // the AI plans tonight when things have changed and gone quiet; when it
    // starts thinking, finishes, or cannot, the plan shows it
    if (window.Ai) {
      Ai.init();
      Ai.onChange(function () { if (window.Plan) Plan.render(); });
    }
    wirePanel();
    el.soundBtn.setAttribute('aria-pressed', String(settings.sound));
    el.notifyBtn.setAttribute('aria-pressed', String(settings.notify));
    if (timer.status === 'running') requestWakeLock();
    render();

    renderSync();
    // the front page links straight at the sign-in panel, whether that opens
    // the app fresh or the app is already sitting there
    function openFromHash() {
      if (location.hash !== '#sign-in') return;
      openPop('menu', true);
      history.replaceState(null, '', location.pathname + location.search);
    }
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    // the sync status changes on its own -- when rows arrive, when a push
    // fails, when a session expires -- so the panel follows it
    Store.subscribe(function () { renderSync(); });
    if (window.Garden) {
      Garden.init();
      Garden.onChange(function () { potKey = ''; renderStats(); paintRing(Date.now()); });
    }
  })();
})();
