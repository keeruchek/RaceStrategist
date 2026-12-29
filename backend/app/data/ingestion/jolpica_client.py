"""Optional ingestion client (requires httpx from requirements-ml.txt)."""
BASE_URL = "https://api.jolpi.ca/ergast/f1"

def fetch(path: str):
    import httpx

    response = httpx.get(f"{BASE_URL}/{path}", timeout=45)
    response.raise_for_status()
    return response.json()
