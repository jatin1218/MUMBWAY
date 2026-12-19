FROM python:3.12-slim
WORKDIR /planner
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY web web
COPY MUMBWAY_FINAL_DATASETS MUMBWAY_FINAL_DATASETS
COPY wr-ac.json atlas.js ./
CMD ["uvicorn","backend.main:app","--host","0.0.0.0","--port","8081","--no-access-log"]
