// Det minsta som behövs. Öppna http://kortets-adress:8080 i webbläsaren.
#include <WiFi.h>
#include <Esp32Terminal.h>

const char* NAT = "ditt-natverk";
const char* LOSENORD = "ditt-losenord";

void setup() {
  Serial.begin(115200);
  Terminal.begin();
  WiFi.begin(NAT, LOSENORD);
}

void loop() {
  Serial.printf("[prov] igång i %lu sekunder\n", millis() / 1000);
  delay(5000);
}
