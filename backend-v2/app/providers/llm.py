"""AI providers behind one interface.

Chat (Claude): ANTHROPIC_API_KEY -> official `anthropic` SDK; otherwise
EMERGENT_LLM_KEY -> `emergentintegrations`. Speech-to-text (Whisper):
OPENAI_API_KEY -> official `openai` SDK; otherwise EMERGENT_LLM_KEY. Each
capability is chosen independently at startup. Solis code only calls
`chat()` / `transcribe()` and never imports a provider.
"""
from __future__ import annotations

import asyncio
import base64
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

from app.config import settings
from app.errors import ApiError

log = logging.getLogger("solis.ai")

TIMEOUT_S = 60
MAX_TOKENS = 2048


@dataclass
class ChatResult:
    text: str
    tokens: Optional[int] = None  # provider's real count when it reports one


def chat_provider() -> str:
    if settings.anthropic_api_key:
        return "anthropic"
    if settings.emergent_llm_key:
        return "emergent"
    return "none"


def stt_provider() -> str:
    if settings.openai_api_key:
        return "openai"
    if settings.emergent_llm_key:
        return "emergent"
    return "none"


def describe() -> str:
    return f"chat={chat_provider()} stt={stt_provider()} tts={'elevenlabs' if settings.elevenlabs_api_key else 'phone'}"


def _unavailable() -> ApiError:
    return ApiError(503, "ai_unavailable", "No AI provider is configured on this server.")


async def chat(session_id: str, system: str, text: str,
               images_b64: Optional[List[str]] = None, model: Optional[str] = None) -> ChatResult:
    """One user turn against Claude. Raises ApiError(503) when no key is set;
    provider errors propagate so the caller keeps its own fallback text."""
    model = model or settings.claude_model
    p = chat_provider()
    if p == "anthropic":
        return await _anthropic_chat(system, text, images_b64 or [], model)
    if p == "emergent":
        return await _emergent_chat(session_id, system, text, images_b64 or [], model)
    raise _unavailable()


async def _anthropic_chat(system: str, text: str, images: List[str], model: str) -> ChatResult:
    import anthropic  # official SDK

    client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key, timeout=TIMEOUT_S, max_retries=1)
    content: list = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": b}}
                     for b in images]
    content.append({"type": "text", "text": text})
    msg = await client.messages.create(
        model=model, max_tokens=MAX_TOKENS, system=system,
        messages=[{"role": "user", "content": content}],
    )
    out = "".join(getattr(b, "text", "") for b in msg.content if getattr(b, "type", "") == "text")
    usage = getattr(msg, "usage", None)
    tokens = (usage.input_tokens + usage.output_tokens) if usage else None
    return ChatResult(out, tokens)


async def _emergent_chat(session_id: str, system: str, text: str, images: List[str], model: str) -> ChatResult:
    from emergentintegrations.llm.chat import ImageContent, LlmChat, UserMessage

    chat_ = LlmChat(api_key=settings.emergent_llm_key, session_id=session_id,
                    system_message=system).with_model("anthropic", model)
    msg = UserMessage(text=text, file_contents=[ImageContent(image_base64=b) for b in images]) if images \
        else UserMessage(text=text)
    for attempt in (1, 2):
        try:
            out = await asyncio.wait_for(chat_.send_message(msg), timeout=TIMEOUT_S)
            return ChatResult(out if isinstance(out, str) else str(out), None)
        except (asyncio.TimeoutError, ConnectionError, OSError):
            if attempt == 2:
                raise
    raise RuntimeError("unreachable")


async def transcribe(path: Path, prompt: str = "Solis") -> str:
    p = stt_provider()
    if p == "openai":
        import openai

        client = openai.AsyncOpenAI(api_key=settings.openai_api_key, timeout=TIMEOUT_S, max_retries=1)
        with open(path, "rb") as f:
            r = await client.audio.transcriptions.create(model="whisper-1", file=f, prompt=prompt)
        return r.text
    if p == "emergent":
        from emergentintegrations.llm.openai.speech_to_text import OpenAISpeechToText

        stt = OpenAISpeechToText(api_key=settings.emergent_llm_key)
        r = await stt.transcribe(file=path, model="whisper-1", response_format="json", prompt=prompt)
        t = getattr(r, "text", None)
        if t is None and isinstance(r, dict):
            t = r.get("text")
        return t if t is not None else str(r)
    raise _unavailable()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()
