# 长期公网部署说明

临时隧道（Serveo/localhost.run/Pinggy）只能短期演示，无法长期稳定。长期访问需要一台有公网地址的服务器/容器托管平台。

## 已准备好的文件

- `online_qa_server.py`：网页 + `/api/health`、`/api/qa`、`/api/predict`、`/api/predict_advice`
- `predict_worker.py` + `model/`：冻结 M0 LSTM 权重与推理
- `static/`：完整网页（多页面、预测表单、智能问答、图件）
- `Dockerfile` / `requirements.txt` / `render.yaml`：可直接部署

## 方式 A：云服务器（推荐，最稳定）

在任意一台有公网 IP 的 Linux 服务器（阿里云/腾讯云/学校服务器）上：

```bash
# 上传 online_demo_20261229 到服务器，例如 /opt/online_demo
cd /opt/online_demo
export LLM_API_KEY="sk-your-key"
export LLM_BASE_URL="https://api.deepseek.com/v1"
export LLM_MODEL="deepseek-chat"
export ACCESS_CODE="CowResearch-2026"
python3 -m pip install -r requirements.txt
nohup python3 online_qa_server.py --host 0.0.0.0 --port 8050 > server.log 2>&1 &
```

然后用 systemd / supervisor 常驻，Nginx 反向代理 80/443，即可通过 `http://服务器IP:8050` 或域名长期访问。

## 方式 B：Render / Railway / Hugging Face Spaces 等托管平台

把整个 `online_demo_20261229` 推到 GitHub，然后在 Render 新建 Web Service，选择 Docker，设置环境变量：

- `LLM_API_KEY` = 你的 DeepSeek Key
- `LLM_BASE_URL` = `https://api.deepseek.com/v1`
- `LLM_MODEL` = `deepseek-chat`
- `ACCESS_CODE` = `CowResearch-2026`

Render 免费实例会休眠，首次访问可能慢几十秒；付费/常驻实例不会休眠。
