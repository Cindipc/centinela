from __future__ import annotations

import httpx

from .claude import analyze_image_with_claude, suggest_with_claude
from .config import Settings


async def analyze_image_with_ollama(
    settings: Settings,
    client: httpx.AsyncClient,
    *,
    incident_type: str,
    description: str | None,
    image_base64: str,
    media_type: str = "image/jpeg",
) -> dict | None:
    return await analyze_image_with_claude(
        settings,
        client,
        incident_type=incident_type,
        description=description,
        image_base64=image_base64,
        media_type=media_type,
    )


async def suggest_with_ollama(
    settings: Settings,
    client: httpx.AsyncClient,
    *,
    incident_type: str,
    title: str,
    description: str,
    zone: str | None,
) -> dict | None:
    return await suggest_with_claude(
        settings,
        client,
        incident_type=incident_type,
        title=title,
        description=description,
        zone=zone,
    )
