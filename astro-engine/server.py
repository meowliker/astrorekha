import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
from natal_chart import calculate_natal_chart
from dasha import calculate_dasha
from transits import get_current_planetary_positions, find_active_transits
from datetime import datetime
import swisseph as swe

# Ensure ephemeris path is set correctly for any environment
EPHE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ephe')
if os.path.exists(EPHE_PATH):
    swe.set_ephe_path(EPHE_PATH)

app = FastAPI(title="AstroRekha Astro Engine", version="2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3107",
        "https://palmcosmic.com",
        "https://www.palmcosmic.com",
        "https://palmcosmic.vercel.app",
        "https://astrorekha.com",
        "https://www.astrorekha.com",
    ],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class BirthData(BaseModel):
    year: int
    month: int
    day: int
    hour: int
    minute: int
    second: Optional[int] = 0
    place: str

@app.post("/calculate")
async def full_calculation(data: BirthData):
    try:
        chart = calculate_natal_chart(
            data.year, data.month, data.day,
            data.hour, data.minute, data.second,
            data.place
        )
        moon_sid = chart["planets"]["Moon"]["sidereal"]["total_longitude"]
        birth_dt = datetime(data.year, data.month, data.day, data.hour, data.minute)
        dasha = calculate_dasha(moon_sid, birth_dt)
        active_transits = find_active_transits(chart)
        
        return {
            "success": True,
            "chart": chart,
            "dasha": dasha,
            "active_transits": active_transits,
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Calculation error: {str(e)}")

@app.get("/transits/now")
async def current_transits():
    return get_current_planetary_positions()

@app.get("/health")
async def health_check():
    return {"status": "running", "engine": "Swiss Ephemeris"}

# Separate from /calculate: this computes one immutable tropical chart for the report bundle.
# No customer name, email, order ID or credentials are passed into the calculator.
from pydantic import Field
from astro_map_context import calculate as calculate_report_context

@app.post("/astro-map/birth")
def report_birth(data: BirthData):
    from natal_chart import geocode_place
    from dateutil import tz
    try:
        if not 1900 <= data.year <= 2100 or not 3 <= len(data.place) <= 240:
            raise ValueError("Invalid birth details")
        loc = geocode_place(data.place)
        if not isinstance(loc.get("timezone"), str) or not loc["timezone"]:
            raise ValueError("Unresolved historical timezone")
        zone = tz.gettz(loc["timezone"])
        if zone is None:
            raise ValueError("Unresolved historical timezone")
        local = datetime(data.year,data.month,data.day,data.hour,data.minute,data.second or 0,tzinfo=zone)
        if not tz.datetime_exists(local) or tz.datetime_ambiguous(local):
            raise ValueError("Birth time needs timezone clarification")
        utc = local.astimezone(tz.UTC)
        jd = swe.julday(utc.year,utc.month,utc.day,utc.hour+utc.minute/60+utc.second/3600)
        return {"success":True,"chart":{"birth_data":{"latitude":loc["latitude"],"longitude":loc["longitude"],"julian_day":jd}}}
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=422, detail="Birthplace or historical local time could not be resolved")

class ReportBirth(BaseModel):
    year: int = Field(ge=1900, le=2100)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)
    hour: int = Field(ge=0, le=23)
    minute: int = Field(ge=0, le=59)
    latitude: float = Field(gt=-90, lt=90)
    longitude: float = Field(ge=-180, le=180)
    timezone: float = Field(ge=-14, le=14)
    place: str = Field(min_length=1, max_length=240)

class ReportCity(BaseModel):
    city: str = Field(min_length=1, max_length=120)
    country: str = Field(min_length=1, max_length=120)
    latitude: float = Field(gt=-90, lt=90)
    longitude: float = Field(ge=-180, le=180)

class ReportContextRequest(BaseModel):
    birth: ReportBirth
    approximate: bool = False
    mc: dict[str, float]
    cities: list[ReportCity] = Field(min_length=1, max_length=1500)

@app.post("/astro-map/context")
def report_context(data: ReportContextRequest):
    from astro_map_context import PLANETS
    import math
    if set(data.mc) != set(PLANETS) or any(not math.isfinite(v) or abs(v)>180 for v in data.mc.values()):
        raise HTTPException(status_code=422, detail="Ten valid map meridians required")
    try:
        report={"birthData":data.birth.model_dump(),"approximate":data.approximate,
            "lines":[{"id":name.lower()+"-mc","points":[{"lng":value}]} for name,value in data.mc.items()]}
        return calculate_report_context(report,{"cities":[c.model_dump() for c in data.cities]})
    except (ValueError, KeyError, StopIteration, swe.Error):
        raise HTTPException(status_code=422, detail="Chart inputs or map verification failed")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
