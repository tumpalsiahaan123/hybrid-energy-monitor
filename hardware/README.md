# Hardware Documentation

This folder documents the physical side of the Hybrid Energy Monitor: components, ESP32 pin mapping, wiring schematic, PCB layout, enclosure design and photos of the finished unit.

| Folder | Contents |
|---|---|
| [`schematic/`](schematic/) | Wiring schematic of the whole system (made with Cirkit Designer) |
| [`pcb/`](pcb/) | PCB / perfboard layout of the controller board |
| [`enclosure/`](enclosure/) | Design drawings of the steel-frame panel box |
| [`photos/`](photos/) | Photos of the finished hardware |

## Components

| Component | Function |
|---|---|
| ESP32 (board: *ESP32 Dev Module*) | Main controller: reads sensors, runs the ATS logic, talks to the backend over WiFi (HTTP) |
| PZEM-004T v3.0 | Measures AC voltage, power, energy (kWh), frequency and power factor of the load |
| DHT22 | Temperature and humidity inside the panel |
| Voltage divider (ratio 5 : 1) | Scales the 12 V battery voltage down to the ESP32 ADC range |
| 2 relay channels | Switch the load between PLN (grid) and PLTS (solar) |
| Solar panel | PLTS energy source |
| Solar Charge Controller (SCC) | Charges the 12 V battery safely from the solar panel |
| 12 V battery (lead-acid) | Stores solar energy |
| DC-AC inverter 300 W | Converts battery DC into 220 V AC for the load |
| MCB | Over-current protection |
| PLN grid connection | Backup / primary grid source |

## ESP32 Pin Mapping

Taken directly from [`firmware/esp32_hybrid_energy/esp32_hybrid_energy.ino`](../firmware/esp32_hybrid_energy/esp32_hybrid_energy.ino).

| ESP32 pin | Connected to | Notes |
|---|---|---|
| GPIO16 (RX2) | PZEM-004T TX | `PZEM004Tv30 pzem(Serial2, 16, 17)` |
| GPIO17 (TX2) | PZEM-004T RX | |
| GPIO27 | DHT22 data | `DHT dht(27, DHT22)` |
| GPIO34 | Battery voltage divider output | ADC input, 12-bit (0-4095), 3.3 V reference |
| GPIO25 | Relay PLN | Active **LOW** (LOW = ON) |
| GPIO26 | Relay PLTS | Active **LOW** (LOW = ON) |

## Switching Logic (ATS, break-before-make)

The ESP32 acts as an Automatic Transfer Switch between PLN and PLTS based on the battery voltage:

| Condition | Action |
|---|---|
| Battery <= critical limit (10.8 V) | Switch to **PLN** (protect battery from over-discharge) |
| Battery >= upper limit | Switch to **PLTS** (battery is full, use free solar energy) |
| Battery <= lower limit | Switch to **PLN** |

- The lower and upper limits are read from the backend (`GET /api/batas`) every 5 seconds, so they can be changed from the dashboard. Backend defaults: lower 11.2 V, upper 12.4 V.
- **Break-before-make:** before every switch both relays are turned off for 2 seconds, then the target relay is turned on. This prevents PLN and PLTS from ever being connected at the same time.
- Manual commands from the dashboard (`pln`, `plts`, `off`, `auto`) override the automatic mode and use the same 2-second break.

## Battery Voltage Calibration

At boot the firmware averages 5 ADC readings and computes a calibration factor so that the reading matches `teganganReferensiMultimeter` (default 12.50 V). Before flashing, measure the battery with a multimeter and update that value in the sketch.

## Photos and Design

| | |
|---|---|
| ![Complete unit](photos/hardware-complete-unit.jpg) | ![Control panel](photos/control-panel-inside.jpg) |
| Complete unit: solar panel on top of the control panel | Inside the control panel |
| ![Schematic](schematic/wiring-schematic.jpg) | ![PCB](pcb/pcb-layout.jpg) |
| Wiring schematic | PCB layout |
