// =====================================================
// secrets.example.h
// Copy this file to "secrets.h" (same folder) and fill in your own values.
// secrets.h is listed in .gitignore so real credentials are never committed.
// =====================================================
#pragma once

// WiFi network the ESP32 connects to
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Address of the Node.js backend (computer running server.js), port 3000
const char* serverUrl = "http://192.168.1.100:3000";
