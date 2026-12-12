# DocWen para OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Usa DocWen desde OpenClaw para revisar documentos, convertir archivos y trabajar con PDF y hojas de cálculo. Los archivos permanecen en el equipo que ejecuta tu Gateway de OpenClaw. El plugin los procesa localmente con DocWen instalado en ese equipo.

Instala **DocWen 0.24.2 o posterior** por separado antes de usar este plugin. [Descargar el plugin](https://github.com/ZHYX91/docwen-openclaw/releases).

**Requisito de OpenClaw.** Usa la versión `2026.10.5` del Gateway y de la API de plugins.

## Qué puedes hacer

- Comprobar el formato de un archivo y ver las conversiones disponibles.
- Buscar problemas en Markdown sin modificar el original.
- Convertir documentos, unir o dividir PDF y combinar hojas de cálculo o imágenes.

## Inicio rápido

1. **Instala DocWen por separado.** En el equipo Windows x64 o Ubuntu 24.04 x64 que ejecuta tu Gateway, instala una [versión compatible de DocWen](https://github.com/ZHYX91/docwen/releases) (0.24.2 o posterior). Localiza la ruta absoluta completa de `DocWenCLI.exe` en Windows o de `DocWenCLI` en Linux. Instalar este plugin **no** instala DocWen.
2. **Instala el plugin de OpenClaw.** Descarga el archivo `openclaw-docwen-X.Y.Z.tgz` correspondiente desde la [página de versiones del plugin](https://github.com/ZHYX91/docwen-openclaw/releases) e instálalo en el equipo del Gateway:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   Durante una instalación interactiva, OpenClaw te pide que revises las funciones del plugin.

3. **Indica al plugin dónde está DocWen.** Pon en `plugins.entries.docwen.config.binaryPath` la ruta absoluta del ejecutable DocWenCLI instalado en el equipo del Gateway.

   La versión 4 se inicia en modo de solo lectura, incluso tras una actualización o con el perfil `full`. Para permitir solo la conversión, establece `plugins.entries.docwen.config.writeTools` en `["docwen_convert"]`. Siguen vigentes las restricciones del Gateway.

   Para usar DocWen en modo de solo lectura, añade a `tools.deny` los nombres de las herramientas de escritura de la [configuración de ejemplo](../../openclaw-config.example.json5) y conserva las entradas existentes. Si `docwen_info` no está disponible, consulta la [configuración de acceso a las herramientas (en inglés)](../technical-details.md#tool-access).

   Para habilitar una herramienta de escritura concreta, como `docwen_convert`, retira su entrada de la lista de bloqueo que se aplica al agente. Si el perfil excluye la herramienta, amplía el perfil con `alsoAllow`. Si también se aplica una lista `allow` explícita, añade la herramienta a esa lista. Si necesitas ambas claves, configúralas en ámbitos distintos.

4. **Prueba la conexión sin modificar archivos.** Pide a OpenClaw que ejecute `docwen_info` para comprobar que DocWen está listo. Después, usa `docwen_inspect` para examinar un archivo, `docwen_resources` para buscar un formato o una plantilla, o `docwen_validate_markdown` para revisar Markdown. Cuando quieras convertir un archivo, permite la herramienta correspondiente y elige su carpeta de salida.

Las conversiones requieren rutas absolutas en el equipo del Gateway. Elige una carpeta de salida nueva en cada operación. Se conservan las carpetas existentes y los archivos de entrada. Si el resultado de una escritura es incierto, el plugin no la reintenta automáticamente. Consulta los [ejemplos](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.es-ES.md) para tareas habituales y la [referencia de configuración (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) para los ajustes.

En Linux, si el plugin indica que el sistema de archivos de salida no es compatible, elige una carpeta en un sistema de archivos nativo de Linux. Esto puede ocurrir con unidades de Windows montadas en WSL.

`docwen_info` sin argumentos muestra el estado de DocWen, los formatos de salida del plugin y un resumen de las capacidades que publica DocWen Core, con su ID, operación y disponibilidad. Para consultar las entradas y opciones de una capacidad, pasa su ID exacto en `capabilityId`. Para realizar una operación, elige una herramienta registrada que el agente actual de OpenClaw tenga permiso para usar y sigue sus parámetros de entrada.

**Imágenes en Markdown:** Antes de convertir Markdown a Word, llama a `docwen_info` con `{"capabilityId":"convert.markdown_source.to_docx"}` para consultar su disponibilidad y sus opciones. Envía Markdown como documento `source` y cada imagen enlazada por separado como `linked_resource`; su `logicalPath` debe coincidir con el destino escrito en Markdown. Todos los archivos físicos deben estar en el equipo Gateway; el complemento no busca imágenes en carpetas vecinas. Usa `keepImages`, `ocr` u `ocrLanguage` solo si la capacidad elegida admite realmente esas opciones.

`docwen_validate_markdown` muestra cuántos hallazgos hay por regla. Para revisar de nuevo el Markdown y guardar un informe detallado en JSON, ejecuta `DocWenCLI validate input.md --report report.json` en una terminal del equipo del Gateway. Esta revisión usa la configuración local de DocWen. Las reglas y opciones de omisión elegidas en OpenClaw solo se aplican a la llamada anterior. Para seleccionar la corrección de símbolos, añade `--check symbol`. Si la terminal no encuentra `DocWenCLI`, usa la ruta completa del ejecutable configurada en `binaryPath`. En Windows PowerShell, escribe `&` delante de la ruta del ejecutable entre comillas.

## Cómo funciona

OpenClaw ejecuta el programa local de DocWen. Examinar un archivo lo deja intacto. Para convertir o combinar archivos, elige una carpeta de salida. El plugin comprueba los resultados antes de guardarlos y no repite automáticamente una escritura cuyo resultado sea incierto.

Las rutas deben apuntar a archivos en **el equipo del Gateway**, no en otro dispositivo conectado a OpenClaw. Consulta los [detalles técnicos y de seguridad (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) para conocer las reglas exactas de entrada, el comportamiento de la cancelación y los estados de recuperación.

## Herramientas

| Herramienta                   | Qué hace                                                        | Acceso al archivo |
| ----------------------------- | --------------------------------------------------------------- | ----------------- |
| `docwen_info`                 | Comprobar la instalación de DocWen y las funciones disponibles  | Solo lectura      |
| `docwen_inspect`              | Identificar el formato de un archivo y las acciones disponibles | Solo lectura      |
| `docwen_resources`            | Explorar formatos, plantillas y esquemas de numeración          | Solo lectura      |
| `docwen_validate_markdown`    | Revisar Markdown y contar hallazgos por regla                   | Solo lectura      |
| `docwen_convert`              | Convertir archivos al formato elegido                           | Guarda resultados |
| `docwen_validate_docx`        | Revisar un DOCX existente y guardar una copia con comentarios   | Guarda resultados |
| `docwen_number_markdown`      | Añadir o quitar la numeración de los títulos Markdown           | Guarda resultados |
| `docwen_merge_pdfs`           | Unir PDF en el orden indicado                                   | Guarda resultados |
| `docwen_split_pdf`            | Guardar las páginas seleccionadas y las restantes en dos PDF    | Guarda resultados |
| `docwen_merge_tables`         | Combinar hojas de cálculo                                       | Guarda resultados |
| `docwen_merge_images_to_tiff` | Combinar imágenes en un TIFF                                    | Guarda resultados |

Para anotar un archivo Word existente, permita `docwen_validate_docx` y elija un `outputDir` separado. El original se conserva; `output.preferred_artifact` indica la copia con comentarios. Para Markdown → DOCX, el objeto opcional `docwen_convert.proofread` acepta `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` y `enableSensitiveWord`. Las reglas omitidas usan los valores predeterminados de DocWen instalado. Solo se revisa el documento Word generado. Compruebe `validate.docx` en la lista de capacidades y consulte las opciones de la conversión con `docwen_info` y el parámetro `capabilityId`. Si no está disponible `validate.docx` o la opción `proofread` de la conversión elegida, actualice DocWen antes de usarla. Estas opciones no se aplican a las exportaciones de hojas de cálculo.

Las conversiones disponibles dependen de tu instalación de DocWen. El plugin comprueba las funciones que DocWen declara disponibles antes de iniciar una tarea. Para conocer los campos de entrada y las protecciones de escritura, consulta los [detalles técnicos (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Desarrollo local

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Usa `openclaw-config.example.json5` como modelo de estructura para la configuración. Consulta la [documentación de pruebas y verificación de paquetes (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) para conocer la cobertura de pruebas y las comprobaciones con una versión empaquetada de DocWen.

## Versiones publicadas

Instala una versión del plugin desde la [página de GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). Para compilar, probar, verificar y publicar una versión, consulta la [guía de publicación para responsables del proyecto (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). Instalar este plugin nunca instala ni actualiza DocWen.

Para ver cómo se organizan los archivos de código fuente, consulta los [detalles técnicos (en inglés)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Ayuda y comentarios

Use [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) para consultas, errores y sugerencias. Comunique los asuntos delicados y las posibles vulnerabilidades únicamente mediante el [formulario privado](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Solo el propietario del repositorio y los colaboradores invitados pueden enviar pull requests.
