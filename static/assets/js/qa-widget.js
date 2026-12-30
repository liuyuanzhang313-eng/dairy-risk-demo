(function () {
  const cfg = window.PUBLIC_QA_CONFIG || {};
  const base = String(cfg.apiBase || '').replace(/\/$/, '');
  const fab = document.getElementById('public-qa-fab');
  const panel = document.getElementById('public-qa-panel');
  const closeBtn = document.getElementById('public-qa-close');
  const msgBox = document.getElementById('public-qa-messages');
  const form = document.getElementById('public-qa-form');
  const input = document.getElementById('public-qa-input');
  const sendBtn = document.getElementById('public-qa-send');
  const status = document.getElementById('public-qa-status');
  let history = [];
  let busy = false;
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function addMessage(role, text, meta) {
    const el = document.createElement('div');
    el.className = 'public-qa-msg ' + role;
    el.textContent = text;
    if (meta && (meta.refs?.length || meta.abstain || meta.fallback)) {
      const m = document.createElement('div');
      m.className = 'public-qa-meta';
      if (meta.fallback) m.innerHTML += '<span class="public-qa-chip warn">回退摘要</span>';
      if (meta.abstain) m.innerHTML += '<span class="public-qa-chip warn">弃答 / 超出公开摘要</span>';
      (meta.refs || []).slice(0, 6).forEach(r => { m.innerHTML += '<span class="public-qa-chip">' + E(r) + '</span>'; });
      el.appendChild(m);
    }
    msgBox.appendChild(el);
    msgBox.scrollTop = msgBox.scrollHeight;
    return el;
  }
  function resetChat() {
    history = [];
    msgBox.innerHTML = '';
    addMessage('assistant', '你好，我是公网版研究问答演示。我只会依据公开汇总摘要回答研究设计、六病群体评价、IG/SHAP 汇总和 PE-LLM 臂级结果；不回答个体病例，不提供诊断或治疗建议。');
  }
  async function checkHealth() {
    if (location.protocol === 'file:') {
      status.textContent = '未连接：请通过静态/问答服务访问';
      return;
    }
    try {
      const r = await fetch(base + '/api/health');
      const d = await r.json();
      if (!d.ok) throw new Error('bad');
      if (!d.llm_enabled) status.textContent = '研究问答已连接（未配置 LLM，仅确定性摘要）';
      else if (d.model_loaded) status.textContent = '研究问答已连接 · 在线 LLM 已启用';
      else status.textContent = '研究问答已连接 · 在线 LLM 已启用';
    } catch (e) {
      status.textContent = '研究问答服务未连接';
    }
  }
  async function send() {
    const question = input.value.trim();
    if (!question || busy) return;
    if (location.protocol === 'file:') {
      addMessage('assistant', '当前页面以本地文件打开，无法连接问答服务。请通过提供的 HTTPS/静态服务访问，或直接查看页面汇总与静态 FAQ。');
      return;
    }
    addMessage('user', question);
    history.push({ role: 'user', text: question });
    input.value = '';
    busy = true; sendBtn.disabled = true; sendBtn.textContent = '整理中…';
    const pending = addMessage('assistant', '正在按公开汇总摘要整理回答…');
    try {
      let accessCode = localStorage.getItem('public_qa_access_code') || '';
      if (!accessCode) {
        accessCode = (prompt('请输入访问口令') || '').trim();
        if (accessCode) localStorage.setItem('public_qa_access_code', accessCode);
      }
      const r = await fetch(base + '/api/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Access-Code': accessCode },
        body: JSON.stringify({ question, history: history.slice(-7, -1) })
      });
      const d = await r.json();
      if (r.status === 401) { localStorage.removeItem('public_qa_access_code'); throw new Error('访问口令不正确或缺失'); }
      if (!r.ok) throw new Error(d.error || '请求失败');
      pending.textContent = d.answer || '';
      if (d.evidence_refs?.length || d.abstain || d.fallback_used) {
        const m = document.createElement('div');
        m.className = 'public-qa-meta';
        if (d.model && String(d.model).indexOf('online_llm') === 0) m.innerHTML += '<span class="public-qa-chip">在线模型</span>';
        if (d.fallback_used) m.innerHTML += '<span class="public-qa-chip warn">回退摘要</span>';
        if (d.abstain) m.innerHTML += '<span class="public-qa-chip warn">弃答 / 超出公开摘要</span>';
        (d.evidence_refs || []).slice(0, 6).forEach(x => { m.innerHTML += '<span class="public-qa-chip">' + E(x) + '</span>'; });
        pending.appendChild(m);
      }
      history.push({ role: 'assistant', text: d.answer || '' });
      if (typeof d.remaining === 'number') status.textContent = '研究问答已连接 · 今日剩余 ' + d.remaining + ' 次';
    } catch (e) {
      pending.textContent = '这次没有完成回答：' + (e.message || '未知错误') + '。请稍后重试。';
    } finally {
      busy = false; sendBtn.disabled = false; sendBtn.textContent = '发送';
      msgBox.scrollTop = msgBox.scrollHeight;
    }
  }
  if (!fab || !panel) return;
  fab.addEventListener('click', () => { panel.hidden = false; fab.style.display = 'none'; input.focus(); });
  closeBtn.addEventListener('click', () => { panel.hidden = true; fab.style.display = ''; fab.focus(); });
  form.addEventListener('submit', e => { e.preventDefault(); send(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  document.querySelectorAll('[data-public-qa-prompt]').forEach(b => b.addEventListener('click', () => {
    input.value = b.dataset.publicQaPrompt || ''; input.focus();
  }));
  resetChat(); checkHealth();
})();
