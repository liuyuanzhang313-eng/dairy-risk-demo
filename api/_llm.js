const summaryData = require('../static/data/public_summary.json');

const SYSTEM_PROMPT = `你是“围产期奶牛多疾病风险与健康管理助手”。
可以使用用户消息中的【公开汇总摘要】以及用户提供的个体奶牛描述来回答问题。
任务范围：
1. 解释六种围产期疾病（酮病、乳腺炎、子宫炎、跛行、胎衣不下、产乳热）的风险因素、模型结果和指标含义；
2. 根据用户描述的个体奶牛情况，给出风险解读、需要关注的要点、监测建议和一般性牧场管理建议；
3. 回答用户关于疾病预防、观察要点、何时联系兽医等实际问题。
边界：你不是执业兽医，不能做确定性诊断或开具处方剂量；涉及具体治疗/用药时，给出一般原则并建议尽快咨询牧场兽医。不要编造未提供的数值或检查结果。
使用中文、简洁实用、分点回答；尽量只输出 JSON：{"answer":"...","evidence_refs":["..."],"abstain":false,"abstain_reason":null}`;

function getContext() {
  const s = summaryData;
  const perf = {};
  for (const [d, v] of Object.entries(s.performance || {})) {
    const a = v.internal_test || {}, b = v.heldout || {};
    perf[d] = {task: v.task, internal_auc: a.auc, internal_ci: [a.auc_ci_low, a.auc_ci_high],
      heldout_auc: b.auc, heldout_ci: [b.auc_ci_low, b.auc_ci_high], heldout_note: b.note};
  }
  const exps = {};
  for (const [d, v] of Object.entries(s.explanations || {})) {
    exps[d] = {group_shap_top3: v.group_shap_top3, ig_top3: v.ig_top3, evidence_tier: v.evidence_tier,
      interpretation_ceiling: v.interpretation_ceiling};
  }
  const pe = s.pe_llm || {};
  return {
    source_freeze: s.source_freeze, model: s.model, policy_version: s.policy_version,
    evidence_package_id: s.evidence_package_id,
    study: Object.assign({}, s.overview || {}),
    risk_set_positive: (s.data_summary || {}).risk_set_positive,
    macro_performance: s.macro_performance, performance: perf, explanations: exps,
    pe_llm: {arms: (pe.arms || []).map(a => ({arm: a.arm, final_pass: a.final_pass, fallback_rate: a.fallback_rate, abstain_rate: a.abstain_rate})),
      b4_final_pass: pe.b4_final_pass, b4_fallback: pe.b4_fallback}
  };
}

function fallbackAnswer(reason) {
  return {
    answer: '在线模型暂不可用；以下仅为公开汇总摘要：4 个牧场、4,710 头牛、46 天；六病性能高度异质，酮病较强，其他疾病有限或接近随机；本演示不替代兽医诊断。',
    evidence_refs: ['public_summary'], abstain: false, abstain_reason: reason || 'model_unavailable',
    fallback_used: true, model: 'deterministic_fallback'
  };
}

async function askLLM(question) {
  const key = process.env.LLM_API_KEY || '';
  const base = (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'deepseek-chat';
  if (!key) return fallbackAnswer('model_unavailable');
  const user = '【公开汇总摘要】\n' + JSON.stringify(getContext()) + '\n\n【用户问题】\n' + question;
  const payload = {model, temperature: 0.2, max_tokens: 700,
    messages: [{role: 'system', content: SYSTEM_PROMPT}, {role: 'user', content: user}]};
  try {
    const resp = await fetch(base + '/chat/completions', {
      method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key},
      body: JSON.stringify(payload)
    });
    if (!resp.ok) return fallbackAnswer('model_unavailable');
    const data = await resp.json();
    const raw = String(data.choices?.[0]?.message?.content || '').trim();
    let obj = null;
    try {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) obj = JSON.parse(m[0]);
    } catch (e) {}
    if (obj && typeof obj.answer === 'string' && obj.answer.trim()) {
      return {answer: obj.answer.trim(), evidence_refs: obj.evidence_refs || [], abstain: !!obj.abstain,
        abstain_reason: obj.abstain_reason || null, fallback_used: false, model: 'online_llm:' + model};
    }
    if (raw.length >= 5) {
      return {answer: raw, evidence_refs: ['online_llm'], abstain: false, abstain_reason: null,
        fallback_used: false, model: 'online_llm:' + model};
    }
    return fallbackAnswer('validation_failed');
  } catch (e) {
    return fallbackAnswer('model_unavailable');
  }
}
module.exports = {askLLM, SYSTEM_PROMPT};
