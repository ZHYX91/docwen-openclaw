# DocWen für OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Mit DocWen können Sie in OpenClaw Dokumente prüfen, Dateien konvertieren sowie PDFs und Tabellen bearbeiten. Die Dateien bleiben auf dem Computer, auf dem Ihr OpenClaw Gateway läuft. Das Plugin verarbeitet sie lokal mit dem dort installierten DocWen.

Installieren Sie **DocWen 0.24.2 oder neuer** separat, bevor Sie dieses Plugin verwenden. [Plugin herunterladen](https://github.com/ZHYX91/docwen-openclaw/releases).

**OpenClaw-Voraussetzung.** Verwenden Sie Gateway und Plugin-API in Version `2026.10.5`.

## Was Sie damit tun können

- Das Format einer Datei prüfen und verfügbare Konvertierungen anzeigen.
- Markdown auf Probleme prüfen, ohne das Original zu ändern.
- Dokumente konvertieren, PDFs zusammenführen oder aufteilen sowie Tabellen oder Bilder zusammenführen.

## Schnellstart

1. **DocWen separat installieren.** Installieren Sie auf dem Computer mit Windows x64 oder Ubuntu 24.04 x64, auf dem Ihr Gateway läuft, eine kompatible [DocWen-Version](https://github.com/ZHYX91/docwen/releases) (0.24.2 oder neuer). Ermitteln Sie den vollständigen absoluten Pfad zu `DocWenCLI.exe` unter Windows oder `DocWenCLI` unter Linux. Die Installation dieses Plugins installiert DocWen **nicht** mit.
2. **Das OpenClaw-Plugin installieren.** Laden Sie die passende Datei `openclaw-docwen-X.Y.Z.tgz` von der [Release-Seite dieses Plugins](https://github.com/ZHYX91/docwen-openclaw/releases) herunter und installieren Sie sie auf dem Gateway-Computer:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   Bei einer interaktiven Installation bittet OpenClaw Sie, die Funktionen des Plugins zu prüfen.

3. **Den Pfad zu DocWen eintragen.** Setzen Sie `plugins.entries.docwen.config.binaryPath` auf den absoluten Pfad zur installierten DocWenCLI-Datei auf dem Gateway-Computer.

   Version 4 startet auch nach einem Upgrade und mit dem Profil `full` im Lesemodus. Um nur die Konvertierung zu erlauben, setzen Sie `plugins.entries.docwen.config.writeTools` auf `["docwen_convert"]`. Die Beschränkungen des Gateways gelten weiterhin.

   Für reinen Lesezugriff ergänzen Sie die Namen der schreibenden Werkzeuge aus der [Beispielkonfiguration](../../openclaw-config.example.json5) in `tools.deny` und behalten die vorhandenen Einträge bei. Falls `docwen_info` nicht verfügbar ist, siehe [Werkzeugzugriff (Englisch)](../technical-details.md#tool-access).

   Wenn Sie ein einzelnes schreibendes Werkzeug wie `docwen_convert` freigeben möchten, entfernen Sie seinen Eintrag aus der für den Agenten geltenden Sperrliste. Falls das Profil das Werkzeug ausschließt, erweitern Sie das Profil mit `alsoAllow`. Falls zusätzlich eine explizite `allow`-Liste gilt, ergänzen Sie das Werkzeug auch dort. Verteilen Sie die beiden Schlüssel bei Bedarf auf unterschiedliche Geltungsbereiche.

4. **Die Verbindung prüfen, ohne Dateien zu ändern.** Bitten Sie OpenClaw, mit `docwen_info` zu prüfen, ob DocWen bereit ist. Prüfen Sie anschließend mit `docwen_inspect` eine Datei, suchen Sie mit `docwen_resources` ein Format oder eine Vorlage oder prüfen Sie mit `docwen_validate_markdown` Markdown. Wenn Sie eine Datei konvertieren möchten, erlauben Sie das entsprechende Werkzeug und wählen Sie den Ausgabeordner.

Konvertierungen benötigen absolute Pfade auf dem Gateway-Rechner. Wählen Sie für jeden Lauf einen neuen Ausgabeordner. Vorhandene Ordner und Eingabedateien bleiben erhalten. Sie in den [Beispielen](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.de-DE.md), Einstellungen in der [Konfigurationsreferenz (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration).

Wenn das Plugin unter Linux meldet, dass das Dateisystem des Ausgabeordners nicht unterstützt wird, wählen Sie einen Ordner auf einem nativen Linux-Dateisystem. Dies kann bei Windows-Laufwerken auftreten, die in WSL eingebunden sind.

`docwen_info` zeigt ohne Argumente den Status von DocWen, die Konvertierungsziele des Plugins und eine Übersicht der von DocWen Core gemeldeten Funktionen mit ID, Vorgang und Verfügbarkeit. Die Eingaben und Optionen einer Funktion erhalten Sie, wenn Sie ihre exakte ID als `capabilityId` übergeben. Wählen Sie für einen Vorgang eines der registrierten Werkzeuge, die der aktuelle OpenClaw-Agent verwenden darf, und halten Sie sich an dessen Eingabefelder.

**Bilder in Markdown:** Rufen Sie vor Markdown → Word `docwen_info` mit `{"capabilityId":"convert.markdown_source.to_docx"}` auf, um die Verfügbarkeit und die Optionen der Funktion zu prüfen. Geben Sie Markdown als `source`-Dokument und jedes eingebundene Bild einzeln als `linked_resource` an. Der `logicalPath` muss dem Bildpfad im Markdown entsprechen; die Dateien müssen auf dem Gateway-Rechner liegen. Das Plugin sucht nicht in benachbarten Ordnern. Verwenden Sie `keepImages`, `ocr` und `ocrLanguage` nur, wenn die gewählte Funktion diese Optionen tatsächlich anbietet.

`docwen_validate_markdown` zeigt die Anzahl der Befunde pro Regel. Um Markdown erneut zu prüfen und einen ausführlichen JSON-Bericht zu speichern, führen Sie `DocWenCLI validate input.md --report report.json` in einem Terminal auf dem Gateway-Rechner aus. Dabei gelten die lokalen DocWen-Einstellungen. Die in OpenClaw gewählten Regeln und Optionen zum Überspringen gelten nur für den ursprünglichen Aufruf. Für die Symbolkorrektur fügen Sie `--check symbol` hinzu. Falls die Shell `DocWenCLI` nicht findet, verwenden Sie den vollständigen Programmpfad aus `binaryPath`. Stellen Sie in Windows PowerShell dem in Anführungszeichen gesetzten Programmpfad ein `&` voran.

## So funktioniert es

OpenClaw ruft das lokal installierte DocWen-Programm auf. Das Prüfen einer Datei lässt sie unverändert. Zum Konvertieren oder Zusammenführen wählen Sie einen Ausgabeordner. Das Plugin prüft die Ergebnisse vor dem Speichern und wiederholt einen Schreibvorgang mit ungewissem Ausgang nicht automatisch.

Pfade müssen auf Dateien auf dem **Gateway-Computer** verweisen, nicht auf einem anderen mit OpenClaw verbundenen Gerät. Die genauen Regeln für Eingaben, das Verhalten beim Abbrechen und die möglichen Zustände bei der Wiederherstellung sind in den [technischen Details und Sicherheitshinweisen (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) beschrieben.

## Werkzeuge

| Werkzeug                      | Funktion                                                           | Dateizugriff        |
| ----------------------------- | ------------------------------------------------------------------ | ------------------- |
| `docwen_info`                 | DocWen-Installation und verfügbare Funktionen prüfen               | Nur lesen           |
| `docwen_inspect`              | Dateiformat und verfügbare Aktionen ermitteln                      | Nur lesen           |
| `docwen_resources`            | Formate, Vorlagen und Nummerierungsschemata durchsuchen            | Nur lesen           |
| `docwen_validate_markdown`    | Markdown prüfen und Befunde je Regel zählen                        | Nur lesen           |
| `docwen_convert`              | Dateien in das gewählte Format konvertieren                        | Schreibt Ergebnisse |
| `docwen_validate_docx`        | Vorhandene DOCX prüfen und eine Kopie mit Kommentaren speichern    | Schreibt Ergebnisse |
| `docwen_number_markdown`      | Nummern zu Markdown-Überschriften hinzufügen oder daraus entfernen | Schreibt Ergebnisse |
| `docwen_merge_pdfs`           | PDFs in der angegebenen Reihenfolge zusammenführen                 | Schreibt Ergebnisse |
| `docwen_split_pdf`            | Ausgewählte und übrige PDF-Seiten in zwei Dateien speichern        | Schreibt Ergebnisse |
| `docwen_merge_tables`         | Tabellen zusammenführen                                            | Schreibt Ergebnisse |
| `docwen_merge_images_to_tiff` | Bilder zu einer TIFF-Datei zusammenführen                          | Schreibt Ergebnisse |

Für Korrekturhinweise in einer vorhandenen Word-Datei erlauben Sie `docwen_validate_docx` und wählen einen separaten `outputDir`. Das Original bleibt erhalten; `output.preferred_artifact` verweist auf die kommentierte Kopie. Bei Markdown → DOCX nimmt das optionale Objekt `docwen_convert.proofread` die Werte `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` und `enableSensitiveWord` an. Ausgelassene Regeln verwenden die installierten Standardwerte. Geprüft wird nur das erzeugte Word-Dokument. Prüfen Sie `validate.docx` in der Funktionsliste und fragen Sie die Optionen der gewünschten Konvertierung über `docwen_info` mit `capabilityId` ab. Fehlt `validate.docx` oder die Option `proofread` der gewählten Konvertierung, aktualisieren Sie DocWen vor der Verwendung. Diese Optionen gelten nicht für Tabellenexporte.

Welche Konvertierungen verfügbar sind, hängt von Ihrer DocWen-Installation ab. Das Plugin prüft vor jeder Aufgabe die von DocWen gemeldeten Funktionen. Eingabefelder und Schutzmaßnahmen beim Schreiben sind in den [technischen Details (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) beschrieben.

## Lokale Entwicklung

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Orientieren Sie sich für den Aufbau der Konfiguration an `openclaw-config.example.json5`. Die [Dokumentation zu Tests und Paketprüfung (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) beschreibt den Testumfang und die Prüfungen mit einem veröffentlichten DocWen-Paket.

## Veröffentlichungen

Installieren Sie eine Plugin-Version von der [GitHub-Releases-Seite](https://github.com/ZHYX91/docwen-openclaw/releases). Wie Sie eine Version bauen, testen, überprüfen und veröffentlichen, erklärt der [Veröffentlichungsleitfaden für Maintainer (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). Die Installation dieses Plugins installiert oder aktualisiert DocWen niemals.

Eine Übersicht der Quelldateien finden Sie in den [technischen Details (Englisch)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Hilfe und Feedback

Für Fragen, Fehlerberichte und Vorschläge nutzen Sie [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose). Melden Sie sensible Anliegen und mögliche Sicherheitslücken ausschließlich über das [private Meldeformular](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Nur der Repository-Inhaber und eingeladene Mitwirkende dürfen Pull Requests einreichen.
