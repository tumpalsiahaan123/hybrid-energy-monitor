const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('frontend'));

// ========== KONEKSI DATABASE ==========
const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: '',
  database: 'hybrid_energy'
});

db.connect((err) => {
  if (err) {
    console.error('❌ Database error:', err);
    return;
  }
  console.log('✅ Database MySQL terhubung!');
  
  // ===== TABEL SENSOR DATA (DENGAN DAYA PLN & PLTS) =====
  const createSensorTable = `
    CREATE TABLE IF NOT EXISTS sensor_data (
      id INT AUTO_INCREMENT PRIMARY KEY,
      waktu TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      tegangan_ac FLOAT DEFAULT 0,
      arus_ac FLOAT DEFAULT 0,
      daya_beban FLOAT DEFAULT 0,
      daya_pln FLOAT DEFAULT 0,
      daya_plts FLOAT DEFAULT 0,
      tegangan_baterai FLOAT DEFAULT 0,
      frekuensi FLOAT DEFAULT 0,
      power_factor FLOAT DEFAULT 0,
      energi_kwh FLOAT DEFAULT 0,
      suhu FLOAT DEFAULT 0,
      kelembaban FLOAT DEFAULT 0,
      sumber_aktif VARCHAR(10) DEFAULT 'PLN'
    )`;
  
  const createControlLog = `
    CREATE TABLE IF NOT EXISTS control_log (
      id INT AUTO_INCREMENT PRIMARY KEY,
      waktu TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      perintah VARCHAR(20),
      sumber_tujuan VARCHAR(10),
      status VARCHAR(20),
      ip_address VARCHAR(45)
    )`;
  
  const createDeviceStatus = `
    CREATE TABLE IF NOT EXISTS device_status (
      id INT AUTO_INCREMENT PRIMARY KEY,
      waktu TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      relay_pln TINYINT(1) DEFAULT 0,
      relay_plts TINYINT(1) DEFAULT 0,
      esp32_online TINYINT(1) DEFAULT 0,
      last_ip VARCHAR(45),
      last_data_received TIMESTAMP NULL
    )`;

  db.query(createSensorTable, (err) => {
    if (err) console.error('Error sensor_data:', err);
    else console.log('✅ Tabel sensor_data siap');
  });
  
  db.query(createControlLog, (err) => {
    if (err) console.error('Error control_log:', err);
    else console.log('✅ Tabel control_log siap');
  });
  
  db.query(createDeviceStatus, (err) => {
    if (err) console.error('Error device_status:', err);
    else console.log('✅ Tabel device_status siap');
  });
});

// ========== VARIABEL GLOBAL ==========
let currentCommand = 'auto';
let batasBawah = 11.2;
let batasAtas = 12.4;

// ================================================================
// ========== API UNTUK ESP32 ==========
// ================================================================

// 1. ESP32 KIRIM DATA SENSOR (DENGAN DAYA PLN & PLTS)
app.post('/api/data', (req, res) => {
  const { ac, watt, bat, freq, pf, energi, suhu, sumber, daya_pln, daya_plts } = req.body;
  console.log(`📊 Data: ${watt}W | Bat: ${bat}V | Sumber: ${sumber || 'AUTO'} | Energi: ${energi || 0}kWh`);
  console.log(`   PLN: ${daya_pln || 0}W | PLTS: ${daya_plts || 0}W`);
  
  const sql = `INSERT INTO sensor_data 
    (tegangan_ac, daya_beban, tegangan_baterai, frekuensi, power_factor, energi_kwh, suhu, sumber_aktif, daya_pln, daya_plts) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  
  db.query(sql, [ac, watt, bat, freq, pf, energi, suhu, sumber || 'AUTO', daya_pln || 0, daya_plts || 0], (err) => {
    if (err) console.error('Error:', err.message);
    res.json({ status: 'ok' });
  });
});

// 2. ESP32 KIRIM STATUS PERANGKAT
app.post('/api/device-status', (req, res) => {
  const { status, ip_address } = req.body;
  console.log(`📡 Status ESP32: ${status} | IP: ${ip_address}`);
  
  const sql = `INSERT INTO device_status 
    (esp32_online, last_ip, last_data_received) 
    VALUES (?, ?, NOW())`;
  
  db.query(sql, [status === 'online' ? 1 : 0, ip_address || null], (err) => {
    if (err) {
      console.error('Error device-status:', err);
      res.status(500).json({ status: 'error', message: err.message });
    } else {
      res.json({ status: 'ok' });
    }
  });
});

// 3. ESP32 BACA PERINTAH (GET)
app.get('/api/command', (req, res) => {
  res.send(currentCommand);
});

// 4. ESP32 BACA BATAS TEGANGAN
app.get('/api/batas', (req, res) => {
  res.json({ 
    bawah: batasBawah, 
    atas: batasAtas 
  });
});

// ================================================================
// ========== API UNTUK WEBSITE ==========
// ================================================================

// 5. WEBSITE KIRIM PERINTAH (POST)
app.post('/api/control', (req, res) => {
  const { command } = req.body;
  console.log(`🎮 Perintah: ${command}`);
  
  currentCommand = command;
  
  let sumberTujuan = '';
  if (command === 'pln') sumberTujuan = 'PLN';
  else if (command === 'plts') sumberTujuan = 'PLTS';
  else if (command === 'off') sumberTujuan = 'OFF';
  else sumberTujuan = 'AUTO';
  
  const sql = 'INSERT INTO control_log (perintah, sumber_tujuan) VALUES (?, ?)';
  db.query(sql, [command, sumberTujuan]);
  
  let pesan = '';
  if (command === 'off') pesan = 'Kedua sumber dimatikan (OFF)';
  else if (command === 'auto') pesan = 'Mode AUTO diaktifkan';
  else pesan = `Pindah ke ${command.toUpperCase()}`;
  
  res.json({ status: 'success', message: pesan });
});

// 6. WEBSITE UPDATE BATAS TEGANGAN
app.post('/api/setting', (req, res) => {
  const { batasBawah: bb, batasAtas: ba } = req.body;
  
  if (bb !== undefined && ba !== undefined) {
    batasBawah = parseFloat(bb);
    batasAtas = parseFloat(ba);
    console.log(`⚙️ BATAS DIPERBARUI: Bawah=${batasBawah}V | Atas=${batasAtas}V`);
    res.json({ status: 'success', message: `Batas diubah: Bawah=${batasBawah}V, Atas=${batasAtas}V` });
  } else {
    res.status(400).json({ status: 'error', message: 'Parameter tidak lengkap' });
  }
});

// 7. DATA TERBARU (UNTUK DASHBOARD)
app.get('/api/latest', (req, res) => {
  db.query('SELECT * FROM sensor_data ORDER BY waktu DESC LIMIT 1', (err, results) => {
    if (err) {
      console.error('Error:', err);
      res.json({});
    } else {
      const data = results[0] || {};
      res.json({
        ...data,
        daya_pln: data.daya_pln || 0,
        daya_plts: data.daya_plts || 0
      });
    }
  });
});

/// 8. HISTORY UNTUK GRAFIK DAYA & BATERAI (DENGAN CONVERT_TZ)
app.get('/api/history', (req, res) => {
  const days = req.query.days || 7;
  const type = req.query.type || 'daya';
  
  if (type === 'daya') {
    const sql = `
      SELECT 
        DATE(CONVERT_TZ(waktu, '+00:00', '+07:00')) as tanggal, 
        AVG(daya_beban) as rata_daya, 
        MIN(daya_beban) as min_daya,
        MAX(daya_beban) as max_daya,
        (AVG(daya_beban) * COUNT(*) * 3 / 3600) / 1000 as total_energi,
        COUNT(*) as jumlah_data
      FROM sensor_data 
      WHERE waktu >= DATE_SUB(NOW(), INTERVAL ? DAY)
      GROUP BY DATE(CONVERT_TZ(waktu, '+00:00', '+07:00'))
      ORDER BY tanggal DESC
    `;
    
    db.query(sql, [parseInt(days)], (err, results) => {
      if (err) {
        console.error('Error:', err);
        res.json({ data: [] });
      } else {
        res.json({ data: results });
      }
    });
  } else {
    const sql = `
      SELECT 
        DATE(CONVERT_TZ(waktu, '+00:00', '+07:00')) as tanggal, 
        AVG(tegangan_baterai) as rata_baterai,
        MIN(tegangan_baterai) as min_baterai,
        MAX(tegangan_baterai) as max_baterai
      FROM sensor_data 
      WHERE waktu >= DATE_SUB(NOW(), INTERVAL ? DAY)
      GROUP BY DATE(CONVERT_TZ(waktu, '+00:00', '+07:00'))
      ORDER BY tanggal DESC
    `;
    
    db.query(sql, [parseInt(days)], (err, results) => {
      if (err) {
        console.error('Error:', err);
        res.json({ data: [] });
      } else {
        res.json({ data: results });
      }
    });
  }
});

// ================================================================
app.get('/api/stats', (req, res) => {
  const INTERVAL_DETIK = 3;
  
  const sql = `
    SELECT 
      SUM(CASE WHEN sumber_aktif = 'PLN' THEN daya_beban ELSE 0 END) as total_daya_pln,
      SUM(CASE WHEN sumber_aktif = 'PLTS' THEN daya_beban ELSE 0 END) as total_daya_plts,
      COUNT(CASE WHEN sumber_aktif = 'PLN' THEN 1 END) as jumlah_pln,
      COUNT(CASE WHEN sumber_aktif = 'PLTS' THEN 1 END) as jumlah_plts,
      AVG(daya_beban) as rata_daya,
      COUNT(*) as total_data
    FROM sensor_data 
    WHERE waktu >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
    AND sumber_aktif != 'OFF'
  `;
  
  db.query(sql, (err, results) => {
    if (err) {
      console.error('Error stats:', err);
      return res.json({ total_pln: 0, total_plts: 0, persen_plts: 0, avg_daya: 0 });
    }
    
    const row = results[0] || {};
    const jumlahPLN = row.jumlah_pln || 0;
    const jumlahPLTS = row.jumlah_plts || 0;
    const totalDayaPLN = row.total_daya_pln || 0;
    const totalDayaPLTS = row.total_daya_plts || 0;
    
    // Rata-rata daya per sumber
    const avgPLN = jumlahPLN > 0 ? totalDayaPLN / jumlahPLN : 0;
    const avgPLTS = jumlahPLTS > 0 ? totalDayaPLTS / jumlahPLTS : 0;
    
    // Durasi total
    const totalData = row.total_data || 0;
    const durasi = (totalData * INTERVAL_DETIK) / 3600;
    
    // Energi per sumber (kWh)
    const totalPLN = (avgPLN * durasi) / 1000;
    const totalPLTS = (avgPLTS * durasi) / 1000;
    const totalEnergi = totalPLN + totalPLTS;
    
    // Persentase PLTS
    const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100) : 0;
    const avgDaya = row.rata_daya || 0;
    
    res.json({ 
      total_pln: Math.round(totalPLN * 1000) / 1000,
      total_plts: Math.round(totalPLTS * 1000) / 1000,
      persen_plts: Math.round(persenPLTS * 10) / 10,
      avg_daya: Math.round(avgDaya * 10) / 10
    });
  });
});
// ================================================================
// API CEK STATUS ESP32
// ================================================================
app.get('/api/status', (req, res) => {
  const sql = `
    SELECT 
      esp32_online,
      last_ip,
      last_data_received,
      TIMESTAMPDIFF(SECOND, last_data_received, NOW()) as last_seen_seconds
    FROM device_status 
    ORDER BY id DESC LIMIT 1
  `;
  
  db.query(sql, (err, results) => {
    if (err) {
      console.error('Error status:', err);
      return res.json({ status: 'error', message: err.message });
    }
    
    if (results.length === 0) {
      return res.json({ status: 'offline', message: 'Belum ada data' });
    }
    
    const row = results[0];
    const isOnline = row.esp32_online === 1;
    const lastSeen = row.last_seen_seconds || 999;
    
    // Jika lebih dari 60 detik tidak ada data, anggap offline
    const online = isOnline && lastSeen < 60;
    
    res.json({
      status: online ? 'online' : 'offline',
      last_ip: row.last_ip || '-',
      last_seen: lastSeen,
      last_data_received: row.last_data_received
    });
  });
});

// ================================================================
// 9b. API UNTUK TOTAL PLN DAN PLTS PER PERIODE (EXCEL) - DIPERBAIKI
// ================================================================
app.get('/api/total-per-sumber', (req, res) => {
  const { startDate, endDate } = req.query;
  
  if (!startDate || !endDate) {
    return res.status(400).json({ error: 'startDate dan endDate diperlukan' });
  }
  
  // ===== GUNAKAN MAX - MIN UNTUK SELISIH ENERGI PER SUMBER =====
    const sql = `
    SELECT 
      sumber_aktif,
      MIN(energi_kwh) as energi_awal,
      MAX(energi_kwh) as energi_akhir
    FROM sensor_data 
    WHERE DATE(CONVERT_TZ(waktu, '+00:00', '+07:00')) BETWEEN ? AND ?
    AND sumber_aktif != 'OFF'
    GROUP BY sumber_aktif
  `;
  
  db.query(sql, [startDate, endDate], (err, results) => {
    if (err) {
      console.error('Error total-per-sumber:', err);
      res.json({ total_pln: 0, total_plts: 0, total_energi: 0, persen_plts: 0 });
    } else {
      let totalPLN = 0, totalPLTS = 0;
      
      results.forEach(row => {
        const selisih = (row.energi_akhir || 0) - (row.energi_awal || 0);
        if (row.sumber_aktif === 'PLN') {
          totalPLN = Math.max(0, selisih);
        } else if (row.sumber_aktif === 'PLTS') {
          totalPLTS = Math.max(0, selisih);
        }
      });
      
      const totalEnergi = totalPLN + totalPLTS;
      const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100).toFixed(1) : 0;
      
      res.json({
        total_pln: totalPLN,
        total_plts: totalPLTS,
        total_energi: totalEnergi,
        persen_plts: persenPLTS
      });
    }
  });
});
// ================================================================
// API UNTUK EXPORT DENGAN FILTER - DENGAN BATERAI
// ================================================================
app.get('/api/export-filter', (req, res) => {
  const { startDate, endDate, jam } = req.query;
  
  if (!startDate || !endDate) {
    return res.status(400).json({ error: 'startDate dan endDate diperlukan' });
  }
  
  let whereClause = `DATE(waktu) BETWEEN ? AND ?`;
  let params = [startDate, endDate];
  
  if (jam && jam !== 'all') {
    whereClause += ` AND HOUR(waktu) = ?`;
    params.push(parseInt(jam));
  }
  
  // ===== QUERY DATA PER JAM (pakai CASE WHEN) =====
  const sqlDetail = `
    SELECT 
      DATE(waktu) as tanggal,
      HOUR(waktu) as jam,
      SUM(CASE WHEN sumber_aktif = 'PLN' THEN daya_beban ELSE 0 END) as total_daya_pln,
      SUM(CASE WHEN sumber_aktif = 'PLTS' THEN daya_beban ELSE 0 END) as total_daya_plts,
      COUNT(CASE WHEN sumber_aktif = 'PLN' THEN 1 END) as jumlah_pln,
      COUNT(CASE WHEN sumber_aktif = 'PLTS' THEN 1 END) as jumlah_plts,
      AVG(daya_beban) as avg_daya,
      AVG(tegangan_baterai) as avg_baterai,
      COUNT(*) as jumlah_data
    FROM sensor_data 
    WHERE ${whereClause}
    AND sumber_aktif != 'OFF'
    GROUP BY DATE(waktu), HOUR(waktu)
    ORDER BY tanggal ASC, jam ASC
  `;
  
  db.query(sqlDetail, params, (err, detailResults) => {
    if (err) {
      console.error('Error export-filter:', err);
      return res.json({ data: [], ringkasan: {} });
    }
    
    const INTERVAL_DETIK = 3;
    
    // ============================================================
    // HITUNG TOTAL DARI DATA PER JAM
    // ============================================================
    let totalPLN = 0;
    let totalPLTS = 0;
    let totalData = 0;
    let totalDaya = 0;
    let totalBaterai = 0;
    
    const detailData = detailResults.map(row => {
      const jumlahPLN = row.jumlah_pln || 0;
      const jumlahPLTS = row.jumlah_plts || 0;
      const totalDayaPLN = row.total_daya_pln || 0;
      const totalDayaPLTS = row.total_daya_plts || 0;
      
      const avgPLN = jumlahPLN > 0 ? totalDayaPLN / jumlahPLN : 0;
      const avgPLTS = jumlahPLTS > 0 ? totalDayaPLTS / jumlahPLTS : 0;
      
      const durasiPLN = (jumlahPLN * INTERVAL_DETIK) / 3600;
      const durasiPLTS = (jumlahPLTS * INTERVAL_DETIK) / 3600;
      
      const energiPLN = (avgPLN * durasiPLN) / 1000;
      const energiPLTS = (avgPLTS * durasiPLTS) / 1000;
      
      totalPLN += energiPLN || 0;
      totalPLTS += energiPLTS || 0;
      totalData += row.jumlah_data || 0;
      totalDaya += (row.avg_daya || 0) * (row.jumlah_data || 0);
      totalBaterai += (row.avg_baterai || 0) * (row.jumlah_data || 0);
      
      return {
        tanggal: row.tanggal,
        jam: row.jam,
        jam_format: String(row.jam).padStart(2, '0') + ':00',
        pln_kwh: Math.round(energiPLN * 1000) / 1000,
        plts_kwh: Math.round(energiPLTS * 1000) / 1000,
        total_kwh: Math.round((energiPLN + energiPLTS) * 1000) / 1000,
        avg_daya: Math.round(row.avg_daya * 10) / 10,
        avg_baterai: Math.round(row.avg_baterai * 100) / 100,
        jumlah_data: row.jumlah_data || 0
      };
    });
    
    const totalEnergi = totalPLN + totalPLTS;
    const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100).toFixed(1) : 0;
    const avgDayaTotal = totalData > 0 ? totalDaya / totalData : 0;
    const avgBateraiTotal = totalData > 0 ? totalBaterai / totalData : 0;
    
    // ============================================================
// RINGKASAN HARIAN PER TANGGAL (GROUP BY TANGGAL)
// ============================================================
const summaryData = [];
const tanggalMap = {};

detailResults.forEach(row => {
  const tgl = row.tanggal;
  if (!tanggalMap[tgl]) {
    tanggalMap[tgl] = {
      tanggal: tgl,
      totalPLN: 0,
      totalPLTS: 0,
      totalData: 0,
      totalDaya: 0,
      totalBaterai: 0
    };
  }
  
  const jumlahPLN = row.jumlah_pln || 0;
  const jumlahPLTS = row.jumlah_plts || 0;
  const totalDayaPLN = row.total_daya_pln || 0;
  const totalDayaPLTS = row.total_daya_plts || 0;
  
  const avgPLN = jumlahPLN > 0 ? totalDayaPLN / jumlahPLN : 0;
  const avgPLTS = jumlahPLTS > 0 ? totalDayaPLTS / jumlahPLTS : 0;
  
  const durasiPLN = (jumlahPLN * INTERVAL_DETIK) / 3600;
  const durasiPLTS = (jumlahPLTS * INTERVAL_DETIK) / 3600;
  
  const energiPLN = (avgPLN * durasiPLN) / 1000;
  const energiPLTS = (avgPLTS * durasiPLTS) / 1000;
  
  tanggalMap[tgl].totalPLN += energiPLN || 0;
  tanggalMap[tgl].totalPLTS += energiPLTS || 0;
  tanggalMap[tgl].totalData += row.jumlah_data || 0;
  tanggalMap[tgl].totalDaya += (row.avg_daya || 0) * (row.jumlah_data || 0);
  tanggalMap[tgl].totalBaterai += (row.avg_baterai || 0) * (row.jumlah_data || 0);
});

// Konversi map ke array
Object.keys(tanggalMap).forEach(tgl => {
  const data = tanggalMap[tgl];
  const totalEnergi = data.totalPLN + data.totalPLTS;
  const persenPLTS = totalEnergi > 0 ? (data.totalPLTS / totalEnergi * 100) : 0;
  const avgDaya = data.totalData > 0 ? data.totalDaya / data.totalData : 0;
  const avgBaterai = data.totalData > 0 ? data.totalBaterai / data.totalData : 0;
  
  summaryData.push({
    tanggal: tgl,
    pln_kwh: Math.round(data.totalPLN * 1000) / 1000,
    plts_kwh: Math.round(data.totalPLTS * 1000) / 1000,
    total_kwh: Math.round(totalEnergi * 1000) / 1000,
    avg_daya: Math.round(avgDaya * 10) / 10,
    avg_baterai: Math.round(avgBaterai * 100) / 100,
    jumlah_data: data.totalData
  });
});

// Urutkan berdasarkan tanggal
summaryData.sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal));
    
    res.json({
      ringkasan: {
        total_pln: Math.round(totalPLN * 1000) / 1000,
        total_plts: Math.round(totalPLTS * 1000) / 1000,
        total_energi: Math.round(totalEnergi * 1000) / 1000,
        persen_plts: persenPLTS
      },
      data_harian: summaryData,
      data_per_jam: detailData
    });
  });
});
// 10. STATISTIK PLN vs PLTS PER PERIODE (HARIAN) - PAKAI MAX - MIN
app.get('/api/stats/periode', (req, res) => {
  const { startDate, endDate } = req.query;
  
  if (!startDate || !endDate) {
    return res.status(400).json({ error: 'startDate dan endDate diperlukan' });
  }
  
  // ===== GUNAKAN MAX - MIN UNTUK SELISIH ENERGI PER HARI =====
  const sql = `
    SELECT 
      DATE(waktu) as tanggal,
      MAX(CASE WHEN sumber_aktif = 'PLN' THEN energi_kwh ELSE 0 END) - 
      MIN(CASE WHEN sumber_aktif = 'PLN' THEN energi_kwh ELSE 0 END)/1000 as energi_pln,
      MAX(CASE WHEN sumber_aktif = 'PLTS' THEN energi_kwh ELSE 0 END) - 
      MIN(CASE WHEN sumber_aktif = 'PLTS' THEN energi_kwh ELSE 0 END)/1000 as energi_plts,
      MAX(energi_kwh) - MIN(energi_kwh)/1000 as total_energi
    FROM sensor_data 
    WHERE DATE(waktu) BETWEEN ? AND ?
    AND sumber_aktif != 'OFF'
    GROUP BY DATE(waktu)
    ORDER BY tanggal ASC
  `;
  
  db.query(sql, [startDate, endDate], (err, results) => {
    if (err) {
      console.error('Error:', err);
      res.json({ data: [] });
    } else {
      // Hitung total keseluruhan
      let totalPLN = 0, totalPLTS = 0, totalEnergi = 0;
      results.forEach(row => {
        totalPLN += row.energi_pln || 0;
        totalPLTS += row.energi_plts || 0;
        totalEnergi += row.total_energi || 0;
      });
      const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100).toFixed(1) : 0;
      
      res.json({
        data: results,
        ringkasan: {
          total_pln: totalPLN,
          total_plts: totalPLTS,
          total_energi: totalEnergi,
          persen_plts: persenPLTS
        }
      });
    }
  });
});
// 11. STATISTIK PER BULAN - DENGAN CONVERT_TZ
app.get('/api/stats/bulan', (req, res) => {
  const { bulan, tahun } = req.query;
  const tahunNow = tahun || new Date().getFullYear();
  const bulanNow = bulan || new Date().getMonth() + 1;
  
  const sql = `
    SELECT 
      DATE(CONVERT_TZ(waktu, '+00:00', '+07:00')) as tanggal,
      SUM(CASE WHEN sumber_aktif = 'PLN' THEN energi_kwh ELSE 0 END)/1000 as energi_pln,
      SUM(CASE WHEN sumber_aktif = 'PLTS' THEN energi_kwh ELSE 0 END)/1000 as energi_plts,
      SUM(energi_kwh) /1000 as total_energi
    FROM sensor_data 
    WHERE YEAR(CONVERT_TZ(waktu, '+00:00', '+07:00')) = ? 
    AND MONTH(CONVERT_TZ(waktu, '+00:00', '+07:00')) = ?
    AND sumber_aktif != 'OFF'
    GROUP BY DATE(CONVERT_TZ(waktu, '+00:00', '+07:00'))
    ORDER BY tanggal ASC
  `;
  
  db.query(sql, [tahunNow, bulanNow], (err, results) => {
    if (err) {
      console.error('Error:', err);
      res.json({ data: [], ringkasan: {} });
    } else {
      let totalPLN = 0;
      let totalPLTS = 0;
      
      results.forEach(row => {
        totalPLN += row.energi_pln || 0;
        totalPLTS += row.energi_plts || 0;
      });
      
      const totalEnergi = totalPLN + totalPLTS;
      const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100).toFixed(1) : 0;
      
      res.json({ 
        data: results,
        ringkasan: {
          total_pln: totalPLN,
          total_plts: totalPLTS,
          total_energi: totalEnergi,
          persen_plts: persenPLTS
        }
      });
    }
  });
});

// ================================================================
// API UNTUK DATA PER JAM (HARIAN) - DENGAN CONVERT_TZ UNTUK TANGGAL
// ================================================================
app.get('/api/data-per-jam', (req, res) => {
  const { tanggal } = req.query;
  
  if (!tanggal) {
    return res.status(400).json({ error: 'Parameter tanggal diperlukan (YYYY-MM-DD)' });
  }
  
  // ===== CONVERT_TZ UNTUK TANGGAL, HOUR(waktu) TETAP =====
  const sql = `
    SELECT 
      HOUR(waktu) as jam,
      AVG(daya_beban) as rata_daya,
      MIN(daya_beban)/1000 as min_daya,
      MAX(daya_beban)/1000 as max_daya,
      MAX(energi_kwh) - MIN(energi_kwh)/1000 as total_energi,
      COUNT(*) as jumlah_data,
      AVG(tegangan_baterai) as rata_baterai
    FROM sensor_data 
    WHERE DATE(CONVERT_TZ(waktu, '+00:00', '+07:00')) = ?
    GROUP BY HOUR(waktu)
    ORDER BY jam ASC
  `;
  
  db.query(sql, [tanggal], (err, results) => {
    if (err) {
      console.error('Error data-per-jam:', err);
      res.json({ data: [] });
    } else {
      console.log(`✅ Data per jam untuk ${tanggal}: ${results.length} jam ditemukan`);
      const dataPerJam = [];
      for (let i = 0; i < 24; i++) {
        const found = results.find(r => r.jam === i);
        if (found) {
          dataPerJam.push({
            jam: i,
            rata_daya: found.rata_daya || 0,
            min_daya: found.min_daya || 0,
            max_daya: found.max_daya || 0,
            total_energi: found.total_energi || 0,
            jumlah_data: found.jumlah_data || 0,
            rata_baterai: found.rata_baterai || 0
          });
        } else {
          dataPerJam.push({
            jam: i,
            rata_daya: 0,
            min_daya: 0,
            max_daya: 0,
            total_energi: 0,
            jumlah_data: 0,
            rata_baterai: 0
          });
        }
      }
      res.json({ data: dataPerJam });
    }
  });
});
// 12. STATISTIK PER TAHUN - DENGAN CONVERT_TZ
app.get('/api/stats/tahun', (req, res) => {
  const { tahun } = req.query;
  const tahunNow = tahun || new Date().getFullYear();
  
  const sql = `
    SELECT 
      MONTH(CONVERT_TZ(waktu, '+00:00', '+07:00')) as bulan,
      SUM(CASE WHEN sumber_aktif = 'PLN' THEN energi_kwh ELSE 0 END) as energi_pln,
      SUM(CASE WHEN sumber_aktif = 'PLTS' THEN energi_kwh ELSE 0 END) as energi_plts,
      SUM(energi_kwh) as total_energi
    FROM sensor_data 
    WHERE YEAR(CONVERT_TZ(waktu, '+00:00', '+07:00')) = ?
    AND sumber_aktif != 'OFF'
    GROUP BY MONTH(CONVERT_TZ(waktu, '+00:00', '+07:00'))
    ORDER BY bulan ASC
  `;
  
  db.query(sql, [tahunNow], (err, results) => {
    if (err) {
      console.error('Error:', err);
      res.json({ data: [] });
    } else {
      const namaBulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const formattedData = [];
      let totalPLN = 0;
      let totalPLTS = 0;
      
      for (let i = 1; i <= 12; i++) {
        const found = results.find(r => r.bulan === i);
        if (found) {
          formattedData.push({
            bulan: namaBulan[i - 1],
            energi_pln: found.energi_pln || 0,
            energi_plts: found.energi_plts || 0,
            total_energi: found.total_energi || 0
          });
          totalPLN += found.energi_pln || 0;
          totalPLTS += found.energi_plts || 0;
        } else {
          formattedData.push({
            bulan: namaBulan[i - 1],
            energi_pln: 0,
            energi_plts: 0,
            total_energi: 0
          });
        }
      }
      
      const totalEnergi = totalPLN + totalPLTS;
      const persenPLTS = totalEnergi > 0 ? (totalPLTS / totalEnergi * 100).toFixed(1) : 0;
      
      res.json({ 
        data: formattedData,
        ringkasan: {
          total_pln: totalPLN,
          total_plts: totalPLTS,
          total_energi: totalEnergi,
          persen_plts: persenPLTS
        }
      });
    }
  });
});
// ========== FRONTEND ==========
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'));
});

// ========== START SERVER ==========
const PORT = 3000;
app.listen(PORT, () => {
  console.log('========================================');
  console.log('   HYBRID ENERGY MONITORING SYSTEM');
  console.log('========================================');
  console.log(`   ✅ Server Running`);
  console.log(`   📡 BUKA: http://localhost:${PORT}`);
  console.log('========================================');
  console.log('⚙️ FITUR:');
  console.log(`   - Batas Bawah (ke PLN): ${batasBawah}V`);
  console.log(`   - Batas Atas (ke PLTS): ${batasAtas}V`);
  console.log('   - API /api/batas (untuk ESP32 baca batas)');
  console.log('   - API /api/setting (untuk website ubah batas)');
  console.log('   - API /api/device-status (untuk ESP32 kirim status)');
  console.log('   - API /api/total-per-sumber (untuk Total PLN/PLTS)');
  console.log('========================================\n');
});