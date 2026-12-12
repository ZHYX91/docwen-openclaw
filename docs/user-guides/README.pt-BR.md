# DocWen para OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Use o DocWen pelo OpenClaw para revisar documentos, converter arquivos e trabalhar com PDFs e planilhas. Os arquivos ficam no computador que executa seu Gateway do OpenClaw. O plugin os processa localmente usando o DocWen instalado nesse computador.

Instale **DocWen 0.24.2 ou posterior** separadamente antes de usar este plugin. [Baixar o plugin](https://github.com/ZHYX91/docwen-openclaw/releases).

**Requisito do OpenClaw.** Use a versão `2026.10.5` do Gateway e da API de plugins.

## O que você pode fazer

- Verificar o formato de um arquivo e consultar as conversões disponíveis.
- Procurar problemas em Markdown sem alterar o original.
- Converter documentos, unir ou dividir PDFs e combinar planilhas ou imagens.

## Primeiros passos

1. **Instale o DocWen separadamente.** No computador com Windows x64 ou Ubuntu 24.04 x64 que executa seu Gateway, instale uma [versão compatível do DocWen](https://github.com/ZHYX91/docwen/releases) (0.24.2 ou posterior). Localize o caminho absoluto completo de `DocWenCLI.exe` no Windows ou de `DocWenCLI` no Linux. A instalação deste plugin **não** instala o DocWen.
2. **Instale o plugin do OpenClaw.** Baixe o arquivo `openclaw-docwen-X.Y.Z.tgz` correspondente na [página de versões do plugin](https://github.com/ZHYX91/docwen-openclaw/releases) e instale-o no computador do Gateway:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   Na instalação interativa, o OpenClaw pede que você revise os recursos do plugin.

3. **Informe ao plugin onde está o DocWen.** Defina `plugins.entries.docwen.config.binaryPath` com o caminho absoluto do executável DocWenCLI instalado no computador do Gateway.

   A versão 4 inicia no modo somente leitura, mesmo após a atualização ou com o perfil `full`. Para permitir apenas a conversão, defina `plugins.entries.docwen.config.writeTools` como `["docwen_convert"]`. As restrições do Gateway continuam valendo.

   Para usar o DocWen somente para leitura, adicione a `tools.deny` os nomes das ferramentas de escrita do [exemplo de configuração](../../openclaw-config.example.json5) e mantenha as entradas existentes. Se `docwen_info` não estiver disponível, consulte as [configurações de acesso às ferramentas (em inglês)](../technical-details.md#tool-access).

   Para liberar uma única ferramenta de escrita, como `docwen_convert`, retire a entrada correspondente da lista de bloqueio aplicada ao agente. Se o perfil excluir a ferramenta, use `alsoAllow` para incluí-la no perfil. Se também houver uma lista `allow` explícita em vigor, adicione a ferramenta a ela. Quando precisar das duas chaves, use escopos distintos.

4. **Teste a conexão sem alterar arquivos.** Peça ao OpenClaw para executar `docwen_info` e verificar se o DocWen está pronto. Depois, use `docwen_inspect` para examinar um arquivo, `docwen_resources` para encontrar um formato ou modelo, ou `docwen_validate_markdown` para revisar Markdown. Quando quiser converter um arquivo, permita a ferramenta correspondente e escolha a pasta de saída.

As conversões usam caminhos absolutos no computador do Gateway. Escolha uma nova pasta de saída para cada operação. As pastas existentes e os arquivos de entrada são preservados. Se o resultado de uma escrita for incerto, o plugin não tentará executá-la de novo automaticamente. Consulte os [exemplos](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.pt-BR.md) para tarefas comuns e a [referência de configuração (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) para os ajustes.

No Linux, se o plugin informar que o sistema de arquivos de saída não é compatível, escolha uma pasta em um sistema de arquivos nativo do Linux. Isso pode acontecer com unidades do Windows montadas no WSL.

`docwen_info` sem argumentos mostra o estado do DocWen, os formatos de saída do plugin e um resumo das capacidades anunciadas pelo DocWen Core, com ID, operação e disponibilidade. Para consultar as entradas e opções de uma capacidade, informe seu ID exato em `capabilityId`. Para realizar uma operação, escolha uma ferramenta registrada que o agente atual do OpenClaw tenha permissão para usar e siga os parâmetros de entrada dela.

**Imagens em Markdown:** Antes de converter Markdown para Word, chame `docwen_info` com `{"capabilityId":"convert.markdown_source.to_docx"}` para conferir a disponibilidade e as opções da capacidade. Envie o Markdown como documento `source` e cada imagem referenciada separadamente como `linked_resource`, com `logicalPath` correspondente ao caminho escrito no Markdown. Todos os arquivos devem estar no computador Gateway; o plugin não procura imagens em pastas vizinhas. Só use `keepImages`, `ocr` ou `ocrLanguage` quando a capacidade selecionada oferecer essas opções.

`docwen_validate_markdown` mostra quantos problemas foram encontrados por regra. Para revisar o Markdown novamente e salvar um relatório detalhado em JSON, execute `DocWenCLI validate input.md --report report.json` em um terminal no computador do Gateway. Essa revisão usa as configurações locais do DocWen. As regras e opções para ignorar trechos escolhidas no OpenClaw só valem para a chamada anterior. Para selecionar a correção de símbolos, adicione `--check symbol`. Se o terminal não encontrar `DocWenCLI`, use o caminho completo do executável configurado em `binaryPath`. No Windows PowerShell, coloque `&` antes do caminho do executável entre aspas.

## Como funciona

O OpenClaw chama o executável local do DocWen. Examinar um arquivo o mantém intacto. Para converter ou combinar arquivos, escolha uma pasta de saída. O plugin verifica os resultados antes de salvá-los e não repete automaticamente uma escrita cujo resultado seja incerto.

Os caminhos devem apontar para arquivos **no computador do Gateway**, e não em outro dispositivo conectado ao OpenClaw. Consulte os [detalhes técnicos e de segurança (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) para conhecer as regras exatas de entrada, o comportamento de cancelamento e os estados de recuperação.

## Ferramentas

| Ferramenta                    | O que faz                                                      | Acesso a arquivos |
| ----------------------------- | -------------------------------------------------------------- | ----------------- |
| `docwen_info`                 | Verificar a instalação do DocWen e os recursos disponíveis     | Somente leitura   |
| `docwen_inspect`              | Identificar o formato de um arquivo e as ações disponíveis     | Somente leitura   |
| `docwen_resources`            | Consultar formatos, modelos e esquemas de numeração            | Somente leitura   |
| `docwen_validate_markdown`    | Verificar Markdown e contar ocorrências por regra              | Somente leitura   |
| `docwen_convert`              | Converter arquivos para o formato escolhido                    | Grava resultados  |
| `docwen_validate_docx`        | Verificar um DOCX existente e salvar uma cópia com comentários | Grava resultados  |
| `docwen_number_markdown`      | Adicionar ou remover a numeração dos títulos Markdown          | Grava resultados  |
| `docwen_merge_pdfs`           | Unir PDFs na ordem informada                                   | Grava resultados  |
| `docwen_split_pdf`            | Salvar as páginas selecionadas e as restantes em dois PDFs     | Grava resultados  |
| `docwen_merge_tables`         | Combinar planilhas                                             | Grava resultados  |
| `docwen_merge_images_to_tiff` | Combinar imagens em um TIFF                                    | Grava resultados  |

Para anotar um arquivo Word existente, permita `docwen_validate_docx` e escolha um `outputDir` separado. O original é preservado; `output.preferred_artifact` aponta para a cópia comentada. Para Markdown → DOCX, o objeto opcional `docwen_convert.proofread` aceita `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` e `enableSensitiveWord`. As regras omitidas usam os padrões do DocWen instalado. Apenas o documento Word gerado é verificado. Confira `validate.docx` na lista de capacidades e consulte as opções da conversão com `docwen_info` e o parâmetro `capabilityId`. Se `validate.docx` ou a opção `proofread` da conversão escolhida não estiver disponível, atualize o DocWen antes de usá-la. Essas opções não se aplicam à exportação de planilhas.

As conversões disponíveis dependem da sua instalação do DocWen. O plugin verifica os recursos que o DocWen informa estar disponíveis antes de iniciar uma tarefa. Para conhecer os campos de entrada e as proteções de escrita, consulte os [detalhes técnicos (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Desenvolvimento local

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Use `openclaw-config.example.json5` como modelo da estrutura de configuração. A [documentação de testes e verificação de pacotes (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) descreve a cobertura dos testes e as verificações com uma versão empacotada do DocWen.

## Versões publicadas

Instale uma versão do plugin pela [página do GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). Para compilar, testar, verificar e publicar uma versão, consulte o [guia de publicação para responsáveis pelo projeto (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). A instalação deste plugin nunca instala nem atualiza o DocWen.

Para ver como os arquivos de código-fonte estão organizados, consulte os [detalhes técnicos (em inglês)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Ajuda e sugestões

Use [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) para dúvidas, relatos de erros e sugestões. Informe assuntos sensíveis e possíveis vulnerabilidades apenas pelo [formulário privado](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Somente o proprietário do repositório e colaboradores convidados podem enviar pull requests.
