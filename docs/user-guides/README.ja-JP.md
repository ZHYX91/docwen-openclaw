# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

OpenClaw から DocWen を使って、文書のチェック、ファイルの変換、PDF やスプレッドシートの処理を行えます。ファイルは OpenClaw Gateway が動作するコンピューター上に置いたまま、そのコンピューターにインストールされた DocWen でローカル処理します。

このプラグインを使う前に、**DocWen 0.24.2 以降**を別途インストールしてください。[プラグインをダウンロード](https://github.com/ZHYX91/docwen-openclaw/releases)。

**OpenClaw の必要バージョン。** Gateway とプラグイン API は `2026.10.5` を使用してください。

## できること

- ファイル形式を調べ、変換できる形式を確認する。
- 元のファイルを変更せずに Markdown の問題をチェックする。
- 文書を変換する、PDF を結合・分割する、スプレッドシートや画像をまとめる。

## はじめに

1. **DocWen を別途インストールします。** Gateway が動作する Windows x64 または Ubuntu 24.04 x64 のコンピューターに、対応する [DocWen リリース](https://github.com/ZHYX91/docwen/releases)（0.24.2 以降）をインストールしてください。Windows では `DocWenCLI.exe`、Linux では `DocWenCLI` の絶対パスを確認します。このプラグインをインストールしても、DocWen は**インストールされません**。
2. **OpenClaw プラグインをインストールします。** [プラグインのリリースページ](https://github.com/ZHYX91/docwen-openclaw/releases)から該当する `openclaw-docwen-X.Y.Z.tgz` をダウンロードし、Gateway が動作するコンピューターでインストールします。

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   対話形式でインストールすると、OpenClaw によるプラグインの機能確認が表示されます。

3. **DocWen の場所を指定します。** `plugins.entries.docwen.config.binaryPath` に、Gateway が動作するコンピューターにインストールした DocWenCLI の絶対パスを指定します。

   バージョン 4 は、アップグレード後も `full` プロファイルでも、既定では読み取り専用です。変換のみを許可するには `plugins.entries.docwen.config.writeTools` を `["docwen_convert"]` に設定します。Gateway の制限も引き続き適用されます。

   読み取り専用にするには、[設定例](../../openclaw-config.example.json5)の書き込みツール名を `tools.deny` に追加し、既存の項目も残してください。`docwen_info` が見つからない場合は、[ツールのアクセス設定（英語）](../technical-details.md#tool-access)を参照してください。

   `docwen_convert` などの書き込みツールを一つだけ有効にするには、エージェントに適用される拒否リストからその項目を削除します。プロファイルで除外されている場合は、`alsoAllow` を使ってプロファイルに追加します。明示的な `allow` リストも適用される場合は、そちらにも追加してください。両方のキーが必要な場合は別々の設定範囲で使います。

4. **ファイルを変更せずに接続を確認します。** OpenClaw に `docwen_info` の実行を依頼し、DocWen が使える状態か確認してください。次に、`docwen_inspect` でファイルを調べる、`docwen_resources` で形式やテンプレートを探す、`docwen_validate_markdown` で Markdown をチェックするといった操作を試せます。ファイルを変換するときは、必要なツールを許可して出力フォルダーを選びます。

変換には Gateway コンピューター上の絶対パスを使用します。実行ごとに新しい出力フォルダーを選んでください。既存のフォルダーと入力ファイルは保持されます。 書き込みが成功したかどうか判断できない場合、プラグインは自動で再試行しません。よく使う操作は[使用例](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.ja-JP.md)、設定項目は[設定リファレンス（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration)を参照してください。

Linux で出力先のファイルシステムが未対応と表示された場合は、Linux ネイティブのファイルシステム上にあるフォルダーを選んでください。Windows のドライブを WSL にマウントしている場合などに、この問題が起きることがあります。

引数なしの `docwen_info` は、DocWen の状態、プラグインの変換先形式、DocWen Core が公開する各機能の ID・操作・利用可否を表示します。機能の入力やオプションを確認するには、正確な ID を `capabilityId` に指定します。OpenClaw で操作を実行するときは、現在のエージェントに許可されている登録済みツールを選び、そのツールの入力項目に従ってください。

**Markdown の画像：** Markdown → Word では、まず `docwen_info` に `{"capabilityId":"convert.markdown_source.to_docx"}` を指定し、機能が使えるかと対応オプションを確認してください。Markdown を `source` 文書として、参照する画像をそれぞれ `linked_resource` として渡し、`logicalPath` を本文に書かれた画像パスと一致させます。実ファイルは Gateway のコンピューター上に必要で、隣接フォルダーは自動検索されません。`keepImages`、`ocr`、`ocrLanguage` は、選んだ機能が明示的に対応する場合だけ指定してください。

`docwen_validate_markdown` はルールごとの指摘件数を表示します。Markdown を再チェックして詳しい JSON レポートを保存するには、Gateway が動作するコンピューターのターミナルで `DocWenCLI validate input.md --report report.json` を実行します。このチェックにはローカルの DocWen 設定が使われます。OpenClaw で指定したルールや除外設定は、先ほどの呼び出しにのみ適用されます。記号の修正を指定するには `--check symbol` を追加します。`DocWenCLI` が見つからない場合は、`binaryPath` に設定した実行ファイルのフルパスを使ってください。Windows PowerShell では、引用符で囲んだ実行ファイルのパスの前に `&` を付けます。

## 仕組み

OpenClaw はローカルの DocWen 実行ファイルを呼び出します。ファイルをチェックしても元のファイルは変わりません。変換や結合では出力フォルダーを指定します。プラグインは結果を検証してから保存し、結果を確認できなかった書き込みを自動で繰り返すことはありません。

パスには、OpenClaw に接続している別の端末ではなく、**Gateway が動作するコンピューター**上のファイルを指定してください。入力値の詳しいルール、キャンセル時の動作、復旧時の状態については、[技術仕様と安全性の詳細（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)を参照してください。

## ツール

| ツール                        | 機能                                             | ファイル操作   |
| ----------------------------- | ------------------------------------------------ | -------------- |
| `docwen_info`                 | DocWen のインストール状態と利用できる機能を確認  | 読み取り専用   |
| `docwen_inspect`              | ファイル形式と利用できる操作を確認               | 読み取り専用   |
| `docwen_resources`            | 形式、テンプレート、番号付け方式を参照           | 読み取り専用   |
| `docwen_validate_markdown`    | Markdown を校正し、ルールごとの指摘件数を表示    | 読み取り専用   |
| `docwen_convert`              | ファイルを指定した形式に変換                     | 結果を書き込む |
| `docwen_validate_docx`        | 既存の DOCX を校正し、コメント付きのコピーを保存 | 結果を書き込む |
| `docwen_number_markdown`      | Markdown の見出し番号を追加・削除                | 結果を書き込む |
| `docwen_merge_pdfs`           | 指定した順序で PDF を結合                        | 結果を書き込む |
| `docwen_split_pdf`            | 選択したページと残りのページを別々の PDF に保存  | 結果を書き込む |
| `docwen_merge_tables`         | スプレッドシートを結合                           | 結果を書き込む |
| `docwen_merge_images_to_tiff` | 複数の画像を 1 つの TIFF に結合                  | 結果を書き込む |

既存の Word ファイルに校正コメントを付けるには、`docwen_validate_docx` を許可し、別の `outputDir` を指定します。元ファイルは保持され、`output.preferred_artifact` がコメント付きコピーを示します。Markdown → DOCX では、省略可能な `docwen_convert.proofread` オブジェクトに `enableSymbolPairing`、`enableSymbolCorrection`、`enableTyposRule`、`enableSensitiveWord` を指定できます。省略したルールにはインストール済み DocWen の既定値を使い、生成された Word 文書だけを校正します。機能一覧で `validate.docx` を確認し、変換のオプションは `docwen_info` の `capabilityId` で調べます。`validate.docx` または選択した変換の `proofread` がなければ、使用前に DocWen を更新してください。これらのオプションは表計算への書き出しには使えません。

利用できる変換は、インストールされている DocWen によって異なります。プラグインは、DocWen が提供する機能を確認してから処理を開始します。入力項目と書き込み時の安全対策については、[技術仕様（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)を参照してください。

## ローカルでの開発

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

設定の構造は `openclaw-config.example.json5` を参考にしてください。テストの対象範囲と、配布パッケージ版 DocWen を使った検証については、[テストとパッケージ検証（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance)を参照してください。

## リリース

[GitHub Releases ページ](https://github.com/ZHYX91/docwen-openclaw/releases)からプラグインのリリースをインストールできます。リリースのビルド、テスト、検証、公開の手順は、[メンテナー向けリリースガイド（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md)を参照してください。このプラグインのインストールによって DocWen がインストールまたは更新されることはありません。

ソースファイルの構成については、[技術仕様（英語）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)を参照してください。

## お問い合わせ

質問、不具合の報告、提案には [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) をご利用ください。機密事項や脆弱性の疑いは[非公開の報告フォーム](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new)からのみご連絡ください。プルリクエストを提出できるのはリポジトリの所有者と招待された共同作業者のみです。
