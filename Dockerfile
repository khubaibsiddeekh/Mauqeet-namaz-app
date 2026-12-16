FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PORT=8080

WORKDIR /app

COPY index.html style.css shared.js app.js board.html server.py requirements.txt ./

EXPOSE 8080

CMD ["python", "server.py"]
