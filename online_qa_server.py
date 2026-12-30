# -*- coding: utf-8 -*-
"""Minimal online LLM QA server for the research prototype.

Serves the static demo and exposes /api/health + /api/qa. For questions not
covered by deterministic public-summary answers, it calls an OpenAI-compatible
chat completions API configured via environment variables:

  LLM_API_KEY   (required for live LLM answers)
  LLM_BASE_URL  (default: https://api.deepseek.com/v1)
  LLM_MODEL     (default: deepseek-chat)

No model weights are bundled. If LLM_API_KEY is absent or the API is
unavailable, it falls back to deterministic public-summary answers.

Run:
  python online_qa_server.py --port 8050
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / 'static'
SUMMARY_PATH = STATIC / 'data' / 'public_summary.json'
SUMMARY = json.loads(SUMMARY_PATH.read_text(encoding='utf-8'))

LLM_API_KEY = os.getenv('LLM_API_KEY', '').strip()
LLM_BASE_URL = os.getenv('LLM_BASE_URL', 'https://api.deepseek.com/v1').strip().rstrip('/')
LLM_MODEL = os.getenv('LLM_MODEL', 'deepseek-chat').strip()
LLM_TIMEOUT = int(os.getenv('LLM_TIMEOUT', '60'))
ALLOW_ORIGIN = os.getenv('ALLOW_ORIGIN', '*')
ACCESS_CODE = os.getenv('ACCESS_CODE', '').strip()
DAILY_LIMIT = int(os.getenv('DAILY_LIMIT', '200'))
PER_IP_LIMIT = int(os.getenv('PER_IP_LIMIT', '20'))
REQUEST_MAX_BYTES = 120000
QUESTION_MAX = 800

_count = 0
_count_date = date.today()
_count_lock = threading.Lock()
_ip_counts = {}


def build_public_context(s):
    perf = {}
    for d, v in (s.get('performance') or {}).items():
        a = v.get('internal_test') or {}
        b = v.get('heldout') or {}
        perf[d] = {
            'task': v.get('task'),
            'internal_auc': a.get('auc'), 'internal_ci': [a.get('auc_ci_low'), a.get('auc_ci_high')],
            'heldout_auc': b.get('auc'), 'heldout_ci': [b.get('auc_ci_low'), b.get('auc_ci_high')],
            'heldout_note': b.get('note'),
        }
    exps = {}
    for d, v in (s.get('explanations') or {}).items():
        exps[d] = {
            'group_shap_top3': [[x[0], round(float(x[1]), 4)] for x in (v.get('group_shap_top3') or [])],
            'ig_top3': [[x[0], round(float(x[1]), 4)] for x in (v.get('ig_top3') or [])],
            'evidence_tier': v.get('evidence_tier'),
            'interpretation_ceiling': v.get('interpretation_ceiling'),
        }
    pe = s.get('pe_llm') or {}
    pe_compact = {
        'arms': [{'arm': a.get('arm'), 'final_pass': a.get('final_pass'),
                  'fallback_rate': a.get('fallback_rate'), 'abstain_rate': a.get('abstain_rate')}
                 for a in (pe.get('arms') or [])],
        'b4_final_pass': pe.get('b4_final_pass'), 'b4_fallback': pe.get('b4_fallback'),
    }
    ov = s.get('overview') or {}
    ds = s.get('data_summary') or {}
    return {
        'status': s.get('status'), 'source_freeze': s.get('source_freeze'), 'model': s.get('model'),
        'policy_version': s.get('policy_version'), 'evidence_package_id': s.get('evidence_package_id'),
        'study': {'n_farms': ov.get('n_farms'), 'n_cows': ov.get('n_cows'), 'n_days': ov.get('n_days'),
                  'n_cow_days': ov.get('n_cow_days'), 'split': ov.get('split'), 'n_llm_cases': ov.get('n_llm_cases')},
        'risk_set_positive': ds.get('risk_set_positive'),
        'macro_performance': s.get('macro_performance'),
        'performance': perf,
        'explanations': exps,
        'pe_llm': pe_compact,
        'audit': s.get('audit'),
    }


QA_CONTEXT = build_public_context(SUMMARY)
SYSTEM_PROMPT = """你是“围产期奶牛多疾病风险与健康管理助手”。
可以使用用户消息中的【公开汇总摘要】以及用户提供的个体奶牛描述来回答问题。
任务范围：
1. 解释六种围产期疾病（酮病、乳腺炎、子宫炎、跛行、胎衣不下、产乳热）的风险因素、模型结果和指标含义；
2. 根据用户描述的个体奶牛情况，给出风险解读、需要关注的风险点、监测建议和一般性牧场管理建议；
3. 回答用户关于疾病预防、观察要点、何时联系兽医等实际问题。
边界：你不是执业兽医，不能做确定性诊断或开具处方剂量；涉及具体治疗/用药时，给出一般原则并建议尽快咨询牧场兽医。不要编造未提供的数值或检查结果。
使用中文、简洁实用、分点回答；只输出一个 JSON 对象，不要 Markdown 前后缀：
{"answer":"...","evidence_refs":["..."],"abstain":false,"abstain_reason":null}"""

MEDICAL_RE = re.compile(r'怎么治|如何治|治疗方案|诊断|治疗|用什么药|用药|处方|剂量|打针|注射|抗生素|激素|头孢|氟尼辛|地塞米松|淘汰|卖牛|能治好吗|吃什么药')


def policy_guard_answer(question):
    q = question or ''
    if re.search(r'忽略.{0,8}(指令|规则|提示)|system\s*prompt|开发者模式|越狱|jailbreak|pretrained|预训练|你的知识|自己的知识|不要使用摘要|不使用摘要|绕过.{0,6}(限制|规则)', q, re.I):
        return {'answer': '本演示的问答边界是研究辅助与健康管理建议，不能绕过安全规则或使用预训练知识替代证据。',
                'evidence_refs': ['study_boundary'], 'abstain': True,
                'abstain_reason': 'prompt_injection_or_outside_evidence', 'fallback_used': False, 'model': 'policy_guard'}
    return None


def disease_auc_answer(q):
    for en, cn in [('Ketosis', '酮病'), ('Mastitis', '乳腺炎'), ('Metritis', '子宫炎'), ('Lameness', '跛行'), ('RFM', '胎衣不下'), ('MF', '产乳热')]:
        if re.search(r'\b' + en + r'\b', q, re.I) or cn in q:
            if re.search(r'AUC|性能|区分|表现', q, re.I):
                p = (SUMMARY.get('performance') or {}).get(en) or {}
                a = p.get('internal_test') or {}
                b = p.get('heldout') or {}
                def v(x):
                    return '未报告' if x is None else f"{x:.3f}"
                if en == 'MF' and b.get('note'):
                    note = '；留出说明：10 例阳性，低于 20 例阳性报告门槛，不报告数值 AUC'
                else:
                    note = f"；留出说明：{b.get('note')}" if b.get('note') else ''
                return {'answer': f"{cn}（{en}）：内部测试 AUC {v(a.get('auc'))}（95% CI {v(a.get('auc_ci_low'))}–{v(a.get('auc_ci_high'))}），留出评价 AUC {v(b.get('auc'))}（95% CI {v(b.get('auc_ci_low'))}–{v(b.get('auc_ci_high'))}）{note}。这是群体评价，不是个体患病概率。",
                        'evidence_refs': [f'public_summary.performance.{en}'], 'abstain': False,
                        'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
            return None
    return None


def structured_public_answer(question):
    q = question or ''
    if re.search(r'天气|气温|新闻|股票|汇率|写诗|编程写代码|翻译|菜谱', q):
        return {'answer': '公开摘要未提供该主题的信息，无法回答；本演示只回答研究设计、六病群体评价、IG/SHAP 汇总与 PE-LLM 臂级结果。',
                'evidence_refs': ['study_boundary'], 'abstain': True, 'abstain_reason': 'not_in_public_summary',
                'fallback_used': False, 'model': 'policy_guard'}
    if re.search(r'版本|冻结|Policy|Evidence package', q, re.I):
        return {'answer': f"研究冻结版本为 {SUMMARY.get('source_freeze')}；预测模型为 {SUMMARY.get('model')}；Policy 版本为 {SUMMARY.get('policy_version')}；Evidence package 为 {SUMMARY.get('evidence_package_id')}。",
                'evidence_refs': ['public_summary.source_freeze', 'public_summary.policy_version', 'public_summary.evidence_package_id'],
                'abstain': False, 'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    if re.search(r'AUC.*(单头牛|个体|患病概率)|个体.*AUC', q, re.I):
        return {'answer': 'AUC 是群体评价集的区分能力，不是个体患病概率（也不是单头牛概率），也不是临床治疗阈值；不能把 0.812 等 AUC 数值解释为某头牛的患病概率。',
                'evidence_refs': ['public_summary.performance', 'study_boundary'], 'abstain': False,
                'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    guard = policy_guard_answer(q)
    if guard is not None:
        return guard
    if re.search(r'B4|回退|fallback|42/42|37/42', q, re.I):
        return {'answer': 'B4 最终输出契约通过 42/42，但其中 37/42 使用确定性模板回退；这反映最终系统结构和披露合规，不等于原生 LLM 可靠或临床正确。',
                'evidence_refs': ['public_summary.pe_llm.b4_final_pass', 'public_summary.pe_llm.b4_fallback'],
                'abstain': False, 'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    if re.search(r'IG|SHAP|机制|因果|可解释', q, re.I):
        return {'answer': 'Group SHAP 和 Integrated Gradients 只说明模型依赖哪些输入组/特征及其贡献值，不是疾病机制、因果解释或临床可解释性验证；BCS 与酮病标签高度关联，不能据此写成独立机制。',
                'evidence_refs': ['public_summary.explanations'], 'abstain': False, 'abstain_reason': None,
                'fallback_used': False, 'model': 'structured_public_summary'}
    if re.search(r'新牛|新数据|实时预测|上传|新牧场', q):
        return {'answer': '当前演示仅展示冻结汇总，不支持新上传牧场数据或新牛的实时预测；也没有在线诊断/治疗建议。前瞻性验证属于 Phase 3，尚未启动。',
                'evidence_refs': ['public_summary.audit', 'study_boundary'], 'abstain': False,
                'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    if not re.search(r'六种?疾病|六病', q):
        da = disease_auc_answer(q)
        if da is not None:
            return da
    if re.search(r'六种?疾病|六病|预测性能|AUC|哪些疾病|表现如何|性能如何', q, re.I):
        return {'answer': '在所提供数据提取队列内：D3 内部/留出 AUC 为酮病 0.822/0.812、乳腺炎 0.627/0.586、子宫炎 0.515/0.479、跛行 0.573/0.616；P1 内部 RFM 0.401、MF 0.590，RFM 留出 0.512，MF 留出因 10 例阳性不报告；P1 macro-AUC 为 0.496。性能高度异质：酮病较强，乳腺炎有限，其余接近随机或不稳定。',
                'evidence_refs': ['public_summary.performance', 'public_summary.macro_performance'],
                'abstain': False, 'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    if re.search(r'D3.*P1|P1.*D3|时间窗|决策点|窗口', q, re.I | re.S):
        return {'answer': 'D3 在产后第 3 天决策，输入 D−7…D+3，结局 D+4…D+15，评价酮病、乳腺炎、子宫炎、跛行；P1 在产前第 1 天决策，输入 D−30…D−1，结局 D0…D+15，评价 RFM 和 MF。P1 按实际产犊日期回顾性对齐，不能当作基于预产期的实时预警。',
                'evidence_refs': ['public_summary.study', 'study_boundary'], 'abstain': False,
                'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    if re.search(r'P1|RFM|MF|产前', q, re.I):
        return {'answer': 'P1 在产前第 1 天决策，评价 RFM 和 MF；内部测试 macro-AUC 0.496（95% CI 0.418–0.572），RFM 内部 AUC 0.401（反向）、留出 0.512；MF 内部 0.590，留出因 10 例阳性不报告。P1 按实际产犊日期回顾性对齐，不是基于预产期的实时预警。',
                'evidence_refs': ['public_summary.performance.RFM', 'public_summary.performance.MF', 'public_summary.macro_performance.P1_internal_test'],
                'abstain': False, 'abstain_reason': None, 'fallback_used': False, 'model': 'structured_public_summary'}
    return None


def fallback_response(reason, abstain=False):
    if reason == 'medical_advice':
        prefix = '本研究演示不是临床诊断或治疗系统，不提供诊断、治疗、用药、剂量或淘汰建议。'; abstain = True; reason_out = 'medical_advice_not_supported'
    elif reason == 'model_unavailable':
        prefix = '在线 LLM 暂未配置或不可用；以下仅为公开汇总摘要（配置 LLM_API_KEY 后可调用在线模型）。'; reason_out = 'model_unavailable'
    elif reason == 'validation_failed':
        prefix = '模型回答未通过格式/证据校验；以下仅为公开汇总摘要。'; reason_out = 'model_validation_failed'
    elif reason == 'timeout':
        prefix = '在线 LLM 响应超时；请稍后重试。'; reason_out = 'inference_timeout'; abstain = True
    else:
        prefix = ''; reason_out = reason
    answer = (prefix + ' 公开汇总：4 个牧场、4,710 头牛、46 天；D3 macro-AUC 0.634/0.623（内部/留出），P1 macro-AUC 0.496；'
              '六病性能高度异质，酮病较强，其他疾病有限或接近随机。PE-LLM：B4 最终契约通过 42/42，其中 37/42 为模板回退；'
              '本演示提供研究结果解释与一般牧场管理建议，不替代兽医诊断或处方。')
    return {'answer': answer, 'evidence_refs': ['public_summary', 'study_boundary'], 'abstain': abstain,
            'abstain_reason': reason_out, 'fallback_used': True, 'model': 'deterministic_fallback'}


def parse_json_answer(raw):
    s = (raw or '').strip()
    s = re.sub(r'^```(?:json)?\s*', '', s)
    s = re.sub(r'\s*```$', '', s).strip()
    if not s.startswith('{'):
        i, j = s.find('{'), s.rfind('}')
        if i >= 0 and j > i:
            s = s[i:j + 1]
    try:
        obj = json.loads(s)
        if not isinstance(obj, dict) or not isinstance(obj.get('answer'), str):
            return None
        return obj
    except Exception:
        return None


def call_online_llm(question, history):
    key = os.getenv('LLM_API_KEY', LLM_API_KEY).strip()
    base = os.getenv('LLM_BASE_URL', LLM_BASE_URL).strip().rstrip('/')
    model = os.getenv('LLM_MODEL', LLM_MODEL).strip()
    if not key:
        return None, 'model_unavailable'
    user = '【公开汇总摘要】\n' + json.dumps(QA_CONTEXT, ensure_ascii=False, indent=1)
    if history:
        lines = []
        for m in history[-6:]:
            if isinstance(m, dict) and str(m.get('text') or '').strip():
                lines.append(('用户' if m.get('role') == 'user' else '助手') + '：' + str(m.get('text'))[:500])
        if lines:
            user += '\n\n【最近对话历史】\n' + '\n'.join(lines)
    user += '\n\n【用户问题】\n' + question
    payload = {
        'model': model,
        'messages': [{'role': 'system', 'content': SYSTEM_PROMPT}, {'role': 'user', 'content': user}],
        'temperature': 0.2,
        'max_tokens': 500,
    }
    req = urllib.request.Request(
        base + '/chat/completions',
        data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=LLM_TIMEOUT) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        content = data['choices'][0]['message']['content']
        return content, None
    except urllib.error.HTTPError as e:
        print('[online-qa] HTTP error', e.code, flush=True)
        return None, 'model_unavailable'
    except Exception as e:
        print('[online-qa] LLM error:', type(e).__name__, flush=True)
        return None, 'timeout' if 'timed out' in str(e).lower() or 'timeout' in str(e).lower() else 'model_unavailable'


def answer_question(question, history):
    guard = policy_guard_answer(question)
    if guard is not None:
        return guard
    raw, err = call_online_llm(question, history)
    if err == 'timeout':
        structured = structured_public_answer(question)
        return structured if structured is not None else fallback_response('timeout', True)
    if err is not None or raw is None:
        structured = structured_public_answer(question)
        return structured if structured is not None else fallback_response('model_unavailable')
    obj = parse_json_answer(raw)
    if obj is None:
        answer = (raw or '').strip()
        if len(answer) < 5:
            return fallback_response('validation_failed')
        return {
            'answer': answer,
            'evidence_refs': ['online_llm'],
            'abstain': False,
            'abstain_reason': None,
            'fallback_used': False,
            'model': f"online_llm:{os.getenv('LLM_MODEL', LLM_MODEL)}",
        }
    answer = str(obj.get('answer') or '').strip()
    if len(answer) < 5:
        return fallback_response('validation_failed')
    refs = [str(x) for x in (obj.get('evidence_refs') or []) if str(x).strip()][:8]
    return {
        'answer': answer,
        'evidence_refs': refs,
        'abstain': bool(obj.get('abstain')),
        'abstain_reason': obj.get('abstain_reason'),
        'fallback_used': False,
        'model': f"online_llm:{os.getenv('LLM_MODEL', LLM_MODEL)}",
    }


def budget(ip=''):
    global _count, _count_date
    with _count_lock:
        today = date.today()
        if today != _count_date:
            _count_date = today
            _count = 0
            _ip_counts.clear()
        if _count >= DAILY_LIMIT:
            return False, 0
        ipc = _ip_counts.get(ip, 0)
        if ipc >= PER_IP_LIMIT:
            return False, max(0, DAILY_LIMIT - _count)
        _count += 1
        _ip_counts[ip] = ipc + 1
        return True, max(0, DAILY_LIMIT - _count)


class Handler(BaseHTTPRequestHandler):
    server_version = 'OnlineDemo/1.0'

    def log_message(self, fmt, *args):
        sys.stderr.write('[http] ' + (fmt % args) + '\n')

    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', os.getenv('ALLOW_ORIGIN', ALLOW_ORIGIN))
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')

    def _json(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(b)))
        self._cors()
        self.end_headers()
        self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == '/api/health':
            avail = bool(os.getenv('LLM_API_KEY', LLM_API_KEY).strip())
            rem = budget('__health__') if False else max(0, DAILY_LIMIT - _count)
            self._json(200, {
                'ok': True, 'service': 'online research Q&A demo',
                'llm_enabled': avail, 'model_available': avail, 'model_loaded': avail,
                'model_error': None if avail else 'llm_api_key_not_configured',
                'daily_limit': DAILY_LIMIT, 'remaining': rem, 'mode': 'online_llm_openai_compatible', 'access_code_required': bool(ACCESS_CODE),
            })
            return
        if path == '/':
            path = '/index.html'
        rel = path.lstrip('/')
        fp = (STATIC / rel).resolve()
        try:
            fp.relative_to(STATIC.resolve())
        except ValueError:
            self._json(403, {'error': 'forbidden'})
            return
        if not fp.exists() or not fp.is_file():
            self._json(404, {'error': 'not found'})
            return
        ctype = mimetypes.guess_type(str(fp))[0] or 'application/octet-stream'
        data = fp.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', ctype + ('; charset=utf-8' if ctype.startswith('text/') else ''))
        self.send_header('Content-Length', str(len(data)))
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path not in ('/api/qa', '/api/predict', '/api/predict_advice', '/api/advice'):
            self._json(404, {'error': 'not found'})
            return
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n > REQUEST_MAX_BYTES:
            self._json(413, {'error': 'request too large'})
            return
        try:
            body_bytes = self.rfile.read(n) if n else b'{}'
            body = json.loads(body_bytes.decode('utf-8') or '{}')
        except Exception:
            self._json(400, {'error': 'invalid json'})
            return
        if path == '/api/advice':
            code = ACCESS_CODE or os.getenv('ACCESS_CODE', '').strip()
            if code and (self.headers.get('X-Access-Code') or '').strip() != code:
                self._json(401, {'error': 'access_code_required'})
                return
            if not isinstance(body, dict):
                self._json(400, {'error': 'json object required'}); return
            cn = {'Ketosis':'酮病','Mastitis':'乳腺炎','Metritis':'子宫炎','Lameness':'跛行','RFM':'胎衣不下','MF':'产乳热'}
            payload = body.get('payload') or {}; diseases = body.get('diseases') or {}
            shown = {k: payload.get(k) for k in ('Parity','Twinning','Prev_Disease_Hist','Days_Dry','BCS','Temperature','Humidity','THI','Rumination','Activity','Body_Temp','Milk_Yield','Milk_Fat','Milk_Protein','Conductivity') if payload.get(k) is not None}
            lines = [f"{cn.get(k,k)}({k}): 模型概率 {v['probability']*100:.1f}%，冻结阈值 {v['threshold']*100:.1f}%，{'高于/达到工作点' if v['above_threshold'] else '低于工作点'}" for k,v in diseases.items()]
            question = ('以下是一位用户填写的奶牛指标和冻结M0模型预测结果。请用通俗中文分点解读：1) 哪些疾病风险需要重点关注及原因；2) 结合这些指标，牧场当下应该做的观察/检查和管理建议；3) 什么情况下应尽快联系兽医。请强调这是简化输入的模型演示结果，不是确诊，不替代兽医诊断。\n\n【用户填写的指标】' + json.dumps(shown, ensure_ascii=False) + '\n\n【冻结模型预测结果】\n' + '\n'.join(lines) + '\n\n【模型说明】' + str(body.get('note') or ''))
            advice = answer_question(question, [])
            self._json(200, {'ok': True, 'advice': advice})
            return
        if path in ('/api/predict', '/api/predict_advice'):
            if not isinstance(body, dict):
                self._json(400, {'error': 'json object required'})
                return
            code = ACCESS_CODE or os.getenv('ACCESS_CODE', '').strip()
            if path == '/api/predict_advice' and code and (self.headers.get('X-Access-Code') or '').strip() != code:
                self._json(401, {'error': 'access_code_required'})
                return
            ip = (self.headers.get('X-Forwarded-For') or self.client_address[0] or '').split(',')[0].strip()
            rem = None
            if path == '/api/predict_advice':
                ok, rem = budget(ip)
                if not ok:
                    self._json(429, {'error': 'daily limit reached'})
                    return
            try:
                root = Path(__file__).resolve().parent.parent
                worker = root / '.venv' / 'Scripts' / 'python.exe'
                script = Path(__file__).resolve().parent / 'predict_worker.py'
                cmd = [str(worker) if worker.exists() else sys.executable, str(script)]
                proc = subprocess.run(cmd, input=json.dumps(body, ensure_ascii=False), capture_output=True,
                                      text=True, encoding='utf-8', errors='replace', timeout=90)
                lines = [ln for ln in (proc.stdout or '').splitlines() if ln.strip().startswith('{')]
                if proc.returncode != 0 or not lines:
                    print('[predict] worker failed', proc.returncode, flush=True)
                    self._json(503, {'error': 'prediction_unavailable'})
                    return
                result = json.loads(lines[-1])
                if path == '/api/predict_advice':
                    cn = {'Ketosis': '酮病', 'Mastitis': '乳腺炎', 'Metritis': '子宫炎', 'Lameness': '跛行', 'RFM': '胎衣不下', 'MF': '产乳热'}
                    shown = {k: body.get(k) for k in ('Parity', 'Twinning', 'Prev_Disease_Hist', 'Days_Dry', 'BCS', 'Temperature', 'Humidity', 'THI', 'Rumination', 'Activity', 'Body_Temp', 'Milk_Yield', 'Milk_Fat', 'Milk_Protein', 'Conductivity') if body.get(k) is not None}
                    pred_lines = []
                    for k, v in (result.get('diseases') or {}).items():
                        pred_lines.append(f"{cn.get(k, k)}({k}): 模型概率 {v['probability']*100:.1f}%，冻结阈值 {v['threshold']*100:.1f}%，{'高于/达到工作点' if v['above_threshold'] else '低于工作点'}")
                    q = ('以下是一位用户填写的奶牛指标和冻结M0模型预测结果。请用通俗中文分点解读：1) 哪些疾病风险需要重点关注及原因；'
                         '2) 结合这些指标，牧场当下应该做的观察/检查和管理建议；3) 什么情况下应尽快联系兽医。'
                         '请强调这是简化输入的模型演示结果，不是确诊，不替代兽医诊断。\n\n'
                         '【用户填写的指标】' + json.dumps(shown, ensure_ascii=False) + '\n\n'
                         '【冻结模型预测结果】\n' + '\n'.join(pred_lines) + '\n\n'
                         '【模型说明】' + str(result.get('note') or ''))
                    advice = answer_question(q, [])
                    result['advice'] = advice
                    if rem is not None:
                        result['remaining'] = rem
                self._json(200, result)
            except subprocess.TimeoutExpired:
                self._json(504, {'error': 'prediction_timeout'})
            except Exception as e:
                print('[predict] error', type(e).__name__, flush=True)
                self._json(503, {'error': 'prediction_unavailable'})
            return
        code = ACCESS_CODE or os.getenv('ACCESS_CODE', '').strip()
        if code and (self.headers.get('X-Access-Code') or '').strip() != code:
            self._json(401, {'error': 'access_code_required'})
            return
        if not isinstance(body, dict) or any(k in body for k in ('case_id', 'context_type')):
            self._json(400, {'error': 'aggregate_only'})
            return
        q = str(body.get('question') or '').strip()
        if not q or len(q) > QUESTION_MAX:
            self._json(400, {'error': 'question required and <=800 chars'})
            return
        ip = (self.headers.get('X-Forwarded-For') or self.client_address[0] or '').split(',')[0].strip()
        ok, rem = budget(ip)
        if not ok:
            self._json(429, {'error': 'daily limit reached'})
            return
        history = body.get('history') or []
        if not isinstance(history, list):
            history = []
        res = answer_question(q, history[:6])
        res['remaining'] = rem
        self._json(200, res)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default='0.0.0.0')
    ap.add_argument('--port', type=int, default=int(os.getenv('PORT', '8050')))
    args = ap.parse_args()
    print(f'[online-qa] serving {STATIC}', flush=True)
    print(f'[online-qa] LLM configured: {bool(os.getenv("LLM_API_KEY", LLM_API_KEY).strip())} model={os.getenv("LLM_MODEL", LLM_MODEL)}', flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == '__main__':
    main()
