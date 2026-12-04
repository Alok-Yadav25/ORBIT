# Data Sources & Provider Policy Compliance

## Primary Public Sources

1. **CelesTrak General Perturbations (GP/OMM CSV)**
   - Endpoint: `https://celestrak.org/NORAD/elements/gp.php?GROUP={group}&FORMAT=csv`
   - Verified groups: `stations`, `active`, `weather`, `science`, `gnss`, `geo`, `last-30-days`, `cosmos-2251-debris`, `fengyun-1c-debris`, `iridium-33-debris`, `analyst`, and `SPECIAL=gpz-plus`.
2. **CelesTrak Satellite Catalog (SATCAT CSV)**
   - Endpoint: `https://celestrak.org/pub/satcat.csv`
   - Supplies official `OBJECT_TYPE` (`PAY`, `R/B`, `DEB`, `UNK`), `OPS_STATUS_CODE`, `OWNER`, `LAUNCH_DATE`, `LAUNCH_SITE`, and `RCS`.
3. **CelesTrak SOCRATES CSV**
   - Endpoint: `https://celestrak.org/SOCRATES/sort-minRange.csv`
   - Supplies 7-day public conjunction screening summaries.

## Compliance Safeguards Implemented

- **Shared Server-Side Cache:** Browsers request data only from the ORBIT backend, never directly from CelesTrak.
- **Compressed Transfers:** Client requests `Accept-Encoding: gzip, deflate` and bounds downloaded data while streaming the response.
- **Minimum Refresh Cadences:** Enforced in `source_refresh_state` (`GP_REFRESH_MIN_HOURS=2`, `SATCAT_REFRESH_MIN_HOURS=24`, `SOCRATES_REFRESH_MIN_HOURS=8`).
- **Automatic Halt on Non-Success:** Any non-200 HTTP response sets `automation_halted=True`, enters cooldown, and stops automated requests pending investigation.
- **Strict URL Allowlist:** Only verified `celestrak.org` endpoints may be fetched, blocking SSRF.
