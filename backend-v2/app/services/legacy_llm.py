"""The old LlmChat / UserMessage / OpenAISpeechToText call shapes, routed
through app.providers.llm so the domain core picks up the dynamic provider
(own Anthropic/OpenAI keys first, Emergent key as fallback) without edits.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, List, Optional

from app.providers import llm


class ImageContent:
    def __init__(self, image_base64: str = "", **_: Any):
        self.image_base64 = image_base64


class FileContentWithMimeType(ImageContent):
    def __init__(self, file_path: str = "", mime_type: str = "", **_: Any):
        import base64
        data = Path(file_path).read_bytes() if file_path else b""
        super().__init__(base64.b64encode(data).decode())


class UserMessage:
    def __init__(self, text: str = "", file_contents: Optional[List[Any]] = None, **_: Any):
        self.text = text
        self.file_contents = file_contents or []


class LlmChat:
    def __init__(self, api_key: str = "", session_id: str = "", system_message: str = "", **_: Any):
        self.session_id = session_id
        self.system_message = system_message
        self.model: Optional[str] = None

    def with_model(self, provider: str, model: str) -> "LlmChat":
        self.model = model
        return self

    def __getattr__(self, name: str):
        if name.startswith("with_"):
            return lambda *a, **k: self
        raise AttributeError(name)

    async def send_message(self, message: UserMessage) -> str:
        images = [getattr(f, "image_base64", "") for f in (message.file_contents or []) if getattr(f, "image_base64", "")]
        res = await llm.chat(self.session_id, self.system_message, message.text, images, self.model)
        return res.text


class OpenAISpeechToText:
    def __init__(self, api_key: str = "", **_: Any):
        pass

    async def transcribe(self, file: Any = None, model: str = "whisper-1", prompt: str = "Solis", **_: Any):
        class _R:
            def __init__(self, text):
                self.text = text
        return _R(await llm.transcribe(Path(file), prompt=prompt))
