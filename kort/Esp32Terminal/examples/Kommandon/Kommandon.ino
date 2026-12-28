// Egna kommandon, varningar och ett sätt att prova hur en krasch ser ut.
// Kommandon som ändrar något kräver ett lösenord till terminalen.
#include <WiFi.h>
#include <Esp32Terminal.h>

const char* NAT = "ditt-natverk";
const char* LOSENORD = "ditt-losenord";
const int LAMPA = 8;

void setup() {
  Serial.begin(115200);
  Terminal.setName("Provkort");
  Terminal.begin("byt-mig-1234");
  pinMode(LAMPA, OUTPUT);

  Terminal.kommando("lampa", [](const String& arg) {
    digitalWrite(LAMPA, arg == "på");
    Serial.printf("[lampa] %s\n", arg.c_str());
    return String("Lampan är ") + (arg == "på" ? "tänd" : "släckt");
  }, "på eller av");

  Terminal.kommando("krascha", [](const String&) {
    int* tom = nullptr;
    *(volatile int*)tom = 1;
    return String();
  }, "kraschar kortet, för att prova");

  WiFi.begin(NAT, LOSENORD);
}

void loop() {
  if (ESP.getFreeHeap() < 30000) Terminal.varning("[minne] bara %u byte kvar", (unsigned)ESP.getFreeHeap());
  delay(5000);
}
