# Hybrid Energy Monitor

**IoT-based monitoring and management system for a hybrid PLN–PLTS (grid + solar) power supply.**

An ESP32 reads electrical data from a PZEM-004T sensor, battery voltage and panel temperature, automatically switches the load between the PLN grid and a solar (PLTS) battery system, and sends all data over WiFi (HTTP/JSON) to a Node.js backend with a MySQL database. A web dashboard shows the data in real time and lets the user control the power source remotely.

![System architecture](docs/images/architecture/system-architecture.jpg)

> Final Project II (Proyek Akhir II), Group 19, D3 Teknologi Komputer, Institut Teknologi Del, 2026.

---

## Table of Contents

1. [Background and Goals](#background-and-goals)
2. [Key Features](#key-features)
3. [Technology and Hardware](#technology-and-hardware)
4. [System Architecture](#system-architecture)
5. [Workflow](#workflow)
6. [Repository Structure](#repository-structure)
7. [Hardware Documentation](#hardware-documentation)
8. [Software Documentation](#software-documentation)
9. [Installation and Configuration](#installation-and-configuration)
10. [Running the System](#running-the-system)
11. [Implementation Results](#implementation-results)
12. [Known Limitations](#known-limitations)
13. [Team](#team)

---

## Background and Goals

Hybrid PLN–PLTS systems combine the reliability of the grid with free energy from solar panels. In practice users often cannot see how much power the solar side produces, how full the battery is, or which source is currently feeding the load, and switching between sources is frequently done by hand, which risks operator errors and battery damage.

This project aims to:

- Monitor the electrical parameters of a hybrid PLN–PLTS system in real time.
- Switch automatically between PLN and PLTS based on battery voltage, safely (break-before-make).
- Allow remote manual control and threshold tuning from a web dashboard.
- Store historical data so energy usage per source can be analyzed and exported.

## Key Features

**Device (ESP32)**
- Reads AC voltage, power, energy (kWh), frequency and power factor (PZEM-004T).
- Reads battery voltage through a voltage divider, with automatic calibration at boot.
- Reads temperature and humidity (DHT22).
- Automatic Transfer Switch (ATS): moves the load to PLN when the battery is low or critical (10.8 V) and back to PLTS when the battery is full.
- Break-before-make switching: both relays off for 2 s before every transfer, so PLN and PLTS are never connected together.
- Accepts manual commands (`PLN`, `PLTS`, `OFF`, `AUTO`) and new voltage limits from the server.
- Sends readings every 5 s and a heartbeat (IP, uptime, mode) every 30 s.

**Backend and Dashboard**
- REST API (Node.js + Express) for the ESP32 and the dashboard.
- MySQL storage for sensor data, control history and device status.
- Real-time dashboard: power, voltages, energy, PF, frequency, temperature, active source, ESP32 online status.
- Remote control buttons and battery threshold settings.
- Charts: power trend, battery voltage trend, hourly usage, PLN vs PLTS comparison.
- Statistics per day, period, month and year, with PLTS contribution percentage.
- Excel export with date and hour filters.

## Technology and Hardware

| Layer | Technology |
|---|---|
| Microcontroller | ESP32 (Arduino IDE, board *ESP32 Dev Module*) |
| Sensors | PZEM-004T v3.0, DHT22, battery voltage divider |
| Actuator | 2 relay channels (PLN, PLTS) |
| Power system | Solar panel, Solar Charge Controller, 12 V battery, 300 W DC-AC inverter, PLN grid, MCB |
| Communication | WiFi, HTTP with JSON |
| Backend | Node.js, Express, mysql2, cors |
| Database | MySQL (`hybrid_energy`) |
| Frontend | HTML, CSS, JavaScript, Chart.js, SheetJS (Excel export), Font Awesome |
| Firmware libraries | WiFi, HTTPClient, ArduinoJson, PZEM004Tv30, DHT sensor library |

## System Architecture

```mermaid
flowchart LR
    PLN[PLN Grid] --> SW
    PV[Solar Panel] --> SCC[Solar Charge Controller] --> BAT[12 V Battery] --> INV[Inverter 300 W] --> SW
    SW[Relay PLN / PLTS] --> PZEM[PZEM-004T] --> LOAD[AC Load]
    PZEM -- UART --> ESP[ESP32]
    BAT -- voltage divider --> ESP
    DHT[DHT22] --> ESP
    ESP -- GPIO --> SW
    ESP <-->|WiFi / HTTP JSON| API[Node.js + Express]
    API <--> DB[(MySQL)]
    API <--> WEB[Web Dashboard]
```

More diagrams: [block diagram](docs/images/architecture/system-architecture.jpg), [business process](docs/images/architecture/business-process.jpg), [use case](docs/images/diagrams/use-case.jpg), [sequence](docs/images/diagrams/sequence.jpg), [ERD](docs/images/diagrams/erd.jpg).

## Workflow

```mermaid
flowchart TD
    A[ESP32 boot] --> B[Connect WiFi, calibrate battery reading, default source PLN]
    B --> C[Read sensors every 2 s]
    C --> D{Command from server}
    D -- pln / plts / off --> E[Manual switch with 2 s break]
    D -- auto --> F{Battery voltage}
    F -- "<= 10.8 V critical" --> G[Switch to PLN]
    F -- ">= upper limit" --> H[Switch to PLTS]
    F -- "<= lower limit" --> G
    E --> I[POST data to /api/data every 5 s]
    G --> I
    H --> I
    I --> J[Backend stores data in MySQL]
    J --> K[Dashboard shows real-time data and charts]
    K -- user sends command or new limits --> D
```

Detailed flowcharts from the project report: [overall system](docs/images/diagrams/flowchart-overall-system.jpg), [battery decision](docs/images/diagrams/flowchart-battery-decision.jpg), [battery check](docs/images/diagrams/flowchart-battery-check.jpg), [startup](docs/images/diagrams/flowchart-startup.jpg).

## Repository Structure

```
hybrid-energy-monitor/
├── firmware/
│   └── esp32_hybrid_energy/
│       ├── esp32_hybrid_energy.ino   # ESP32 firmware (Arduino IDE)
│       └── secrets.example.h         # template for WiFi and server address
├── backend/
│   ├── server.js                     # Express API + MySQL
│   ├── package.json
│   ├── package-lock.json
│   └── frontend/
│       └── index.html                # web dashboard (served by server.js)
├── database/
│   └── schema.sql                    # MySQL database and tables
├── hardware/
│   ├── README.md                     # components, pin mapping, ATS logic
│   ├── schematic/                    # wiring schematic
│   ├── pcb/                          # PCB layout
│   ├── enclosure/                    # panel box design
│   └── photos/                       # photos of the finished unit
└── docs/
    ├── api.md                        # REST API reference
    └── images/
        ├── architecture/
        ├── diagrams/
        └── dashboard/
```

## Hardware Documentation

Full details in [`hardware/README.md`](hardware/README.md).

| ESP32 pin | Connected to |
|---|---|
| GPIO16 / GPIO17 | PZEM-004T TX / RX (Serial2) |
| GPIO27 | DHT22 data |
| GPIO34 | Battery voltage divider (ADC) |
| GPIO25 | Relay PLN (active LOW) |
| GPIO26 | Relay PLTS (active LOW) |

| | |
|---|---|
| ![Complete unit](hardware/photos/hardware-complete-unit.jpg) | ![Control panel](hardware/photos/control-panel-inside.jpg) |
| ![Schematic](hardware/schematic/wiring-schematic.jpg) | ![PCB](hardware/pcb/pcb-layout.jpg) |

## Software Documentation

- **Firmware** ([`firmware/esp32_hybrid_energy/`](firmware/esp32_hybrid_energy/)): non-blocking loop based on `millis()` timers: sensors every 2 s, commands every 3 s, limits every 5 s, ATS logic every 3 s, data upload every 5 s, status every 30 s.
- **Backend** ([`backend/server.js`](backend/server.js)): Express server on port 3000. Creates the tables automatically if they do not exist, receives data from the ESP32, keeps the current command and voltage limits, and serves the dashboard. See the full [API reference](docs/api.md).
- **Database** ([`database/schema.sql`](database/schema.sql)): tables `sensor_data`, `control_log`, `device_status`.
- **Dashboard** ([`backend/frontend/index.html`](backend/frontend/index.html)): single-page app that polls the API and renders cards and charts.

## Installation and Configuration

### Requirements

- Arduino IDE 2.x with the **ESP32 board package** (Espressif)
- Arduino libraries: **ArduinoJson**, **PZEM004Tv30**, **DHT sensor library** (Adafruit) and **Adafruit Unified Sensor**
- Node.js 18 or newer
- MySQL server (for example XAMPP)

### 1. Database

Import [`database/schema.sql`](database/schema.sql) with phpMyAdmin or the MySQL client:

```bash
mysql -u root -p < database/schema.sql
```

> Warning: the script runs `DROP DATABASE IF EXISTS hybrid_energy`, which deletes existing data.

The database connection is configured at the top of `backend/server.js` (default: `localhost`, user `root`, empty password, database `hybrid_energy`).

### 2. Backend

```bash
cd backend
npm install
```

### 3. Firmware

1. Open `firmware/esp32_hybrid_energy/esp32_hybrid_energy.ino` in Arduino IDE.
2. Copy `secrets.example.h` to `secrets.h` in the same folder and fill in your WiFi name, password and the IP address of the computer running the backend:
   ```cpp
   const char* ssid = "YOUR_WIFI_SSID";
   const char* password = "YOUR_WIFI_PASSWORD";
   const char* serverUrl = "http://192.168.1.100:3000";
   ```
3. Update `teganganReferensiMultimeter` with the battery voltage measured by a multimeter.
4. Select board **ESP32 Dev Module**, choose the COM port, and click **Upload**.

`secrets.h` is ignored by Git, so real credentials are never pushed.

## Running the System

1. Start MySQL.
2. Start the backend from inside the `backend` folder (the dashboard path is relative to it):
   ```bash
   cd backend
   npm start
   ```
3. Open `http://localhost:3000` (or `http://<server-ip>:3000` from another device on the same network).
4. Power on the ESP32. The Serial Monitor (115200 baud) shows WiFi status, calibration result and sensor readings, and the dashboard status changes to **online**.

## Implementation Results

**Hardware**: the system was assembled in a steel-frame panel box with the solar panel mounted on top. See [`hardware/photos/`](hardware/photos/) and the [enclosure design](hardware/enclosure/).

**Dashboard**

| Real-time monitoring | Power trend |
|---|---|
| ![Monitoring](docs/images/dashboard/01-monitoring-daya.jpg) | ![Power trend](docs/images/dashboard/02-power-trend.png) |

| Battery voltage trend | Energy usage |
|---|---|
| ![Battery trend](docs/images/dashboard/03-battery-voltage-trend.png) | ![Usage](docs/images/dashboard/04-daya-terpakai.png) |

| PLN vs PLTS comparison | Stored data (MySQL) |
|---|---|
| ![PLN vs PLTS](docs/images/dashboard/05-perbandingan-pln-plts.png) | ![Database](docs/images/dashboard/06-database-sensor-data.jpg) |

## Known Limitations

- Communication is HTTP polling on a local network; there is no authentication on the API, so the server should not be exposed to the internet as-is.
- The current command and voltage limits are kept in backend memory and reset to defaults when the server restarts.
- Database credentials are set directly in `server.js`.

## Team

Final Project II, Group 19, D3 Teknologi Komputer, Institut Teknologi Del.

| Name | Role |
|---|---|
| **Tumpal Pandapotan Siahaan** | Lead contributor |
| Yusmita Pasaribu | Team member |
| Christina Jenny Elisha Simanjuntak | Team member |

GitHub: [@tumpalsiahaan123](https://github.com/tumpalsiahaan123)
