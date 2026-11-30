# Anwendungsbeispiele

Verwenden Sie absolute Pfade auf dem Gateway-Rechner. Prüfen Sie DocWen mit `docwen_info` und aktivieren Sie `docwen_convert`, bevor Sie Dateien schreiben.

Mit `language: "auto"` verwenden unterstützte Vorgänge die in DocWen gespeicherte Ausgabesprache. Der Dokumenttext behält seine ursprüngliche Sprache.

## Word mit Bildern in Markdown umwandeln

Prüfen Sie die Datei mit `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Rufen Sie `docwen_convert` mit einem neuen Ausgabeordner auf. Das Word-Original bleibt erhalten. Verwenden Sie `overwrite: true` nur, wenn der vorhandene Ausgabeordner vollständig ersetzt werden soll.

```json
{
  "inputs": [
    {
      "file": "C:\\Documents\\report.docx",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.docx"
    }
  ],
  "to": "md",
  "outputDir": "C:\\Documents\\report-result",
  "keepImages": true,
  "ocr": false
}
```

## Markdown mit verknüpften Bildern in Word umwandeln

Prüfen Sie mit `docwen_info`, ob `convert.markdown_source.to_docx` verfügbar ist. Verweist die Markdown-Datei auf `assets/chart.png`, übergeben Sie beide Dateien an `docwen_convert`.

```json
{
  "inputs": [
    {
      "file": "C:\\Notes\\report.md",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.md"
    },
    {
      "file": "C:\\Images\\chart.png",
      "kind": "resource",
      "role": "linked_resource",
      "logicalPath": "documents/assets/chart.png"
    }
  ],
  "to": "docx",
  "outputDir": "C:\\Documents\\word-result"
}
```

`file` ist der Pfad auf dem Datenträger. Mit `logicalPath` wird der relative Bildverweis im Dokument aufgelöst. Geben Sie jedes Bild einzeln an. Diese Konvertierung bettet die angegebenen Bilder ohne `keepImages` ein. Verwenden Sie Bild- oder OCR-Optionen nur, wenn die gewählte Funktion sie anbietet.

Für Anwendungen, die ein bereits analysiertes Dokument und einen Nummerierungsplan übergeben, siehe [technische Referenz (Englisch)](../technical-details.md#tool-write-behavior).

## Ergebnisse öffnen und Schreibvorgänge prüfen

Die gespeicherten Dateien stehen unter `output.artifacts`. Verschieben Sie die Bilder mit der Markdown-Datei und behalten Sie die Ordnerstruktur bei. Bei gleichrangigen Ergebnissen kann `output.preferred_artifact` den Wert `null` haben.

Bei `warning` und `published` sind die Dateien bereits gespeichert. Prüfen Sie bei `unconfirmed` die angegebenen Wiederherstellungspfade, bevor Sie den Vorgang wiederholen oder Dateien löschen. Teilen Sie für eine Fehlermeldung nur `diagnostic_summary`. Das vollständige Ergebnis kann Pfade oder Dokumenttext enthalten.

Meldet `docwen_info` in einem Linux-Container `docwen_machine_host_unsupported`, prüfen Sie, ob der Gateway-Prozess die Listen der Kindprozesse unter `/proc` lesen kann. Führen Sie die Konvertierung auf einem unterstützten Host aus, auf dem diese Listen lesbar sind.
