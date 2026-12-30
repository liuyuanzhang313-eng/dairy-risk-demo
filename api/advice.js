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
  const payload = data.payload || {};
  const diseases = data.diseases || {};
  const cn = {Ketosis:'酮病',Mastitis:'乳腺炎',Metritis:'子宫炎',Lameness:'跛行',RFM:'胎衣不下',MF:'产乳热'};
  const shown = {};
  ['Parity','Twinning','Prev_Disease_Hist','Days_Dry','BCS','Temperature','Humidity','THI','Rumination','Activity','Body_Temp','Milk_Yield','Milk_Fat','Milk_Protein','Conductivity'].forEach(k => {
    if (payload[k] !== null && payload[k] !== undefined && payload[k] !== '') shown[k] = payload[k];
  });
  const lines = Object.entries(diseases).map(([k,v]) => `${cn[k]||k}(${k}): 模型概率 ${(v.probability*100).toFixed(1)}%，冻结阈值 ${(v.threshold*100).toFixed(1)}%，${v.above_threshold?'高于/达到工作点':'低于工作点'}`);
  const q = '以下是一位用户填写的奶牛指标和冻结M0模型预测结果。请用通俗中文分点解读：1) 哪些疾病风险需要重点关注及原因；2) 结合这些指标，牧场当下应该做的观察/检查和管理建议；3) 什么情况下应尽快联系兽医。请强调这是简化输入的模型演示结果，不是确诊，不替代兽医诊断。\n\n【用户填写的指标】' + JSON.stringify(shown) + '\n\n【冻结模型预测结果】\n' + lines.join('\n') + '\n\n【模型说明】' + (data.note || '');
  const advice = await askLLM(q);
  res.status(200).json({ok: true, advice});
};
