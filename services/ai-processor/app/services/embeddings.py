import logging

import httpx

from app.core.config import Settings

logger = logging.getLogger("arete.embeddings")


class EmbeddingService:
    """Modular embedding generator; returns None vectors when credentials are unconfigured."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    async def embed_texts(self, texts: list[str]) -> list[list[float] | None]:
        if not texts:
            return []
        if not self.settings.embedding_configured:
            return [None for _ in texts]

        if self.settings.embedding_provider == "openai":
            return await self._embed_openai(texts)

        return [None for _ in texts]

    async def _embed_openai(self, texts: list[str]) -> list[list[float] | None]:
        url = "https://api.openai.com/v1/embeddings"
        try:
            async with httpx.AsyncClient(timeout=self.settings.llm_timeout_seconds) as client:
                resp = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {self.settings.embedding_api_key}"},
                    json={
                        "model": self.settings.embedding_model,
                        "input": texts,
                        "dimensions": self.settings.embedding_dimensions,
                    },
                )
        except (httpx.TimeoutException, httpx.HTTPError) as exc:
            logger.warning("OpenAI embedding request failed; continuing without dense vectors: %s", type(exc).__name__)
            return [None for _ in texts]
        if resp.status_code != 200:
            return [None for _ in texts]
        payload = resp.json()
        vectors = [item.get("embedding") for item in payload.get("data", [])]
        if len(vectors) != len(texts):
            return [None for _ in texts]
        return vectors
