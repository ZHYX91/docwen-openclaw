# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Bạn có thể dùng DocWen từ OpenClaw để kiểm tra tài liệu, chuyển đổi tệp, xử lý PDF và bảng tính. Các tệp vẫn nằm trên máy tính chạy OpenClaw Gateway. Plugin dùng bản DocWen đã cài trên máy tính đó để xử lý tệp ngay tại máy.

Trước khi sử dụng plugin này, hãy cài riêng **DocWen 0.24.2 trở lên**. [Tải plugin](https://github.com/ZHYX91/docwen-openclaw/releases).

**Yêu cầu OpenClaw.** Dùng Gateway và API plugin phiên bản `2026.10.5`.

## Bạn có thể làm gì?

- Kiểm tra định dạng của tệp và xem có thể chuyển đổi sang những định dạng nào.
- Kiểm tra lỗi trong Markdown mà không sửa tệp gốc.
- Chuyển đổi tài liệu, gộp hoặc tách PDF, gộp bảng tính hoặc hình ảnh.

## Bắt đầu nhanh

1. **Cài DocWen riêng.** Trên máy tính Windows x64 hoặc Ubuntu 24.04 x64 đang chạy Gateway, hãy cài một [bản phát hành DocWen](https://github.com/ZHYX91/docwen/releases) tương thích (0.24.2 trở lên). Xác định đường dẫn tuyệt đối đầy đủ đến `DocWenCLI.exe` trên Windows hoặc `DocWenCLI` trên Linux. DocWen **không được cài kèm** plugin này.
2. **Cài plugin OpenClaw.** Tải tệp `openclaw-docwen-X.Y.Z.tgz` tương ứng từ [trang phát hành của plugin](https://github.com/ZHYX91/docwen-openclaw/releases) rồi cài trên máy tính chạy Gateway:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   Khi cài đặt tương tác, OpenClaw sẽ yêu cầu bạn xem lại các khả năng của plugin.

3. **Chỉ cho plugin biết vị trí DocWen.** Đặt `plugins.entries.docwen.config.binaryPath` thành đường dẫn tuyệt đối tới tệp thực thi DocWenCLI đã cài trên máy chạy Gateway.

   Phiên bản 4 mặc định chỉ cho phép đọc, kể cả sau khi nâng cấp hoặc khi dùng hồ sơ `full`. Để chỉ cho phép chuyển đổi, đặt `plugins.entries.docwen.config.writeTools` thành `["docwen_convert"]`. Các hạn chế của Gateway vẫn có hiệu lực.

   Để dùng DocWen ở chế độ chỉ đọc, hãy thêm tên các công cụ ghi trong [cấu hình mẫu](../../openclaw-config.example.json5) vào `tools.deny` và giữ lại các mục hiện có. Nếu không thấy `docwen_info`, hãy xem [cài đặt quyền truy cập công cụ (tiếng Anh)](../technical-details.md#tool-access).

   Để bật một công cụ ghi cụ thể như `docwen_convert`, hãy bỏ mục tương ứng khỏi danh sách chặn áp dụng cho tác nhân. Nếu hồ sơ loại trừ công cụ, hãy mở rộng hồ sơ bằng `alsoAllow`. Nếu còn có danh sách `allow` áp dụng cho tác nhân, hãy thêm công cụ vào danh sách đó. Khi cần cả hai khóa, hãy đặt chúng ở hai phạm vi cấu hình khác nhau.

4. **Kiểm tra kết nối mà không thay đổi tệp.** Yêu cầu OpenClaw chạy `docwen_info` để kiểm tra DocWen đã sẵn sàng chưa. Sau đó dùng `docwen_inspect` để kiểm tra một tệp, `docwen_resources` để tìm định dạng hoặc mẫu, hoặc `docwen_validate_markdown` để kiểm tra Markdown. Khi cần chuyển đổi tệp, hãy cho phép công cụ tương ứng và chọn thư mục đầu ra.

Tác vụ chuyển đổi dùng đường dẫn tuyệt đối trên máy Gateway. Mỗi lần chạy, hãy chọn thư mục đầu ra mới. Các thư mục hiện có và tệp đầu vào được giữ nguyên. Nếu chưa thể xác định thao tác ghi đã thành công hay chưa, plugin sẽ không tự động thử lại. Xem [các ví dụ](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.vi-VN.md) để biết cách thực hiện những tác vụ thường gặp và [tài liệu cấu hình (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) để biết các thiết lập.

Trên Linux, nếu plugin báo không hỗ trợ hệ thống tệp ở nơi lưu kết quả, hãy chọn một thư mục trên hệ thống tệp của Linux. Lỗi này có thể xảy ra với các ổ đĩa Windows được gắn vào WSL.

`docwen_info` không kèm tham số hiển thị trạng thái DocWen, các định dạng đích của plugin và danh sách tóm tắt các khả năng do DocWen Core công bố, gồm ID, thao tác và trạng thái khả dụng của từng khả năng. Để xem đầu vào và tùy chọn của một khả năng, truyền ID chính xác vào `capabilityId`. Để thực hiện thao tác, hãy chọn công cụ đã đăng ký mà tác nhân OpenClaw hiện tại được phép dùng và làm theo các tham số đầu vào của công cụ đó.

**Ảnh trong Markdown:** Trước khi chuyển Markdown sang Word, hãy gọi `docwen_info` với `{"capabilityId":"convert.markdown_source.to_docx"}` để kiểm tra khả năng đó có sẵn hay không và xem các tùy chọn. Cung cấp Markdown dưới dạng tài liệu `source`, còn mỗi ảnh được tham chiếu là một `linked_resource` riêng; `logicalPath` phải khớp đường dẫn viết trong Markdown. Tệp thật phải nằm trên máy Gateway; plugin không tự tìm ảnh trong thư mục lân cận. Chỉ thêm `keepImages`, `ocr` hoặc `ocrLanguage` nếu khả năng đã chọn thật sự hỗ trợ các tùy chọn đó.

`docwen_validate_markdown` hiển thị số vấn đề theo từng quy tắc. Để kiểm tra lại Markdown và lưu báo cáo JSON chi tiết, hãy chạy `DocWenCLI validate input.md --report report.json` trong cửa sổ dòng lệnh trên máy chạy Gateway. Lần kiểm tra này dùng cài đặt DocWen trên máy. Các quy tắc và tùy chọn bỏ qua đã chọn trong OpenClaw chỉ áp dụng cho lần gọi trước. Để chọn kiểm tra sửa ký hiệu, hãy thêm `--check symbol`. Nếu cửa sổ dòng lệnh không tìm thấy `DocWenCLI`, hãy dùng đường dẫn đầy đủ đến tệp thực thi đã đặt trong `binaryPath`. Trong Windows PowerShell, đặt `&` trước đường dẫn tệp thực thi đã đặt trong dấu ngoặc kép.

## Cách hoạt động

OpenClaw gọi tệp thực thi DocWen trên máy. Việc kiểm tra giữ nguyên tệp gốc. Khi chuyển đổi hoặc gộp tệp, hãy chọn thư mục đầu ra. Plugin kiểm tra kết quả trước khi lưu và không tự động lặp lại thao tác ghi khi chưa rõ kết quả.

Đường dẫn phải trỏ đến tệp trên **máy tính chạy Gateway**, không phải một thiết bị khác đang kết nối với OpenClaw. Xem [chi tiết kỹ thuật và an toàn (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) để biết chính xác các quy tắc đầu vào, cách xử lý khi hủy và các trạng thái khôi phục.

## Công cụ

| Công cụ                       | Chức năng                                                    | Truy cập tệp |
| ----------------------------- | ------------------------------------------------------------ | ------------ |
| `docwen_info`                 | Kiểm tra bản cài DocWen và các tính năng có thể dùng         | Chỉ đọc      |
| `docwen_inspect`              | Xác định định dạng tệp và các thao tác có thể thực hiện      | Chỉ đọc      |
| `docwen_resources`            | Tra cứu định dạng, mẫu và kiểu đánh số                       | Chỉ đọc      |
| `docwen_validate_markdown`    | Kiểm tra Markdown và đếm lỗi theo quy tắc                    | Chỉ đọc      |
| `docwen_convert`              | Chuyển đổi tệp sang định dạng đã chọn                        | Ghi kết quả  |
| `docwen_validate_docx`        | Kiểm tra DOCX hiện có và lưu bản sao có chú thích            | Ghi kết quả  |
| `docwen_number_markdown`      | Thêm hoặc xóa số thứ tự của tiêu đề Markdown                 | Ghi kết quả  |
| `docwen_merge_pdfs`           | Gộp các tệp PDF theo thứ tự được chỉ định                    | Ghi kết quả  |
| `docwen_split_pdf`            | Lưu các trang đã chọn và các trang còn lại thành hai tệp PDF | Ghi kết quả  |
| `docwen_merge_tables`         | Gộp bảng tính                                                | Ghi kết quả  |
| `docwen_merge_images_to_tiff` | Gộp hình ảnh thành một tệp TIFF                              | Ghi kết quả  |

Để thêm chú thích hiệu đính vào tệp Word hiện có, cho phép `docwen_validate_docx` và chọn `outputDir` riêng. Tệp gốc được giữ nguyên; `output.preferred_artifact` trỏ tới bản sao có chú thích. Với Markdown → DOCX, đối tượng tùy chọn `docwen_convert.proofread` nhận `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` và `enableSensitiveWord`. Quy tắc bị bỏ qua dùng mặc định của DocWen đã cài; chỉ tài liệu Word được tạo mới được kiểm tra. Kiểm tra `validate.docx` trong danh sách khả năng và dùng `capabilityId` với `docwen_info` để xem tùy chọn của phép chuyển đổi. Nếu thiếu `validate.docx` hoặc tùy chọn `proofread` của phép chuyển đổi đã chọn, hãy cập nhật DocWen trước khi dùng. Các tùy chọn này không áp dụng cho xuất bảng tính.

Các phép chuyển đổi có thể dùng phụ thuộc vào bản DocWen đã cài. Plugin kiểm tra những tính năng mà bản cài đó cung cấp trước khi bắt đầu tác vụ. Xem [chi tiết kỹ thuật (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) để biết các trường đầu vào và biện pháp bảo vệ khi ghi.

## Phát triển cục bộ

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Dùng `openclaw-config.example.json5` làm mẫu cho cấu trúc cấu hình. Xem [kiểm thử và kiểm tra gói phát hành (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) để biết phạm vi kiểm thử và các bước kiểm tra với gói phát hành DocWen.

## Bản phát hành

Cài bản phát hành của plugin từ [trang GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). Để biết cách xây dựng, kiểm thử, xác minh và phát hành một phiên bản, hãy xem [hướng dẫn phát hành dành cho người bảo trì (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). Việc cài plugin này không cài đặt hoặc nâng cấp DocWen.

Xem [chi tiết kỹ thuật (tiếng Anh)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) để biết cách tổ chức các tệp mã nguồn.

## Hỗ trợ và góp ý

Dùng [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) để đặt câu hỏi, báo lỗi và góp ý. Chỉ gửi thông tin nhạy cảm hoặc báo cáo lỗ hổng nghi ngờ qua [biểu mẫu riêng tư](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Chỉ chủ sở hữu kho mã và cộng tác viên được mời mới được gửi pull request.
