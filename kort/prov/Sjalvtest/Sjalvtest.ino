// Körs i Espressifs emulator av GitHub Actions, inte på ett riktigt kort (se kort/prov/kolla.mjs).
// Kortet hämtar sin egen terminal över nätverket och skriver svaren på serieporten. Sedan kraschar det med flit,
// startar om och visar att de sista raderna och kraschen finns kvar.
#include <WiFi.h>
#include <esp_ota_ops.h>
#include <Esp32Terminal.h>

static void hamta(const char* namn, const char* metod, const char* vag, const char* huvud, const char* kropp) {
  NetworkClient c;
  c.setTimeout(8000);
  if (!c.connect("127.0.0.1", 8080)) { Terminal.fel("[prov] når inte webbservern"); return; }
  c.printf("%s %s HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n%sContent-Length: %u\r\n\r\n%s", metod, vag, huvud, (unsigned)strlen(kropp), kropp);
  // Direkt till serieporten: svaret får inte hamna i loggen som hämtas.
  Serial0.printf("\n<<<%s\n", namn);
  // Webbservern stänger inte anslutningen själv. Svaret är slut när det varit tyst en sekund.
  uint32_t t = millis(), wait = 15000;
  while ((c.connected() || c.available()) && millis() - t < wait) {
    uint8_t b[256];
    int n = c.read(b, sizeof b);
    if (n > 0) { Serial0.write(b, n); t = millis(); wait = 1000; } else delay(2);
  }
  Serial0.printf("\n>>>\n");
}

// Skickar programmet som körs till /api/update, som webbsidan gör.
static void laddaUpp() {
  const esp_partition_t* p = esp_ota_get_running_partition();
  uint32_t n = ESP.getSketchSize();
  static uint8_t b[2048];
  NetworkClient c;
  c.setTimeout(20000);
  if (!c.connect("127.0.0.1", 8080)) return;
  c.printf("POST /api/update HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nX-Term: 1\r\nX-Term-Key: prov-1234\r\nContent-Length: %lu\r\n\r\n", (unsigned long)n);
  for (uint32_t i = 0; i < n; i += sizeof b) {
    uint32_t k = min((uint32_t)sizeof b, n - i);
    esp_partition_read(p, i, b, k);
    if (c.write(b, k) != k) break;
  }
  Serial0.printf("\n<<<uppladdning\n");
  uint32_t t = millis(), wait = 60000;
  while ((c.connected() || c.available()) && millis() - t < wait) { int k = c.read(b, sizeof b); if (k > 0) { Serial0.write(b, k); t = millis(); wait = 300; } else delay(2); }
  Serial0.printf("\n>>>\n");
}

__attribute__((noinline)) void kraschaMedFlit(int* p) { *(volatile int*)p = 42; }

void setup() {
  Serial.begin(115200);
  delay(100);
  Terminal.setName("Prov");
  Terminal.begin("prov-1234");
  Terminal.kommando("eko", [](const String& a) { return "eko " + a; }, "svarar med samma text");
  Serial.println("[prov] å ä ö \"citat\" och \\ snedstreck");
  String lang;
  for (int i = 0; i < 40; i++) lang += "0123456789";
  Serial.println(lang);
  Terminal.varning("[prov] en varning");
  esp_log_write(ESP_LOG_ERROR, "prov", "E (%lu) prov: fel från ESP-IDF\n", (unsigned long)millis());   // ESP_LOGE byggs bort när Core Debug Level är None

  const char* K = "X-Term-Key: prov-1234\r\n";
  hamta("term", "GET", "/api/term", "", "");
  hamta("utan", "GET", "/api/log?since=0", "", "");
  hamta("logg", "GET", "/api/log?since=0", K, "");
  hamta("info", "GET", "/api/info", K, "");
  hamta("eko", "POST", "/api/cmd", "X-Term-Key: prov-1234\r\nX-Term: 1\r\n", "eko hej på dig");
  hamta("fjarr", "POST", "/api/cmd", K, "eko hej");
  hamta("sida", "HEAD", "/", "", "");
  if (esp_reset_reason() == ESP_RST_SW) {
    Serial0.printf("\nPLATS %s\nKLART\n", esp_ota_get_running_partition()->label);
    return;
  }
  if (esp_reset_reason() == ESP_RST_PANIC) {
    lang += lang + lang;    // över 1024 tecken, så att det är filens innehåll som stoppar den
    hamta("forra", "GET", "/api/log?prev=1", K, "");
    for (int i = 0; i < 150; i++) Serial.printf("[prov] fyller %d\n", i);
    hamta("full", "GET", "/api/log?since=3", K, "");
    hamta("felfil", "POST", "/api/update", "X-Term-Key: prov-1234\r\nX-Term: 1\r\n", lang.c_str());
    laddaUpp();             // kortet startar om från den andra programplatsen
    return;
  }
  Serial.println("[prov] sista raden före kraschen");
  delay(200);
  kraschaMedFlit(nullptr);
}
void loop() { delay(1000); }
