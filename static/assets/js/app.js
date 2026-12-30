(function () {
  const S = window.PUBLIC_SUMMARY || {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct = v => v == null ? 'NA' : (Number(v) * 100).toFixed(1) + '%';
  const fmt = (v, d=3) => v == null ? 'NA' : Number(v).toFixed(d);
  const CN = {Ketosis:'酮病',Mastitis:'乳腺炎',Metritis:'子宫炎',Lameness:'跛行',RFM:'胎衣不下',MF:'产乳热'};
  const TASK = {Ketosis:'D3',Mastitis:'D3',Metritis:'D3',Lameness:'D3',RFM:'P1',MF:'P1'};
  const DIS = ['Ketosis','Mastitis','Metritis','Lameness','RFM','MF'];

  const ov = S.overview || {};
  const oc = document.getElementById('overview-cards');
  if (oc) {
    oc.innerHTML = `
      <div class="stat"><div class="v">${esc(ov.n_farms)} 个 / ${Number(ov.n_cows).toLocaleString()} 头</div><div class="k">牧场 / 奶牛；${esc(ov.n_days)} 天 × ${Number(ov.n_cows).toLocaleString()} 头 = ${Number(ov.n_cow_days).toLocaleString()} 牛·日</div></div>
      <div class="stat"><div class="v">${esc(ov.split?.train || 'NA')} / ${esc(ov.split?.internal_test || 'NA')} / ${esc(ov.split?.heldout_farm || 'NA')}</div><div class="k">训练 / 内部测试 / 留出评价集</div></div>
      <div class="stat"><div class="v">六病 · 两任务</div><div class="k">D3 四病 + P1 两病；DA 仅辅助训练头，不进入正式六病评价</div></div>
      <div class="stat"><div class="v">${esc(S.source_freeze || 'NA')}</div><div class="k">冻结版本；模型：${esc(S.model || 'NA')}</div></div>
    `;
  }

  const ds = S.data_summary || {};
  const dc = document.getElementById('data-cards');
  if (dc) {
    const rs = ds.risk_set_positive || {};
    const rsRows = DIS.map(d => `<tr><td>${esc(CN[d])}（${esc(d)}）</td><td>${esc(TASK[d])}</td><td>${esc(rs[d] == null ? 'NA' : rs[d])}</td></tr>`).join('');
    const miss = ds.missingness || {};
    const mt = `<table class="research"><tbody>
      <tr><td>产后乳变量行级缺失</td><td>${esc(miss.milk_variables_row_pct)}%</td></tr>
      <tr><td>Days_Dry 行级缺失</td><td>${esc(miss.days_dry_row_pct)}%（对应第一胎 ${esc(miss.days_dry_missing_n)} 头）</td></tr>
      <tr><td>动态变量行级缺失</td><td>${esc(miss.dynamic_variable_row_pct)}%</td></tr>
      <tr><td>BCS 逐日记录缺失</td><td>${esc(miss.bcs_row_pct)}%</td></tr>
    </tbody></table>`;
    dc.innerHTML = `
      <div class="stat"><div class="v">${esc(ov.n_farms)} 个牧场</div><div class="k">仅汇总；不显示牧场标识</div></div>
      <div class="stat"><div class="v">${esc(ov.split?.development || 'NA')}</div><div class="k">开发集（训练 + 内部测试）</div></div>
      <div class="stat"><div class="v">${esc(ov.n_llm_cases)}</div><div class="k">PE-LLM 冻结评价病例数（仅臂级汇总）</div></div>
      <div class="stat"><div class="v">仅汇总</div><div class="k">无病例级预测/原始数据/上传接口</div></div>
    `;
    document.getElementById('risk-set-table').innerHTML = `<table class="research"><thead><tr><th>疾病</th><th>任务</th><th>风险集阳性数</th></tr></thead><tbody>${rsRows}</tbody></table>`;
    document.getElementById('missing-table').innerHTML = mt;
  }

  const macro = S.macro_performance || {};
  const mc = document.getElementById('macro-cards');
  if (mc) {
    const one = (v) => {
      if (!v) return 'NA';
      if (typeof v === 'string') return v;
      return `${fmt(v.macro_auc,4)}（95% CI ${fmt(v.ci95?.[0],4)}–${fmt(v.ci95?.[1],4)}）`;
    };
    mc.innerHTML = `
      <div class="stat"><div class="v">${esc(one(macro.D3_internal_test))}</div><div class="k">D3 macro-AUC · 内部测试集</div></div>
      <div class="stat"><div class="v">${esc(one(macro.D3_farm4))}</div><div class="k">D3 macro-AUC · 留出评价集</div></div>
      <div class="stat"><div class="v">${esc(one(macro.P1_internal_test))}</div><div class="k">P1 macro-AUC · 内部测试集</div></div>
      <div class="stat"><div class="v">${esc(one(macro.P1_farm4))}</div><div class="k">P1 macro-AUC · 留出评价集</div></div>
    `;
  }
  const pt = document.getElementById('performance-table');
  if (pt) {
    const perf = S.performance || {};
    const rows = DIS.map(d => {
      const p = perf[d] || {}; const a = p.internal_test || {}; const b = p.heldout || {};
      const auc = x => x.auc == null ? 'NA' : `${fmt(x.auc,3)}（${fmt(x.auc_ci_low,3)}–${fmt(x.auc_ci_high,3)}）`;
      const ap = x => x.pr == null ? 'NA' : fmt(x.pr,3);
      return `<tr><td>${esc(CN[d])}（${esc(d)}）</td><td>${esc(p.task || TASK[d])}</td><td>${esc(auc(a))}</td><td>${esc(auc(b))}</td><td>${esc(ap(a))}</td><td>${esc(ap(b))}</td><td>${esc(a.pos == null ? 'NA' : a.pos)} / ${esc(b.pos == null ? 'NA' : b.pos)}</td></tr>`;
    }).join('');
    pt.innerHTML = `<table class="research"><thead><tr><th>疾病</th><th>任务</th><th>内部测试 AUC（95% CI）</th><th>留出评价 AUC（95% CI）</th><th>内部 AP</th><th>留出 AP</th><th>阳性数 内/外</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  const expSel = document.getElementById('exp-disease');
  const expShap = document.getElementById('exp-shap');
  const expIg = document.getElementById('exp-ig');
  const expMeta = document.getElementById('exp-meta');
  function bars(el, items, color) {
    if (!items || !items.length) { el.innerHTML = '<p class="small">无冻结归因摘要。</p>'; return; }
    const maxV = Math.max(...items.map(x => Math.abs(Number(x[1]) || 0)), 1e-9);
    el.innerHTML = items.map(([name, val]) => {
      const v = Number(val), w = Math.min(100, Math.abs(v) / maxV * 100);
      return `<div class="bar-row"><div class="lab"><span>${esc(name)}</span><b>${v.toFixed(4)}</b></div><div class="bar-track"><div class="bar-fill" style="width:${w.toFixed(1)}%;background:${color}"></div></div></div>`;
    }).join('');
  }
  function renderExp() {
    const d = expSel.value; const x = (S.explanations || {})[d] || {};
    bars(expShap, x.group_shap_top3 || [], '#1f5f8b');
    bars(expIg, x.ig_top3 || [], '#1e7d4f');
    const gaps = (x.evidence_gaps || []).map(g => `<li>${esc(g)}</li>`).join('');
    expMeta.innerHTML = `<dl><dt>证据等级 / 解释上限</dt><dd>${esc(x.evidence_tier || 'NA')} · ${esc(x.interpretation_ceiling || '')}</dd>
      <dt>证据缺口</dt><dd><ul>${gaps || '<li>NA</li>'}</ul></dd></dl>`;
  }
  if (expSel) {
    DIS.forEach(d => { const o = document.createElement('option'); o.value = d; o.textContent = `${CN[d]} · ${d}`; expSel.appendChild(o); });
    expSel.addEventListener('change', renderExp); renderExp();
  }

  const pe = S.pe_llm || {};
  const pk = document.getElementById('pe-llm-kpis');
  if (pk) {
    pk.innerHTML = `
      <div class="stat"><div class="v">42/42</div><div class="k">B4 最终输出契约通过</div></div>
      <div class="stat"><div class="v">37/42</div><div class="k">B4 模板回退（88.1%）</div></div>
      <div class="stat"><div class="v">RAG</div><div class="k">在该冻结设置下无稳定增量收益</div></div>
      <div class="stat"><div class="v">仅汇总</div><div class="k">无逐病例 B0–B4 输出；无 Evidence Core / RAG 原文</div></div>
    `;
  }
  const armBox = document.getElementById('llm-arms');
  if (armBox) {
    const rows = (pe.arms || []).map(a => `<tr><td><b>${esc(a.arm)}</b></td><td>${esc(a.n)}</td><td>${pct(a.native_pass)}</td><td>${pct(a.final_pass)}</td><td>${pct(a.fallback_rate)}</td><td>${pct(a.abstain_rate)}</td><td>${fmt(a.mean_missing_disclosures,2)}</td></tr>`).join('');
    armBox.innerHTML = `<table class="research"><thead><tr><th>臂</th><th>n</th><th>Native pass</th><th>Final pass</th><th>Fallback</th><th>Abstain</th><th>Missing disclosures</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  const peBox = document.getElementById('policy-effects');
  if (peBox) {
    const c = pe.policy_component_effects_six_disease_main || {};
    const names = {missed_abstention:'漏弃答',n_missing:'缺失披露项数',native_pass:'原生契约通过',over_refusal:'过度拒答'};
    const scale = ep => ep === 'n_missing' ? 1 : 100;
    const fmtP = v => v == null ? 'NA' : (Number(v) < 0.0001 ? '<0.001' : Number(v).toFixed(4));
    peBox.innerHTML = Object.keys(names).map(ep => {
      const x = c[ep] || {}; const s = scale(ep);
      const unit = ep === 'n_missing' ? ' items' : ' pp';
      const est = x.estimate == null ? 'NA' : `${x.estimate >= 0 ? '+' : ''}${(x.estimate * s).toFixed(2)}${unit}`;
      return `<div class="output"><b>${names[ep]}</b><br>${esc(est)}<br><span class="small">95% CI ${x.ci_lo == null ? 'NA' : (x.ci_lo*s).toFixed(2)} 至 ${x.ci_hi == null ? 'NA' : (x.ci_hi*s).toFixed(2)}；Holm P=${esc(fmtP(x.holm_p))}；global Holm P=${esc(fmtP(x.global_holm_p))}</span></div>`;
    }).join('');
  }

  const am = document.getElementById('audit-meta');
  if (am) {
    am.innerHTML = `<div class="output"><dl><dt>状态</dt><dd>${esc(S.status || 'LOCAL_ONLY_NOT_FOR_RELEASE')}</dd><dt>冻结来源</dt><dd>${esc(S.source_freeze || 'NA')}</dd><dt>预测模型</dt><dd>${esc(S.model || 'NA')}</dd><dt>Policy 版本</dt><dd>${esc(S.policy_version || 'NA')}</dd><dt>Evidence package</dt><dd>${esc(S.evidence_package_id || 'NA')}</dd></dl></div>
      <div class="output"><dl><dt>生成时间</dt><dd>${esc(S.generated_at || 'NA')}</dd><dt>公开展示状态</dt><dd>LOCAL_ONLY_NOT_FOR_RELEASE · 待数据所有者授权与隐私审查</dd><dt>数据范围</dt><dd>仅汇总数据；不含病例级预测、PE-LLM 病例输出、原始数据或模型权重</dd></dl></div>`;
  }
  const faq = document.getElementById('faq');
  if (faq) {
    const items = [
      ['D3 和 P1 有什么区别？','D3 在产后第 3 天决策，评价四种产后疾病；P1 在产前第 1 天决策，评价 RFM 和 MF，当前为回顾性对齐，不是实时产前预警。'],
      ['AUC 能否代表个体患病概率？','不能。AUC 是群体评价集的区分能力，不是单头牛患病概率，也不是临床决策阈值。'],
      ['IG/SHAP 能否说明疾病机制？','不能。它们描述模型依赖的输入贡献和代理风险，不是疾病机制或因果解释。'],
      ['为什么 B4 有较高的模板回退比例？','B4 对同一 B3 原始输出做确定性校验与模板回退；42/42 最终契约通过中有 37/42 使用模板回退，不能理解为原生 LLM 可靠。'],
      ['为什么当前网站不支持新数据实时预测？','本 staging 仅展示冻结结果汇总，不含实时模型推理、病例级预测或上传接口；新数据前瞻性验证属于 Phase 3，尚未启动。']
    ];
    faq.innerHTML = items.map(([q,a]) => `<div class="faq-item"><b>${esc(q)}</b><span>${esc(a)}</span></div>`).join('');
  }
})();
