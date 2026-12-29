/* Trip arithmetic shared by the CRM page, the bot and the importer: party size, money, seating, form answers.
   trip.info[pid] = {n, w, stop, pay, sum, to, due, note}; trip.plan[seat] = "pid:k" (k = place inside the party). */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.TripCalc = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var str = function (v) { return String(v == null ? '' : v).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var low = function (v) { return str(v).toLowerCase().replace(/ё/g, 'е'); };
  var inf = function (t, pid) { return (t && t.info && t.info[pid]) || {}; };
  var size = function (t, pid) { var n = Math.floor(Number(inf(t, pid).n)); return n >= 1 ? n : 1; };
  // regs may be the page's list [{p,s,a}] or the database map {pid:[s,a]}
  var list = function (t) { var r = (t && t.regs) || []; return Array.isArray(r) ? r : Object.keys(r).filter(function (k) { return Array.isArray(r[k]); }).map(function (k) { return { p: k, s: r[k][0], a: r[k][1] }; }); };
  var heads = function (t, s) { return list(t).reduce(function (a, r) { return a + (r.s === s ? size(t, r.p) : 0); }, 0); };

  /* money */
  var due = function (t, pid) { var i = inf(t, pid); if (i.pay === 'free') return 0; return i.due != null && i.due !== '' ? Number(i.due) || 0 : (Number(t.price) || 0) * size(t, pid); };
  var got = function (t, pid) { var i = inf(t, pid); if (i.pay !== 'paid') return 0; return i.sum != null && i.sum !== '' ? Number(i.sum) || 0 : due(t, pid); };
  var left = function (t, pid) { return Math.max(0, due(t, pid) - got(t, pid)); };
  function money(t) {
    var m = { due: 0, got: 0, left: 0, by: {}, unpaid: [], bus: 0 };
    list(t).forEach(function (r) {
      if (r.s !== 'yes') return; var i = inf(t, r.p), g = got(t, r.p), l = left(t, r.p);
      m.due += due(t, r.p); m.got += g; m.left += l;
      if (g) { var w = str(i.to) || 'Не указано'; m.by[w] = (m.by[w] || 0) + g; }
      if (i.pay === 'bus') m.bus += l;
      if (l > 0 || (!i.pay && !Number(t.price))) m.unpaid.push(r.p);
    });
    return m;
  }

  /* seating: a b | aisle | c d, then the back bench */
  function seats(rows, bus) { var o = []; for (var r = 1; r <= rows; r++) ['a', 'b', 'c', 'd'].forEach(function (c) { o.push(bus + '-' + r + c); }); for (var i = 1; i <= 5; i++) o.push(bus + '-b' + i); return o; }
  var rowsOf = function (t) { var n = Math.floor(Number(t.rows)); return n >= 1 && n <= 20 ? n : 13; };
  var label = function (k) { var m = /^(\d+)-(b?)(\d+)([abcd]?)$/.exec(k); if (!m) return k; if (m[2]) return 'скамейка, ' + m[3]; return 'ряд ' + m[3] + (m[4] === 'a' || m[4] === 'b' ? ', за водителем' : ', за гидом'); };
  // only people who go, only as many places as the party has
  function cleanPlan(t) {
    var ok = {}, seen = {}, out = {}; list(t).forEach(function (r) { if (r.s === 'yes') ok[r.p] = size(t, r.p); });
    Object.keys(t.plan || {}).forEach(function (k) { var v = String(t.plan[k]), a = v.split(':'); if (ok[a[0]] && Number(a[1]) < ok[a[0]] && !seen[v]) { seen[v] = 1; out[k] = v; } });
    return out;
  }
  var seatsOf = function (plan, pid) { return Object.keys(plan || {}).filter(function (k) { return String(plan[k]).split(':')[0] === String(pid); }); };
  // seat the whole party from the tapped seat on: free seats only, the nearest after it, then any
  function seatParty(t, plan, pid, from, bus) {
    var p = Object.assign({}, plan); seatsOf(p, pid).forEach(function (k) { delete p[k]; });
    var all = seats(rowsOf(t), bus || 0), at = all.indexOf(from), n = size(t, pid);
    var order = all.slice(at).concat(all.slice(0, at)).filter(function (k) { return !p[k]; });
    if (at < 0 || p[from] || order.length < n) return null;
    for (var i = 0; i < n; i++) p[order[i]] = pid + ':' + i; return p;
  }
  var wantsFront = function (note) { return /вперед|перед|переди|начал|тошн|укач|ближе|поближе/.test(low(note)); };
  function autoSeat(t, buses) {
    var plan = cleanPlan(t), nb = buses || 1, rows = rowsOf(t);
    var todo = list(t).filter(function (r) { return r.s === 'yes' && !seatsOf(plan, r.p).length; }).map(function (r) { return { p: r.p, n: size(t, r.p), f: wantsFront(inf(t, r.p).note) ? 0 : 1, s: str(inf(t, r.p).stop) }; });
    todo.sort(function (a, b) { return a.f - b.f || a.s.localeCompare(b.s, 'ru') || b.n - a.n; });
    var all = []; for (var b = 0; b < nb; b++) all = all.concat(seats(rows, b));
    todo.forEach(function (x) {
      var free = function (k) { return !plan[k]; }, run = null;
      if (x.n > 1) for (var i = 0; i + 1 < all.length && !run; i++) { // couples sit side by side
        var c = all[i].slice(-1); if ((c === 'a' || c === 'c') && free(all[i]) && free(all[i + 1])) { var f = all.slice(i).filter(free); if (f.length >= x.n) run = f.slice(0, x.n); } }
      if (!run) { var g = all.filter(free); if (g.length < x.n) return; run = g.slice(0, x.n); }
      run.forEach(function (k, j) { plan[k] = x.p + ':' + j; });
    });
    return plan;
  }

  /* words from the form answers */
  var STOPS = [
    ['Холон, Алуфей Цааль (хостель)', /алу[фх]\S*\s*ц|алюф\S*\s*ц|хостел|чебурашк|а цааль|האלופי/],
    ['Холон, Медиатека', /меди[ао]т|м тек|мадиотек/],
    ['Холон, Маккаби', /мак+аб+и|хофьен|офьен|х макаби|х маккаби/],
    ['Холон, каньон', /(холон|хулон|^х)\S*\s*(кан\S*н)|кан\S*\s*холон/],
    ['Холон, Вольфсон', /вольфсон/],
    ['Бат-Ям, Мацева', /мац[аео]в|махрозет/],
    ['Бат-Ям, каньон', /кан[ьъ]?[ео]?й?[еёоу]?н|кань?н|каньен|кеньен/],
    ['Рамат-Ган, Ярден / Алуф Саде', /ярден|алу?ю?ф саде|hayarden|aluf sade/],
    ['Рамат-Ган, Жаботинский', /ж[аеи]б[оа]тин|жаб 125|ж 125|жеб 125|jabotinsky|швейцария|ז'בוטינסקי/],
    ['Кирьят-Оно', /к[ие]р[ьи]?[яи]?[тй]\S*\s*[оу]н|к[- ]?оно|kiryat ono|קריית אונו|קרית אונו/],
    ['Петах-Тиква, ирия', /тиква\S*\s*(ирия|гисин)|гисин/],
    ['Рамле', /рамле|рамла|רמלה/], ['Нес-Циона', /нес\s*-?ц/], ['Гиват-Шмуэль', /ги?ват\S*\s*-?шм|г шмуэль|גבעת שמואל/],
    ['Кфар-Саба', /к\s?фар[- ]?саб|kfar saba|kfar sava/]];
  var CITIES = [
    ['Бат-Ям', /ба[тй][ьа]?[- ]*[йя]+а?м|бать?[- ]ям|брать ям|б[- ]?ям|^б ?я\b|^бя|\bб я\b|бт ?ям|bat[- ]?yam|בת ?ים|бят|б а?ям|ба ям|мац[аео]в|махрозет/],
    ['Холон', /х[оу]лон|holon|חולון|^х\b|^х-|мак+аб+и|меди[ао]т|хостел|чебурашк|алу[фх]\S*\s*ц|вольфсон/],
    ['Рамат-Ган', /рам+ат?[- ]*ган|р[- ]?ган|ramat ?gan|רמת ?גן|жаботин|алу?ю?ф саде/], ['Кирьят-Оно', /к[ие]р[ьи]?[яи]?[тй]\S*\s*[оу]н|к[- ]?оно|kiryat ono|קריית אונו|קרית אונו/],
    ['Гиват-Шмуэль', /ги?ват\S*\s*-?шм|г шмуэль|גבעת שמואל/], ['Петах-Тиква', /пе?к?таз?х?[- ]*тиква|п[- ]т|п тиква|פתח ת/],
    ['Ришон-ле-Цион', /ришон|רישון|ראשון/], ['Рамле', /рамле|רמלה/], ['Нес-Циона', /нес\s*-?ц/], ['Кфар-Саба', /к\s?фар[- ]?саб|kfar sa/],
    ['Тель-Авив', /тель?[- ]*авив|т[- ]?авив|яфф?о|jaffa|tel[- ]?aviv|תל[- ]?אביב/], ['Бней-Брак', /бней/], ['Модиин', /модиин/], ['Лод', /\bлод\b|^лод/], ['Ашдод', /ашдод/], ['Ашкелон', /ашк?елон/],
    ['Нетания', /натани|нетани/], ['Герцлия', /герцл/], ['Раанана', /раанан/], ['Рамат-а-Шарон', /р шарон/], ['Кирьят-Гат', /кирьят гат/], ['Беэр-Шева', /беер шев|беэр/], ['Маале-Адумим', /маале/], ['Маалот', /маалот/], ['Азур', /азур/], ['Цур-Игаль', /цур иг/], ['Ган-Явне', /גני אביב/]];
  CITIES[CITIES.length - 1][0] = 'Лод'; // גני אביב is a quarter of Lod
  var pick = function (L, v) { var s = low(v); if (!s) return ''; for (var i = 0; i < L.length; i++) if (L[i][1].test(s)) return L[i][0]; return ''; };
  var stopOf = function (v) { return pick(STOPS, v); }, cityOf = function (v) { return pick(CITIES, v); };
  function phone9(v) { var d = str(v).replace(/[OО]/g, '0').replace(/\.0$/, '').replace(/\D/g, ''); d = d.replace(/^972/, '').replace(/^0/, ''); return /^5\d{8}$/.test(d) ? d : ''; }
  function phonesIn(v) { return (str(v).replace(/[OО](?=\d)/g, '0').match(/(?:\+?972[\s-]?|0)5[\d\s().\-‑]{8,14}/g) || []).map(phone9).filter(Boolean); }
  var fmtPhone = function (d) { return d ? '+972 ' + d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5, 7) + '-' + d.slice(7) : ''; };
  function ageOf(v, year) { var m = str(v).match(/\d{2,4}/g) || []; for (var i = 0; i < m.length; i++) { var n = Number(m[i]); if (n > 1915 && n < 2015) return year - n; if (n > 17 && n < 105) return n; } return null; }
  function countOf(v) { var m = str(v).match(/^\d{1,2}(?=$|[^\d])/); var n = m ? Number(m[0]) : 0; return n >= 1 && n <= 12 ? n : 0; }
  // no identity numbers in any text we keep: 8+ digits that are not a mobile phone go away
  var scrub = function (v) { return str(v).replace(/[A-Za-zА-Яа-я]?\d[\d\-]{6,}\d/g, function (x) { return phone9(x) ? x : ''; }).replace(/\s+/g, ' ').trim(); };

  var HEAD = { skip: /теудат|удостовер|паспорт|זהות/, phone: /телеф|phone|נייד|טלפון/, count: /кол+ич|сколько|кол-во/, age: /возраст|גיל/, place: /город|место|посадк|пункт|отъезд|отьезд|выезд|עיר/, name: /имя|фамил|שם/, terms: /услови|соглас|стоимост|ознакомл|цен/, time: /отметка/ };
  function parseForm(headers, values, year) {
    var o = { name: '', phone: '', age: null, city: '', stop: '', n: 1, note: '' }, extra = [];
    headers.forEach(function (h, i) {
      var k = low(h), v = str(values[i]); if (!v || HEAD.skip.test(k) || HEAD.time.test(k)) return;
      if (HEAD.terms.test(k)) return;
      if (HEAD.phone.test(k)) { o.phone = phone9(v) || phonesIn(v)[0] || ''; if (!o.phone) extra.push(scrub(v)); }
      else if (HEAD.count.test(k)) o.n = countOf(v) || 1;
      else if (HEAD.age.test(k)) o.age = ageOf(v, year);
      else if (HEAD.place.test(k)) { o.city = cityOf(v); o.stop = stopOf(v); if (!o.city && !o.stop) extra.push(scrub(v)); }
      else if (HEAD.name.test(k)) o.name = scrub(v);
      else extra.push(scrub(v));
    });
    o.note = extra.filter(Boolean).join('; '); return o;
  }
  var nameKey = function (n) { return low(n).replace(/[^a-zа-яא-ת ]/g, ' ').split(/\s+/).filter(function (w) { return w.length > 1; }).sort().join(' '); };

  return { str: str, low: low, info: inf, size: size, list: list, heads: heads, due: due, got: got, left: left, money: money, seats: seats, rowsOf: rowsOf, label: label, cleanPlan: cleanPlan, seatsOf: seatsOf, seatParty: seatParty, autoSeat: autoSeat, wantsFront: wantsFront, STOPS: STOPS.map(function (s) { return s[0]; }), stopOf: stopOf, cityOf: cityOf, phone9: phone9, phonesIn: phonesIn, fmtPhone: fmtPhone, ageOf: ageOf, countOf: countOf, scrub: scrub, parseForm: parseForm, nameKey: nameKey };
});
