# Backend API Reference

Base URL: `http://<server-ip>:3000`. All endpoints are defined in [`backend/server.js`](../backend/server.js). Request and response bodies are JSON unless noted.

## Endpoints used by the ESP32

| Method | Endpoint | Purpose | Interval |
|---|---|---|---|
| `POST` | `/api/data` | Send sensor readings, stored in `sensor_data` | every 5 s |
| `POST` | `/api/device-status` | Send online status and IP, stored in `device_status` | every 30 s |
| `GET` | `/api/command` | Read the current command as plain text: `auto`, `pln`, `plts` or `off` | every 3 s |
| `GET` | `/api/batas` | Read the battery voltage limits `{ "bawah": 11.2, "atas": 12.4 }` | every 5 s |

Example body sent to `POST /api/data`:

```json
{
  "ac": 230.0, "watt": 22.0, "bat": 12.57, "freq": 50.0, "pf": 0.85,
  "energi": 0.02, "suhu": 27.5, "kelembaban": 64.0,
  "daya_pln": 0.0, "daya_plts": 22.0, "sumber": "PLTS"
}
```

## Endpoints used by the dashboard

| Method | Endpoint | Query / body | Purpose |
|---|---|---|---|
| `POST` | `/api/control` | `{ "command": "pln" \| "plts" \| "off" \| "auto" }` | Set the switching command, logged in `control_log` |
| `POST` | `/api/setting` | `{ "batasBawah": 11.2, "batasAtas": 12.4 }` | Change the battery voltage limits |
| `GET` | `/api/latest` | | Latest sensor row |
| `GET` | `/api/history` | `days`, `type=daya\|baterai` | Daily power or battery statistics |
| `GET` | `/api/stats` | | PLN vs PLTS energy and PLTS share for the last 24 h |
| `GET` | `/api/status` | | ESP32 online / offline (offline if no status for 60 s) |
| `GET` | `/api/total-per-sumber` | `startDate`, `endDate` | Energy per source for a date range |
| `GET` | `/api/export-filter` | `startDate`, `endDate`, `jam` | Data for the Excel export |
| `GET` | `/api/stats/periode` | `startDate`, `endDate` | Statistics for a date range |
| `GET` | `/api/stats/bulan` | `bulan`, `tahun` | Monthly statistics |
| `GET` | `/api/stats/tahun` | `tahun` | Yearly statistics |
| `GET` | `/api/data-per-jam` | `tanggal` | Hourly data for one day |
| `GET` | `/` | | Serves the dashboard (`backend/frontend/index.html`) |

## Database tables

Defined in [`database/schema.sql`](../database/schema.sql) (MySQL, database `hybrid_energy`):

- `sensor_data`: time-series of all sensor readings, active source and PLN/PLTS power.
- `control_log`: history of commands sent from the dashboard.
- `device_status`: ESP32 online status, IP address and last contact time.
