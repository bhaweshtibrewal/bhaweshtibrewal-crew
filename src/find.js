// The one search of the crew. The agents page (tools/search.js in the hub) and the installer (src/find.js) carry this same
// file, byte for byte. Pure: words in, ranked agents out. No model, no network.
//
// crewSearch(items, words) gives rank(query). An item is { name, title, job, area, keys, about }, about is the "Use when ...
// Not for X (use some-agent)." text. words is catalog/search-words.json: its say list holds what people type when they need
// an agent. Rare words count more than common ones, a phrase counts by how much of it is in the search.
// "Not for X (use Y)" also says that X is the job of Y, so X counts for Y.
//
// rank(q) gives { close, two, jobs, note, hits: [{ i, s, share, words, named }] }, best first.
//   close  nothing fits well: hits are the three nearest
//   two    the first two fit about equally well
//   jobs   the search holds more than one job: [{ i, q }], in the order they were asked
//   note   one line that says so
// rank.which(area) gives the rows of the "Which one?" table: { need, take, not }.
export function crewSearch(items, words) {
  var MIN = 50; // rarity means little in a tiny crew
  function split(t) {
    return t.toLowerCase().normalize('NFKD').replace(/[‘’'`̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  }
  function stem(w) {
    if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + 'y';
    else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
    var m = /^(.{3,}?)(ations?|ing|ion|ed|er|or|ment|ly)$/.exec(w);
    if (m && /[aeiouy]/.test(m[1])) {
      w = m[2].indexOf('ation') === 0 ? m[1] + 'at' : m[1];
      if (/^(ing|ed|er)$/.test(m[2]) && /([bdfgmnprt])\1$/.test(w)) w = w.slice(0, -1);
    }
    return w.length > 3 && /e$/.test(w) ? w.slice(0, -1) : w;
  }
  function bare() { return Object.create(null); }
  function set(list) { var o = bare(); list.forEach(function (x) { o[x] = 1; }); return o; }
  function uniq(l) { return l.filter(function (x, i) { return l.indexOf(x) === i; }); }

  var skip = set(split(words.skip || '')), right = set(split(words.right || '')), same = bare(), joined = [];
  (words.same || '').split(';').forEach(function (r) {
    var p = r.split(':'), to = p[0].trim();
    (p[1] || '').split(',').filter(Boolean).forEach(function (f) {
      f = f.trim();
      if (f.indexOf(' ') > 0) joined.push(f.replace(/ /g, '[ -]'), to); else same[f] = to;
    });
  });
  var joins = [];
  for (var n = 0; n < joined.length; n += 2) joins.push([new RegExp('\\b' + joined[n] + '\\b', 'g'), joined[n + 1]]);
  // words as they are written, one spelling for each: licence and license, website and web site
  function plain(t) {
    t = t.toLowerCase();
    joins.forEach(function (j) { t = t.replace(j[0], j[1]); });
    var o = [];
    split(t).forEach(function (w) { split(same[w] || w).forEach(function (x) { o.push(x); }); });
    return o;
  }
  function tell(t) { return plain(t).filter(function (w) { return !skip[w]; }); }
  var form = bare(); // every word of the crew and its stem
  function stems(t) { return tell(t).map(function (w) { return (form[w] = stem(w)); }); }
  var weak = set(tell(words.weak || '').map(stem));

  // "Use when ... Not for X (use some-agent) or Y (use other-agent)." in its halves
  function halves(t) {
    var at = t.search(/(?:^|[.!?]\s+)Not for\s/), not = [], from, rest, m;
    if (at < 0) return { use: t, not: not };
    from = t.indexOf('Not for', at);
    for (rest = t.slice(from + 7); (m = /\(use ([^()]*)\)/.exec(rest)); rest = rest.slice(m.index + m[0].length))
      not.push({ text: rest.slice(0, m.index).replace(/^[\s,.;]*(?:or )?(?:for )?/, '').trim(), use: m[1].match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) || [] });
    if (split(rest).length) not.push({ text: rest.trim(), use: [] });
    return { use: t.slice(0, from), not: not };
  }
  var at = bare(), typed = bare(), sent = bare();
  items.forEach(function (x, i) { at[x.name] = i; });
  (words.say || []).forEach(function (r) { r[1].split(' ').forEach(function (n) { (typed[n] = typed[n] || []).push(r[0]); }); });
  var cut = items.map(function (x) { return halves(x.about || ''); });
  cut.forEach(function (c) { c.not.forEach(function (n) { n.use.forEach(function (u) { (sent[u] = sent[u] || []).push(n.text); }); }); });

  var df = bare(), docs = items.map(function (x, i) {
    var text = [x.area || '', x.keys || '', cut[i].use].concat(sent[x.name] || []).join('. ').replace(/-/g, ' ');
    var say = (typed[x.name] || []).join(';').split(';').map(stems).filter(function (p) { return p.length; });
    var f = [stems(x.title), stems(x.job), stems(text), [].concat.apply([], say)], all = set([].concat.apply([], f));
    for (var k in all) df[k] = (df[k] || 0) + 1;
    // each thing the description names is a phrase too: "a follow-up email from your call notes"
    var own = text.split(/[,.:;]|\bor\b/).map(function (c) { return uniq(stems(c)); }).filter(function (p) { return p.length > 1; });
    return { f: f.map(set), say: say.map(uniq), own: own, n: Object.keys(all).length, title: tell(x.title).join(' ').replace(/ agents?$/, '') };
  });
  var total = Math.max(items.length, MIN), WEIGHT = [1.6, 1.2, 1, 1.3];
  function rare(w) {
    return w in rarity ? rarity[w] : (rarity[w] = weigh(w));
  }
  var rarity = bare();
  function weigh(w) {
    var d = df[w] || 0;
    return Math.log(1 + (total - d + 0.5) / (d + 0.5)) * (weak[w] || /^\d+$/.test(w) ? 0.4 : d ? 1 : 0.6);
  }
  function near(a, b) { // the same but for one letter: missing, extra, wrong or two swapped
    var i = 0, x = a.length, y = b.length;
    if (Math.abs(x - y) > 1) return false;
    while (i < x && i < y && a[i] === b[i]) i++;
    if (i === 0 && !(a[0] === b[1] && a[1] === b[0])) return false;
    if (x === y) return (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) || (x > 5 && a.slice(i + 1) === b.slice(i + 1));
    return x > 4 && (x > y ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1));
  }
  // A word nobody in the crew uses: two words written as one, a typing mistake or the start of a word.
  function guess(w, last) {
    var i, k, best = null, n = 0;
    if (form[w] || df[stem(w)] || w.length < 4 || /\d/.test(w)) {
      if (form[w] || df[stem(w)] || w.length < 3 || !last) return [{ w: stem(w), p: 1 }];
    }
    if (last) {
      var o = bare(), any = 0;
      for (k in form) if (k.indexOf(w) === 0) { o[form[k]] = 1; any = 1; }
      if (any) return [{ w: w, p: 0.8, any: o }];
    }
    for (i = 3; i <= w.length - 3; i++) if (form[w.slice(0, i)] && form[w.slice(i)]) return [{ w: form[w.slice(0, i)], p: 1 }, { w: form[w.slice(i)], p: 1 }];
    if (w.length < 4 || right[w]) return [{ w: stem(w), p: 1 }];
    for (k in skip) if (k.length > 3 && near(w, k)) return [];
    for (k in form) if (k.length > 3 && df[form[k]] > n && near(w, k)) { n = df[form[k]]; best = form[k]; }
    return [{ w: best || stem(w), p: best ? 0.85 : 1 }];
  }

  // "in two weeks", "with no budget", "by Friday": limits on a task, not the task
  var LIMIT = /\b(?:(?:in|within) (?:\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|a couple of) (?:hour|day|week|month)s?|(?:by|before|until) (?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:the )?end of (?:the )?(?:day|week|month))|(?:with|on|for) (?:no|zero|a small|a tiny|a tight|a low|almost no|very little|little) (?:budget|money)|without (?:a |any )?(?:budget|money))\b/g;

  // how much a word counts by where it stands (title, job, words, say) and what a phrase adds. Set on 446 sentences
  // other people wrote, never on the locked ones: see the note in tests/fixtures/search-sentences.json
  var P = { title: 1.4, job: 0.8, words: 0.95, say: 1.65, more: 0.05, ph: 2.1, ph2: 0.1, own: 1.8, own2: 1.3, min: 0.2, pow: 1.3, about: 0.65, len: 0.13 };
  var SURE = 0.75, TWO = 0.88;
  function one(q) {
    var low = q.toLowerCase().replace(/\s+/g, ' '), free = low.replace(LIMIT, ' ');
    var cut = /^(.*?)\babout (.*)$/.exec(free), head = cut ? tell(cut[1]).length : 0, typed = tell(free);
    if (!typed.length) typed = tell(low);
    var seen = bare(), qs = [], sure = 0;
    typed.forEach(function (w, i) {
      guess(w, i === typed.length - 1 && !/\s$/.test(q) && (i === 0 || w.length > 3)).forEach(function (g) {
        if (seen[g.w]) return;
        seen[g.w] = 1; g.r = g.any ? rare(form[Object.keys(g.any)[0]] || Object.keys(g.any)[0]) : rare(g.w);
        if (head > 1 && i >= head) g.r *= P.about; // "a post about invoices": the post is the job
        g.t = w; sure += /^\d+$/.test(g.w) ? 0 : g.any || df[g.w] ? g.r : 3; qs.push(g);
      });
    });
    function has(o, g) { if (!g.any) return o[g.w]; for (var k in g.any) if (o[k]) return 1; return 0; }
    var said = ' ' + tell(q).join(' ') + ' ', whole = said.trim().replace(/ agents?$/, ''), name = 0;
    function named(d) { return d.title && said.indexOf(' ' + d.title + ' ') >= 0 && (d.title.indexOf(' ') > 0 || whole === d.title); }
    docs.forEach(function (d) { if (named(d)) name = Math.max(name, d.title.length); });
    var W = [qs.length === 1 ? 4 : P.title, P.job, P.words, P.say];
    var hits = docs.map(function (d, i) {
      var s = 0, found = 0, got = [];
      qs.forEach(function (g) {
        var best = 0, n = 0;
        d.f.forEach(function (o, k) { if (has(o, g)) { n++; best = Math.max(best, W[k]); } });
        if (n) { s += g.r * g.p * (best + P.more * (n - 1)); found += g.r * g.p; got.push(g.t); }
      });
      function phrases(list) { // the best phrase and the next one, each by how much of it is in the search
        var a = 0, b = 0, full = 0;
        list.forEach(function (p) {
          var have = 0, need = 0;
          p.forEach(function (w) {
            var r = rare(w); need += r;
            for (var k = 0; k < qs.length; k++) if (qs[k].any ? qs[k].any[w] : qs[k].w === w) { have += Math.min(r, qs[k].r) * qs[k].p; break; }
          });
          var part = have / need, v = part < P.min ? 0 : have * Math.pow(part, P.pow);
          if (part > 0.99 && p.length === qs.length) v *= 1.6; // the whole search, word for word
          if (v > a) { b = a; a = v; full = part; } else if (v > b) b = v;
        });
        return { a: a, b: b, full: full };
      }
      var x = phrases(d.say), y = phrases(d.own), ph = Math.max(x.a, y.a), full = x.a >= y.a ? x.full : y.full;
      s += P.ph * x.a + P.ph2 * x.b + P.own * y.a + P.own2 * y.b;
      s /= Math.pow(d.n, P.len);
      var is = name && named(d) && d.title.length === name;
      return { i: i, s: s + (is ? 1000 : 0), share: is ? 1 : sure ? found / sure : 0, full: full, ph: ph, named: !!is, words: got };
    }).sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    return { hits: hits, n: qs.length, known: qs.length === 1 && !weak[qs[0].w] && qs[0].p > 0.7 && hits[0].share > 0.7 };
  }
  // how sure the first hit is, 0 to 1: how much of the search it covers and how well one of its phrases fits
  function trust(r) {
    var a = r.hits[0];
    if (!r.n || !a || a.s <= 0) return 0;
    if (a.named || (r.n === 1 && r.known)) return 1;
    return 1 / (1 + Math.exp(7.5 - 5.6 * a.share - 3.3 * a.full - 5.6 * Math.min(1, a.ph / 8)));
  }
  // "write a post and translate it": the jobs in the order they were asked. A second part that is no order ("and nobody
  // trusts it") mostly says more about the first, so it has to be clearer before it counts.
  var DO = /^(?:please |i |we |need |want |to |can you |help me |me )*(?:add|answer|audit|build|check|clean|compare|connect|create|design|draft|edit|email|find|fix|get|hire|launch|make|move|plan|post|prepare|price|publish|record|reply|review|run|sell|send|set|summari[sz]e|test|translate|turn|update|write)\b/i;
  function parts(q, all) {
    var cut = /(\s*[;.?!]\s+|\s*,\s*(?:and |then |also )*|\s+(?:and then|and also|then|also|plus|and|aur|phir)\s+)/i, bits = q.split(cut), got = [], out = [];
    if (bits.length < 3 || bits.length > 7) return out;
    for (var k = 0; k < bits.length; k += 2) if (tell(bits[k]).length) {
      var r = one(bits[k]), t = trust(r);
      r.q = bits[k];
      if (r.hits[0].full >= 0.8 && t >= (!k || DO.test(bits[k]) || /then|also|[;.]/.test(bits[k - 1]) ? 0.85 : 0.98)) got.push(r);
    }
    function of(r, i) { return r.hits.filter(function (h) { return h.i === i; })[0].s / r.hits[0].s; }
    got.forEach(function (r) {
      var i = r.hits[0].i;
      if (out.every(function (o) { return o.hits[0].i !== i && of(o, i) < 0.5 && of(r, o.hits[0].i) < 0.5; })) out.push(r);
    });
    // each of them has to do well on the whole search too
    out = out.filter(function (o) { return of(all, o.hits[0].i) >= 0.45; });
    return out.length > 1 && out.some(function (o) { return o.hits[0].i === all.hits[0].i; }) ? out.map(function (r) { return { i: r.hits[0].i, q: r.q }; }) : [];
  }
  function pairs(t) { var s = ' ' + split(t).join(' ') + ' ', o = bare(), i; for (i = 0; i < s.length - 1; i++) o[s.substr(i, 2)] = 1; return o; }
  function alike(q) { // nothing known in the search: the titles that look most like it
    var a = pairs(q);
    return items.map(function (x, i) {
      var b = pairs(x.title), n = 0, k;
      for (k in a) if (b[k]) n++;
      return { i: i, s: n / (Object.keys(a).length + Object.keys(b).length), share: 0, words: [], named: false };
    }).sort(function (a, b) { return b.s - a.s || a.i - b.i; });
  }
  function short(i) { return items[i].title.replace(/ Agent$/, ''); }
  function apart(i, j) { // what sets two agents apart, in their own "Not for" words when they name each other
    function from(a, b) {
      var n = cut[a].not.filter(function (n) { return n.use.indexOf(items[b].name) >= 0; })[0];
      return short(b) + (n ? ' for ' + n.text : ': ' + items[b].job);
    }
    return from(j, i) + '. ' + from(i, j) + '.';
  }
  function rank(q) {
    var none = { close: false, two: false, jobs: [], note: '', hits: [] };
    if (!split(q).length) { none.hits = items.map(function (x, i) { return { i: i, s: 0, share: 0, words: [], named: false }; }); return none; }
    if (!items.length) return none;
    var r = one(q), jobs = r.hits[0].named ? [] : parts(q, r);
    if (!jobs.length && trust(r) < SURE) return { close: true, two: false, jobs: [], note: 'No agent clearly fits. These are the closest matches.', hits: (r.hits[0].s > 0 ? r.hits : alike(q)).slice(0, 3) };
    var first = jobs.map(function (j) { return j.i; }), top = r.hits[0].s;
    var hits = first.map(function (i) { return r.hits.filter(function (h) { return h.i === i; })[0]; })
      .concat(r.hits.filter(function (h) { return first.indexOf(h.i) < 0 && h.s >= top * 0.35; })).slice(0, r.n === 1 ? 30 : 8);
    var two = !jobs.length && !hits[0].named && hits.length > 1 && hits[1].s >= TWO * top;
    return { close: false, two: two, jobs: jobs, hits: hits, note: two ? 'Two agents fit. ' + apart(hits[0].i, hits[1].i)
      : jobs.length ? 'More than one job here. First ' + first.map(short).join(', then ') + '.' : '' };
  }
  rank.which = function (area) {
    var rows = [];
    items.forEach(function (x, j) {
      if (x.area !== area) return;
      var best = null;
      items.forEach(function (y, i) {
        if (y.area === area) cut[i].not.forEach(function (n) {
          if (n.use.indexOf(x.name) >= 0 && (!best || n.text.length < best.need.length)) best = { need: n.text, take: j, not: i };
        });
      });
      if (best) rows.push(best);
    });
    return rows;
  };
  rank.stem = stem;
  rank.halves = halves;
  return rank;
}
