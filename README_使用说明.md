# 在线 LLM 研究问答演示站（最小可用版）

这是一个最小可运行的在线版本：一个 Python 服务同时托管网页和问答 API，网页里的“研究问答”会调用在线大模型 API（不再是离线/fake 页面，也不再依赖本机 CPU 跑 3B 模型）。

## 需要什么

1. 一个 **OpenAI 兼容的模型 API Key**（例如 DeepSeek、通义千问 DashScope 兼容接口、其他兼容网关）。
2. 一台能访问公网的服务器（VPS / Render / Railway / 云服务器等），或者临时用 cloudflared/ngrok 暴露本机端口。
3. Python 3.9+，无需额外 pip 包（只用标准库）。

## 本地先跑起来

```bash
cd online_demo_20261229
# Windows PowerShell 设置环境变量（不要提交到代码库）
$env:LLM_API_KEY="sk-..."
$env:LLM_BASE_URL="https://api.deepseek.com/v1"
$env:LLM_MODEL="deepseek-chat"
python online_qa_server.py --port 8050
```

打开 `http://127.0.0.1:8050`。右下角“研究问答”可提问。
未配置 `LLM_API_KEY` 时页面仍可打开，但自由问答会回退为公开摘要；配置后 `/api/health` 会显示在线 LLM 已启用。

也可以复制 `.env.example` 为 `.env` 手动填写，但本服务只读取系统环境变量；若要用 `.env` 需自行 `export`/加载。

## 部署成公网可访问（二选一）

### 方案 A：云服务器 / Python 托管平台（推荐，最稳）

1. 把整个 `online_demo_20261229` 目录上传/推送到服务器或平台；
2. 设置环境变量：`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`；
3. 启动命令：`python online_qa_server.py --port $PORT`；
4. 平台/服务器开放端口，即可通过公网 URL 访问；页面和 API 同源，无需再改 `qa-config.js`。

### 方案 B：本机临时公网隧道（最快看到效果，但本机需保持开机联网）

```bash
python online_qa_server.py --port 8050
# 另开终端，如果用 cloudflared：
cloudflared tunnel --url http://localhost:8050
```

把隧道给出的公网 URL 发给别人即可测试；电脑关机/断网就不可用，且本机模型/API 延迟取决于网络。

## 支持的模型 API

任何兼容 `POST {LLM_BASE_URL}/chat/completions` 的服务均可：

- DeepSeek：`LLM_BASE_URL=https://api.deepseek.com/v1`，`LLM_MODEL=deepseek-chat`
- 通义千问 DashScope 兼容模式：`LLM_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1`，`LLM_MODEL=qwen-plus`（以账号可用模型为准）

## 说明与限制

- 本演示只展示公开汇总研究结果，不提供个体病例或临床诊疗建议；保留了基础拒答与公开摘要边界。
- 提问/回答会发送给所选模型服务商；请勿在提问中输入牛号、牧场名、电话等敏感信息。不要把 `.env` 或 API Key 提交/公开。
- 这是最小演示版，不是论文系统的一部分；V1.2 及其冻结评价记录未修改。


## 实时输入预测（新增）

- `prediction.html` 包含“实时输入预测（冻结 M0 LSTM 演示）”表单：填写胎次、双胎、既往疾病、干奶天数、BCS、环境/行为/乳指标后，点击“运行冻结模型预测”。
- 后端接口 `POST /api/predict` 会调用 `predict_worker.py`，使用 `model/final_D3_LSTM.weights.h5`、`model/final_P1_LSTM.weights.h5`、`static/data/model_runtime_stats.json` 中的冻结标准化参数和阈值计算六病概率。
- 运行预测需要 TensorFlow 环境（本机使用项目 `.venv/Scripts/python.exe`；部署到其他服务器需 `pip install tensorflow numpy`）。
- 说明：该表单把当前指标按常量填充到模型输入窗口（D3：D−7…D+3，含 D0…D+3 乳指标；P1：D−30…D−1），不是完整 46 天个体序列；仅作研究演示，不构成临床诊断或治疗建议。
