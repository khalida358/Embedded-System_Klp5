
#include <Wire.h>
#include <SPI.h>
#include <SD.h>
#include <LiquidCrystal_I2C.h>
#include <math.h>
#include <stdint.h>
#include <string.h>

// ================= PIN DAN ALAMAT =================

#define MPU_ADDR 0x68
#define SD_CS 10

LiquidCrystal_I2C lcd(0x27, 16, 2);

// ================= KONFIGURASI =================

const float GRAVITASI = 9.81;
const float SENSITIVITAS = 8192.0; // MPU6050 +/-4g
const float KONVERSI = 9.80665 / SENSITIVITAS;

const float BATAS_NORMAL = 2.0;
const float BATAS_SEDANG = 4.0;

const unsigned long INTERVAL_BACA = 50;
const unsigned long INTERVAL_SIMPAN = 100;
const unsigned long INTERVAL_FLUSH = 1000;

// ================= STATUS SISTEM =================

bool mpuSiap = false;
bool sdSiap = false;
bool sedangMerekam = false;

unsigned long waktuBaca = 0;
unsigned long waktuSimpan = 0;
unsigned long waktuFlush = 0;
unsigned long waktuMulai = 0;

uint32_t jumlahSampel = 0;

float nilaiAy = 0;
float perubahanAY = 0;
int16_t rawAY = 0;

uint8_t statusJalan = 0;

// 0 = NORMAL
// 1 = RUSAK SEDANG
// 2 = RUSAK BERAT

File fileRekaman;

char namaFile[13];

// ================= FORMAT DATA BINER =================

struct __attribute__((packed)) DataBiner {
  uint32_t waktu;
  int16_t ay;
  uint16_t perubahanAY;
  uint8_t status;
};

static_assert(sizeof(DataBiner) == 9,
              "Ukuran data harus 9 byte");

// ================= AKSES REGISTER MPU =================

bool tulisRegister(byte reg, byte data) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(data);

  return Wire.endTransmission() == 0;
}

bool bacaRegister(byte reg, byte *data, byte jumlah) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);

  if (Wire.endTransmission(false) != 0) {
    return false;
  }

  byte diterima = Wire.requestFrom(
    MPU_ADDR, jumlah, (byte)true
  );

  if (diterima != jumlah) {
    while (Wire.available()) Wire.read();
    return false;
  }

  for (byte i = 0; i < jumlah; i++) {
    data[i] = Wire.read();
  }

  return true;
}

// ================= INISIALISASI MPU6050 =================

bool inisialisasiMPU() {
  byte identitas = 0;

  if (!bacaRegister(0x75, &identitas, 1)) {
    return false;
  }

  if (identitas != 0x68) {
    Serial.print(F("IDENTITAS MPU SALAH: "));
    Serial.println(identitas, HEX);
    return false;
  }

  // Bangunkan MPU6050
  if (!tulisRegister(0x6B, 0x00)) {
    return false;
  }

  delay(100);

  // Gyroscope +/-500 derajat/detik
  tulisRegister(0x1B, 0x08);

  // Accelerometer +/-4g
  tulisRegister(0x1C, 0x08);

  // Digital low-pass filter
  tulisRegister(0x1A, 0x04);

  delay(100);

  return true;
}

// ================= MEMBACA AY =================

bool bacaAY() {
  byte data[2];

  // Register AY: 0x3D dan 0x3E
  if (!bacaRegister(0x3D, data, 2)) {
    return false;
  }

  rawAY = (int16_t)(
    ((uint16_t)data[0] << 8) | data[1]
  );

  nilaiAy = rawAY * KONVERSI;

  // Asumsi sumbu Y mengarah ke atas
  // sehingga saat diam AY mendekati +9.81
  perubahanAY = fabs(nilaiAy - GRAVITASI);

  return true;
}

// ================= KLASIFIKASI =================

void klasifikasiJalan() {
  if (perubahanAY < BATAS_NORMAL) {
    statusJalan = 0;
  }
  else if (perubahanAY < BATAS_SEDANG) {
    statusJalan = 1;
  }
  else {
    statusJalan = 2;
  }
}

const char* namaStatus() {
  if (statusJalan == 0) return "NORMAL";
  if (statusJalan == 1) return "RUSAK SEDANG";
  return "RUSAK BERAT";
}

// ================= TAMPILAN LCD =================

void tampilkanLCD() {
  lcd.setCursor(0, 0);
  lcd.print("AY:");
  lcd.print(nilaiAy, 2);
  lcd.print(" m/s2   ");

  lcd.setCursor(0, 1);

  if (statusJalan == 0) {
    lcd.print("JALAN NORMAL    ");
  }
  else if (statusJalan == 1) {
    lcd.print("RUSAK SEDANG    ");
  }
  else {
    lcd.print("RUSAK BERAT     ");
  }
}

// ================= MEMBUAT NAMA FILE =================

bool buatNamaFile() {
  for (int i = 1; i <= 99; i++) {
    snprintf(namaFile, sizeof(namaFile),
             "JALAN%02d.BIN", i);

    if (!SD.exists(namaFile)) {
      return true;
    }
  }

  return false;
}

// ================= METADATA =================

void simpanMetadata() {
  char namaTXT[13];

  snprintf(namaTXT, sizeof(namaTXT),
           "JALAN%02d.TXT",
           atoi(namaFile + 5));

  File meta = SD.open(namaTXT, FILE_WRITE);

  if (meta) {
    meta.println("Jalan|0.00");
    meta.close();
  }
}

// ================= MULAI REKAMAN =================

void mulaiRekaman() {
  if (!mpuSiap || !sdSiap) {
    Serial.println(F("ERROR:PERANGKAT_BELUM_SIAP"));
    return;
  }

  if (sedangMerekam) {
    Serial.println(F("ERROR:SUDAH_MEREKAM"));
    return;
  }

  if (!buatNamaFile()) {
    Serial.println(F("ERROR:FILE_PENUH"));
    return;
  }

  fileRekaman = SD.open(namaFile, FILE_WRITE);

  if (!fileRekaman) {
    Serial.println(F("ERROR:GAGAL_BUAT_FILE"));
    return;
  }

  jumlahSampel = 0;
  waktuMulai = millis();

  waktuSimpan = millis();
  waktuFlush = millis();

  sedangMerekam = true;

  simpanMetadata();

  Serial.print(F("START_OK|"));
  Serial.println(namaFile);

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("REKAMAN DIMULAI");
}

// ================= BERHENTI REKAMAN =================

void berhentiRekaman() {
  if (!sedangMerekam) {
    Serial.println(F("ERROR:TIDAK_MEREKAM"));
    return;
  }

  fileRekaman.flush();
  fileRekaman.close();

  sedangMerekam = false;

  char namaSelesai[13];
  strcpy(namaSelesai, namaFile);

  File cek = SD.open(namaSelesai, FILE_READ);

  if (cek) {
    uint32_t ukuran = cek.size();
    cek.close();

    Serial.print(F("STOP_OK|"));
    Serial.println(namaSelesai);

    Serial.print(F("TOTAL_SAMPEL:"));
    Serial.println(jumlahSampel);

    Serial.print(F("UKURAN_FILE:"));
    Serial.println(ukuran);

    if (ukuran == jumlahSampel * 9UL) {
      Serial.println(F("SAVE_STATUS:SUCCESS"));
    }
    else {
      Serial.println(F("SAVE_STATUS:ERROR"));
    }
  }
  else {
    Serial.println(F("SAVE_STATUS:ERROR"));
  }

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("REKAMAN SELESAI");
}

// ================= MENAMPILKAN DAFTAR FILE =================

void daftarFile() {
  if (sedangMerekam) {
    Serial.println(F("ERR:RECORDING_BUSY"));
    return;
  }

  if (!sdSiap) {
    Serial.println(F("ERR:SD_NOT_READY"));
    return;
  }

  Serial.println(F("BEGIN_LIST"));

  for (int i = 1; i <= 99; i++) {
    char nama[13];

    snprintf(nama, sizeof(nama),
             "JALAN%02d.BIN", i);

    if (SD.exists(nama)) {
      Serial.println(nama);
    }
  }

  Serial.println(F("END_LIST"));
}

// ================= INFORMASI FILE =================

void tampilkanMeta(String perintah) {
  if (sedangMerekam) {
    Serial.println(F("ERR:RECORDING_BUSY"));
    return;
  }

  String nama = perintah.substring(5);
  nama.trim();

  if (nama.length() == 0 || nama.length() > 12) {
    Serial.println(F("ERR:INVALID_FILENAME"));
    return;
  }

  File f = SD.open(nama.c_str(), FILE_READ);

  if (!f) {
    Serial.println(F("ERR:FILE_NOT_FOUND"));
    return;
  }

  Serial.println(F("BEGIN_META"));

  char namaTXT[13];
  strcpy(namaTXT, nama.c_str());

  char *titik = strrchr(namaTXT, '.');

  if (titik) {
    strcpy(titik, ".TXT");

    File meta = SD.open(namaTXT, FILE_READ);

    if (meta) {
      while (meta.available()) {
        Serial.write(meta.read());
      }
      meta.close();
    }
  }

  f.close();

  Serial.println();
  Serial.println(F("END_META"));
}

// ================= MENGIRIM FILE =================

void kirimFile(String perintah) {
  if (sedangMerekam) {
    Serial.println(F("ERR:RECORDING_BUSY"));
    return;
  }

  String nama = perintah.substring(4);
  nama.trim();

  if (nama.length() == 0 || nama.length() > 12) {
    Serial.println(F("ERR:INVALID_FILENAME"));
    return;
  }

  File f = SD.open(nama.c_str(), FILE_READ);

  if (!f) {
    Serial.println(F("ERR:FILE_NOT_FOUND"));
    return;
  }

  uint32_t ukuran = f.size();

  Serial.print(F("SIZE:"));
  Serial.println(ukuran);

  delay(50);

  while (f.available()) {
    Serial.write(f.read());
  }

  f.close();
}

// ================= PERINTAH USB =================

void prosesPerintah(String perintah) {
  perintah.trim();
  perintah.toUpperCase();

  if (perintah == "PING") {
    Serial.println(F("PONG"));
  }
  else if (perintah == "START") {
    mulaiRekaman();
  }
  else if (perintah == "STOP") {
    berhentiRekaman();
  }
  else if (perintah == "LIST") {
    daftarFile();
  }
  else if (perintah.startsWith("META ")) {
    tampilkanMeta(perintah);
  }
  else if (perintah.startsWith("GET ")) {
    kirimFile(perintah);
  }
  else {
    Serial.println(F("ERROR:PERINTAH_TIDAK_DIKENAL"));
  }
}

void cekPerintahUSB() {
  static String perintah = "";

  while (Serial.available()) {
    char karakter = Serial.read();

    if (karakter == '\n' || karakter == '\r') {
      if (perintah.length() > 0) {
        prosesPerintah(perintah);
        perintah = "";
      }
    }
    else {
      if (perintah.length() < 40) {
        perintah += karakter;
      }
    }
  }
}

// ================= PROSES PEREKAMAN =================

void prosesRekaman() {
  unsigned long sekarang = millis();

  if (sekarang - waktuBaca < INTERVAL_BACA) {
    return;
  }

  waktuBaca = sekarang;

  if (!bacaAY()) {
    Serial.println(F("ERROR:BACA_MPU_GAGAL"));
    return;
  }

  klasifikasiJalan();
  tampilkanLCD();

  // Debug pembacaan sensor
  Serial.print(F("RAW AY: "));
  Serial.print(rawAY);

  Serial.print(F(" | AY: "));
  Serial.print(nilaiAy, 2);

  Serial.print(F(" | PERUBAHAN AY: "));
  Serial.print(perubahanAY, 2);

  Serial.print(F(" | STATUS: "));
  Serial.print(namaStatus());

  Serial.print(F(" | SAMPEL: "));
  Serial.println(jumlahSampel);

  // Simpan data setiap 100 ms
  if (sekarang - waktuSimpan >= INTERVAL_SIMPAN) {
    waktuSimpan = sekarang;

    DataBiner data;

    data.waktu = sekarang - waktuMulai;
    data.ay = (int16_t)(nilaiAy * 100);
    data.perubahanAY =
      (uint16_t)(perubahanAY * 100);

    data.status = statusJalan;

    size_t tertulis = fileRekaman.write(
      (uint8_t*)&data,
      sizeof(data)
    );

    if (tertulis != sizeof(data)) {
      Serial.println(F("ERROR:GAGAL_SIMPAN"));
      berhentiRekaman();
      return;
    }

    jumlahSampel++;
  }

  if (sekarang - waktuFlush >= INTERVAL_FLUSH) {
    waktuFlush = sekarang;
    fileRekaman.flush();
  }
}

// ================= SETUP =================

void setup() {
  Serial.begin(9600);

  Wire.begin();
  Wire.setClock(100000);

  lcd.init();
  lcd.backlight();

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("JALANSENSE");
  lcd.setCursor(0, 1);
  lcd.print("INISIALISASI");

  Serial.println();
  Serial.println(F("===================="));
  Serial.println(F("JALANSENSE"));
  Serial.println(F("INISIALISASI SISTEM"));
  Serial.println(F("===================="));

  // MPU6050
  mpuSiap = inisialisasiMPU();

  if (mpuSiap) {
    Serial.println(F("MPU6050 BERHASIL"));
  }
  else {
    Serial.println(F("MPU6050 GAGAL"));
  }

  // MicroSD
  sdSiap = SD.begin(SD_CS);

  if (sdSiap) {
    Serial.println(F("MICROSD BERHASIL"));
  }
  else {
    Serial.println(F("MICROSD GAGAL"));
  }

  delay(500);

  lcd.clear();

  if (mpuSiap && sdSiap) {
    lcd.setCursor(0, 0);
    lcd.print("JALANSENSE SIAP");

    lcd.setCursor(0, 1);
    lcd.print("MENUNGGU START");

    Serial.println(F("===================="));
    Serial.println(F("SEMUA PERANGKAT SIAP"));
    Serial.println(F("MENUNGGU PERINTAH START"));
    Serial.println(F("===================="));
  }
  else {
    lcd.setCursor(0, 0);
    lcd.print("SISTEM ERROR");

    lcd.setCursor(0, 1);
    lcd.print("CEK PERANGKAT");

    Serial.println(F("ERROR:CEK_PERANGKAT"));
  }
}

// ================= LOOP =================

void loop() {
  cekPerintahUSB();

  if (sedangMerekam) {
    prosesRekaman();
  }
}
