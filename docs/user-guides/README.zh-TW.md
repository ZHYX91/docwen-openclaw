# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

在 OpenClaw 中使用 **DocWen · 博文簡記** 檢查文件、轉換檔案，並處理 PDF 和試算表。博文簡記會在執行 OpenClaw Gateway 的電腦上就地處理檔案。

使用此外掛前，請先另外安裝 **DocWen 0.24.2 或更新版本**。[下載外掛](https://github.com/ZHYX91/docwen-openclaw/releases)。

**OpenClaw 版本要求。** 請使用 `2026.10.5` 版 Gateway 和外掛 API。

## 可以做什麼

- 查看檔案格式和可用的轉換方式。
- 檢查 Markdown 中的問題，不更動原始檔案。
- 轉換文件、合併或分割 PDF，以及合併試算表或圖片。

## 快速開始

1. **另外安裝 DocWen。** 在執行 Gateway 的 Windows x64 或 Ubuntu 24.04 x64 電腦上，安裝相容的 [DocWen 版本](https://github.com/ZHYX91/docwen/releases)（0.24.2 或更新版本）。找到 Windows 上 `DocWenCLI.exe` 或 Linux 上 `DocWenCLI` 的完整絕對路徑。安裝此外掛**不會同時安裝 DocWen**。
2. **安裝 OpenClaw 外掛。** 從[外掛發布頁面](https://github.com/ZHYX91/docwen-openclaw/releases)下載對應版本的 `openclaw-docwen-X.Y.Z.tgz`，然後在執行 Gateway 的電腦上安裝：

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   互動安裝時，OpenClaw 會請你檢視外掛能做什麼。

3. **設定 DocWen 的位置。** 將 `plugins.entries.docwen.config.binaryPath` 設為 Gateway 電腦上已安裝的 DocWenCLI 的絕對路徑。

   4.0 預設為唯讀，升級後或使用 `full` 設定時也一樣。若只允許轉換，請將 `plugins.entries.docwen.config.writeTools` 設為 `["docwen_convert"]`。Gateway 的權限限制仍然有效。

   若要以唯讀方式使用，請將[設定範例](../../openclaw-config.example.json5)中的寫入工具名稱加入 `tools.deny`，並保留原有項目。若找不到 `docwen_info`，請參閱[工具權限設定（英文）](../technical-details.md#tool-access)。

   若要開放單一寫入工具（例如 `docwen_convert`），先從該代理程式適用的拒絕清單移除該項目。如果工具受到 profile 限制，請用 `alsoAllow` 擴充 profile。如果代理程式還受明確的 `allow` 清單限制，也要將工具加入該清單。需要兩個鍵時，請分別設定在不同層。

4. **先檢查連線，不更動檔案。** 請 OpenClaw 執行 `docwen_info`，確認 DocWen 已就緒。接著可以用 `docwen_inspect` 檢查檔案，用 `docwen_resources` 尋找格式或範本，或用 `docwen_validate_markdown` 檢查 Markdown。需要轉換檔案時，再啟用對應工具並選擇輸出資料夾。

轉換工具需要 Gateway 電腦上的絕對路徑。每次選擇新的輸出資料夾，保留既有資料夾和輸入檔案。 無法確認寫入結果時，外掛不會自動重試。常見操作請見[使用範例](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.zh-TW.md)，設定說明請見[設定參考（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration)。

在 Linux 上，如果外掛提示輸出檔案系統不受支援，請改用 Linux 原生檔案系統中的資料夾。WSL 掛載的 Windows 磁碟可能出現這種情況。

執行不帶參數的 `docwen_info`，可查看 DocWen 的運作狀態、外掛支援的轉換目標，以及 DocWen Core 公布的各項功能的 ID、操作類型和可用狀態。若要查看某項功能的輸入和選項，請將正確的 ID 傳給 `capabilityId`。若要在 OpenClaw 中執行操作，請從目前代理程式獲准使用的已註冊工具中選擇，並依照該工具的輸入參數填寫。

**Markdown 裡的圖片：** 將 Markdown 轉成 Word 前，請呼叫 `docwen_info` 並傳入 `{"capabilityId":"convert.markdown_source.to_docx"}`，確認功能是否可用及支援哪些選項。將 Markdown 當成 `source` 文件，每張引用圖片分別以 `linked_resource` 提供，並讓 `logicalPath` 與原文中的圖片路徑對應。實體檔案必須位於 Gateway 電腦；外掛不會自動搜尋相鄰圖片。只有所選功能明確支援時才加入 `keepImages`、`ocr` 或 `ocrLanguage`，不要為一般圖片嵌入自行加上這些選項。

`docwen_validate_markdown` 會依規則統計問題數量。若要重新校對並儲存詳細的 JSON 報告，請在執行 Gateway 的電腦上開啟終端機，執行 `DocWenCLI validate input.md --report report.json`。這次校對依照本機 DocWen 的設定，先前在 OpenClaw 中選擇的規則與略過選項只對當次呼叫生效。要指定符號修正，可加上 `--check symbol`。如果終端機找不到 `DocWenCLI`，請使用 `binaryPath` 中設定的執行檔完整路徑。在 Windows PowerShell 中，請將路徑以引號括起，並在前面加上 `&`。

## 運作方式

OpenClaw 呼叫本機的 DocWen 執行檔。檢查檔案時會保留原始檔案。轉換或合併檔案時，請選擇輸出資料夾。外掛會在儲存前驗證結果，且不會自動重試結果不明的寫入。

路徑必須指向**執行 Gateway 的電腦**上的檔案，不能使用另一台連線至 OpenClaw 的裝置上的路徑。詳細的輸入規則、取消處理和復原狀態，請見[技術與安全說明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 工具

| 工具                          | 用途                                     | 檔案操作 |
| ----------------------------- | ---------------------------------------- | -------- |
| `docwen_info`                 | 檢查 DocWen 安裝情況和可用功能           | 唯讀     |
| `docwen_inspect`              | 辨識檔案格式和可用操作                   | 唯讀     |
| `docwen_resources`            | 瀏覽格式、範本和編號方案                 | 唯讀     |
| `docwen_validate_markdown`    | 檢查 Markdown 並依規則統計問題           | 唯讀     |
| `docwen_convert`              | 將檔案轉換為指定格式                     | 寫入結果 |
| `docwen_validate_docx`        | 校對現有 DOCX，儲存附批註的副本          | 寫入結果 |
| `docwen_number_markdown`      | 加入或移除 Markdown 標題編號             | 寫入結果 |
| `docwen_merge_pdfs`           | 依指定順序合併 PDF                       | 寫入結果 |
| `docwen_split_pdf`            | 將選取的頁面與剩餘頁面分別儲存為兩個 PDF | 寫入結果 |
| `docwen_merge_tables`         | 合併試算表                               | 寫入結果 |
| `docwen_merge_images_to_tiff` | 將圖片合併為一個 TIFF 檔案               | 寫入結果 |

需要為現有 Word 檔案加入校對批註時，允許 `docwen_validate_docx` 並選擇獨立的 `outputDir`。原檔保持不變，`output.preferred_artifact` 指向附批註的副本。Markdown → DOCX 匯出可透過 `docwen_convert.proofread` 傳入 `enableSymbolPairing`、`enableSymbolCorrection`、`enableTyposRule` 和 `enableSensitiveWord`；未傳入的規則使用已安裝 DocWen 的預設值。此時只校對產生的 Word 文件。從功能清單確認 `validate.docx` 是否可用，再以 `docwen_info` 的 `capabilityId` 查詢所選轉換的選項。若未提供 `validate.docx` 或所選轉換的 `proofread` 選項，請更新 DocWen 後再使用。這些選項不適用於試算表匯出。

可用的轉換功能取決於你安裝的 DocWen。外掛會在開始工作前檢查 DocWen 提供的功能。輸入欄位和寫入保護措施，請見[技術說明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 本機開發

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

請依照 `openclaw-config.example.json5` 中的結構填寫設定。測試涵蓋範圍和使用 DocWen 安裝套件進行驗證的方法，請見[測試與安裝套件驗證（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance)。

## 版本發布

從 [GitHub Releases 頁面](https://github.com/ZHYX91/docwen-openclaw/releases)下載並安裝外掛。建置、測試、驗證和發布流程，請見[維護者發布指南（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md)。安裝外掛不會安裝或更新 DocWen。

原始碼結構請見[技術說明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 意見與支援

請透過 [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) 提問、回報問題或提出建議。敏感事項和疑似漏洞僅透過 [GitHub 私密漏洞回報](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new) 提交。僅限儲存庫擁有者與受邀協作者提交 PR。
