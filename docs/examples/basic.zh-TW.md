# 常見用法

請使用 Gateway 電腦上的絕對路徑。先用 `docwen_info` 確認 DocWen 可用，並啟用 `docwen_convert` 才能寫入檔案。

預設的 `language: "auto"` 會在支援語言選項的操作中使用 DocWen 儲存的輸出語言，文件內文仍保留原本的語言。

## 將 Word 轉為 Markdown 並保留圖片

先用 `docwen_inspect` 檢查檔案。

```json
{ "file": "C:\\Documents\\report.docx" }
```

用 `docwen_convert` 將結果存到新的資料夾，原始 Word 檔案會保留。只有要取代整個既有輸出資料夾時，才設定 `overwrite: true`。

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

## 將 Markdown 和引用的圖片轉為 Word

用 `docwen_info` 確認有 `convert.markdown_source.to_docx`。如果 Markdown 引用 `assets/chart.png`，請把這兩個檔案都交給 `docwen_convert`。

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

`file` 是檔案在磁碟上的位置，`logicalPath` 則要對應文件內的相對連結。每張圖片都要分別列出。這個轉換方式會自動嵌入所提供的圖片，無須設定 `keepImages`；只有轉換功能支援時才傳入圖片或 OCR 選項。

如果應用程式已能提供解析後的文件和編號規劃，請參閱[技術參考（英文）](../technical-details.md#tool-write-behavior)。

## 取得結果與確認寫入狀態

從 `output.artifacts` 開啟儲存的檔案。移動 Markdown 時要一併保留圖片的資料夾結構。若多個檔案同等重要，`output.preferred_artifact` 可能為 `null`。

同時出現 `warning` 和 `published` 時，檔案已儲存。若為 `unconfirmed`，請先檢查回傳的復原路徑，再決定是否重試或刪除檔案。回報問題時只分享 `diagnostic_summary`，完整結果可能含有路徑或文件內容。

如果在 Linux 容器中執行 `docwen_info` 時出現 `docwen_machine_host_unsupported`，請確認 Gateway 行程能否讀取 `/proc` 下的子行程清單。請在能讀取這些資訊的受支援主機上再試一次。
