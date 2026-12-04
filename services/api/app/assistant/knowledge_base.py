from __future__ import annotations

KNOWLEDGE_ARTICLES: list[dict[str, str | list[str]]] = [
    {
        "slug": "sgp4",
        "title": "SGP4 & SDP4 Simplified General Perturbations",
        "category": "Propagation",
        "keywords": ["sgp4", "sdp4", "propagation", "model", "drag", "bstar", "accuracy"],
        "summary": "Analytical orbital propagation theory developed for NORAD General Perturbations element sets.",
        "body": (
            "SGP4 (Simplified General Perturbations 4) propagates NORAD mean orbital elements forward or backward from the "
            "element epoch, accounting for Earth's primary gravitational zonal harmonics (J2, J3, J4), atmospheric drag via B-star, "
            "and deep-space luni-solar resonances (SDP4 for periods >= 225 minutes). SGP4 outputs coordinates in the True Equator "
            "Mean Equinox (TEME) frame, which must be transformed explicitly into ITRF/ECEF or WGS-84 geodetic coordinates before "
            "displaying ground tracks or Earth-fixed locations."
        ),
    },
    {
        "slug": "omm-tle",
        "title": "CCSDS OMM vs. Legacy TLE Formats",
        "category": "Data Formats",
        "keywords": ["omm", "tle", "csv", "norad", "6-digit", "catalog", "format", "celestrak"],
        "summary": "Why ORBIT uses OMM CSV natively instead of legacy fixed-width 5-digit TLE strings.",
        "body": (
            "Legacy Two-Line Element (TLE) sets allocate only five digits for the NORAD catalog number (up to 99,999, extended partially via Alpha-5). "
            "Because the active catalog now exceeds 100,000 objects, ORBIT ingests CCSDS Orbit Mean-elements Message (OMM) CSV data directly from CelesTrak. "
            "OMM supports 6-to-9-digit catalog IDs cleanly without truncation and preserves ISO-8601 UTC epochs alongside full floating-point precision."
        ),
    },
    {
        "slug": "orbital-regimes",
        "title": "Orbital Regimes: LEO, MEO, GEO & HEO",
        "category": "Orbital Mechanics",
        "keywords": ["leo", "meo", "geo", "geostationary", "geosynchronous", "heo", "altitude", "regime"],
        "summary": "How altitude, period, eccentricity, and inclination define Earth's major orbital zones.",
        "body": (
            "Low Earth Orbit (LEO, < 2,000 km) features 90–128 minute periods and speeds near 7.5–7.8 km/s, hosting crewed stations, imaging spacecraft, "
            "mega-constellations, and the highest concentration of cataloged debris. Medium Earth Orbit (MEO, ~2,000–33,000 km) hosts GNSS navigation constellations "
            "such as GPS, Galileo, GLONASS, and BeiDou. Geosynchronous orbits have ~1,436-minute sidereal periods near 35,786 km altitude, while geostationary-like "
            "orbits additionally maintain near-zero inclination and near-zero eccentricity. Highly Elliptical Orbits (HEO) span eccentricities >= 0.25, such as Molniya or GTO."
        ),
    },
    {
        "slug": "kepler-velocity",
        "title": "Why Orbital Speed Decreases With Altitude",
        "category": "Orbital Mechanics",
        "keywords": ["speed", "velocity", "altitude", "kepler", "vis-viva", "period", "eccentricity"],
        "summary": "Understanding circular speed v = sqrt(mu / r) and elliptical speed changes via vis-viva.",
        "body": (
            "For a circular orbit of radius r = R_earth + h, gravitational centripetal balance requires v = sqrt(mu / r), where mu = 398,600.4418 km^3/s^2. "
            "As altitude h increases, orbital radius r grows, so orbital speed decreases while orbital period T = 2*pi*sqrt(a^3 / mu) grows rapidly. "
            "In elliptical orbits (e > 0), the vis-viva equation v = sqrt(mu * (2/r - 1/a)) dictates that spacecraft move fastest at perigee and slowest at apogee."
        ),
    },
    {
        "slug": "space-debris",
        "title": "Space Debris Populations & Catalog Limitations",
        "category": "Debris Intelligence",
        "keywords": ["debris", "fragmentation", "fengyun", "cosmos", "iridium", "catalog", "rocket body"],
        "summary": "Distinguishing publicly cataloged objects from uncataloged millimeter-scale debris.",
        "body": (
            "Public catalogs such as SATCAT and CelesTrak GP track objects large enough to be routinely cataloged by ground sensors (typically >= ~10 cm in LEO "
            "and larger in GEO). Historical fragmentation events—such as Fengyun-1C (2007) and Cosmos-2251 / Iridium-33 (2009)—alongside spent rocket bodies and inactive "
            "payloads create peak catalog densities near 750–900 km sun-synchronous altitudes. Hundreds of thousands of smaller uncataloged fragments cannot be seen in public GP data."
        ),
    },
    {
        "slug": "close-approaches",
        "title": "Close-Approach Geometry vs. Collision Probability",
        "category": "Conjunctions",
        "keywords": ["conjunction", "close approach", "collision", "probability", "covariance", "socrates", "tca"],
        "summary": "Why predicted minimum miss distance alone cannot determine collision probability.",
        "body": (
            "Computing the minimum separation between two SGP4 trajectories yields an estimated Time of Closest Approach (TCA) and miss distance, "
            "but public GP/OMM elements omit position-uncertainty covariance ellipsoids, attitude, and exact object cross-sections. "
            "Without covariance and physical size data, collision probability is NOT assessable from GP elements alone. Even CelesTrak SOCRATES "
            "maximum-probability screening uses assumed nominal uncertainty ellipses for triage rather than operational maneuver planning."
        ),
    },
    {
        "slug": "coordinate-frames",
        "title": "Coordinate Reference Frames: TEME, ITRF & WGS-84",
        "category": "Coordinates",
        "keywords": ["teme", "itrf", "ecef", "wgs84", "frame", "ground track", "coordinates"],
        "summary": "Why inertial SGP4 coordinates must never be treated directly as Earth-fixed coordinates.",
        "body": (
            "SGP4 positions are produced in True Equator Mean Equinox (TEME), an inertial-like frame aligned with Earth's equator and equinox of date. "
            "Because Earth rotates beneath TEME at ~15.04 degrees per hour, ORBIT uses Skyfield's ITRS transformations to convert TEME states into Earth-fixed "
            "ITRF/ECEF vectors and WGS-84 geodetic latitude, longitude, and ellipsoid altitude."
        ),
    },
    {
        "slug": "data-uncertainty",
        "title": "Epoch Freshness, Drag Dispersion & Limitations",
        "category": "Methodology",
        "keywords": ["epoch", "freshness", "stale", "uncertainty", "limitations", "dataset", "radar"],
        "summary": "Understanding why GP propagation diverges over time and is not a live radar feed.",
        "body": (
            "Public GP element sets are periodic orbital fits rather than live telemetry or radar observations. Accuracy degrades with time from epoch—especially "
            "in lower LEO where thermospheric density fluctuates with solar activity, or when active spacecraft perform station-keeping maneuvers after an epoch. "
            "Every ORBIT inspection view exposes element epoch, retrieval timestamp, coordinate frame, and staleness warnings."
        ),
    },
]


def retrieve_relevant_articles(query: str, max_articles: int = 3) -> list[dict[str, str]]:
    tokens = {w.strip("?.!,;:\"'()").lower() for w in query.split() if len(w.strip()) > 1}
    scored: list[tuple[int, dict]] = []
    for art in KNOWLEDGE_ARTICLES:
        kws = set(art["keywords"])  # type: ignore[arg-type]
        title_words = set(str(art["title"]).lower().split())
        score = 3 * len(tokens & kws) + len(tokens & title_words)
        if score > 0:
            scored.append((score, art))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    selected = [item[1] for item in scored[:max_articles]]
    if not selected:
        selected = KNOWLEDGE_ARTICLES[:2]
    return [
        {
            "slug": str(a["slug"]),
            "title": str(a["title"]),
            "category": str(a["category"]),
            "summary": str(a["summary"]),
            "body": str(a["body"]),
        }
        for a in selected
    ]
