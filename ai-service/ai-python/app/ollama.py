from __future__ import annotations

import httpx

from .claude import (
    analyze_image,
    assignment_narrative,
    generate_json,
    model_status,
    summarize,
    suggest_narrative,
)
from .config import Settings
from .models import ImageAnalysis, IncidentPriority, IncidentType, SummaryResponse


async def analyze_image_with_ollama(
    client: httpx.AsyncClient,
    settings: Settings,
    image_base64: str,
    media_type: str,
    incident_type: IncidentType,
    description: str | None,
) -> ImageAnalysis | None:
    return await analyze_image(client, settings, image_base64, media_type, incident_type, description)


async def suggest_with_ollama(
    client: httpx.AsyncClient,
    settings: Settings,
    incident_type: IncidentType,
    title: str,
    description: str | None,
    category: str,
    priority: IncidentPriority,
) -> str | None:
    return await suggest_narrative(client, settings, incident_type, title, description, category, priority)


__all__ = [
    "analyze_image_with_ollama",
    "assignment_narrative",
    "generate_json",
    "model_status",
    "summarize",
    "suggest_with_ollama",
]
