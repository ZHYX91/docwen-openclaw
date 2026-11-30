# Ví dụ sử dụng

Dùng đường dẫn tuyệt đối trên máy chạy Gateway. Kiểm tra DocWen bằng `docwen_info` và bật `docwen_convert` trước khi ghi tệp.

Với `language: "auto"`, các thao tác hỗ trợ tùy chọn ngôn ngữ sẽ dùng ngôn ngữ đầu ra đã lưu trong DocWen. Nội dung tài liệu vẫn giữ nguyên ngôn ngữ gốc.

## Chuyển Word sang Markdown và giữ lại hình ảnh

Kiểm tra tệp bằng `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Chạy `docwen_convert` và chọn một thư mục đầu ra mới. Tệp Word gốc được giữ nguyên. Chỉ dùng `overwrite: true` nếu muốn thay thế toàn bộ thư mục đầu ra hiện có.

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

## Chuyển Markdown cùng các ảnh được liên kết sang Word

Dùng `docwen_info` để kiểm tra xem có `convert.markdown_source.to_docx` hay không. Nếu Markdown liên kết tới `assets/chart.png`, hãy cung cấp cả hai tệp cho `docwen_convert`.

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

`file` là vị trí thực tế của tệp, còn `logicalPath` dùng để khớp với liên kết tương đối trong tài liệu. Hãy liệt kê từng ảnh. Phép chuyển đổi này nhúng các ảnh đã cung cấp mà không cần `keepImages`. Chỉ truyền tùy chọn hình ảnh hoặc OCR khi thao tác đã chọn hỗ trợ chúng.

Nếu ứng dụng đã có tài liệu được phân tích cùng kế hoạch đánh số, hãy xem [tài liệu kỹ thuật bằng tiếng Anh](../technical-details.md#tool-write-behavior).

## Tìm tệp kết quả và kiểm tra trạng thái ghi

Các tệp đã lưu được liệt kê trong `output.artifacts`. Khi di chuyển tệp Markdown, hãy chuyển cả ảnh và giữ nguyên cấu trúc thư mục. Nếu có nhiều tệp kết quả ngang hàng, `output.preferred_artifact` có thể là `null`.

Khi thấy `warning` cùng với `published`, các tệp đã được lưu. Nếu thấy `unconfirmed`, hãy kiểm tra các đường dẫn khôi phục trước khi chạy lại hoặc xóa tệp. Khi báo lỗi, chỉ chia sẻ `diagnostic_summary`. Kết quả đầy đủ có thể chứa đường dẫn hoặc nội dung tài liệu.

Nếu `docwen_info` trả về `docwen_machine_host_unsupported` trong bộ chứa Linux, hãy kiểm tra xem tiến trình Gateway có đọc được danh sách tiến trình con trong `/proc` hay không. Hãy chạy lại phép chuyển đổi trên máy chủ được hỗ trợ và cho phép đọc các danh sách này.
