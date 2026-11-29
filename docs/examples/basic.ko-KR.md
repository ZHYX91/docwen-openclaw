# 사용 예제

Gateway가 실행되는 컴퓨터의 절대 경로를 사용하세요. `docwen_info`로 DocWen을 확인하고 파일을 쓰기 전에 `docwen_convert`를 활성화하세요.

기본 설정인 `language: "auto"`에서는 언어 설정을 지원하는 작업에 DocWen에 저장된 출력 언어를 사용합니다. 문서 본문은 원래 언어로 유지됩니다.

## 이미지를 유지하면서 Word를 Markdown으로 변환하기

`docwen_inspect`로 파일을 확인하세요.

```json
{ "file": "C:\\Documents\\report.docx" }
```

새 출력 폴더를 지정한 뒤 `docwen_convert`를 실행하세요. 원본 Word 문서는 그대로 유지됩니다. 기존 출력 폴더와 그 내용을 모두 바꾸려는 경우에만 `overwrite: true`를 사용하세요.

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

## Markdown과 연결된 이미지를 Word로 변환하기

`docwen_info`에서 `convert.markdown_source.to_docx`를 사용할 수 있는지 확인하세요. Markdown에서 `assets/chart.png`를 참조한다면 두 파일을 모두 `docwen_convert`에 전달하세요.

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

`file`은 디스크에 있는 파일의 실제 경로입니다. `logicalPath`는 문서의 상대 링크와 일치해야 합니다. 참조하는 이미지를 하나씩 지정하세요. 이 변환은 `keepImages` 없이도 제공한 이미지를 삽입합니다. 이미지 또는 OCR 옵션은 선택한 변환에서 지원할 때만 사용하세요.

이미 분석한 문서와 번호 매기기 계획을 전달하는 경우 [기술 참고 문서(영어)](../technical-details.md#tool-write-behavior)를 확인하세요.

## 결과 파일과 저장 상태 확인하기

저장된 파일은 `output.artifacts`에서 확인할 수 있습니다. Markdown을 옮길 때는 폴더 구조를 유지한 채 이미지도 함께 옮기세요. 동등한 결과 파일이 여러 개면 `output.preferred_artifact`가 `null`일 수 있습니다.

`warning`과 `published`가 함께 표시되면 파일이 이미 저장된 상태입니다. `unconfirmed`가 표시되면 재실행하거나 파일을 삭제하기 전에 반환된 복구 경로를 확인하세요. 문제를 신고할 때는 `diagnostic_summary`만 공유하세요. 전체 결과에 파일 경로나 문서 내용이 포함될 수 있습니다.

Linux 컨테이너에서 `docwen_info`가 `docwen_machine_host_unsupported`를 반환하면 Gateway 프로세스가 `/proc`의 자식 프로세스 목록을 읽을 수 있는지 확인하세요. 이 목록을 읽을 수 있는 지원 호스트에서 변환을 실행하세요.
