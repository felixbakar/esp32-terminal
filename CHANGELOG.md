# Ändringar

## 1.2.2 (2026-12-29)

- Rättat: rutan för att ändra en adress låg längst ned, där mobilens tangentbord täcker Spara.
- Ett besked visar att adressen är sparad. Ändringen gäller även om webbläsaren inte får spara något.
- Steget om bokmärkets adress säger att den ändras efter att bokmärket sparats.
- Förberett för en egen adress, /terminal, på Hemstyrning.

## 1.2.1 (2026-12-28)

- Rättat: kortets vanliga sida kunde fortsätta fråga kortet i bakgrunden när terminalen startats med bokmärket.
- Provat med de riktiga sidorna från Hemstyrning 1.3.1 och NAVEE 0.7.0.

## 1.2.0 (2026-12-28)

- En enda skärm: välj kort längst upp, knappar under, svart terminal med grön text.
- Terminalen minns vilket kort du valde. Adresser går att ändra och egna kort går att lägga till.
- Rättat: loggen slutade följa med när raden överst ändrade höjd.
- Rättat: beskedet om en lyckad uppdatering kom två gånger.

## 1.1.0 (2026-12-28)

- Nytt utseende i samma stil som Hemstyrning. Översikten säger direkt om allt fungerar.
- Skicka en ny version till Hemstyrning eller ett kort med Esp32Terminal. Loggen säger på engelska om filen kom fram och om kortet verkligen startade med den.
- Besked om uppladdningar som gjorts från kortets egen sida, och om versionen har ändrats sedan sist.
- En ruta kommer upp när terminalen kan uppdateras.
- Rättat: vissa meddelanden i loggen lade sig över hela skärmen.
- Rättat: `ESP_ERR_WIFI_TX_DISALLOW` hade fel nummer i listan. Hittat i kontrollen mot Espressifs filer.

## 1.0.0 (2026-12-28)

- Första versionen: terminal, felkoder på svenska, Hemstyrning, NAVEE, GhostESP, USB, Bluetooth och biblioteket Esp32Terminal.
