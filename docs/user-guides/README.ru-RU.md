# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Работайте с DocWen из OpenClaw: проверяйте документы, конвертируйте файлы и обрабатывайте PDF и электронные таблицы. Файлы остаются на компьютере, где работает ваш OpenClaw Gateway. Плагин обрабатывает их локально с помощью DocWen, установленного на этом компьютере.

Перед использованием плагина отдельно установите **DocWen 0.24.2 или новее**. [Скачать плагин](https://github.com/ZHYX91/docwen-openclaw/releases).

**Требование к OpenClaw.** Используйте Gateway и API плагинов версии `2026.10.5`.

## Что можно делать

- Определять формат файла и узнавать, в какие форматы его можно преобразовать.
- Проверять Markdown на ошибки, не изменяя исходный файл.
- Конвертировать документы, объединять и разделять PDF, объединять электронные таблицы или изображения.

## Быстрый старт

1. **Отдельно установите DocWen.** На компьютере с Windows x64 или Ubuntu 24.04 x64, где работает ваш Gateway, установите совместимый [выпуск DocWen](https://github.com/ZHYX91/docwen/releases) (0.24.2 или новее). Найдите полный абсолютный путь к `DocWenCLI.exe` в Windows или `DocWenCLI` в Linux. Установка этого плагина **не устанавливает** DocWen.
2. **Установите плагин OpenClaw.** Скачайте нужный пакет `openclaw-docwen-X.Y.Z.tgz` со [страницы выпусков плагина](https://github.com/ZHYX91/docwen-openclaw/releases) и установите его на компьютере с Gateway:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   При интерактивной установке OpenClaw предложит проверить возможности плагина.

3. **Укажите плагину путь к DocWen.** Укажите в `plugins.entries.docwen.config.binaryPath` абсолютный путь к установленному DocWenCLI на компьютере с Gateway.

   По умолчанию версия 4 работает в режиме только для чтения, в том числе после обновления и с профилем `full`. Чтобы разрешить только преобразование, задайте для `plugins.entries.docwen.config.writeTools` значение `["docwen_convert"]`. Ограничения шлюза по-прежнему действуют.

   Для работы только на чтение добавьте в `tools.deny` имена инструментов записи из [примера конфигурации](../../openclaw-config.example.json5) и сохраните существующие записи. Если `docwen_info` недоступен, см. [настройки доступа к инструментам (на английском)](../technical-details.md#tool-access).

   Чтобы включить отдельный инструмент записи, например `docwen_convert`, удалите его из списка запретов, действующего для агента. Если инструмент исключён профилем, расширьте профиль с помощью `alsoAllow`. Если также действует явный список `allow`, добавьте инструмент и в него. Если нужны оба ключа, задайте их в разных областях настроек.

4. **Проверьте подключение без изменения файлов.** Попросите OpenClaw запустить `docwen_info`, чтобы проверить готовность DocWen. Затем используйте `docwen_inspect` для проверки файла, `docwen_resources` для поиска формата или шаблона либо `docwen_validate_markdown` для проверки Markdown. Когда понадобится конвертация, разрешите соответствующий инструмент и выберите папку для результата.

Для преобразования нужны абсолютные пути на компьютере Gateway. Выбирайте новую папку для каждой операции. Существующие папки и исходные файлы сохраняются. Если результат записи неясен, плагин не будет автоматически повторять её. О распространённых задачах читайте в [примерах](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.ru-RU.md), а о настройках — в [справочнике по конфигурации (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration).

Если в Linux плагин сообщает, что файловая система для сохранения результатов не поддерживается, выберите папку в собственной файловой системе Linux. Такая ошибка возможна, например, с дисками Windows, подключёнными в WSL.

`docwen_info` без аргументов показывает состояние DocWen, форматы вывода плагина и краткий список возможностей, объявленных DocWen Core, с идентификатором, операцией и статусом доступности. Чтобы узнать входные данные и параметры отдельной возможности, укажите её точный идентификатор в `capabilityId`. Для выполнения операции выберите зарегистрированный инструмент, разрешённый текущему агенту OpenClaw, и используйте входные параметры этого инструмента.

**Изображения в Markdown:** Перед преобразованием Markdown → Word вызовите `docwen_info` с `{"capabilityId":"convert.markdown_source.to_docx"}`, чтобы узнать доступность и параметры этой возможности. Передайте Markdown как документ `source`, а каждое изображение отдельно как `linked_resource` с `logicalPath`, соответствующим ссылке в Markdown. Физические файлы должны находиться на компьютере Gateway: плагин не разыскивает изображения в соседних папках. Параметры `keepImages`, `ocr` и `ocrLanguage` указывайте только при явной поддержке выбранной возможностью.

`docwen_validate_markdown` показывает число замечаний по каждому правилу. Чтобы заново проверить Markdown и сохранить подробный отчёт в JSON, выполните `DocWenCLI validate input.md --report report.json` в терминале на компьютере с Gateway. Повторная проверка использует локальные настройки DocWen. Правила и параметры пропуска из OpenClaw действуют только для предыдущего вызова. Чтобы выбрать исправление символов, добавьте `--check symbol`. Если терминал не находит `DocWenCLI`, укажите полный путь к исполняемому файлу из `binaryPath`. В Windows PowerShell поставьте `&` перед путём к исполняемому файлу в кавычках.

## Как это работает

OpenClaw вызывает локальный исполняемый файл DocWen. Проверка оставляет файл без изменений. Для конвертации или объединения файлов выберите папку для результатов. Плагин проверяет результаты перед сохранением и не повторяет запись автоматически, если её результат неясен.

Пути должны указывать на файлы **на компьютере с Gateway**, а не на другом устройстве, подключённом к OpenClaw. Точные требования к входным данным, поведение при отмене и состояния восстановления описаны в [техническом описании и правилах безопасной работы (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Инструменты

| Инструмент                    | Что делает                                                    | Доступ к файлам      |
| ----------------------------- | ------------------------------------------------------------- | -------------------- |
| `docwen_info`                 | Проверяет установку DocWen и доступные возможности            | Только чтение        |
| `docwen_inspect`              | Определяет формат файла и доступные действия                  | Только чтение        |
| `docwen_resources`            | Показывает форматы, шаблоны и схемы нумерации                 | Только чтение        |
| `docwen_validate_markdown`    | Проверить Markdown и подсчитать замечания по правилам         | Только чтение        |
| `docwen_convert`              | Конвертирует файлы в выбранный формат                         | Записывает результат |
| `docwen_validate_docx`        | Проверить существующий DOCX и сохранить копию с комментариями | Записывает результат |
| `docwen_number_markdown`      | Добавляет или удаляет номера заголовков Markdown              | Записывает результат |
| `docwen_merge_pdfs`           | Объединяет PDF в заданном порядке                             | Записывает результат |
| `docwen_split_pdf`            | Сохраняет выбранные и оставшиеся страницы в два PDF-файла     | Записывает результат |
| `docwen_merge_tables`         | Объединяет электронные таблицы                                | Записывает результат |
| `docwen_merge_images_to_tiff` | Объединяет изображения в TIFF                                 | Записывает результат |

Чтобы добавить замечания в существующий файл Word, разрешите `docwen_validate_docx` и выберите отдельный `outputDir`. Исходник сохраняется; `output.preferred_artifact` указывает на копию с комментариями. Для Markdown → DOCX необязательный объект `docwen_convert.proofread` принимает `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` и `enableSensitiveWord`. Для пропущенных правил действуют настройки установленного DocWen. Проверяется только созданный документ Word. Проверьте `validate.docx` в списке возможностей, а параметры выбранного преобразования запросите через `docwen_info` с параметром `capabilityId`. Если `validate.docx` или параметр `proofread` выбранного преобразования недоступен, обновите DocWen перед использованием. Эти параметры не применяются к экспорту таблиц.

Доступные преобразования зависят от установленного у вас DocWen. Перед началом задачи плагин проверяет, какие возможности предоставляет эта установка. О полях ввода и защите при записи читайте в [техническом описании (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Локальная разработка

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Используйте `openclaw-config.example.json5` как образец структуры конфигурации. Об охвате тестами и проверках с готовым пакетом DocWen читайте в [разделе о тестировании и проверке пакета (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance).

## Выпуски

Установите выпуск плагина со [страницы GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). Сборка, тестирование, проверка и публикация выпуска описаны в [руководстве по выпуску для сопровождающих (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). Установка этого плагина никогда не устанавливает и не обновляет DocWen.

Обзор исходных файлов находится в [техническом описании (на английском)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Вопросы и предложения

Для вопросов, сообщений об ошибках и предложений используйте [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose). О конфиденциальных вопросах и возможных уязвимостях сообщайте только через [закрытую форму](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Отправлять запросы на слияние могут только владелец репозитория и приглашённые соавторы.
