# Scientific Limitations

ORBIT is an educational orbital visualization and research workstation. Users must observe the following scientific constraints:

1. **Not Live Telemetry or Radar:** Public GP elements are periodic analytical fits, not real-time radar or optical tracking observations.
2. **Epoch Staleness & Maneuvers:** Atmospheric drag (especially in lower LEO) and unannounced spacecraft maneuvers cause SGP4 predictions to drift from actual trajectories as time from epoch increases.
3. **Incomplete Debris Coverage:** Public catalogs generally track objects larger than ~10 cm in LEO. Hundreds of thousands of smaller debris fragments exist in orbit without public GP elements.
4. **Close Approaches Are Not Collision Probabilities:** Minimum separation distance at TCA lacks position-uncertainty covariance ellipsoids and physical attitude/dimensions. ORBIT reports: `Collision probability: Not assessable from the available orbital elements.`
5. **Snapshot Absence Is Not Decay:** An object absent from a newer snapshot may reflect group filtering, catalog maintenance, or coverage changes rather than re-entry or fragmentation.
6. **Hypothetical Simulator:** Defaults to idealized two-body motion. Optional J2 and drag toggles add educational approximations; solar radiation pressure, third-body gravity, attitude, and operational maneuver history remain unmodeled.
7. **Not Operational:** ORBIT must never be used for spacecraft navigation, collision avoidance, targeting, or operational mission decisions.
8. **CDM Geometry Assumptions:** The educational R-N Gaussian projection assumes relative velocity along T and both position covariance matrices in a shared RTN frame. It does not reconstruct a general encounter plane from the two spacecraft state vectors and must not be interpreted as an operational CDM collision-risk estimate.
9. **Historical Metadata:** Snapshots preserve orbital elements and membership. Object names and SATCAT classifications use current shared metadata; historical classification-change counts are unavailable rather than zero.
