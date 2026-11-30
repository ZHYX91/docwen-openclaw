# 使い方の例

Gateway が動作するコンピューター上の絶対パスを使います。`docwen_info` で DocWen を確認し、ファイルを書き出す前に `docwen_convert` を有効にしてください。

既定の `language: "auto"` では、対応する操作に DocWen で保存した出力言語が使われます。文書の本文は元の言語のままです。

## 画像を残して Word を Markdown に変換する

`docwen_inspect` でファイルを確認します。

```json
{ "file": "C:\\Documents\\report.docx" }
```

新しい出力フォルダーを指定して `docwen_convert` を実行します。元の Word ファイルはそのまま残ります。`overwrite: true` は、既存の出力フォルダーを中身ごと置き換える場合にだけ使います。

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

## Markdown とリンク先の画像を Word に変換する

`docwen_info` で `convert.markdown_source.to_docx` が使えることを確認します。Markdown が `assets/chart.png` を参照している場合は、両方のファイルを `docwen_convert` に渡します。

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

`file` はディスク上の実際のパスです。`logicalPath` は Markdown 内の相対リンクと対応させます。参照する画像は 1 枚ずつ指定してください。この変換では `keepImages` を指定しなくても画像が埋め込まれます。画像や OCR のオプションは、選んだ変換で対応している場合にだけ指定します。

解析済み文書と番号付けプランを渡す場合は、[技術リファレンス（英語）](../technical-details.md#tool-write-behavior)を参照してください。

## 出力ファイルと書き込み結果を確認する

保存したファイルは `output.artifacts` に一覧表示されます。Markdown を移動するときは、フォルダー構成を保ったまま画像も一緒に移動します。同等の出力が複数ある場合、`output.preferred_artifact` は `null` になることがあります。

`warning` と `published` が表示された場合、ファイルは保存済みです。`unconfirmed` の場合は、再実行や削除の前に、表示された復旧用のパスを確認してください。問題を報告するときに共有するのは `diagnostic_summary` だけにしてください。結果全体にはパスや文書の本文が含まれることがあります。

Linux コンテナーで `docwen_info` が `docwen_machine_host_unsupported` を返す場合は、Gateway のプロセスが `/proc` 内の子プロセス一覧を読み取れるか確認してください。読み取り可能な対応ホストで変換を実行します。
