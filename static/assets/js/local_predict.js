(function (root) {
  function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
  function relu(x) { return x > 0 ? x : 0; }
  function linear(v, W, b) {
    const out = new Array(W[0].length).fill(0);
    for (let i = 0; i < W.length; i++) {
      const vi = v[i];
      if (vi === 0) continue;
      const row = W[i];
      for (let j = 0; j < row.length; j++) out[j] += vi * row[j];
    }
    for (let j = 0; j < out.length; j++) out[j] += b[j];
    return out;
  }
  function buildSeq(task, stats, payload) {
    const ts = stats.tasks[task];
    const defs = stats.defaults || {};
    const days = ts.days, T = days.length, V = ts.seq_shape[1];
    const dyn = stats.dynamic_vars || [];
    const milk = stats.milk_vars || [];
    const num = (k, d) => {
      let x = Number(payload[k]);
      if (!Number.isFinite(x)) x = Number(defs[k]);
      if (!Number.isFinite(x)) x = d;
      return x;
    };
    const seq = [];
    for (let t = 0; t < T; t++) seq.push(new Array(V).fill(0));
    for (let vi = 0; vi < dyn.length; vi++) {
      const val = num(dyn[vi], 0);
      for (let t = 0; t < T; t++) seq[t][vi] = val;
    }
    if (task === 'D3') {
      for (let mi = 0; mi < milk.length; mi++) {
        const val = num(milk[mi], 0);
        for (let t = 0; t < T; t++) {
          if (days[t] >= 0) {
            seq[t][dyn.length + mi] = val;
            seq[t][dyn.length + milk.length + mi] = 1;
          }
        }
      }
    }
    const rawDay = payload.Days_Dry;
    const missing = rawDay === null || rawDay === undefined || String(rawDay).trim() === '';
    let dd = Number(rawDay);
    if (!Number.isFinite(dd)) dd = Number(ts.days_dry_median);
    if (missing) dd = Number(ts.days_dry_median);
    const smap = {
      Parity: num('Parity', 2), Twinning: num('Twinning', 0),
      Prev_Disease_Hist: num('Prev_Disease_Hist', 0), Days_Dry: dd,
      BCS_win_last: num('BCS', 3.25), Days_Dry_missing: missing ? 1 : 0,
    };
    const st = ts.static_columns.map(c => (smap[c] !== undefined ? smap[c] : 0));
    // normalize
    const seqN = seq.map(row => row.map((v, j) => (v - ts.seq_mean[j]) / ts.seq_std[j]));
    const stN = st.map((v, j) => (v - ts.static_mean[j]) / ts.static_std[j]);
    return {seqN, stN};
  }
  function forward(task, stats, weights, payload) {
    const ts = stats.tasks[task];
    const w = weights[task];
    const {seqN, stN} = buildSeq(task, stats, payload);
    const T = seqN.length, V = seqN[0].length, U = w.lstm_U.length;
    let h = new Array(U).fill(0), c = new Array(U).fill(0);
    for (let t = 0; t < T; t++) {
      const g = new Array(4 * U).fill(0);
      const x = seqN[t];
      for (let i = 0; i < V; i++) {
        const xi = x[i]; const row = w.lstm_W[i];
        for (let j = 0; j < 4 * U; j++) g[j] += xi * row[j];
      }
      for (let i = 0; i < U; i++) {
        const hi = h[i]; const row = w.lstm_U[i];
        for (let j = 0; j < 4 * U; j++) g[j] += hi * row[j];
      }
      for (let j = 0; j < 4 * U; j++) g[j] += w.lstm_b[j];
      const hNew = new Array(U);
      for (let j = 0; j < U; j++) {
        const ig = sigmoid(g[j]), fg = sigmoid(g[U + j]), cg = Math.tanh(g[2 * U + j]), og = sigmoid(g[3 * U + j]);
        const cn = fg * c[j] + ig * cg;
        c[j] = cn; hNew[j] = og * Math.tanh(cn);
      }
      h = hNew;
    }
    const s = linear(stN, w.static_W, w.static_b).map(relu);
    const z = linear(h.concat(s), w.head_W, w.head_b).map(relu);
    const logits = linear(z, w.out_W, w.out_b);
    return logits.map(sigmoid);
  }
  function predict(payload, stats, weights) {
    const DIS = ['Ketosis','Mastitis','Metritis','Lameness','RFM','MF','DA'];
    const TASKS = {D3:['Ketosis','Mastitis','Metritis','Lameness'], P1:['RFM','MF']};
    const out = {};
    for (const task of Object.keys(TASKS)) {
      const probs = forward(task, stats, weights, payload);
      for (const d of TASKS[task]) {
        const p = probs[DIS.indexOf(d)];
        const thr = Number(stats.tasks[task].thresholds[d]);
        out[d] = {probability: Number(p.toFixed(6)), threshold: Number(thr.toFixed(6)), above_threshold: p >= thr, task};
      }
    }
    return out;
  }
  root.LocalPredict = {predict, forward, buildSeq};
})(typeof window !== 'undefined' ? window : globalThis);
