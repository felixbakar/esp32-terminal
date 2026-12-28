// Esp32Terminal - en terminal i webbläsaren för ESP32.
//
//   #include <WiFi.h>
//   #include <Esp32Terminal.h>          // sist bland #include-raderna
//
//   void setup() {
//     Serial.begin(115200);
//     Terminal.begin("mitt-losenord");  // eller Terminal.begin() utan lösenord
//     WiFi.begin("nät", "lösenord");
//   }
//
// Öppna sedan http://kortets-adress:8080 i valfri webbläsare. Allt som skrivs med Serial syns där.
#pragma once
#include <Arduino.h>
#include <functional>

class Esp32Terminal : public Stream {
 public:
  typedef std::function<String(const String& arg)> Handler;

  // Startar terminalen. Utan lösenord går den att läsa för alla på samma Wi-Fi, men inga kommandon som ändrar något fungerar.
  bool begin(const char* password = nullptr, uint16_t port = 8080);
  void setName(const char* name);      // visas högst upp i terminalen

  // Egna kommandon, till exempel Terminal.kommando("lampa", [](const String& arg) { ...; return String("tänd"); }, "tänder lampan");
  // Funktionen körs i webbserverns tråd. Kräver att ett lösenord är satt.
  void kommando(const char* name, Handler fn, const char* help = "");

  void info(const char* fmt, ...) __attribute__((format(printf, 2, 3)));
  void varning(const char* fmt, ...) __attribute__((format(printf, 2, 3)));
  void fel(const char* fmt, ...) __attribute__((format(printf, 2, 3)));

  // Samma som Serial, så att vanliga Serial-rader fungerar utan ändring.
  void begin(unsigned long baud);
  void end();
  int available() override;
  int read() override;
  int peek() override;
  void flush() override;
  size_t write(uint8_t c) override;
  size_t write(const uint8_t* data, size_t len) override;
  using Print::write;
  void setDebugOutput(bool on);
  operator bool() const;
};

extern Esp32Terminal Terminal;

// Serial i din kod blir Terminal, som skriver både till USB och till webbsidan.
// Vill du inte det: skriv #define ESP32TERMINAL_KEEP_SERIAL före #include-raden.
#if !defined(ESP32TERMINAL_KEEP_SERIAL) && !defined(ESP32TERMINAL_IMPL)
#undef Serial
#define Serial Terminal
#endif
