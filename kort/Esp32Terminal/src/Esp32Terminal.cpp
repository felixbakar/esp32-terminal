#define ESP32TERMINAL_IMPL
#include "Esp32Terminal.h"
#include "page.h"

#include <Network.h>
#include <Update.h>
#include <vector>
#include "esp_app_desc.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "soc/soc_caps.h"
#if SOC_WIFI_SUPPORTED
#include <WiFi.h>
#include "esp_wifi.h"
#endif

Esp32Terminal Terminal;

// ---------------- loggen ----------------
// Raderna ligger i bitar om 120 tecken. En längre rad tar flera bitar, och alla utom den sista är märkta MORE.
#define PIECE 120
#define LINES 100
#define KEEP 16                 // så många bitar överlever en krasch
#define MORE 0x80
struct Piece {
  uint32_t ms;
  uint8_t level;                // 0 vanlig, 1 varning, 2 fel, plus MORE
  uint8_t len;
  char text[PIECE];
};
struct Pending {                // en rad som håller på att skrivas
  uint8_t len = 0;
  char text[PIECE];
};

static Piece* s_ring = nullptr;
static uint32_t s_seq = 0;      // numret på den senaste biten, 0 = inga
static portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;
static Pending s_print, s_idf;

// RTC-minnet finns kvar efter en krasch och en omstart, men inte efter ett strömavbrott.
#define MAGIC 0x45333254u       // ändras när strukturen ändras
static RTC_NOINIT_ATTR struct {
  uint32_t magic, count;
  Piece p[KEEP];
  uint32_t crash, pc, n, addr[16];
  char reason[48];
} s_rtc;

static std::vector<Piece> s_prev;
static uint32_t s_boot;
static esp_reset_reason_t s_reset;
static String s_name, s_pass;
static httpd_handle_t s_http = nullptr;
static bool s_trial = false;    // en ny version som inte är godkänd än
static bool s_kept = false;     // RTC-minnet är genomgånget och får skrivas över

static Piece* ring() {
  if (!s_ring) {
    Piece* p = (Piece*)calloc(LINES, sizeof(Piece));
    if (!p) return nullptr;
    portENTER_CRITICAL(&s_mux);
    if (!s_ring) { s_ring = p; p = nullptr; }
    portEXIT_CRITICAL(&s_mux);
    free(p);
  }
  return s_ring;
}

// Anropas med låset taget.
static void put(const char* t, uint8_t len, uint8_t level) {
  if (!s_ring) return;
  Piece& p = s_ring[++s_seq % LINES];
  p.ms = (uint32_t)(esp_timer_get_time() / 1000);
  p.level = level;
  p.len = len;
  memcpy(p.text, t, len);
  if (s_kept) s_rtc.p[s_rtc.count++ % KEEP] = p;
}
static void feed(Pending& b, const char* t, size_t n, uint8_t level) {
  if (!ring()) return;
  portENTER_CRITICAL(&s_mux);
  for (size_t i = 0; i < n; i++) {
    char c = t[i];
    if (c == '\r') continue;
    if (c == '\n') {
      put(b.text, b.len, level);
      b.len = 0;
      continue;
    }
    if (b.len == PIECE) {
      put(b.text, b.len, level | MORE);
      b.len = 0;
    }
    b.text[b.len++] = c;
  }
  portEXIT_CRITICAL(&s_mux);
}
// En hel rad från terminalen själv. Blandas inte med det som skrivs samtidigt med Serial.
static void say(uint8_t level, const char* fmt, va_list ap) {
  char s[400];
  int n = vsnprintf(s, sizeof s - 1, fmt, ap);
  if (n < 0) return;
  if (n > (int)sizeof s - 2) n = sizeof s - 2;
  while (n > 0 && (s[n - 1] == '\n' || s[n - 1] == '\r')) n--;
  s[n++] = '\n';
  Pending b;
  feed(b, s, n, level);
  Serial.write((const uint8_t*)s, n);
}
static void sayf(uint8_t level, const char* fmt, ...) __attribute__((format(printf, 2, 3)));
static void sayf(uint8_t level, const char* fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  say(level, fmt, ap);
  va_end(ap);
}

// Loggen från ESP-IDF (ESP_LOGE och liknande).
static vprintf_like_t s_log = vprintf;
static int logHook(const char* fmt, va_list ap) {
  char s[200];
  va_list c;
  va_copy(c, ap);
  int n = vsnprintf(s, sizeof s, fmt, c);
  va_end(c);
  if (n > 0) feed(s_idf, s, min(n, (int)sizeof s - 1), 0);
  return s_log(fmt, ap);
}

// ---------------- krascher ----------------
// Körs mitt i kraschen: inga anrop, bara kopiera till RTC-minnet.
static void IRAM_ATTR onPanic(arduino_panic_info_t* info, void*) {
  s_rtc.pc = (uint32_t)(uintptr_t)info->pc;
  uint32_t n = info->backtrace_len;
  if (n > 16) n = 16;
  for (uint32_t i = 0; i < n; i++) s_rtc.addr[i] = info->backtrace[i];
  s_rtc.n = n;
  s_rtc.reason[0] = 0;
  s_rtc.crash = MAGIC;
  const char* r = info->reason;
  if (!r) return;
  uint32_t i = 0;
  for (; i < sizeof s_rtc.reason - 1 && r[i]; i++) s_rtc.reason[i] = r[i];
  s_rtc.reason[i] = 0;
}

static const char* resetName(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON: return "POWERON";
    case ESP_RST_EXT: return "EXT";
    case ESP_RST_SW: return "SW";
    case ESP_RST_PANIC: return "PANIC";
    case ESP_RST_INT_WDT: return "INT_WDT";
    case ESP_RST_TASK_WDT: return "TASK_WDT";
    case ESP_RST_WDT: return "WDT";
    case ESP_RST_DEEPSLEEP: return "DEEPSLEEP";
    case ESP_RST_BROWNOUT: return "BROWNOUT";
    case ESP_RST_SDIO: return "SDIO";
    case ESP_RST_USB: return "USB";
    case ESP_RST_JTAG: return "JTAG";
    case ESP_RST_EFUSE: return "EFUSE";
    case ESP_RST_PWR_GLITCH: return "PWR_GLITCH";
    case ESP_RST_CPU_LOCKUP: return "CPU_LOCKUP";
    default: return "UNKNOWN";
  }
}

// Tar vara på raderna från före omstarten innan nya skrivs dit.
static void keepOld() {
  s_reset = esp_reset_reason();
  bool ok = s_rtc.magic == MAGIC && s_reset != ESP_RST_POWERON;
  if (ok) {
    uint32_t n = s_rtc.count < KEEP ? s_rtc.count : KEEP;
    for (uint32_t i = 0; i < n; i++) {
      Piece p = s_rtc.p[(s_rtc.count - n + i) % KEEP];
      if (p.len > PIECE) p.len = PIECE;
      s_prev.push_back(p);
    }
  }
  if (ok && s_rtc.crash == MAGIC) {
    char a[16 * 9 + 1] = "";
    size_t at = 0;
    for (uint32_t i = 0; i < s_rtc.n && i < 16; i++) at += snprintf(a + at, sizeof a - at, " %08lx", (unsigned long)s_rtc.addr[i]);
    s_rtc.reason[sizeof s_rtc.reason - 1] = 0;
    sayf(2, "[system] förra körningen kraschade: %s vid 0x%08lx |%s", s_rtc.reason[0] ? s_rtc.reason : "okänd orsak", (unsigned long)s_rtc.pc, a);
  }
  memset(&s_rtc, 0, sizeof s_rtc);
  s_rtc.magic = MAGIC;
  s_kept = true;
  set_arduino_panic_handler(onPanic, nullptr);
}

// ---------------- Wi-Fi ----------------
#if SOC_WIFI_SUPPORTED
static void onNet(arduino_event_id_t e, arduino_event_info_t i) {
  static uint8_t last = 0;
  static uint32_t same = 0;
  switch (e) {
    case ARDUINO_EVENT_WIFI_STA_GOT_IP:
      last = 0;
      sayf(0, "[wifi] uppkopplad till %s som %s, signal %d dBm", WiFi.SSID().c_str(), IPAddress(i.got_ip.ip_info.ip.addr).toString().c_str(), (int)WiFi.RSSI());
      sayf(0, "[terminal] öppna http://%s:8080 i webbläsaren", IPAddress(i.got_ip.ip_info.ip.addr).toString().c_str());
      break;
    case ARDUINO_EVENT_WIFI_STA_DISCONNECTED: {
      const auto& d = i.wifi_sta_disconnected;
      same = d.reason == last ? same + 1 : 0;
      last = d.reason;
      if (same < 3 || same % 20 == 0) sayf(1, "[wifi] frånkopplad från %.*s, reason %u", (int)d.ssid_len, (const char*)d.ssid, (unsigned)d.reason);
      break;
    }
    case ARDUINO_EVENT_WIFI_AP_START:
      sayf(0, "[ap] kortets nät %s är igång på %s", WiFi.softAPSSID().c_str(), WiFi.softAPIP().toString().c_str());
      break;
    case ARDUINO_EVENT_WIFI_AP_STACONNECTED: {
      const uint8_t* m = i.wifi_ap_staconnected.mac;
      sayf(0, "[ap] %02x:%02x:%02x:%02x:%02x:%02x anslöt till kortets nät", m[0], m[1], m[2], m[3], m[4], m[5]);
      break;
    }
    case ARDUINO_EVENT_WIFI_AP_STADISCONNECTED: {
      const uint8_t* m = i.wifi_ap_stadisconnected.mac;
      sayf(0, "[ap] %02x:%02x:%02x:%02x:%02x:%02x lämnade kortets nät", m[0], m[1], m[2], m[3], m[4], m[5]);
      break;
    }
    default: break;
  }
}
#endif

// ---------------- svar till webbsidan ----------------
struct Out {                    // samlar ihop små bitar innan de skickas
  httpd_req_t* r;
  char b[600];
  size_t n = 0;
  bool ok = true;
  explicit Out(httpd_req_t* req) : r(req) {}
  void raw(const char* s, size_t len) {
    while (len) {
      size_t k = min(len, sizeof b - n);
      memcpy(b + n, s, k);
      n += k; s += k; len -= k;
      if (n == sizeof b) push();
    }
  }
  void push() { if (n && ok) ok = httpd_resp_send_chunk(r, b, n) == ESP_OK; n = 0; }
  void f(const char* fmt, ...) __attribute__((format(printf, 2, 3))) {
    char s[200];
    va_list ap;
    va_start(ap, fmt);
    int k = vsnprintf(s, sizeof s, fmt, ap);
    va_end(ap);
    if (k > 0) raw(s, min(k, (int)sizeof s - 1));
  }
  void esc(const char* s, size_t len) {
    for (size_t i = 0; i < len; i++) {
      uint8_t c = s[i];
      if (c == '"' || c == '\\') { char e[2] = { '\\', (char)c }; raw(e, 2); }
      else if (c < 0x20) f("\\u%04x", c);
      else raw((const char*)&c, 1);
    }
  }
  void str(const char* s) { raw("\"", 1); esc(s, strlen(s)); raw("\"", 1); }
  esp_err_t end() { push(); return ok ? httpd_resp_send_chunk(r, nullptr, 0) : ESP_FAIL; }
};
static void json(httpd_req_t* r) {
  httpd_resp_set_type(r, "application/json");
  httpd_resp_set_hdr(r, "Cache-Control", "no-store");
}
static esp_err_t say(httpd_req_t* r, const char* status, const char* t) {
  httpd_resp_set_status(r, status);
  httpd_resp_set_type(r, "text/plain; charset=utf-8");
  return httpd_resp_sendstr(r, t);
}

// Fem fel i rad spärrar i 30 sekunder.
static uint8_t s_fails = 0;
static uint32_t s_lock = 0;
static bool allowed(httpd_req_t* r) {
  if (!s_pass.length()) return true;
  if (s_lock && (int32_t)(s_lock - millis()) > 0) { say(r, "429 Too Many Requests", "För många försök, vänta en stund."); return false; }
  char k[65] = "";
  bool given = httpd_req_get_hdr_value_str(r, "X-Term-Key", k, sizeof k) == ESP_OK && k[0];
  // Jämför hela strängen, så att svarstiden inte avslöjar var det skiljer.
  size_t n = max(strlen(k), (size_t)s_pass.length());
  uint8_t diff = strlen(k) != s_pass.length();
  for (size_t i = 0; i < n; i++) diff |= (i < strlen(k) ? k[i] : 0) ^ (i < s_pass.length() ? s_pass[i] : 0);
  if (!diff) { s_fails = 0; return true; }
  if (given && ++s_fails >= 5) {
    s_fails = 0;
    s_lock = millis() + 30000;
    if (!s_lock) s_lock = 1;
    sayf(1, "[terminal] fel lösenord fem gånger, spärrad i 30 s");
  }
  say(r, "401 Unauthorized", "Lösenord krävs.");
  return false;
}

static esp_err_t onPage(httpd_req_t* r) {
  httpd_resp_set_type(r, "text/html; charset=utf-8");
  httpd_resp_set_hdr(r, "Content-Encoding", "gzip");
  httpd_resp_set_hdr(r, "Cache-Control", "no-cache");
  return httpd_resp_send(r, (const char*)E32T_PAGE, E32T_PAGE_LEN);
}
static esp_err_t onTerm(httpd_req_t* r) {
  json(r);
  return httpd_resp_sendstr(r, "{\"esp32terminal\":\"" E32T_VERSION "\"}");
}

static void piece(Out& o, bool& open, bool& first, uint32_t n, const Piece& p) {
  if (!open) {
    if (!first) o.raw(",", 1);
    first = false;
    o.f("{\"n\":%lu,\"ms\":%lu,\"l\":%u,\"m\":\"", (unsigned long)n, (unsigned long)p.ms, p.level & 3);
  }
  o.esc(p.text, p.len);
  open = p.level & MORE;
  if (!open) o.raw("\"}", 2);
}
static esp_err_t onLog(httpd_req_t* r) {
  if (!allowed(r)) return ESP_OK;
  char q[48] = "", v[16] = "";
  httpd_req_get_url_query_str(r, q, sizeof q);
  json(r);
  Out o(r);
  bool open = false, first = true;
  if (httpd_query_key_value(q, "prev", v, sizeof v) == ESP_OK) {
    o.f("{\"lines\":[");
    for (size_t i = 0; i < s_prev.size(); i++) piece(o, open, first, i + 1, s_prev[i]);
    if (open) o.raw("\"}", 2);
    o.f("]}");
    return o.end();
  }
  uint32_t since = httpd_query_key_value(q, "since", v, sizeof v) == ESP_OK ? strtoul(v, nullptr, 10) : 0;
  portENTER_CRITICAL(&s_mux);
  uint32_t last = s_seq;
  // En lång rad som inte är färdigskriven får vänta till nästa gång.
  while (last && s_seq - last < LINES - 1 && (s_ring[last % LINES].level & MORE)) last--;
  portEXIT_CRITICAL(&s_mux);
  if (since > last) since = 0;
  uint32_t from = since + 1, lost = 0;
  if (last >= LINES && from < last - LINES + 2) {
    if (since) lost = last - LINES + 2 - from;
    from = last - LINES + 2;
  }
  o.f("{\"boot\":%lu,\"seq\":%lu,\"ms\":%lu,\"lost\":%lu,\"lines\":[", (unsigned long)s_boot, (unsigned long)last, (unsigned long)(esp_timer_get_time() / 1000), (unsigned long)lost);
  for (uint32_t n = from; n <= last; n++) {
    portENTER_CRITICAL(&s_mux);
    Piece p = s_ring[n % LINES];
    bool ok = s_seq - n < LINES;          // inte överskriven medan vi skickade
    portEXIT_CRITICAL(&s_mux);
    if (ok) piece(o, open, first, n, p);
  }
  if (open) o.raw("\"}", 2);
  o.f("]}");
  return o.end();
}

struct Task { char name[configMAX_TASK_NAME_LEN]; uint32_t left; };
static std::vector<Task> tasks() {
  std::vector<Task> out;
#if configUSE_TRACE_FACILITY
  UBaseType_t n = uxTaskGetNumberOfTasks() + 4;
  TaskStatus_t* t = (TaskStatus_t*)malloc(n * sizeof(TaskStatus_t));
  if (!t) return out;
  n = uxTaskGetSystemState(t, n, nullptr);
  for (UBaseType_t i = 0; i < n; i++) {
    Task x;
    strlcpy(x.name, t[i].pcTaskName, sizeof x.name);
    x.left = t[i].usStackHighWaterMark;    // räknas i byte på ESP32
    out.push_back(x);
  }
  free(t);
#endif
  return out;
}

static uint32_t sketchSize() { static uint32_t n = ESP.getSketchSize(); return n; }   // läser hela programmet, så bara en gång

static esp_err_t onInfo(httpd_req_t* r) {
  if (!allowed(r)) return ESP_OK;
  json(r);
  Out o(r);
  const esp_partition_t* run = esp_ota_get_running_partition();
  o.f("{\"name\":"); o.str(s_name.c_str());
  o.f(",\"chip\":\"%s v%u.%u\",\"cores\":%u,\"mhz\":%u,\"flash\":%lu,\"psram\":%lu", ESP.getChipModel(), ESP.getChipRevision() / 100, ESP.getChipRevision() % 100, ESP.getChipCores(), (unsigned)ESP.getCpuFreqMHz(), (unsigned long)ESP.getFlashChipSize(), (unsigned long)ESP.getPsramSize());
  o.f(",\"sketch\":%lu,\"slot\":%lu,\"heap\":%lu,\"heapMin\":%lu,\"heapBig\":%lu", (unsigned long)sketchSize(), (unsigned long)(run ? run->size : 0), (unsigned long)ESP.getFreeHeap(), (unsigned long)ESP.getMinFreeHeap(), (unsigned long)ESP.getMaxAllocHeap());
  o.f(",\"up\":%lu,\"reset\":\"%s\",\"boot\":%lu,\"prev\":%u", (unsigned long)(esp_timer_get_time() / 1000000), resetName(s_reset), (unsigned long)s_boot, (unsigned)s_prev.size());
  char id[9] = "";
  esp_app_get_elf_sha256(id, sizeof id);
  o.f(",\"build\":\"%s\",\"trial\":%s", id, s_trial ? "true" : "false");
  o.f(",\"core\":\"%s\",\"idf\":\"%s\"", ESP_ARDUINO_VERSION_STR, esp_get_idf_version());
#if SOC_TEMP_SENSOR_SUPPORTED
  float c = temperatureRead();
  if (!isnan(c)) o.f(",\"temp\":%.1f", c);
#endif
#if SOC_WIFI_SUPPORTED
  wifi_mode_t mode = WiFi.getMode();
  if (mode == WIFI_MODE_STA || mode == WIFI_MODE_APSTA) {
    bool up = WiFi.status() == WL_CONNECTED;
    o.f(",\"wifi\":{\"up\":%s,\"ssid\":", up ? "true" : "false"); o.str(WiFi.SSID().c_str());
    o.f(",\"ip\":\"%s\",\"rssi\":%d,\"ch\":%d,\"mac\":\"%s\"}", up ? WiFi.localIP().toString().c_str() : "", up ? (int)WiFi.RSSI() : 0, up ? (int)WiFi.channel() : 0, WiFi.macAddress().c_str());
  }
  if (mode == WIFI_MODE_AP || mode == WIFI_MODE_APSTA) {
    o.f(",\"ap\":{\"ssid\":"); o.str(WiFi.softAPSSID().c_str());
    o.f(",\"ip\":\"%s\",\"sta\":[", WiFi.softAPIP().toString().c_str());
    wifi_sta_list_t l = {};
    if (esp_wifi_ap_get_sta_list(&l) == ESP_OK)
      for (int i = 0; i < l.num; i++) o.f("%s{\"mac\":\"%02x:%02x:%02x:%02x:%02x:%02x\",\"rssi\":%d}", i ? "," : "", l.sta[i].mac[0], l.sta[i].mac[1], l.sta[i].mac[2], l.sta[i].mac[3], l.sta[i].mac[4], l.sta[i].mac[5], l.sta[i].rssi);
    o.f("]}");
  }
#endif
  o.f(",\"tasks\":[");
  bool first = true;
  for (auto& t : tasks()) { o.f("%s{\"n\":", first ? "" : ","); o.str(t.name); o.f(",\"s\":%lu}", (unsigned long)t.left); first = false; }
  o.f("]}");
  return o.end();
}

// ---------------- ny version från webbsidan ----------------
// En version som skickats över Wi-Fi är på prov tills nätverket har fungerat i 20 sekunder.
// Kraschar den vid start, eller får den inte igång nätverket på tre minuter, går kortet tillbaka till den förra.
extern "C" __attribute__((weak)) bool verifyRollbackLater() { return true; }
static bool netUp() {
#if SOC_WIFI_SUPPORTED
  wifi_mode_t m = WiFi.getMode();
  if (WiFi.status() == WL_CONNECTED || m == WIFI_MODE_AP || m == WIFI_MODE_APSTA) return true;
#endif
  return Network.isOnline();
}
static void trialTick(void* arg) {
  static uint8_t good = 0;
  static uint16_t secs = 0;
  if (!s_trial) return;
  secs++;
  good = netUp() ? good + 1 : 0;
  if (good >= 20) {
    s_trial = false;
    esp_ota_mark_app_valid_cancel_rollback();
    sayf(0, "[upload] the new version works and is kept");
  } else if (secs >= 180) {
    s_trial = false;
    sayf(2, "[upload] FAILED: no network for 3 minutes, going back to the previous version");
    esp_ota_mark_app_invalid_rollback_and_reboot();
    esp_ota_mark_app_valid_cancel_rollback();   // hit kommer vi bara om det inte finns någon tidigare version
  }
}
static void trialStart() {
  esp_ota_img_states_t st;
  const esp_partition_t* p = esp_ota_get_running_partition();
  s_trial = p && esp_ota_get_state_partition(p, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
  if (!s_trial) return;
  static esp_timer_handle_t t;
  const esp_timer_create_args_t a = { .callback = trialTick, .arg = nullptr, .dispatch_method = ESP_TIMER_TASK, .name = "trial", .skip_unhandled_events = true };
  if (esp_timer_create(&a, &t) == ESP_OK) esp_timer_start_periodic(t, 1000000);
}
static void restartSoon() {
  static esp_timer_handle_t t;
  const esp_timer_create_args_t a = { .callback = [](void*) { esp_restart(); }, .arg = nullptr, .dispatch_method = ESP_TIMER_TASK, .name = "omstart", .skip_unhandled_events = true };
  if (esp_timer_create(&a, &t) == ESP_OK) esp_timer_start_once(t, 800000);   // svaret ska hinna fram först
}
static esp_err_t onUpdate(httpd_req_t* r) {
  if (!allowed(r)) return ESP_OK;
  char x[4] = "";
  if (httpd_req_get_hdr_value_str(r, "X-Term", x, sizeof x) != ESP_OK || strcmp(x, "1")) return say(r, "403 Forbidden", "missing X-Term");
  if (!s_pass.length()) return say(r, "403 Forbidden", "uploads need a password. Set one with Terminal.begin(\"your password\")");
  const size_t total = r->content_len, BUF = 4096;
  if (total < 1024) return say(r, "400 Bad Request", "the file is empty");
  char* b = (char*)malloc(BUF);
  if (!b) return say(r, "500 Internal Server Error", "not enough memory on the board");
  sayf(0, "[upload] receiving %u kB", (unsigned)(total / 1024));
  String err;
  size_t got = 0;
  bool begun = false;
  int quiet = 0;
  while (got < total && !err.length()) {
    // Fyll bufferten, så att filhuvudet säkert är med i den första biten.
    size_t n = 0, want = min(BUF, total - got);
    while (n < want) {
      int k = httpd_req_recv(r, b + n, want - n);
      if (k == HTTPD_SOCK_ERR_TIMEOUT && ++quiet < 5) continue;
      if (k <= 0) { err = "the connection was lost"; break; }
      quiet = 0;
      n += k;
    }
    if (err.length()) break;
    if (!begun) {
      if ((uint8_t)b[0] != 0xE9 || memcmp(b + 32, "\x32\x54\xcd\xab", 4)) { err = "this is not an ESP32 program file"; break; }
      if (!Update.begin(total)) { err = Update.errorString(); break; }
      begun = true;
    }
    if (Update.write((uint8_t*)b, n) != n) err = Update.errorString();
    got += n;
  }
  free(b);
  if (!err.length() && !Update.end()) err = Update.errorString();   // kontrollerar hela filen och byter programplats
  if (err.length()) {
    if (begun) Update.abort();
    sayf(2, "[upload] FAILED: %s", err.c_str());
    say(r, "400 Bad Request", err.c_str());
    return got < total ? ESP_FAIL : ESP_OK;     // resten av filen läses inte, så anslutningen stängs
  }
  sayf(0, "[upload] OK, %u bytes received and verified", (unsigned)got);
  restartSoon();
  return say(r, "200 OK", "OK");
}

// ---------------- kommandon ----------------
struct Cmd { String name, help; Esp32Terminal::Handler fn; };
static std::vector<Cmd>& cmds() { static std::vector<Cmd> c; return c; }
static const char* NEEDS_PASS = "Kommandot ändrar något på kortet och kräver ett lösenord. Skriv Terminal.begin(\"ditt lösenord\") i programmet.";

static String line(const char* k, const String& v) {
  String s = k;
  while (s.length() < 22) s += ' ';
  return s + v + "\n";
}
static String run(const String& in) {
  int sp = in.indexOf(' ');
  String c = sp < 0 ? in : in.substring(0, sp), arg = sp < 0 ? String() : in.substring(sp + 1);
  arg.trim();
  String low = c;
  low.toLowerCase();
  for (auto& x : cmds()) if (x.name == c) return s_pass.length() ? x.fn(arg) : String(NEEDS_PASS);

  if (low == "hjälp" || low == "hjalp" || low == "help" || low == "?") {
    String s = "info       läget på kortet\nuppgifter  hur mycket stack varje uppgift har kvar\nwifi       anslutningen\nsök        letar efter Wi-Fi-nät\nomstart    startar om kortet\n";
    for (auto& x : cmds()) { String n = x.name; while (n.length() < 11) n += ' '; s += n + x.help + "\n"; }
    return s;
  }
  if (low == "info") {
    return line("Chip", String(ESP.getChipModel()) + ", " + ESP.getCpuFreqMHz() + " MHz") + line("Ledigt minne", String(ESP.getFreeHeap()) + " byte") + line("Minst ledigt", String(ESP.getMinFreeHeap()) + " byte") +
           line("Senaste start", resetName(s_reset)) + line("Igång", String((uint32_t)(esp_timer_get_time() / 1000000)) + " s") + line("Arduino-kärna", ESP_ARDUINO_VERSION_STR);
  }
  if (low == "uppgifter") {
    String s;
    for (auto& t : tasks()) s += line(t.name, String(t.left) + " byte kvar");
    return s.length() ? s : String("Kortets kärna är byggd utan uppgiftslista.");
  }
#if SOC_WIFI_SUPPORTED
  if (low == "wifi") {
    if (WiFi.status() != WL_CONNECTED) return "Inte ansluten till något nät.";
    return line("Nät", WiFi.SSID()) + line("IP-adress", WiFi.localIP().toString()) + line("Router", WiFi.gatewayIP().toString()) + line("Signal", String(WiFi.RSSI()) + " dBm") + line("Kanal", String(WiFi.channel())) + line("MAC-adress", WiFi.macAddress());
  }
  if (low == "sök" || low == "sok") {
    if (WiFi.getMode() == WIFI_MODE_NULL) return "Wi-Fi är inte igång.";
    int n = WiFi.scanNetworks();
    if (n < 0) return "Sökningen misslyckades. Wi-Fi är troligen upptaget med att ansluta, försök igen om en stund.";
    String s = String(n) + " nät\n";
    for (int i = 0; i < n; i++) s += line(WiFi.SSID(i).length() ? WiFi.SSID(i).c_str() : "(dolt namn)", String(WiFi.RSSI(i)) + " dBm, kanal " + WiFi.channel(i) + (WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? ", öppet" : ""));
    WiFi.scanDelete();
    return s;
  }
#endif
  if (low == "omstart") {
    if (!s_pass.length()) return NEEDS_PASS;
    restartSoon();
    return "Kortet startar om.";
  }
  return "Okänt kommando. Skriv hjälp.";
}
static esp_err_t onCmd(httpd_req_t* r) {
  if (!allowed(r)) return ESP_OK;
  char x[4] = "";
  // En annan webbsida kan inte sätta huvudet, och kan därför inte skicka kommandon i ditt namn.
  if (httpd_req_get_hdr_value_str(r, "X-Term", x, sizeof x) != ESP_OK || strcmp(x, "1")) return say(r, "403 Forbidden", "Saknar X-Term.");
  char b[257];
  if (r->content_len == 0 || r->content_len >= sizeof b) return say(r, "413 Payload Too Large", "Högst 256 tecken.");
  size_t n = 0;
  while (n < r->content_len) {
    int k = httpd_req_recv(r, b + n, r->content_len - n);
    if (k <= 0) return ESP_FAIL;
    n += k;
  }
  b[n] = 0;
  String in = b;
  in.trim();
  String out = run(in);
  return say(r, "200 OK", out.c_str());
}

// ---------------- Terminal ----------------
bool Esp32Terminal::begin(const char* password, uint16_t port) {
  if (s_http) return true;
  if (password) s_pass = password;
  if (s_pass.length() > 64) s_pass.remove(64);
  if (!s_name.length()) s_name = ESP.getChipModel();
  s_boot = esp_random() >> 1;
  ring();
  if (!s_kept) {
    keepOld();
    s_log = esp_log_set_vprintf(logHook);
#if SOC_WIFI_SUPPORTED
    WiFi.onEvent(onNet);
#endif
  }
  trialStart();
  Network.begin();              // webbservern kraschar om nätverksdelen inte finns

  httpd_config_t c = HTTPD_DEFAULT_CONFIG();
  c.server_port = port;
  c.ctrl_port = 32780;          // skild från andra webbservrar i samma program
  c.stack_size = 8192;
  c.max_open_sockets = 3;
  c.lru_purge_enable = true;
  c.task_priority = 2;          // terminalen får vänta om kortet har viktigare saker för sig
  esp_err_t e = httpd_start(&s_http, &c);
  if (e != ESP_OK) {
    s_http = nullptr;
    sayf(2, "[terminal] startade inte: %s", esp_err_to_name(e));
    return false;
  }
  const httpd_uri_t u[] = {
    { .uri = "/", .method = HTTP_GET, .handler = onPage, .user_ctx = nullptr },
    { .uri = "/api/term", .method = HTTP_GET, .handler = onTerm, .user_ctx = nullptr },
    { .uri = "/api/log", .method = HTTP_GET, .handler = onLog, .user_ctx = nullptr },
    { .uri = "/api/info", .method = HTTP_GET, .handler = onInfo, .user_ctx = nullptr },
    { .uri = "/api/cmd", .method = HTTP_POST, .handler = onCmd, .user_ctx = nullptr },
    { .uri = "/api/update", .method = HTTP_POST, .handler = onUpdate, .user_ctx = nullptr },
  };
  for (auto& x : u) httpd_register_uri_handler(s_http, &x);
  return true;
}
void Esp32Terminal::setName(const char* name) { s_name = name; }
void Esp32Terminal::kommando(const char* name, Handler fn, const char* help) { cmds().push_back({ name, help, fn }); }

#define SAY(level) va_list ap; va_start(ap, fmt); say(level, fmt, ap); va_end(ap)
void Esp32Terminal::info(const char* fmt, ...) { SAY(0); }
void Esp32Terminal::varning(const char* fmt, ...) { SAY(1); }
void Esp32Terminal::fel(const char* fmt, ...) { SAY(2); }

void Esp32Terminal::begin(unsigned long baud) { Serial.begin(baud); }
void Esp32Terminal::end() { Serial.end(); }
int Esp32Terminal::available() { return Serial.available(); }
int Esp32Terminal::read() { return Serial.read(); }
int Esp32Terminal::peek() { return Serial.peek(); }
void Esp32Terminal::flush() { Serial.flush(); }
void Esp32Terminal::setDebugOutput(bool on) { Serial.setDebugOutput(on); }
Esp32Terminal::operator bool() const { return (bool)Serial; }
size_t Esp32Terminal::write(uint8_t c) { return write(&c, 1); }
size_t Esp32Terminal::write(const uint8_t* data, size_t len) {
  feed(s_print, (const char*)data, len, 0);
  Serial.write(data, len);      // utan dator i USB-porten tar Serial inte emot allt, men webbsidan har det
  return len;
}
