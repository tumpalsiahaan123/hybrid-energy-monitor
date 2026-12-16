#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <PZEM004Tv30.h>
#include <DHT.h>

// =====================================================
// KONFIGURASI WiFi
// =====================================================
// WiFi SSID & password are defined in secrets.h (not committed).
// Copy secrets.example.h to secrets.h and fill in your own values.
#include "secrets.h"

// =====================================================
// KONFIGURASI SERVER 
// =====================================================
// serverUrl is defined in secrets.h

// =====================================================
// PIN DEFINISI
// =====================================================
#define PIN_BATTERY      34
#define PIN_DHT          27
#define PIN_RELAY_PLN    25
#define PIN_RELAY_PLTS   26

// =====================================================
// PARAMETER LOGIKA ATS
// =====================================================
float batasBawahPLN = 12.7;
float batasAtasPLTS = 13.2;
float batasKritis = 10.8;

// =====================================================
// KALIBRASI BATERAI
// =====================================================
float teganganReferensiMultimeter = 12.50;
float voltageDividerRatio = 5.0;
float faktorKalibrasiBaterai = 1.0;

// =====================================================
// INISIALISASI OBJEK
// =====================================================
DHT dht(PIN_DHT, DHT22);  
PZEM004Tv30 pzem(Serial2, 16, 17);

// =====================================================
// VARIABEL GLOBAL
// =====================================================
float teganganBaterai = 0;
float teganganAC = 0;
float dayaBeban = 0;
float energiTotal = 0;
float frekuensi = 0;
float powerFactor = 0;
float suhu = 0;
float kelembaban = 0;

String sumberAktif = "PLN";
String perintahTerakhir = "auto";

// Timer
unsigned long waktuKirimData = 0;
unsigned long waktuCekPerintah = 0;
unsigned long waktuBacaSensor = 0;
unsigned long waktuLogikaATS = 0;
unsigned long waktuCekBatasBaru = 0;
unsigned long waktuKirimStatus = 0;

// =====================================================
// VARIABEL UNTUK MANUAL CONTROL (Break Before Make)
// =====================================================
bool sedangProsesPindahManual = false;
unsigned long waktuMulaiPindahManual = 0;
String targetPindahManual = "";
const unsigned long DELAY_BREAK_MANUAL = 2000;

// =====================================================
// VARIABEL UNTUK ATS (Break Before Make)
// =====================================================
bool atsSedangProsesPindah = false;
bool atsTargetKePLN = false;
bool atsTargetKePLTS = false;
unsigned long atsWaktuMulaiBreak = 0;
const unsigned long atsDelayBreak = 2000;

// =====================================================
// FUNGSI BANTUAN
// =====================================================
void matikanSemuaRelay() {
  digitalWrite(PIN_RELAY_PLN, HIGH);
  digitalWrite(PIN_RELAY_PLTS, HIGH);
  Serial.println("🔴 BREAK: Semua relay mati (beban mati total)");
}

void nyalakanRelayPLN() {
  digitalWrite(PIN_RELAY_PLTS, HIGH);
  digitalWrite(PIN_RELAY_PLN, LOW);
  Serial.println("🟢 MAKE: Relay PLN ON");
}

void nyalakanRelayPLTS() {
  digitalWrite(PIN_RELAY_PLN, HIGH);
  digitalWrite(PIN_RELAY_PLTS, LOW);
  Serial.println("🟢 MAKE: Relay PLTS ON");
}

// =====================================================
// BACA TEGANGAN BATERAI TERKALIBRASI
// =====================================================
float bacaTeganganBateraiTerkalibrasi() {
  int adcValue = analogRead(PIN_BATTERY);
  float teganganMentah = (adcValue / 4095.0) * 3.3 * voltageDividerRatio;
  float teganganAkhir = teganganMentah * faktorKalibrasiBaterai;
  
  if (teganganAkhir < 0) teganganAkhir = 0;
  if (teganganAkhir > 16) teganganAkhir = 16;
  
  return teganganAkhir;
}

// =====================================================
// VALIDASI DATA
// =====================================================
bool dataValid(float nilai, float min, float max) {
  return (nilai >= min && nilai <= max);
}

// =====================================================
// UPDATE BATAS DARI SERVER
// =====================================================
void updateBatasDariServer() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/batas");
  http.setTimeout(2000);
  
  int kodeHTTP = http.GET();
  if (kodeHTTP == 200) {
    String response = http.getString();
    response.trim();
    
    DynamicJsonDocument doc(200);
    DeserializationError error = deserializeJson(doc, response);
    
    if (!error) {
      float bawahBaru = doc["bawah"];
      float atasBaru = doc["atas"];
      
      if (bawahBaru >= 10.0 && bawahBaru <= 15.0 && 
          atasBaru >= 10.0 && atasBaru <= 15.0 &&
          bawahBaru < atasBaru) {
        
        Serial.println("\n🔔 ===== UPDATE BATAS DARI SERVER =====");
        Serial.printf("   Batas Bawah: %.1f V -> %.1f V\n", batasBawahPLN, bawahBaru);
        Serial.printf("   Batas Atas: %.1f V -> %.1f V\n", batasAtasPLTS, atasBaru);
        
        batasBawahPLN = bawahBaru;
        batasAtasPLTS = atasBaru;
        atsSedangProsesPindah = false;
      }
    }
  }
  http.end();
}

// =====================================================
// KIRIM DATA KE SERVER (DENGAN DAYA PLN & PLTS)
// =====================================================
void kirimDataKeServer() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/data");
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(3000);
  
  float ac_bulat = (isnan(teganganAC) || teganganAC < 0) ? 0 : round(teganganAC * 10) / 10.0;
  float watt_bulat = (isnan(dayaBeban) || dayaBeban < 0) ? 0 : round(dayaBeban * 10) / 10.0;
  float bat_bulat = (isnan(teganganBaterai) || teganganBaterai < 0) ? 0 : round(teganganBaterai * 100) / 100.0;
  float freq_bulat = (isnan(frekuensi) || frekuensi < 0) ? 0 : round(frekuensi * 10) / 10.0;
  float pf_bulat = (isnan(powerFactor) || powerFactor < 0) ? 0 : round(powerFactor * 100) / 100.0;
  float energi_bulat = (isnan(energiTotal) || energiTotal < 0) ? 0 : round(energiTotal * 100) / 100.0;
  float suhu_bulat = (isnan(suhu) || suhu < 0) ? 0 : round(suhu * 10) / 10.0;
  float kelembaban_bulat = (isnan(kelembaban) || kelembaban < 0) ? 0 : round(kelembaban * 10) / 10.0;
  
  // ===== LOGIKA DAYA PLN DAN PLTS =====
  float daya_pln = 0, daya_plts = 0;
  if (sumberAktif == "PLN") {
    daya_pln = watt_bulat;
  } else if (sumberAktif == "PLTS") {
    daya_plts = watt_bulat;
  }
  
  String jsonData = "{";
  jsonData += "\"ac\":" + String(ac_bulat, 1) + ",";
  jsonData += "\"watt\":" + String(watt_bulat, 1) + ",";
  jsonData += "\"bat\":" + String(bat_bulat, 2) + ",";
  jsonData += "\"freq\":" + String(freq_bulat, 1) + ",";
  jsonData += "\"pf\":" + String(pf_bulat, 2) + ",";
  jsonData += "\"energi\":" + String(energi_bulat, 2) + ",";
  jsonData += "\"suhu\":" + String(suhu_bulat, 1) + ",";
  jsonData += "\"kelembaban\":" + String(kelembaban_bulat, 1) + ",";
  jsonData += "\"daya_pln\":" + String(daya_pln, 1) + ",";
  jsonData += "\"daya_plts\":" + String(daya_plts, 1) + ",";
  jsonData += "\"sumber\":\"" + sumberAktif + "\"";
  jsonData += "}";
  
  Serial.println("📤 JSON: " + jsonData);
  
  int httpCode = http.POST(jsonData);
  
  if (httpCode == 200) {
    Serial.println("✅ Data terkirim ke server");
  } else {
    Serial.printf("❌ Gagal kirim data (HTTP %d)\n", httpCode);
  }
  http.end();
}

// =====================================================
// KIRIM STATUS PERANGKAT KE SERVER
// =====================================================
void kirimStatusPerangkat() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/device-status");
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(2000);
  
  unsigned long uptimeDetik = millis() / 1000;
  
  String jsonData = "{";
  jsonData += "\"device_id\":\"esp32_hybrid_1\",";
  jsonData += "\"status\":\"online\",";
  jsonData += "\"ip_address\":\"" + WiFi.localIP().toString() + "\",";
  jsonData += "\"uptime\":" + String(uptimeDetik) + ",";
  jsonData += "\"mode\":\"" + perintahTerakhir + "\",";
  jsonData += "\"sumber_aktif\":\"" + sumberAktif + "\"";
  jsonData += "}";
  
  int httpCode = http.POST(jsonData);
  
  if (httpCode == 200) {
    Serial.println("📡 Status perangkat terkirim");
  } else {
    Serial.printf("❌ Gagal kirim status (HTTP %d)\n", httpCode);
  }
  
  http.end();
}

// =====================================================
// BACA PERINTAH DARI SERVER
// =====================================================
void bacaPerintahDariServer() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/command");
  http.setTimeout(2000);
  
  int kodeHTTP = http.GET();
  if (kodeHTTP == 200) {
    String perintah = http.getString();
    perintah.trim();
    
    if (perintah != perintahTerakhir) {
      Serial.printf("\n📡 Perintah dari server: %s\n", perintah.c_str());
      perintahTerakhir = perintah;
      
      if (atsSedangProsesPindah) {
        atsSedangProsesPindah = false;
        Serial.println("🛑 Proses ATS dibatalkan karena perintah manual");
      }
      
      if (perintah == "pln" && sumberAktif != "PLN" && !sedangProsesPindahManual) {
        sedangProsesPindahManual = true;
        waktuMulaiPindahManual = millis();
        targetPindahManual = "PLN";
        matikanSemuaRelay();
        Serial.println("⏳ Manual: Break 2 detik, beban mati, lalu pindah ke PLN");
      } 
      else if (perintah == "plts" && sumberAktif != "PLTS" && !sedangProsesPindahManual) {
        sedangProsesPindahManual = true;
        waktuMulaiPindahManual = millis();
        targetPindahManual = "PLTS";
        matikanSemuaRelay();
        Serial.println("⏳ Manual: Break 2 detik, beban mati, lalu pindah ke PLTS");
      }
      else if (perintah == "off") {
        if (sedangProsesPindahManual) sedangProsesPindahManual = false;
        if (atsSedangProsesPindah) atsSedangProsesPindah = false;
        matikanSemuaRelay();
        sumberAktif = "OFF";
        Serial.println("🔴 Semua relay OFF (beban mati total)");
      }
      else if (perintah == "auto") {
        if (sedangProsesPindahManual) sedangProsesPindahManual = false;
        if (atsSedangProsesPindah) atsSedangProsesPindah = false;
        Serial.println("🤖 Mode AUTO diaktifkan");
        jalankanLogikaATS();
      }
    }
  }
  http.end();
}

// =====================================================
// PROSES PINDAH MANUAL
// =====================================================
void prosesPindahManual() {
  if (!sedangProsesPindahManual) return;
  
  if (millis() - waktuMulaiPindahManual >= DELAY_BREAK_MANUAL) {
    if (targetPindahManual == "PLN") {
      nyalakanRelayPLN();
      sumberAktif = "PLN";
      Serial.println("✅ Manual: Selesai pindah ke PLN");
    } 
    else if (targetPindahManual == "PLTS") {
      nyalakanRelayPLTS();
      sumberAktif = "PLTS";
      Serial.println("✅ Manual: Selesai pindah ke PLTS");
    }
    sedangProsesPindahManual = false;
  }
}

// =====================================================
// LOGIKA ATS DENGAN BREAK BEFORE MAKE
// =====================================================
void jalankanLogikaATS() {
  if (perintahTerakhir != "auto") return;
  if (sedangProsesPindahManual) return;
  
  if (atsSedangProsesPindah) {
    if (millis() - atsWaktuMulaiBreak >= atsDelayBreak) {
      if (atsTargetKePLN) {
        nyalakanRelayPLN();
        sumberAktif = "PLN";
        Serial.printf("✅ ATS: Selesai pindah ke PLN (beban mati %.1f detik)\n", atsDelayBreak/1000.0);
      } 
      else if (atsTargetKePLTS) {
        nyalakanRelayPLTS();
        sumberAktif = "PLTS";
        Serial.printf("✅ ATS: Selesai pindah ke PLTS (beban mati %.1f detik)\n", atsDelayBreak/1000.0);
      }
      atsSedangProsesPindah = false;
      atsTargetKePLN = false;
      atsTargetKePLTS = false;
    }
    return;
  }
  
  if (teganganBaterai <= batasKritis && sumberAktif != "PLN") {
    Serial.printf("\n🚨 KRITIS! Baterai %.2fV <= %.1fV\n", teganganBaterai, batasKritis);
    Serial.println("🔄 Memulai proses pindah ke PLN (dengan break before make)...");
    matikanSemuaRelay();
    atsSedangProsesPindah = true;
    atsTargetKePLN = true;
    atsTargetKePLTS = false;
    atsWaktuMulaiBreak = millis();
    return;
  }
  
  if (teganganBaterai >= batasAtasPLTS && sumberAktif != "PLTS") {
    Serial.printf("\n☀️ Kondisi PLTS: Baterai penuh %.2fV >= %.1fV\n", teganganBaterai, batasAtasPLTS);
    Serial.println("🔄 Memulai proses pindah ke PLTS (dengan break before make)...");
    matikanSemuaRelay();
    atsSedangProsesPindah = true;
    atsTargetKePLN = false;
    atsTargetKePLTS = true;
    atsWaktuMulaiBreak = millis();
    return;
  }
  
  if (teganganBaterai <= batasBawahPLN && sumberAktif != "PLN") {
    Serial.printf("\n⚠️ Kondisi PLN: Baterai habis %.2fV <= %.1fV\n", teganganBaterai, batasBawahPLN);
    Serial.println("🔄 Memulai proses pindah ke PLN (dengan break before make)...");
    matikanSemuaRelay();
    atsSedangProsesPindah = true;
    atsTargetKePLN = true;
    atsTargetKePLTS = false;
    atsWaktuMulaiBreak = millis();
    return;
  }
}

// =====================================================
// BACA SEMUA SENSOR
// =====================================================
void bacaSemuaSensor() {
  teganganAC = pzem.voltage();
  dayaBeban = pzem.power();
  energiTotal = pzem.energy();
  frekuensi = pzem.frequency();
  powerFactor = pzem.pf();
  teganganBaterai = bacaTeganganBateraiTerkalibrasi();
  suhu = dht.readTemperature();
  kelembaban = dht.readHumidity();
  
  if (!dataValid(teganganAC, 80, 300)) teganganAC = 0;
  if (!dataValid(dayaBeban, 0, 10000)) dayaBeban = 0;
  if (!dataValid(energiTotal, 0, 1000)) energiTotal = 0;
  if (!dataValid(frekuensi, 45, 55)) frekuensi = 0;
  if (!dataValid(powerFactor, 0, 1)) powerFactor = 0;
  if (!dataValid(teganganBaterai, 10, 15)) teganganBaterai = 0;
  if (!dataValid(suhu, 0, 50)) suhu = 0;
  if (!dataValid(kelembaban, 0, 100)) kelembaban = 0;
  
  static unsigned long waktuCetakTerakhir = 0;
  if (millis() - waktuCetakTerakhir >= 5000) {
    waktuCetakTerakhir = millis();
    Serial.println("----------------------------------------");
    Serial.printf("🔋 Baterai: %.2f V | ⚡ AC: %.1f V | 📊 Daya: %.1f W\n", 
                  teganganBaterai, teganganAC, dayaBeban);
    Serial.printf("🌡️ Suhu: %.1f °C | 💧 Kelembaban: %.1f %% | 🔌 Sumber: %s\n", 
                  suhu, kelembaban, sumberAktif.c_str());
    Serial.printf("📋 Mode: %s | Batas: %.1fV/%.1fV | Kritis: %.1fV\n", 
                  perintahTerakhir.c_str(), batasBawahPLN, batasAtasPLTS, batasKritis);
  }
}

// =====================================================
// SETUP
// =====================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n==========================================");
  Serial.println("   HYBRID ENERGY MONITORING SYSTEM");
  Serial.println("   DENGAN BREAK BEFORE MAKE (AMAN)");
  Serial.println("==========================================\n");
  
  dht.begin();
  
  pinMode(PIN_RELAY_PLN, OUTPUT);
  pinMode(PIN_RELAY_PLTS, OUTPUT);
  
  digitalWrite(PIN_RELAY_PLTS, HIGH);
  digitalWrite(PIN_RELAY_PLN, LOW);
  sumberAktif = "PLN";
  Serial.println("🔌 Default: Sumber PLN ON");
  
  Serial.print("📡 Menghubungkan ke WiFi");
  WiFi.begin(ssid, password);
  int percobaan = 0;
  while (WiFi.status() != WL_CONNECTED && percobaan < 40) {
    delay(500);
    Serial.print(".");
    percobaan++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✅ WiFi terhubung!");
    Serial.print("📡 IP Address: ");
    Serial.println(WiFi.localIP());
    Serial.print("🌐 Server URL: ");
    Serial.println(serverUrl);
  } else {
    Serial.println("\n❌ Gagal koneksi WiFi! Sistem akan berjalan offline.");
  }
  
  Serial.println("\n🔧 KALIBRASI BATERAI OTOMATIS...");
  float totalADC = 0;
  for(int i = 0; i < 5; i++) {
    totalADC += analogRead(PIN_BATTERY);
    delay(500);
  }
  float rataADC = totalADC / 5.0;
  float teganganMentah = (rataADC / 4095.0) * 3.3 * voltageDividerRatio;
  
  faktorKalibrasiBaterai = teganganReferensiMultimeter / teganganMentah;
  if (faktorKalibrasiBaterai < 0.5) faktorKalibrasiBaterai = 0.5;
  if (faktorKalibrasiBaterai > 3.0) faktorKalibrasiBaterai = 3.0;
  
  Serial.printf("   ADC rata-rata: %.0f\n", rataADC);
  Serial.printf("   Tegangan mentah: %.2f V\n", teganganMentah);
  Serial.printf("   FAKTOR KALIBRASI: %.4f\n", faktorKalibrasiBaterai);
  
  Serial.println("\n📋 BATAS TEGANGAN:");
  Serial.printf("   Batas Bawah (pindah ke PLN): %.1f V\n", batasBawahPLN);
  Serial.printf("   Batas Atas (pindah ke PLTS): %.1f V\n", batasAtasPLTS);
  Serial.printf("   Batas Kritis (darurat): %.1f V\n", batasKritis);
  Serial.println("==========================================\n");
  
  delay(2000);
}

// =====================================================
// LOOP UTAMA
// =====================================================
void loop() {
  unsigned long sekarang = millis();
  
  if (sekarang - waktuBacaSensor >= 2000) {
    bacaSemuaSensor();
    waktuBacaSensor = sekarang;
  }
  
  if (sekarang - waktuCekPerintah >= 3000) {
    bacaPerintahDariServer();
    waktuCekPerintah = sekarang;
  }
  
  if (sekarang - waktuCekBatasBaru >= 5000) {
    updateBatasDariServer();
    waktuCekBatasBaru = sekarang;
  }
  
  prosesPindahManual();
  
  if (sekarang - waktuLogikaATS >= 3000) {
    jalankanLogikaATS();
    waktuLogikaATS = sekarang;
  }
  
  if (sekarang - waktuKirimData >= 5000) {
    kirimDataKeServer();
    waktuKirimData = sekarang;
  }
  
  if (sekarang - waktuKirimStatus >= 30000) {
    kirimStatusPerangkat();
    waktuKirimStatus = sekarang;
  }
  
  delay(10);
}