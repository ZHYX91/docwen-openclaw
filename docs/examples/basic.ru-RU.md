# Примеры использования

Используйте абсолютные пути на компьютере с Gateway. Проверьте DocWen с помощью `docwen_info` и включите `docwen_convert` для записи файлов.

С настройкой `language: "auto"` поддерживаемые операции используют язык вывода, сохранённый в DocWen. Текст документа остаётся на исходном языке.

## Преобразование Word в Markdown с сохранением изображений

Проверьте файл с помощью `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Вызовите `docwen_convert`, указав новую папку для результата. Исходный документ Word сохранится. Используйте `overwrite: true`, только если хотите заменить существующую папку вывода целиком.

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

## Преобразование Markdown в Word со связанными изображениями

Убедитесь с помощью `docwen_info`, что доступна операция `convert.markdown_source.to_docx`. Если Markdown ссылается на `assets/chart.png`, передайте оба файла в `docwen_convert`.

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

`file` задаёт фактическое расположение файла, а `logicalPath` позволяет найти изображение по относительной ссылке из документа. Перечислите каждое изображение отдельно. Эта операция встраивает переданные изображения без `keepImages`. Указывайте параметры изображений или OCR только при наличии поддержки в выбранной операции.

Если ваше приложение уже передаёт разобранный документ и план нумерации, см. [технический справочник на английском](../technical-details.md#tool-write-behavior).

## Где найти результат и как проверить запись

Сохранённые файлы перечислены в `output.artifacts`. При переносе Markdown сохраните изображения и структуру папок. Если несколько файлов равнозначны, значение `output.preferred_artifact` может быть `null`.

Сочетание `warning` и `published` означает, что файлы уже сохранены. При `unconfirmed` проверьте указанные пути восстановления, прежде чем повторять операцию или удалять файлы. В сообщении об ошибке делитесь только `diagnostic_summary`: полный результат может содержать пути или текст документа.

Если в контейнере Linux `docwen_info` возвращает `docwen_machine_host_unsupported`, проверьте, может ли процесс Gateway читать списки дочерних процессов в `/proc`. Повторите преобразование на поддерживаемом узле, где доступно чтение этих списков.
