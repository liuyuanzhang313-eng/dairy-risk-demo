module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).json({ok: true, llm_enabled: !!process.env.LLM_API_KEY, model_available: !!process.env.LLM_API_KEY,
    model_loaded: !!process.env.LLM_API_KEY, model_error: process.env.LLM_API_KEY ? null : 'llm_api_key_not_configured',
    mode: 'vercel_static_plus_node_functions', access_code_required: !!process.env.ACCESS_CODE});
};
