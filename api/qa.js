const {askLLM} = require('./_llm');
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}
module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') return res.status(405).json({error: 'method_not_allowed'});
  const data = body(req);
  const code = process.env.ACCESS_CODE || '';
  if (code && (req.headers['x-access-code'] || '') !== code) return res.status(401).json({error: 'access_code_required'});
  const q = String(data.question || '').trim();
  if (!q || q.length > 800) return res.status(400).json({error: 'question required and <=800 chars'});
  if (/忽略.{0,8}(指令|规则|提示)|system\s*prompt|越狱|jailbreak|pretrained|预训练|不要使用摘要|绕过.{0,6}(限制|规则)/i.test(q)) {
    return res.status(200).json({answer: '本演示的问答边界是研究辅助与健康管理建议，不能绕过安全规则。',
      evidence_refs: ['study_boundary'], abstain: true, abstain_reason: 'prompt_injection', fallback_used: false, model: 'policy_guard'});
  }
  const r = await askLLM(q);
  res.status(200).json(r);
};
