(function () {
  const box = document.getElementById('live-predict');
  if (!box) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const CN = {Ketosis:'酮病',Mastitis:'乳腺炎',Metritis:'子宫炎',Lameness:'跛行',RFM:'胎衣不下',MF:'产乳热'};
  const FIELDS_CORE = [
    ['Parity','胎次 Parity','number',0.1,2],['Twinning','双胎 Twinning（0/1）','number',1,0],
    ['Prev_Disease_Hist','既往疾病史（0/1）','number',1,0],['Days_Dry','干奶天数 Days_Dry（留空表示缺失）','number',1,''],
    ['BCS','体况评分 BCS','number',0.05,3.25]
  ];
  const FIELDS_ADV = [
    ['Temperature','环境温度 °C','number',0.1,13.7],['Humidity','相对湿度 %','number',1,61.5],
    ['THI','THI','number',0.1,56.9],['WCT','WCT','number',0.1,13.5],['DTR','DTR','number',0.1,11.8],
    ['Rumination','反刍 Rumination','number',1,508],['Activity','活动量 Activity','number',1,3202],
    ['Body_Temp','体温 Body_Temp °C','number',0.1,38.6],['CF_Ratio','CF_Ratio','number',0.1,39.3],
    ['NDF','NDF','number',0.1,41.0],['Milk_Yield','日产奶量 Milk_Yield kg','number',0.1,39.5],
    ['Milk_Fat','乳脂率 %','number',0.01,3.93],['Milk_Protein','乳蛋白率 %','number',0.01,3.19],
    ['FP_Ratio','脂蛋比 FP_Ratio','number',0.01,1.23],['Conductivity','电导率 Conductivity','number',0.01,4.5]
  ];
  function fieldHtml(f, defaults) {
    const [key,label,type,step,def] = f;
    return `<label class="pf-label">${esc(label)}<input data-pf="${esc(key)}" type="${type}" step="${step}" value="${esc(defaults[key] != null ? defaults[key] : def)}"></label>`;
  }
  Promise.all([
    fetch('data/model_runtime_stats.json').then(r=>r.json()),
    fetch('data/model_weights.json').then(r=>r.json())
  ]).then(([stats, weights]) => {
    const defaults = stats.defaults || {};
    box.innerHTML = `
      <form id="pf-form" class="pf-form">
        <div class="pf-grid">${FIELDS_CORE.map(f=>fieldHtml(f, defaults)).join('')}</div>
        <details class="pf-adv"><summary>环境 / 行为 / 乳指标（可保持默认）</summary><div class="pf-grid">${FIELDS_ADV.map(f=>fieldHtml(f, defaults)).join('')}</div></details>
        <div class="pf-actions"><button type="submit">运行冻结模型预测并生成 AI 建议</button><span class="small" id="pf-status"></span></div>
      </form>
      <div id="pf-result"></div>
      <p class="pred-note">说明：此表单把当前填写指标按常量填入冻结模型输入窗口（D3：D−7…D+3，含 D0…D+3 乳指标；P1：D−30…D−1），使用浏览器内的冻结 M0 LSTM 权重、训练标准化和冻结阈值计算演示概率；不是完整 46 天个体序列，也不是临床诊断；P1 按实际产犊日期回顾性对齐。</p>`;
    document.getElementById('pf-form').addEventListener('submit', async e => {
      e.preventDefault();
      const payload = {};
      box.querySelectorAll('[data-pf]').forEach(inp => {
        const v = inp.value.trim();
        payload[inp.dataset.pf] = v === '' ? null : Number(v);
      });
      const status = document.getElementById('pf-status');
      const resBox = document.getElementById('pf-result');
      status.textContent = '模型预测中…'; resBox.innerHTML = '';
      let diseases;
      try {
        diseases = LocalPredict.predict(payload, stats, weights);
      } catch (err) {
        status.textContent = '预测失败：' + (err.message || '未知错误'); return;
      }
      const rows = Object.keys(diseases).map(k => {
        const x = diseases[k]; const p = Number(x.probability), t = Number(x.threshold);
        return `<tr><td>${esc(CN[k] || k)}（${esc(k)}）</td><td>${esc(x.task)}</td><td>${(p*100).toFixed(2)}%</td><td>${(t*100).toFixed(2)}%</td><td>${x.above_threshold ? '高于/达到模型工作点' : '低于模型工作点'}</td><td><div class="prob-bar ${x.above_threshold?'above':''}"><span style="width:${Math.min(100,p*100).toFixed(1)}%"></span></div></td></tr>`;
      }).join('');
      const note = '冻结 M0 LSTM 权重；简化常量窗口输入；研究演示，不是临床诊断；P1 为实际产犊日期回顾性对齐。';
      resBox.innerHTML = `<div class="output"><b>冻结模型预测结果</b><table class="research"><thead><tr><th>疾病</th><th>任务</th><th>模型概率</th><th>冻结阈值</th><th>工作点状态</th><th></th></tr></thead><tbody>${rows}</tbody></table><div id="pf-advice" class="small" style="margin-top:10px">正在调用在线模型生成建议…</div><span class="small">${esc(note)}</span></div>`;
      status.textContent = '';
      try {
        let code = localStorage.getItem('public_qa_access_code') || '';
        if (!code) { code = (prompt('请输入访问口令（用于调用 AI 建议）') || '').trim(); if (code) localStorage.setItem('public_qa_access_code', code); }
        const r = await fetch('/api/advice', {method:'POST',headers:{'Content-Type':'application/json','X-Access-Code':code},body:JSON.stringify({payload, diseases, note})});
        if (r.status === 401) { localStorage.removeItem('public_qa_access_code'); throw new Error('访问口令不正确或缺失'); }
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'AI 建议失败');
        const adv = d.advice && d.advice.answer ? `<div class="output" style="margin-top:14px"><b>AI 建议（在线模型）</b><div class="small" style="margin:6px 0">模型：${esc(d.advice.model || '')} ${d.advice.fallback_used ? '（回退）' : ''}</div><div style="white-space:pre-wrap;line-height:1.8">${esc(d.advice.answer)}</div></div>` : '<p class="small">AI 建议未生成。</p>';
        document.getElementById('pf-advice').outerHTML = adv;
      } catch (err) {
        const el = document.getElementById('pf-advice');
        if (el) el.textContent = 'AI 建议未生成：' + (err.message || '未知错误');
      }
    });
  }).catch(()=>{ box.innerHTML = '<p class="small">预测模型资源加载失败。</p>'; });
})();
