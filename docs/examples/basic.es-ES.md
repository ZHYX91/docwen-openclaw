# Ejemplos de uso

Usa rutas absolutas del equipo que ejecuta el Gateway. Comprueba DocWen con `docwen_info` y habilita `docwen_convert` antes de guardar archivos.

Con `language: "auto"`, las operaciones compatibles usan el idioma de salida guardado en DocWen. El texto del documento conserva su idioma original.

## Convertir Word a Markdown con imágenes

Comprueba el archivo con `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Ejecuta `docwen_convert` con una carpeta de salida nueva. El documento de Word original se conserva. Usa `overwrite: true` solo si quieres reemplazar toda la carpeta de salida existente.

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

## Convertir Markdown y sus imágenes enlazadas a Word

Comprueba en `docwen_info` que está disponible `convert.markdown_source.to_docx`. Si el Markdown enlaza a `assets/chart.png`, pasa ambos archivos a `docwen_convert`.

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

`file` indica la ubicación real del archivo. `logicalPath` permite resolver el enlace relativo de la imagen. Incluye cada imagen por separado. Esta conversión inserta las imágenes suministradas sin `keepImages`. Añade opciones de imagen u OCR solo si la operación las admite.

Si tu aplicación ya proporciona un documento analizado y un plan de numeración, consulta la [referencia técnica (en inglés)](../technical-details.md#tool-write-behavior).

## Encontrar los resultados y comprobar si se han guardado

Abre los archivos que aparecen en `output.artifacts`. Si mueves el Markdown, conserva las imágenes y su estructura de carpetas. Si varios archivos tienen la misma importancia, `output.preferred_artifact` puede ser `null`.

Si aparecen `warning` y `published`, los archivos ya se han guardado. Si aparece `unconfirmed`, revisa las rutas de recuperación antes de repetir la operación o borrar archivos. Para comunicar un problema, comparte solo `diagnostic_summary`. El resultado completo puede contener rutas o texto del documento.

Si `docwen_info` devuelve `docwen_machine_host_unsupported` en un contenedor Linux, comprueba si el proceso del Gateway puede leer las listas de procesos hijo en `/proc`. Ejecuta la conversión en un equipo compatible que permita leerlas.
