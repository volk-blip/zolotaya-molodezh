/* Золотая молодежь: the bot's shared settings and message texts. One file for both sides: the CRM (settings page,
   announcement window, trip page) and the bot on the PC (bot/rules.js), so a text edited in the CRM is the text the bot sends.
   Settings live in Firestore meta/config, field "bot"; anything missing falls back to DEF and TX below. */
(function (root) {
  var BP = typeof module !== 'undefined' && module.exports ? require('./busplan.js') : root.BusPlan;

  var DEF = {
    reportOn: true, reportAt: '20:00',   // evening report to «Шлифовка»
    remindOn: true, remindAt: '19:00',   // reminder the evening before a trip
    busOn: true, busLead: 60,            // «Я в автобусе» poll, minutes before the first departure
    testers: [],                         // extra numbers for the test mode
    chat: 'test',                        // private chat: off, test (managers and testers only), on
    replies: true,                       // private answer to each poll tap
    perDay: 60,                          // most messages the number sends in a day
    step: 25,                            // minutes between pickups when a trip has no buses
    risk: 3,                             // health + route difficulty from which a sign-up waits for a manager; 0 = never
    tripTime: '07:30', tripSeats: 50, tripPrice: 140
  };

  var TX = {
    anons: '*{место}*\n📅 {дата}\n{сбор}\n💰 {цена} ₪ · свободно {свободно}\n\nОтветьте в опросе ниже, одним нажатием. Подтверждение придёт вам лично.',
    pollAnons: 'Едете с нами?',
    yes: '*{имя}, вы записаны ✅*\n\n*{место}*\n📅 {дата}\n🚌 Выезд {время} · {точка}\n💰 {цена} ₪, оплата в автобусе\n\nЕсли планы изменятся, выберите «Не еду» в опросе.',
    wait: '*{имя}, мест пока нет*\n\nВы в листе ожидания: {место}, {число}.\nЕсли место освободится, Татьяна или Ирена напишут вам.',
    risk: '*{имя}, заявка принята*\n\nМаршрут «{место}» бывает непростым.\nТатьяна или Ирена свяжутся с вами и всё подскажут.',
    cancel: '*{имя}, запись отменена*\n\n{место}, {число}.\nБудем ждать вас в следующий раз.',
    question: '*{имя}, вопрос передан*\n\nПоездка: {место}, {число}.\nТатьяна или Ирена напишут вам в ближайшее время.',
    hello: '*Здравствуйте! Я бот «Золотой молодежи»* 👋\n\nБуду присылать сюда анонсы поездок.\nЧтобы записаться, нажмите «Еду» в опросе под анонсом.\nПодтверждение придёт вам лично.',
    remind: '*Завтра едем: {место}*\n📅 {дата}\n{сбор}\n\nВозьмите воду, головной убор и удобную обувь.',
    pollBus: 'Доброе утро! Когда сядете в автобус, отметьтесь'
  };

  // which placeholders each text may use, for the settings page
  var KEYS = {
    anons: ['место', 'дата', 'сбор', 'цена', 'свободно'], pollAnons: [],
    yes: ['имя', 'место', 'дата', 'число', 'время', 'точка', 'цена'], wait: ['имя', 'место', 'дата', 'число'],
    risk: ['имя', 'место', 'дата', 'число'], cancel: ['имя', 'место', 'дата', 'число'], question: ['имя', 'место', 'дата', 'число'],
    hello: [], remind: ['место', 'дата', 'сбор'], pollBus: []
  };

  var hm = function (s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s)); };
  var num = function (v, d, lo, hi) { v = Number(v); return isFinite(v) && v >= lo && v <= hi ? Math.round(v) : d; };

  function cfg(c) {
    c = c || {};
    var o = {
      reportOn: c.reportOn !== false, reportAt: hm(c.reportAt) ? c.reportAt : DEF.reportAt,
      remindOn: c.remindOn !== false, remindAt: hm(c.remindAt) ? c.remindAt : DEF.remindAt,
      busOn: c.busOn !== false, busLead: num(c.busLead, DEF.busLead, 10, 180),
      replies: c.replies !== false,
      chat: ['off', 'test', 'on'].indexOf(c.chat) >= 0 ? c.chat : DEF.chat,
      testers: (Array.isArray(c.testers) ? c.testers : []).map(String).filter(function (x) { return x.replace(/\D/g, '').length >= 9; }).slice(0, 10),
      perDay: num(c.perDay, DEF.perDay, 10, 200),
      step: num(c.step, DEF.step, 0, 90),
      risk: num(c.risk, DEF.risk, 0, 6),
      tripTime: hm(c.tripTime) ? c.tripTime : DEF.tripTime,
      tripSeats: num(c.tripSeats, DEF.tripSeats, 1, 200),
      tripPrice: num(c.tripPrice, DEF.tripPrice, 0, 10000),
      tx: {}
    };
    var t = c.tx || {};
    for (var k in TX) o.tx[k] = typeof t[k] === 'string' && t[k].trim() ? t[k].slice(0, k.indexOf('poll') === 0 ? 255 : 1500) : TX[k];
    return o;
  }

  /* dates in Russian */
  var ru = function (day, o) { var x = {}; for (var k in o) x[k] = o[k]; x.timeZone = 'UTC'; return new Date(day + 'T12:00:00Z').toLocaleDateString('ru-RU', x); };
  var fmtD = function (day) { return ru(day, { day: 'numeric', month: 'long' }); };
  var cap = function (s) { return s ? s[0].toUpperCase() + s.slice(1) : s; };
  var fmtWdD = function (day) { return cap(ru(day, { weekday: 'long' })) + ', ' + fmtD(day); };
  var plural = function (n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var mins = function (s) { var p = String(s || '08:00').split(':').map(Number); return p[0] * 60 + (p[1] || 0); };
  var clock = function (m) { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };

  /* fill a text: {имя} and the rest. An empty value takes its « · » with it; a line left with nothing to say is dropped;
     with no name, "{имя}, вы записаны" becomes "Вы записаны". */
  var E = '\u0000';
  function fill(tpl, v) {
    var s = String(tpl || '');
    if (!v['имя']) s = s.replace(/\{имя\}[,!]?\s*([^\s])/g, function (_, c) { return c.toUpperCase(); });
    s = s.replace(/\{([а-яё_]+)\}/gi, function (m, k) { k = k.toLowerCase(); if (!(k in v)) return m; var x = v[k]; return x === '' || x == null ? E : String(x); });
    return s.split('\n').map(function (l) {
      if (l.indexOf(E) < 0) return l;
      l = l.replace(/\s*·\s*\u0000/g, '').replace(/\u0000\s*·\s*/g, '').replace(/\u0000/g, '').replace(/\s+$/, '');
      return /[0-9A-Za-zА-Яа-яЁё]/.test(l) ? l : null;
    }).filter(function (l) { return l !== null; }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* pickups. With buses: each group's own stop and its planned time (road times saved with the bus).
     Without: the trip's time, then every c.step minutes, group by group. */
  function busStops(trip, place) {
    var out = {};
    (trip.buses || []).forEach(function (b) {
      if (!b || !b.start) return;
      var pts = [b.start].concat(b.stops || []), all = pts.concat([{ n: (place && place.name) || '', lat: place && place.lat, lng: place && place.lng, dest: true }]);
      var legs = b.route && b.route.legs && b.route.legs.length === all.length - 1 ? b.route.legs : null;
      if (!legs && BP && all.every(function (p) { return p.lat != null && p.lng != null; })) legs = BP.straightLegs(all);
      var PP = legs && BP ? BP.plan(all, legs, trip.date || '2000-01-01') : null;
      pts.forEach(function (p, i) {
        var t = PP ? clock(new Date(PP[i].arr).getHours() * 60 + new Date(PP[i].arr).getMinutes()) : (p.t || (i === 0 ? b.start.t : ''));
        if (!t) return;
        (p.g || []).forEach(function (g) { if (out[g] == null) out[g] = { time: t, point: p.n || '', bus: b.name || '' }; });
      });
    });
    return out;
  }
  function meetPoints(trip, groups, c, place) {
    c = c && c.tx ? c : cfg(c);
    var base = mins(trip.time), byBus = busStops(trip, place), list = groups || [];
    return (trip.groups || []).map(function (gid, i) {
      var g = null; for (var j = 0; j < list.length; j++) if (String(list[j].id) === String(gid)) g = list[j];
      var b = byBus[gid];
      if (b) return { gid: gid, time: b.time, point: b.point || (g && (g.point || g.name)) || '' };
      return { gid: gid, time: clock(base + i * c.step), point: (g && (g.point || g.name)) || '' };
    }).sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : 0; });
  }
  // the earliest departure of the trip: the first bus out, else the trip's own time
  function firstDeparture(trip) {
    var t = mins(trip.time);
    (trip.buses || []).forEach(function (b) { if (b && b.start && b.start.t) t = Math.min(t, mins(b.start.t)); });
    return t;
  }

  function sbor(points, trip) {
    if (points.length === 1) return '🚌 Выезд ' + points[0];
    if (points.length) return ['🚌 Сбор:'].concat(points.map(function (p) { return '     ' + p; })).join('\n');
    return '🚌 Выезд в ' + (trip.time || '');
  }
  var pname = function (place) { return (place && place.name) || 'Поездка'; };
  var first = function (p) { var n = String((p && p.name) || '').trim(); return n && !/^\+?\d/.test(n) ? n.split(/\s+/)[0] : ''; };

  var text = {
    anons: function (trip, place, points, free, c) {
      c = c && c.tx ? c : cfg(c);
      return fill(c.tx.anons, { 'место': pname(place), 'дата': fmtWdD(trip.date), 'число': fmtD(trip.date), 'сбор': sbor(points, trip), 'цена': trip.price, 'свободно': free + ' ' + plural(free, 'место', 'места', 'мест') });
    },
    reply: function (kind, o, c) {
      c = c && c.tx ? c : cfg(c);
      if (!c.tx[kind] || KEYS[kind] == null || kind.indexOf('poll') === 0 || kind === 'anons' || kind === 'hello' || kind === 'remind') return '';
      var trip = o.trip || {};
      return fill(c.tx[kind], { 'имя': first(o.person), 'место': pname(o.place), 'дата': fmtWdD(trip.date), 'число': fmtD(trip.date), 'время': trip.time || '', 'точка': o.point || '', 'цена': trip.price == null ? '' : trip.price });
    },
    hello: function (c) { c = c && c.tx ? c : cfg(c); return fill(c.tx.hello, {}); },
    remind: function (trip, place, points, c) {
      c = c && c.tx ? c : cfg(c);
      return fill(c.tx.remind, { 'место': pname(place), 'дата': fmtWdD(trip.date), 'число': fmtD(trip.date), 'сбор': sbor(points, trip) });
    }
  };

  // sample data for the settings preview
  var SAMPLE = {
    trip: { date: '2027-01-12', time: '07:30', price: 120, seats: 50 },
    place: { name: 'Масада и Мёртвое море' },
    person: { name: 'Анна Коган' },
    points: ['07:30 · Холон, у мэрии', '07:55 · Бат-Ям, ул. Бальфур'],
    point: 'Холон, у мэрии'
  };
  function preview(kind, c) {
    c = c && c.tx ? c : cfg(c);
    var s = SAMPLE;
    if (kind === 'anons') return text.anons(s.trip, s.place, s.points, 18, c);
    if (kind === 'remind') return text.remind(s.trip, s.place, s.points, c);
    if (kind === 'hello') return text.hello(c);
    if (kind === 'pollAnons' || kind === 'pollBus') return c.tx[kind];
    return text.reply(kind, { person: s.person, trip: s.trip, place: s.place, point: s.point }, c);
  }

  var riskOf = function (person, place, c) { c = c && c.tx ? c : cfg(c); return c.risk > 0 && (Number(person && person.health) || 0) + (Number(place && place.diff) || 0) >= c.risk; };

  var api = { DEF: DEF, TX: TX, KEYS: KEYS, cfg: cfg, fill: fill, meetPoints: meetPoints, firstDeparture: firstDeparture, text: text, preview: preview, riskOf: riskOf, mins: mins, clock: clock, fmtD: fmtD, fmtWdD: fmtWdD, plural: plural };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BotMsg = api;
})(typeof window !== 'undefined' ? window : this);
