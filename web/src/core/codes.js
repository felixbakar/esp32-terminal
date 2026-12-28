// Felkoder från ESP-IDF, Wi-Fi och Bluetooth med förklaring på svenska.
// Namn och nummer kontrolleras mot de riktiga h-filerna i GitHub Actions (verktyg/kolla-koder.mjs).

export const ESP_ERR = {
  0x101: ['ESP_ERR_NO_MEM', 'Minnet är slut.'],
  0x102: ['ESP_ERR_INVALID_ARG', 'En funktion fick ett felaktigt värde.'],
  0x103: ['ESP_ERR_INVALID_STATE', 'Funktionen anropades vid fel tillfälle, till exempel innan något startats eller två gånger.'],
  0x104: ['ESP_ERR_INVALID_SIZE', 'Fel storlek på data.'],
  0x105: ['ESP_ERR_NOT_FOUND', 'Det som efterfrågades finns inte.'],
  0x106: ['ESP_ERR_NOT_SUPPORTED', 'Det här kortet eller den här inställningen stöder inte funktionen.'],
  0x107: ['ESP_ERR_TIMEOUT', 'Svaret kom inte i tid.'],
  0x108: ['ESP_ERR_INVALID_RESPONSE', 'Svaret gick inte att tolka.'],
  0x109: ['ESP_ERR_INVALID_CRC', 'Kontrollsumman stämmer inte, data har skadats på vägen.'],
  0x10a: ['ESP_ERR_INVALID_VERSION', 'Fel version.'],
  0x10b: ['ESP_ERR_INVALID_MAC', 'MAC-adressen är ogiltig.'],
  0x10c: ['ESP_ERR_NOT_FINISHED', 'Åtgärden är inte klar än.'],
  0x10d: ['ESP_ERR_NOT_ALLOWED', 'Åtgärden är inte tillåten.'],
  0x1101: ['ESP_ERR_NVS_NOT_INITIALIZED', 'Inställningsminnet (NVS) är inte startat.'],
  0x1102: ['ESP_ERR_NVS_NOT_FOUND', 'Inställningen finns inte sparad. Det är normalt första gången.'],
  0x1103: ['ESP_ERR_NVS_TYPE_MISMATCH', 'Inställningen är sparad som en annan typ.'],
  0x1104: ['ESP_ERR_NVS_READ_ONLY', 'Inställningsminnet öppnades bara för läsning.'],
  0x1105: ['ESP_ERR_NVS_NOT_ENOUGH_SPACE', 'Inställningsminnet är fullt.'],
  0x1106: ['ESP_ERR_NVS_INVALID_NAME', 'Namnet på inställningen är ogiltigt.'],
  0x1107: ['ESP_ERR_NVS_INVALID_HANDLE', 'Inställningsminnet var redan stängt.'],
  0x1109: ['ESP_ERR_NVS_KEY_TOO_LONG', 'Namnet på inställningen är för långt (högst 15 tecken).'],
  0x110d: ['ESP_ERR_NVS_NO_FREE_PAGES', 'Inställningsminnet är fullt eller från en äldre version och behöver raderas.'],
  0x110f: ['ESP_ERR_NVS_PART_NOT_FOUND', 'Partitionen för inställningar saknas. Kontrollera Partition Scheme.'],
  0x1110: ['ESP_ERR_NVS_NEW_VERSION_FOUND', 'Inställningsminnet är från en nyare version och behöver raderas.'],
  0x1501: ['ESP_ERR_OTA_PARTITION_CONFLICT', 'Uppdateringen försökte skriva över programmet som körs.'],
  0x1502: ['ESP_ERR_OTA_SELECT_INFO_INVALID', 'Uppgiften om vilken programplats som gäller är skadad.'],
  0x1503: ['ESP_ERR_OTA_VALIDATE_FAILED', 'Filen är inte ett giltigt program för det här kortet.'],
  0x3001: ['ESP_ERR_WIFI_NOT_INIT', 'Wi-Fi är inte startat.'],
  0x3002: ['ESP_ERR_WIFI_NOT_STARTED', 'Wi-Fi är inte igång.'],
  0x3003: ['ESP_ERR_WIFI_NOT_STOPPED', 'Wi-Fi måste stängas av först.'],
  0x3004: ['ESP_ERR_WIFI_IF', 'Fel i Wi-Fi-gränssnittet.'],
  0x3005: ['ESP_ERR_WIFI_MODE', 'Wi-Fi är i fel läge (klient eller eget nät).'],
  0x3006: ['ESP_ERR_WIFI_STATE', 'Wi-Fi är upptaget med något annat.'],
  0x3007: ['ESP_ERR_WIFI_CONN', 'Internt fel i Wi-Fi-anslutningen.'],
  0x3008: ['ESP_ERR_WIFI_NVS', 'Wi-Fi kunde inte läsa eller spara sina inställningar.'],
  0x3009: ['ESP_ERR_WIFI_MAC', 'MAC-adressen är ogiltig.'],
  0x300a: ['ESP_ERR_WIFI_SSID', 'Nätverksnamnet är ogiltigt.'],
  0x300b: ['ESP_ERR_WIFI_PASSWORD', 'Wi-Fi-lösenordet är ogiltigt (minst 8 tecken).'],
  0x300c: ['ESP_ERR_WIFI_TIMEOUT', 'Wi-Fi svarade inte i tid.'],
  0x300f: ['ESP_ERR_WIFI_NOT_CONNECT', 'Kortet är inte anslutet till Wi-Fi.'],
  0x3014: ['ESP_ERR_WIFI_TX_DISALLOW', 'Kortet får inte sända just nu.'],
  0x6001: ['ESP_ERR_FLASH_OP_FAIL', 'Skrivning eller radering i flashminnet misslyckades.'],
  0x6002: ['ESP_ERR_FLASH_OP_TIMEOUT', 'Flashminnet svarade inte i tid.'],
  0x7001: ['ESP_ERR_HTTP_MAX_REDIRECT', 'Sidan skickade vidare för många gånger.'],
  0x7002: ['ESP_ERR_HTTP_CONNECT', 'Kortet nådde inte servern. Kontrollera internet och adressen.'],
  0x7003: ['ESP_ERR_HTTP_WRITE_DATA', 'Data kunde inte skickas till servern.'],
  0x7004: ['ESP_ERR_HTTP_FETCH_HEADER', 'Servern svarade inte som väntat.'],
  0x8001: ['ESP_ERR_ESP_TLS_CANNOT_RESOLVE_HOSTNAME', 'Adressen kunde inte slås upp. Kortet har troligen inget internet.'],
  0x8002: ['ESP_ERR_ESP_TLS_CANNOT_CREATE_SOCKET', 'Kortet har för många öppna anslutningar.'],
  0x8004: ['ESP_ERR_ESP_TLS_FAILED_CONNECT_TO_HOST', 'Kortet nådde inte servern.'],
};

// Varför Wi-Fi kopplades ner (wifi_err_reason_t). [namn, förklaring, åtgärd]
export const WIFI_REASON = {
  1: ['UNSPECIFIED', 'Routern kopplade ner utan att säga varför.', 'Händer det sällan gör det inget. Ofta: starta om routern och kolla signalen.'],
  2: ['AUTH_EXPIRE', 'Inloggningen till Wi-Fi tog för lång tid.', 'Oftast svag signal eller fel lösenord. Flytta kortet närmare och kontrollera lösenordet.'],
  3: ['AUTH_LEAVE', 'Routern kopplade ner kortet.', 'Routern kan ha startat om eller stängt av nätet.'],
  4: ['ASSOC_EXPIRE', 'Anslutningen var inaktiv för länge och togs bort.', 'Kortet ansluter igen av sig självt. Ofta: slå av strömsparläget med WiFi.setSleep(false).'],
  5: ['ASSOC_TOOMANY', 'Routern har för många enheter anslutna.', 'Koppla bort någon enhet. En iPhone med internetdelning tar bara emot några få åt gången.'],
  6: ['NOT_AUTHED', 'Kortet skickade data utan att vara inloggat.', 'Brukar lösa sig när kortet ansluter igen.'],
  7: ['NOT_ASSOCED', 'Kortet skickade data utan att vara anslutet.', 'Brukar lösa sig när kortet ansluter igen.'],
  8: ['ASSOC_LEAVE', 'Kortet kopplade ner sig självt.', 'Normalt om koden anropar WiFi.disconnect() eller startar om Wi-Fi.'],
  14: ['MIC_FAILURE', 'Krypteringen stämde inte.', 'Kontrollera lösenordet och att routern kör WPA2.'],
  15: ['4WAY_HANDSHAKE_TIMEOUT', 'Lösenordet är troligen fel.', 'Kontrollera Wi-Fi-lösenordet, stora och små bokstäver räknas. Är det rätt är signalen för svag.'],
  16: ['GROUP_KEY_UPDATE_TIMEOUT', 'Routern bytte krypteringsnyckel men kortet hann inte svara.', 'Oftast svag signal.'],
  23: ['802_1X_AUTH_FAILED', 'Nätet kräver inloggning med användarnamn.', 'Skol- och företagsnät fungerar inte med vanligt WiFi.begin().'],
  34: ['MISSING_ACKS', 'Routern fick inga svar från kortet.', 'Svag signal eller störningar. Flytta kortet eller vrid antennen.'],
  39: ['TIMEOUT', 'Svar uteblev.', 'Oftast svag signal.'],
  200: ['BEACON_TIMEOUT', 'Kortet hörde inte routern längre.', 'Kortet är för långt bort, antennen är dålig eller nätet stängdes av. En iPhone stänger av internetdelningen när ingen använder den.'],
  201: ['NO_AP_FOUND', 'Nätverket hittades inte.', 'Kontrollera namnet, att nätet är på och sänder på 2,4 GHz. På iPhone: slå på Maximera kompatibilitet under Internetdelning.'],
  202: ['AUTH_FAIL', 'Inloggningen till Wi-Fi misslyckades.', 'Fel lösenord, eller så kräver routern WPA3.'],
  203: ['ASSOC_FAIL', 'Routern tog inte emot kortet.', 'Starta om routern. Kontrollera att den inte spärrar okända enheter.'],
  204: ['HANDSHAKE_TIMEOUT', 'Lösenordet är troligen fel.', 'Kontrollera Wi-Fi-lösenordet. Är det rätt är signalen för svag.'],
  205: ['CONNECTION_FAIL', 'Anslutningen misslyckades.', 'Kontrollera signalen och lösenordet.'],
  210: ['NO_AP_FOUND_W_COMPATIBLE_SECURITY', 'Nätverket finns men har en säkerhet som kortet inte godtar.', 'Ställ routern på WPA2 eller WPA2/WPA3.'],
  211: ['NO_AP_FOUND_IN_AUTHMODE_THRESHOLD', 'Nätverkets säkerhet är lägre än kortet kräver.', 'Ställ routern på WPA2.'],
  212: ['NO_AP_FOUND_IN_RSSI_THRESHOLD', 'Nätverket finns men signalen är för svag.', 'Flytta kortet närmare routern.'],
};

// Varför Bluetooth kopplades ner (HCI-koder, samma i NimBLE och Bluedroid).
export const BLE_REASON = {
  0x05: ['AUTH_FAIL', 'Parkopplingen godkändes inte.', 'Glöm enheten på båda sidor och para ihop igen.'],
  0x06: ['PINKEY_MISSING', 'Den ena sidan har glömt parkopplingen.', 'Glöm enheten på båda sidor och para ihop igen.'],
  0x07: ['MEM_CAPACITY', 'Bluetooth-minnet är fullt.', 'Stäng någon anslutning.'],
  0x08: ['CONN_SPVN_TMO', 'Kontakten försvann, den andra enheten slutade svara.', 'För långt avstånd, eller så stängdes den andra enheten av.'],
  0x09: ['CONN_LIMIT', 'För många Bluetooth-anslutningar.', 'Koppla från någon enhet först.'],
  0x0c: ['CMD_DISALLOWED', 'Bluetooth var upptaget och kunde inte utföra kommandot.', 'Vänta tills sökning eller anslutning är klar innan nästa startas.'],
  0x13: ['REM_USER_CONN_TERM', 'Den andra enheten kopplade ner.', 'Normalt om du stängde appen. Kopplar enheten ner varje gång väntar den troligen på en inloggning eller ett första meddelande.'],
  0x14: ['RD_CONN_TERM_RESRCS', 'Den andra enheten kopplade ner, dess minne är fullt.', 'Starta om den andra enheten.'],
  0x15: ['RD_CONN_TERM_PWROFF', 'Den andra enheten stängdes av.', ''],
  0x16: ['CONN_TERM_LOCAL', 'Kortet kopplade ner.', 'Normalt om koden kopplar ner efter ett kommando.'],
  0x22: ['LMP_LL_RSP_TMO', 'Den andra enheten svarade inte i tid.', 'Oftast svag signal, eller att Wi-Fi tar all radiotid.'],
  0x28: ['INSTANT_PASSED', 'Enheterna kom i otakt.', 'Oftast svag signal. Anslut igen.'],
  0x3b: ['CONN_PARMS', 'Den andra enheten godtog inte anslutningens inställningar.', 'Prova andra värden för anslutningsintervall.'],
  0x3d: ['CONN_TERM_MIC', 'Krypteringen stämde inte.', 'Glöm enheten på båda sidor och para ihop igen.'],
  0x3e: ['CONN_ESTABLISHMENT', 'Anslutningen hann aldrig bli klar.', 'Försök igen. Händer det ofta är signalen svag.'],
};

export const RESET = {
  POWERON: ['Strömmen slogs på', 'I'],
  EXT: ['Resetknappen eller datorn startade om kortet', 'I'],
  SW: ['Programmet startade om kortet', 'I'],
  PANIC: ['Kortet kraschade', 'E'],
  INT_WDT: ['Vakthunden: ett avbrott hängde sig', 'E'],
  TASK_WDT: ['Vakthunden: en uppgift hängde sig', 'E'],
  WDT: ['Vakthunden startade om kortet', 'E'],
  DEEPSLEEP: ['Kortet vaknade ur djupsömn', 'I'],
  BROWNOUT: ['Spänningen var för låg', 'E'],
  SDIO: ['Omstart via SDIO', 'I'],
  USB: ['Omstart via USB', 'I'],
  JTAG: ['Omstart via JTAG', 'I'],
  EFUSE: ['Fel i kortets säkringsminne', 'E'],
  PWR_GLITCH: ['Störning på strömmen', 'E'],
  CPU_LOCKUP: ['Processorn låste sig', 'E'],
  UNKNOWN: ['Okänd orsak', 'W'],
};

const BY_NAME = {};
Object.keys(ESP_ERR).forEach((k) => { BY_NAME[ESP_ERR[k][0]] = { code: +k, name: ESP_ERR[k][0], why: ESP_ERR[k][1] }; });

export function espError(x) {
  if (typeof x === 'string') return BY_NAME[x] || null;
  const e = ESP_ERR[x];
  return e ? { code: x, name: e[0], why: e[1] } : null;
}
export const hex = (n) => '0x' + n.toString(16);
