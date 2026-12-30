FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PYTHONUNBUFFERED=1
EXPOSE 8050
CMD ["sh", "-c", "python online_qa_server.py --host 0.0.0.0 --port ${PORT:-8050}"]
