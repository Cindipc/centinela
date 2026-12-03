from __future__ import annotations

import json
import re
from typing import Any, cast

import httpx

from .config import Settings
from .models import ImageAnalysis, IncidentPriority, IncidentType, SummaryResponse
from .rules import fallback_summary


def _strip_json(value: str) -> str:
    text = value.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        return text[start : end + 1]
    return text


def _parse_json(value: str) -> dict[str, Any] | None:
    try:
        payload = json.loads(_strip_json(value))
    except json.JSONDecodeError:
        return None
    return payload if isinstance(payload, dict) else None


def _content_text(content: Any) -> str:
    if not isinstance(content, list):
        return ""
    return "\n".join(
        str(block.get("text") or "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    ).strip()


def _headers(settings: Settings) -> dict[str, str]:
    return {
        "x-api-key": settings.resolved_claude_api_key,
        "anthropic-version": settings.claude_version or "2023-06-01",
        "content-type": "application/json",
    }


def _url(settings: Settings) -> str:
    return f"{settings.claude_base_url.rstrip('/')}/messages"


async def model_status(client: httpx.AsyncClient, settings: Settings) -> dict[str, Any]:
    del client
    configured = bool(settings.resolved_claude_api_key)
    return {
        "status": "ok" if configured else "unavailable",
        "configured": configured,
        "model": settings.claude_model,
        "visionModel": settings.claude_vision_model or settings.claude_model,
        "url": settings.claude_base_url,
    }


async def generate_json(
    client: httpx.AsyncClient,
    settings: Settings,
    system: str,
    prompt: str,
    timeout: float | None = None,
    max_tokens: int = 700,
) -> dict[str, Any] | None:
    if not settings.resolved_claude_api_key:
        return None
    try:
        response = await client.post(
            _url(settings),
            headers=_headers(settings),
            json={
                "model": settings.claude_model,
                "max_tokens": max_tokens,
                "temperature": 0.2,
                "system": system,
                "messages": [{"role": "user", "content": prompt}],
            },
            timeout=timeout or settings.claude_timeout_seconds,
        )
    except (httpx.HTTPError, OSError):
        return None
    if response.status_code >= 400:
        return None
    try:
        body = response.json()
    except ValueError:
        return None
    return _parse_json(_content_text(body.get("content")))


async def summarize(
    client: httpx.AsyncClient,
    settings: Settings,
    kind: str,
    title: str | None,
    context: dict[str, Any],
) -> SummaryResponse:
    fallback_text, fallback_recommendations = fallback_summary(kind, context)
    payload = json.dumps(context, ensure_ascii=False, default=str)[:12_000]
    system = (
        "Eres Centinela IA, analista de seguridad y soporte de una universidad. "
        "Respondes en español claro, breve y accionable. No inventes datos que no estén en el contexto. "
        "Devuelve SOLO JSON con las claves summary (string) y recommendations (array de strings)."
    )
    prompt = (
        f"Tipo de análisis: {kind}. Título: {title or 'Análisis del campus'}.\n"
        f"Contexto JSON:\n{payload}\n"
        "Genera un resumen de 2 a 4 oraciones y hasta 4 recomendaciones concretas."
    )
    result = await generate_json(client, settings, system, prompt)
    if not result:
        return SummaryResponse(summary=fallback_text, recommendations=fallback_recommendations, source="fallback")
    summary_text = str(result.get("summary") or fallback_text).strip()
    raw_recommendations = result.get("recommendations")
    recommendations = (
        [str(item).strip() for item in raw_recommendations if str(item).strip()][:5]
        if isinstance(raw_recommendations, list)
        else fallback_recommendations
    )
    return SummaryResponse(
        summary=summary_text[:1200],
        recommendations=recommendations or fallback_recommendations,
        source="claude",
    )


async def assignment_narrative(
    client: httpx.AsyncClient,
    settings: Settings,
    title: str,
    incident_type: IncidentType,
    priority: IncidentPriority,
    suggestions: list[dict[str, Any]],
) -> str | None:
    if not suggestions:
        return None
    best = suggestions[0]
    context = {
        "reporte": title,
        "tipo": incident_type,
        "prioridad": priority,
        "sugerido": best.get("name"),
        "distancia_m": best.get("distanceMeters"),
        "carga": best.get("activeLoad"),
        "motivos": best.get("reasons"),
    }
    result = await generate_json(
        client,
        settings,
        "Eres un despachador de seguridad. Explica en una sola oración por qué asignar el reporte "
        "al colaborador sugerido. Devuelve JSON {narrative: string}. No inventes datos.",
        json.dumps(context, ensure_ascii=False),
        timeout=min(settings.claude_timeout_seconds, 12.0),
        max_tokens=200,
    )
    if not result:
        return None
    narrative = str(result.get("narrative") or "").strip()
    return narrative[:400] or None


async def suggest_narrative(
    client: httpx.AsyncClient,
    settings: Settings,
    incident_type: IncidentType,
    title: str,
    description: str | None,
    category: str,
    priority: IncidentPriority,
) -> str | None:
    result = await generate_json(
        client,
        settings,
        "Eres Centinela IA. Resume en 2 oraciones el reporte y su atención recomendada, "
        "sin inventar datos. Devuelve JSON {summary: string}.",
        json.dumps(
            {
                "tipo": incident_type,
                "titulo": title,
                "descripcion": description,
                "categoria": category,
                "prioridad": priority,
            },
            ensure_ascii=False,
        ),
        timeout=min(settings.claude_timeout_seconds, 12.0),
        max_tokens=300,
    )
    if not result:
        return None
    summary_text = str(result.get("summary") or "").strip()
    return summary_text[:600] or None


async def analyze_image(
    client: httpx.AsyncClient,
    settings: Settings,
    image_base64: str,
    media_type: str,
    incident_type: IncidentType,
    description: str | None,
) -> ImageAnalysis | None:
    if not settings.resolved_claude_api_key:
        return None
    media = media_type.split(";", 1)[0].strip().lower()
    if media not in {"image/jpeg", "image/png", "image/gif", "image/webp"}:
        return None
    cleaned = image_base64.strip()
    if cleaned.lower().startswith("data:"):
        cleaned = cleaned.split(",", 1)[-1]
    prompt = (
        "Analiza la imagen de un reporte universitario. No identifiques personas. "
        "Devuelve SOLO JSON con category (string), priority (low|medium|high|critical), "
        "observations (array de strings), safetyConcerns (array de strings) y confidence (0 a 1). "
        f"Tipo declarado: {incident_type}. Descripción: {description or 'sin descripción'}."
    )
    try:
        response = await client.post(
            _url(settings),
            headers=_headers(settings),
            json={
                "model": settings.claude_vision_model or settings.claude_model,
                "max_tokens": 500,
                "temperature": 0.1,
                "system": "Eres Centinela IA. Analiza imágenes de incidencias sin identificar personas.",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": media,
                                    "data": cleaned,
                                },
                            },
                            {"type": "text", "text": prompt},
                        ],
                    }
                ],
            },
            timeout=settings.claude_timeout_seconds,
        )
    except (httpx.HTTPError, OSError):
        return None
    if response.status_code >= 400:
        return None
    try:
        body = response.json()
    except ValueError:
        return None
    result = _parse_json(_content_text(body.get("content")))
    if not result:
        return None
    priority = str(result.get("priority") or "medium").lower()
    if priority not in {"low", "medium", "high", "critical"}:
        priority = "medium"
    observations = result.get("observations")
    safety = result.get("safetyConcerns")
    try:
        confidence = float(result.get("confidence") or 0.5)
    except (TypeError, ValueError):
        confidence = 0.5
    return ImageAnalysis(
        category=str(result.get("category") or "Otro")[:120],
        priority=cast(IncidentPriority, priority),
        observations=[str(item) for item in observations][:6] if isinstance(observations, list) else [],
        safetyConcerns=[str(item) for item in safety][:6] if isinstance(safety, list) else [],
        confidence=max(0.0, min(1.0, confidence)),
        source="claude",
    )
