"""FastF1 ingestion (optional; requires requirements-ml.txt)."""


def load_session(year: int, event: str, session_type: str = "R",
                 cache_dir: str = "data/cache"):
    import fastf1  # lazy: heavy optional dependency

    fastf1.Cache.enable_cache(cache_dir)
    session = fastf1.get_session(year, event, session_type)
    session.load()
    return session


def extract_core_tables(session):
    return {
        "laps": session.laps,
        "weather": session.weather_data,
        "results": session.results,
    }
