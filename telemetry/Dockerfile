FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir 'fastapi==0.115.*' 'uvicorn==0.32.*' 'sqlalchemy==2.0.*' 'pymysql[rsa]==1.1.*' prometheus-client==0.22.1
COPY risk.py .
USER 10001
CMD ["uvicorn","risk:app","--host","0.0.0.0","--port","8010"]
