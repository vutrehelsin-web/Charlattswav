import base64
import hmac
import io
import os
import tempfile
from typing import Optional

import torch
import torchaudio as ta
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

app = FastAPI(title="VozSur Chatterbox TTS Microservice", version="1.0.0")

API_TOKEN = os.getenv("CHATTERBOX_API_TOKEN", "").strip()
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
_MULTILINGUAL_MODEL = None
_ENGLISH_MODEL = None


def verify_token(authorization: Optional[str]) -> None:
    if not API_TOKEN:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    candidate = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(candidate, API_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid Bearer token")


def get_model(language: str):
    global _MULTILINGUAL_MODEL, _ENGLISH_MODEL
    if language == "en":
        if _ENGLISH_MODEL is None:
            from chatterbox.tts import ChatterboxTTS
            _ENGLISH_MODEL = ChatterboxTTS.from_pretrained(device=DEVICE)
        return _ENGLISH_MODEL, False

    if _MULTILINGUAL_MODEL is None:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        _MULTILINGUAL_MODEL = ChatterboxMultilingualTTS.from_pretrained(device=DEVICE)
    return _MULTILINGUAL_MODEL, True


class SpeechRequest(BaseModel):
    text: Optional[str] = Field(default=None, max_length=4000)
    input: Optional[str] = Field(default=None, max_length=4000)
    language: str = "es"
    exaggeration: float = Field(default=0.62, ge=0.25, le=2.0)
    cfg_weight: float = Field(default=0.5, ge=0.0, le=1.0)
    temperature: float = Field(default=0.72, ge=0.1, le=1.5)
    seed: Optional[int] = Field(default=None, ge=0)
    audio_prompt_base64: Optional[str] = Field(default=None, max_length=11_500_000)
    audio_mime_type: Optional[str] = "audio/wav"


@app.get("/health")
def health():
    return {"ok": True, "device": DEVICE}


@app.post("/speech")
@app.post("/v1/audio/speech")
def synthesize(req: SpeechRequest, authorization: Optional[str] = Header(default=None)):
    verify_token(authorization)
    prompt_text = (req.text or req.input or "").strip()
    if not prompt_text:
        raise HTTPException(status_code=400, detail="Field 'text' or 'input' is required")
    if len(prompt_text) > 4000:
        raise HTTPException(status_code=400, detail="Text exceeds 4000 characters")

    lang = req.language if req.language in ("es", "en", "pt") else "es"

    if req.seed is not None and req.seed > 0:
        torch.manual_seed(req.seed)

    model, is_multilingual = get_model(lang)
    tmp_path = None

    try:
        if req.audio_prompt_base64:
            suffix = ".wav"
            try:
                raw = base64.b64decode(req.audio_prompt_base64, validate=True)
            except Exception as exc:
                raise HTTPException(status_code=400, detail="Invalid base64 audio prompt") from exc
            if len(raw) > 8 * 1024 * 1024:
                raise HTTPException(status_code=400, detail="Audio prompt exceeds 8 MB limit")
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                tmp.write(raw)
                tmp_path = tmp.name

        kwargs = {
            "exaggeration": req.exaggeration,
            "cfg_weight": req.cfg_weight,
            "temperature": req.temperature,
        }
        if tmp_path:
            kwargs["audio_prompt_path"] = tmp_path

        if is_multilingual:
            wav = model.generate(prompt_text, language_id=req.language, **kwargs)
        else:
            wav = model.generate(prompt_text, **kwargs)

        buf = io.BytesIO()
        ta.save(buf, wav.cpu(), model.sr, format="wav")
        return Response(content=buf.getvalue(), media_type="audio/wav")
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)
