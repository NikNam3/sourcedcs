# The simulated pilots' text to speech (docs/adr/0196). The voice models are fetched here, from one revision of the Piper
# voices and checked against their SHA-256: they are not in the repo (README.md has their licences and credits).
FROM python:3.13-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends libopus0 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir /models

ADD --chmod=644 --checksum=sha256:b4151211fd27529fd433618f907c84a63cb22694dc3512b1b8f50a1205dc1bd3 \
  https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e/en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx /models/
ADD --chmod=644 --checksum=sha256:b2be56151b1a3c6252436a92479a579432d78f85561e04df7d9d91540f6dd2c6 \
  https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e/en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx.json /models/
ADD --chmod=644 --checksum=sha256:10bb85e071d616fcf4071f369f1799d0491492ab3c5d552ec19fb548fac13195 \
  https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx /models/
ADD --chmod=644 --checksum=sha256:b471dc60d2d8335e819c393d196d6fbf792817f40051257b269878505bc9afb3 \
  https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx.json /models/

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --no-deps --root-user-action=ignore -r requirements.txt && pip check

COPY *.py ./

# onnxruntime reports its use to its maker unless told not to, from the import on.
ENV ORT_DISABLE_TELEMETRY=1
USER nobody
EXPOSE 5000
CMD ["python", "-u", "server.py"]
