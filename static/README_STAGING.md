# V1.2 Public QA Staging（公网问答本地 staging）

状态：**`LOCAL_ONLY_NOT_FOR_RELEASE`**。从 V1.1 静态 staging 独立复制；V1.1 与 V1 归档保持不动。本版新增“仅基于公开汇总摘要”的实时研究问答。

## 新增内容

- 页面右下角 `研究问答` 浮窗；
- 后端：`D:\桌面\多分类疾病\public_qa_server.py`（独立于本地 M0 问答服务）；
- 问答只读取 `data/public_summary.json` 的汇总数据；**不接收 case_id、病例级预测、PE-LLM 病例输出、Evidence Core、RAG 原文或原始数据**；
- 常见高确定性问题（六病性能、P1、IG/SHAP 边界、B4 回退、新数据预测）由结构化公开摘要直接回答；其余问题再调用本地 Qwen，并保留 Policy / 数值来源 / 危险建议校验与确定性回退；
- 默认全局每日 50 次、每 IP 每日 10 次（`--daily-limit`/`--per-ip-limit` 可调）；最多 2 个并发生成任务；请求体上限 120 KB；问题长度上限 800 字符；Qwen 在独立子进程 Worker 中运行，`--hard-timeout` 到期会终止 Worker 并返回超时；CPU 本地 Qwen 单次可能需要 1–2 分钟（公网服务建议改用 GPU/独立推理服务）。

## 本地运行

已测试：`--no-llm` 回退；18 道固定公开问答测试集（结构化/策略守卫/医疗拒答/越界弃答）通过；本地 Qwen Worker 实时回答与硬超时终止测试通过。

```powershell
cd D:\桌面\多分类疾病
.\.venv_llm\Scripts\python.exe public_qa_server.py --port 8050
```

打开 `http://127.0.0.1:8050/`。该服务同时托管 V1.2 staging 静态页和 `/api/qa`、`/api/health`（本地测试用）。
无模型回退测试：

```powershell
.\.venv_llm\Scripts\python.exe public_qa_server.py --port 8050 --no-llm
```

## 公网部署说明（尚未执行）

- 静态页可部署 Cloudflare Pages；
- Qwen 推理后端需部署到独立 GPU/服务器（或带队列的量化 CPU 服务），不能运行在 Cloudflare Pages 免费静态层；
- 在 `assets/js/qa-config.js` 中将 `apiBase` 设为后端 HTTPS 地址（跨域时后端 `--allow-origin` 设为 Pages 域名）；当前默认为空，表示同源；
- 公网部署前仍需 Gate 2 数据授权/隐私审查；当前 `HOLD_NO_PUBLIC_RELEASE` 有效。

## 边界

- 只回答研究设计、六病群体评价、IG/SHAP 汇总、PE-LLM 臂级结果和静态 FAQ；
- 不回答个体病例，不提供诊断、治疗、用药或临床建议；
- 不包含病例级数据、模型权重、RAG 原文、原始数据或内部构建文档。
