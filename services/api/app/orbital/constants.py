from __future__ import annotations

# WGS-84 / IAU 2015 gravitational parameter for Earth (km^3 / s^2)
MU_EARTH_KM3_S2: float = 398600.4418

# SGP4 / WGS-72 gravitational constant used internally by NORAD GP/SGP4 propagation
MU_WGS72_KM3_S2: float = 398600.8

# WGS-84 reference ellipsoid equatorial radius and flattening
R_EARTH_EQUATORIAL_KM: float = 6378.137
WGS84_FLATTENING: float = 1.0 / 298.257223563
R_EARTH_MEAN_KM: float = 6371.0088

# Sidereal rotation period of Earth (minutes)
SIDEREAL_DAY_MIN: float = 1436.068183
SECONDS_PER_DAY: float = 86400.0
MINUTES_PER_DAY: float = 1440.0

# Configurable epoch-age caution thresholds (days from GP element epoch)
EPOCH_CAUTION_DAYS: float = 7.0
EPOCH_STALE_DAYS: float = 30.0
