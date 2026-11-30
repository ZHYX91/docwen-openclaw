# Exemplos de uso

Use caminhos absolutos no computador que executa o Gateway. Verifique o DocWen com `docwen_info` e habilite `docwen_convert` antes de gravar arquivos.

Com `language: "auto"`, as operações compatíveis usam o idioma de saída salvo no DocWen. O texto do documento mantém o idioma original.

## Converter Word em Markdown com imagens

Verifique o arquivo com `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Execute `docwen_convert` com uma nova pasta de saída. O documento Word original é preservado. Use `overwrite: true` apenas para substituir toda a pasta de saída existente.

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

## Converter Markdown e suas imagens vinculadas em Word

Confira em `docwen_info` se `convert.markdown_source.to_docx` está disponível. Se o Markdown contém um link para `assets/chart.png`, forneça os dois arquivos a `docwen_convert`.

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

`file` indica o local real do arquivo. `logicalPath` permite encontrar a imagem pelo link relativo. Informe cada imagem separadamente. Essa conversão incorpora as imagens fornecidas sem `keepImages`. Só acrescente opções de imagem ou OCR quando a operação oferecer suporte a elas.

Se o seu aplicativo já fornece um documento analisado e um plano de numeração, consulte a [referência técnica (em inglês)](../technical-details.md#tool-write-behavior).

## Encontrar os resultados e verificar a gravação

Abra os arquivos listados em `output.artifacts`. Ao mover o Markdown, mantenha as imagens e a estrutura de pastas. Se vários arquivos tiverem a mesma importância, `output.preferred_artifact` poderá ser `null`.

Se aparecerem `warning` e `published`, os arquivos já foram salvos. Se aparecer `unconfirmed`, verifique os caminhos de recuperação antes de repetir a operação ou excluir arquivos. Ao relatar um problema, compartilhe apenas `diagnostic_summary`. O resultado completo pode conter caminhos ou texto do documento.

Se `docwen_info` retornar `docwen_machine_host_unsupported` em um contêiner Linux, verifique se o processo do Gateway consegue ler as listas de processos filhos em `/proc`. Execute a conversão em um host compatível que permita essa leitura.
