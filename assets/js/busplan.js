/* Золотая молодежь: where a bus probably is. No GPS: the planned route and times, corrected by the moments
   people tap «Я в автобусе» (or a manager marks them present). Used by the «Карта» page; tested in bot/test. */
(function (root) {
  var MIN = 60e3, DWELL = 4 * MIN, HOLD = 15 * MIN, KMH = 60;

  function toMs(date, hhmm) {
    return new Date(date + 'T' + (hhmm || '07:00') + ':00').getTime();
  }

  // points: start, pickups…, destination (last). legs[i]: road from point i to i+1, {d: seconds, m: meters}.
  function plan(points, legs, date) {
    var out = [], prev = null;
    for (var i = 0; i < points.length; i++) {
      var p = points[i], last = i === points.length - 1, arr;
      if (i === 0) arr = toMs(date, p.t);
      else arr = p.t && !last ? toMs(date, p.t) : prev.dep + ((legs[i - 1] && legs[i - 1].d) || 0) * 1000;
      var dep = i === 0 || last ? arr : arr + DWELL;
      prev = Object.assign({}, p, { arr: arr, dep: dep });
      out.push(prev);
    }
    return out;
  }

  // checks: {pointIndex: earliest check-in time}. Returns the phase, the road segment and how far along it.
  // expect (optional): {pointIndex: true} for stops where someone should board; only those can hold the bus
  function estimate(P, checks, now, expect) {
    var n = P.length, arr = P.map(function (p) { return p.arr; }), dep = P.map(function (p) { return p.dep; });
    var k = -1;
    for (var i = 1; i < n - 1; i++) if (checks && checks[i] != null) k = i;
    if (k > 0) {
      var d = Math.max(checks[k] - arr[k], -10 * MIN);
      for (var j = k; j < n; j++) { arr[j] += d; dep[j] += d; }
      if (dep[k] < checks[k]) dep[k] = checks[k];
    }
    // the next pickup after the last check-in: if its planned departure has passed and nobody there has tapped,
    // the bus is probably still there (or just arriving); keep it at the stop up to 15 minutes, then assume it went on
    var nx = Math.max(k + 1, 1), hold = false;
    for (var s = nx; s < n - 1; s++) {
      if (now <= dep[s]) break; // still within the planned boarding time
      if (expect && !expect[s]) continue; // nobody to pick up here
      var lag = Math.min(now - arr[s], HOLD);
      for (var t = s; t < n; t++) { arr[t] += lag; dep[t] += lag; }
      if (lag < HOLD) { hold = s; break; }
    }
    var res = { eta: arr, dep: dep, delay: Math.round((arr[n - 1] - P[n - 1].arr) / MIN) };
    if (hold !== false) return Object.assign(res, { phase: 'hold', seg: hold - 1, frac: 1, next: hold, at: hold });
    if (now < dep[0]) return Object.assign(res, { phase: 'before', seg: 0, frac: 0, next: 1, at: 0 });
    for (var m = 1; m < n; m++) {
      if (now < arr[m]) return Object.assign(res, { phase: 'moving', seg: m - 1, frac: segFrac(dep[m - 1], arr[m], now), next: m, at: -1 });
      if (m < n - 1 && now < dep[m]) return Object.assign(res, { phase: 'stop', seg: m - 1, frac: 1, next: m + 1, at: m });
    }
    return Object.assign(res, { phase: 'arrived', seg: n - 2, frac: 1, next: n, at: n - 1 });
  }
  function segFrac(a, b, now) { return b > a ? Math.max(0, Math.min(1, (now - a) / (b - a))) : 1; }

  /* geometry: [lng, lat] pairs */
  function decode(str, prec) {
    var f = Math.pow(10, prec || 6), i = 0, lat = 0, lng = 0, out = [];
    while (i < str.length) {
      var r = 0, sh = 0, b;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      lat += r & 1 ? ~(r >> 1) : r >> 1;
      r = 0; sh = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      lng += r & 1 ? ~(r >> 1) : r >> 1;
      out.push([lng / f, lat / f]);
    }
    return out;
  }
  function encode(coords, prec) {
    var f = Math.pow(10, prec || 6), out = '', pl = 0, pg = 0;
    function enc(v) { v = v < 0 ? ~(v << 1) : v << 1; var s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }
    coords.forEach(function (c) { var la = Math.round(c[1] * f), lo = Math.round(c[0] * f); out += enc(la - pl) + enc(lo - pg); pl = la; pg = lo; });
    return out;
  }
  function dist(a, b) { // meters, good enough at Israel's size
    var R = 6371000, x = (b[0] - a[0]) * Math.PI / 180 * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), y = (b[1] - a[1]) * Math.PI / 180;
    return Math.sqrt(x * x + y * y) * R;
  }
  function pointAt(line, frac) {
    if (!line || !line.length) return null;
    if (frac <= 0 || line.length === 1) return line[0].slice();
    var cum = [0];
    for (var i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
    var goal = cum[cum.length - 1] * Math.min(1, frac);
    for (var j = 1; j < line.length; j++) if (cum[j] >= goal) {
      var seg = cum[j] - cum[j - 1], f = seg ? (goal - cum[j - 1]) / seg : 0;
      return [line[j - 1][0] + (line[j][0] - line[j - 1][0]) * f, line[j - 1][1] + (line[j][1] - line[j - 1][1]) * f];
    }
    return line[line.length - 1].slice();
  }
  // cut a whole route into one line per leg, at the coordinates closest to each waypoint, in order
  function splitLegs(line, waypoints) {
    var idx = [0], from = 0;
    for (var w = 1; w < waypoints.length; w++) {
      var best = from, bd = Infinity, end = w === waypoints.length - 1 ? line.length - 1 : -1;
      if (end >= 0) best = end;
      else for (var i = from; i < line.length; i++) { var d = dist(line[i], waypoints[w]); if (d < bd) { bd = d; best = i; } }
      idx.push(best); from = best;
    }
    var out = [];
    for (var k = 1; k < idx.length; k++) out.push(line.slice(idx[k - 1], idx[k] + 1));
    return out;
  }
  function straightLegs(points) {
    var out = [];
    for (var i = 1; i < points.length; i++) {
      var m = dist([points[i - 1].lng, points[i - 1].lat], [points[i].lng, points[i].lat]) * 1.25; // roads wind
      out.push({ d: Math.round(m / (KMH * 1000 / 3600)), m: Math.round(m) });
    }
    return out;
  }

  var api = { plan: plan, estimate: estimate, decode: decode, encode: encode, pointAt: pointAt, splitLegs: splitLegs, straightLegs: straightLegs, dist: dist, toMs: toMs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BusPlan = api;
})(this);
