from __future__ import annotations

import json
import logging

import httpx

from .config import Settings

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """Eres un asistente de clasificación de incidencias universitarias en México.
Devuelve SOLO un objeto JSON válido, sin markdown, con esta forma exacta:
{
  "category": "categoría breve",
  "priority": "low|medium|high|critical",
  "summary": "resumen neutral de una oración",
  "possibleCauses": ["causa probable 1", "causa probable 2"],
  "recommendedActions": ["acción segura 1", "acción segura 2"],
  "suggestedZone": "zona o null",
  "confidence": 0.0
}
Reglas:
- No inventes hechos ni nombres.
- No cierres, resuelvas ni modifiques la incidencia.
- No des instrucciones peligrosas.
- Si hay riesgo para personas, usa priority critical y recomienda llamar a emergencias.
- No incluyas datos personales.
- Responde en español.
"""

IMAGE_PROMPT = """Analiza únicamente lo visible en la imagen de una incidencia universitaria.
Devuelve SOLO JSON válido con esta forma:
{
  "category": "categoría breve",
  "priority": "low|medium|high|critical",
  "observations": ["observación objetiva 1", "observación objetiva 2"],
  "safetyConcerns": ["riesgo visible 1"],
  "confidence": 0.0
}
Reglas:
- No identifiques personas ni inferas atributos personales.
- No inventes lo que no se ve.
- Si hay riesgo inmediato para personas, usa priority critical.
- No cierres ni modifiques la incidencia.
- Responde en español.
"""


def _extract_json(content: object) -> dict | None:
    if not isinstance(content, list):
        return None
    text = "\n".join(
        str(block.get("text") or "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    ).strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
        text = text.strip()
    try:
        payload = json.loads(text)
        return payload if isinstance(payload, dict) else None
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start == -1 or end <= start:
            return None
        try:
            payload = json.loads(text[start : end + 1])
            return payload if isinstance(payload, dict) else None
        except json.JSONDecodeError:
            return None


def _headers(settings: Settings) -> dict[str, str]:
    return {
        "x-api-key": settings.resolved_claude_api_key,
        "anthropic-version": settings.claude_version or "2023-06-01",
        "content-type": "application/json",
    }


def _url(settings: Settings) -> str:
    return f"{settings.claude_base_url.rstrip('/')}/messages"


async def _messages(
    settings: Settings,
    client: httpx.AsyncClient,
    *,
    system: str,
    content: object,
    max_tokens: int,
) -> dict | None:
    if not settings.resolved_claude_api_key:
        return None
    try:
        response = await client.post(
            _url(settings),
            headers=_headers(settings),
            json={
                "model": settings.claude_model,
                "max_tokens": max_tokens,
                "temperature": 0.1,
                "system": system,
                "messages": [{"role": "user", "content": content}],
            },
            timeout=settings.claude_timeout_seconds,
        )
        response.raise_for_status()
        body = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.info("Claude no disponible: %s", exc)
        return None
    payload = _extract_json(body.get("content"))
    if payload is None:
        logger.warning("Claude devolvió contenido que no es JSON válido")
    return payload


async def analyze_image_with_claude(
    settings: Settings,
    client: httpx.AsyncClient,
    *,
    incident_type: str,
    description: str | None,
    image_base64: str,
    media_type: str = "image/jpeg",
) -> dict | None:
    if not settings.resolved_claude_api_key:
        return None
    media = media_type.split(";", 1)[0].strip().lower()
    if media not in {"image/jpeg", "image/png", "image/gif", "image/webp"}:
        return None
    cleaned = image_base64.strip()
    if cleaned.lower().startswith("data:"):
        cleaned = cleaned.split(",", 1)[-1]
    prompt = (
        f"Tipo declarado: {incident_type}\n"
        f"Descripción del reportante: {description or 'sin descripción'}"
    )
    content = [
        {
            "type": "image",
            "source": {"type": "base64", "media_type": media, "data": cleaned},
        },
        {"type": "text", "text": prompt},
    ]
    return await _messages(
        settings,
        client,
        system=IMAGE_PROMPT,
        content=content,
        max_tokens=400,
    )


async def suggest_with_claude(
    settings: Settings,
    client: httpx.AsyncClient,
    *,
    incident_type: str,
    title: str,
    description: str,
    zone: str | None,
) -> dict | None:
    prompt = (
        f"Tipo de incidencia: {incident_type}\n"
        f"Zona: {zone or 'no indicada'}\n"
        f"Título: {title}\n"
        f"Descripción: {description or 'sin descripción'}"
    )
    return await _messages(
        settings,
        client,
        system=SYSTEM_PROMPT,
        content=prompt,
        max_tokens=450,
    )
