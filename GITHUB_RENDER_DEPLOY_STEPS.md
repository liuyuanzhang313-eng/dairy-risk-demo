# GitHub + Render 长期部署步骤

1. 在 GitHub 新建一个空仓库（Public 或 Private 均可），例如 `dairy-risk-demo`。
2. 把本文件夹内的**全部文件和子文件夹**上传到仓库根目录：`online_qa_server.py`、`predict_worker.py`、`model_arch.py`、`requirements.txt`、`Dockerfile`、`render.yaml`、`static/`、`model/` 等。
   - 也可用 Git 命令推送（如 `git init && git add . && git commit -m init && git branch -M main && git remote add origin <你的仓库URL> && git push -u origin main`）。
3. 打开 https://render.com ，用 GitHub 账号登录/注册。
4. 点击 New + → Blueprint（或 Web Service）→ 连接刚才的仓库。
   - 如果选 Blueprint：选择仓库后 Render 会读取根目录 `render.yaml`；确认创建。
   - 如果选 Web Service：Runtime 选 Docker，Root Directory 留空，Plan 选 Free。
5. 在 Environment / Environment Variables 中填写：
   - `LLM_API_KEY` = 你的 DeepSeek API Key（不写进代码/仓库）
   - `LLM_BASE_URL` = `https://api.deepseek.com/v1`
   - `LLM_MODEL` = `deepseek-chat`
   - `ACCESS_CODE` = `CowResearch-2026`（可改）
6. 点击 Deploy。首次构建会安装 TensorFlow，约几分钟。完成后 Render 会给出长期地址，例如 `https://dairy-risk-demo.onrender.com`。
7. 免费实例一段时间无访问会休眠，首次重新访问可能慢几十秒；要完全不休眠需付费实例。

注意：不要把 API Key 提交到 GitHub；只在 Render 的环境变量里填。
