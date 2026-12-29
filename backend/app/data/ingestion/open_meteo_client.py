"""Optional ingestion client (requires httpx from requirements-ml.txt)."""
ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
FORECAST = "https://api.open-meteo.com/v1/forecast"

def fetch(url: str, params: dict):
    import httpx

    response = httpx.get(url, params=params, timeout=45)
    response.raise_for_status()
    return response.json()
