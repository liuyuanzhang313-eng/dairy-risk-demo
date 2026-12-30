(function () {
  const box = document.getElementById('prediction-replay');
  if (!box) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const CN = {Ketosis:'酮病',Mastitis:'乳腺炎',Metritis:'子宫炎',Lameness:'跛行',RFM:'胎衣不下',MF:'产乳热'};
  const TASK = {Ketosis:'D3',Mastitis:'D3',Metritis:'D3',Lameness:'D3',RFM:'P1',MF:'P1'};
  const DIS = ['Ketosis','Mastitis','Metritis','Lameness','RFM','MF'];

  fetch('data/cases.json').then(r => r.json()).then(data => {
    const cases = data.cases || [];
    const thr = (data.meta || {}).thresholds_exact || {};
    const setSel = document.getElementById('pred-set');
    const caseSel = document.getElementById('pred-case');
    const btn = document.getElementById('pred-random');
    const lookupBtn = document.getElementById('pred-lookup');
    const lookupInput = document.getElementById('pred-case-input');
    const out = document.getElementById('pred-result');
    const sets = Array.from(new Set(cases.map(c => c.set)));
    setSel.innerHTML = sets.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    function fillCases() {
      const set = setSel.value;
      const list = cases.filter(c => c.set === set);
      caseSel.innerHTML = list.map(c => `<option value="${esc(c.id)}">${esc(c.id)}</option>`).join('');
      if (list.length) render();
    }
    function render() {
      const c = cases.find(x => x.id === caseSel.value);
      if (!c) { out.innerHTML = '<p class="small">未找到病例。</p>'; return; }
      const rows = DIS.map(d => {
        const elig = !!(c.eligible || {})[d];
        const p = Number((c.probs || {})[d]);
        const t = Number(thr[d]);
        const above = !!c.above?.[d];
        const pct = isFinite(p) ? (p * 100).toFixed(1) + '%' : 'NA';
        const tp = isFinite(t) ? (t * 100).toFixed(2) + '%' : 'NA';
        const bar = elig && isFinite(p) ? `<div class="prob-bar ${above ? 'above' : ''}"><span style="width:${Math.min(100, p * 100).toFixed(1)}%"></span></div>` : '<span class="small">不适用（不在 risk set）</span>';
        return `<tr><td>${esc(CN[d])}（${esc(d)}）</td><td>${esc(TASK[d])}</td><td>${elig ? pct : '不适用'}</td><td>${elig ? tp : '不适用'}</td><td>${elig ? (above ? '达到工作点' : '未达到工作点') : '不适用'}</td><td>${bar}</td></tr>`;
      }).join('');
      out.innerHTML = `<div class="output"><b>匿名病例 ${esc(c.id)}</b>（${esc(c.set)}）<br><span class="small">冻结预测回放；概率与阈值来自冻结 M0 结果，不是新数据实时推理，不显示真实结局/牧场/Cow_ID。</span><table class="research"><thead><tr><th>疾病</th><th>任务</th><th>冻结概率</th><th>冻结阈值</th><th>工作点状态</th><th>概率条</th></tr></thead><tbody>${rows}</tbody></table><p class="pred-note">P1（RFM/MF）按实际产犊日期回顾性对齐，不能当作基于预产期的实时预警；阈值是研究模型工作点，不是临床治疗阈值。</p></div>`;
    }
    setSel.addEventListener('change', fillCases);
    caseSel.addEventListener('change', render);
    if (lookupBtn) lookupBtn.addEventListener('click', () => {
      const id = (lookupInput.value || '').trim().toUpperCase();
      if (!id) return;
      const found = cases.find(x => String(x.id).toUpperCase() === id);
      if (!found) { out.innerHTML = '<p class="small">未找到该匿名病例编号；可用编号如 IT-001 / H4-001。</p>'; return; }
      setSel.value = found.set; fillCases(); caseSel.value = found.id; render();
    });
    if (btn) btn.addEventListener('click', () => {
      const opts = Array.from(caseSel.options);
      if (opts.length) { caseSel.value = opts[Math.floor(Math.random() * opts.length)].value; render(); }
    });
    fillCases();
  }).catch(() => { box.innerHTML = '<p class="small">预测回放数据加载失败。</p>'; });
})();
