# ESP32 Terminal

Visar loggen från ett ESP32-kort i mobilen, säger om något är fel och förklarar felkoder på svenska.

**Sidan:** https://felixbakar.github.io/esp32-terminal/

- **Överst** väljer du kort. Egna kort läggs till med plusknappen.
- **Raden i terminalen** säger om allt fungerar, eller vad som är fel och vad du kan göra.
- **Logg:** allt kortet skriver. Det terminalen själv skriver i loggen är på engelska.
- **Fel:** felkoder, krascher och tappade anslutningar med förklaring. Med `.elf`-filen från bygget visas även funktionens namn.
- **Nätverk:** Wi-Fi, lampor, Bluetooth och enheter som är anslutna till kortet.
- **Kortet:** minne, uppgifter och senaste start.
- **Ladda upp:** en ny version, med besked om den verkligen startade.
- **Kopiera rapport:** läge, fel och de senaste 300 raderna som text. Lösenord som står som `password: ...` eller liknande döljs.

## Så ansluter du

| Kort | Väg |
|---|---|
| Hemstyrning | Bokmärket i Safari på kortets sida |
| NAVEE Control och Wireless Research (GhostESP), från 0.6.0 | Bokmärket i Safari på http://192.168.4.1. Bara läsning |
| Egna program | Biblioteket Esp32Terminal, http://kortets-adress:8080 |
| Alla ESP32-kort | USB-kabel till en dator med Chrome eller Edge |
| Kort som sänder Nordic UART | Bluetooth i Chrome på Android och dator. På iPhone krävs en webbläsare med Web Bluetooth, till exempel Bluefy |

Safari låter inte en https-sida prata med ett kort på http, och kan inte läsa USB. Därför körs terminalen på kortets egen sida på iPhone: bokmärket hämtar `embed.js` härifrån och startar den där. En kopia sparas per kort, så att det fungerar utan internet nästa gång.

## Egna program

Kopiera mappen `kort/Esp32Terminal` till `Arduino/libraries`, eller i ett GitHub-bygge:

```
git clone --depth 1 https://github.com/felixbakar/esp32-terminal /tmp/t
arduino-cli compile --library /tmp/t/kort/Esp32Terminal ...
```

```cpp
#include <WiFi.h>
#include <Esp32Terminal.h>      // sist bland #include-raderna

void setup() {
  Serial.begin(115200);
  Terminal.begin("ett-losenord");
  WiFi.begin("nät", "lösenord");
}
```

- Allt som skrivs med `Serial` syns i terminalen. De sista raderna och kraschplatsen sparas över en krasch, men inte över ett strömavbrott.
- `Terminal.varning("...")` och `Terminal.fel("...")` markerar en rad.
- `Terminal.kommando("lampa", funktion, "hjälptext")` lägger till ett eget kommando.
- Utan lösenord kan alla på samma Wi-Fi läsa loggen, men omstart, egna kommandon och uppladdning är avstängda. Trafiken går okrypterad över http.
- En uppladdad version är på prov i 20 sekunder. Kraschar den, eller får den inget nätverk på 3 minuter, går kortet tillbaka till den förra. Det kräver en Partition Scheme med två programplatser (OTA).
- Loggen tar 13 kB RAM och webbservern 8 kB. Sidan tar 36 kB flash.

## Bygga

```
npm install && npm run build && npm test && npm run test:web
```

`npm run build` skapar `dist/` och `kort/Esp32Terminal/src/page.h` (sidan som ligger i kortet). Vid en push till `main` provas allt i Chrome och Safaris motor, biblioteket kompileras för fem sorters ESP32 och körs i Espressifs emulator med en riktig krasch och en riktig uppladdning. Sidan läggs bara ut om dess prov går igenom.

Ny version: ändra `VERSION` och `NEWS` i `web/src/version.js`. Då kommer rutan om uppdatering upp hos den som har en äldre.
