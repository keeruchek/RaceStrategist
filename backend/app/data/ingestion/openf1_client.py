"""Optional ingestion client (requires httpx from requirements-ml.txt)."""
BASE_URL = "https://api.openf1.org/v1"

def fetch(endpoint: str, params: dict | None = None):
    import httpx

    response = httpx.get(f"{BASE_URL}/{endpoint}", params=params, timeout=45)
    response.raise_for_status()
    return response.json()
