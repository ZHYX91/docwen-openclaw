# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

OpenClaw에서 DocWen으로 문서를 검사하고 파일을 변환하며 PDF와 스프레드시트를 처리할 수 있습니다. 파일은 OpenClaw Gateway가 실행되는 컴퓨터에 그대로 두고, 같은 컴퓨터에 설치된 DocWen으로 로컬에서 처리합니다.

이 플러그인을 사용하려면 **DocWen 0.24.2 이상**을 별도로 설치하세요. [플러그인 다운로드](https://github.com/ZHYX91/docwen-openclaw/releases).

**OpenClaw 버전 요구 사항.** Gateway 및 플러그인 API `2026.10.5`를 사용하세요.

## 할 수 있는 일

- 파일 형식과 변환 가능한 형식을 확인합니다.
- 원본을 수정하지 않고 Markdown의 문제를 검사합니다.
- 문서를 변환하고, PDF를 병합하거나 분할하고, 스프레드시트나 이미지를 합칩니다.

## 빠른 시작

1. **DocWen을 별도로 설치하세요.** Gateway가 실행되는 Windows x64 또는 Ubuntu 24.04 x64 컴퓨터에 호환되는 [DocWen 릴리스](https://github.com/ZHYX91/docwen/releases)(0.24.2 이상)를 설치합니다. Windows에서는 `DocWenCLI.exe`, Linux에서는 `DocWenCLI`의 전체 절대 경로를 확인하세요. 이 플러그인을 설치해도 DocWen이 **함께 설치되지는 않습니다**.
2. **OpenClaw 플러그인을 설치하세요.** [플러그인 릴리스 페이지](https://github.com/ZHYX91/docwen-openclaw/releases)에서 필요한 `openclaw-docwen-X.Y.Z.tgz` 파일을 내려받고, Gateway가 실행되는 컴퓨터에 설치합니다.

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   대화형으로 설치하면 OpenClaw에서 플러그인의 기능을 검토하라는 안내가 표시됩니다.

3. **플러그인에 DocWen 경로를 지정하세요.** `plugins.entries.docwen.config.binaryPath`에 Gateway가 실행되는 컴퓨터에 설치된 DocWenCLI 실행 파일의 절대 경로를 지정하세요.

   버전 4는 업그레이드 후에도 `full` 프로필에서도 기본적으로 읽기 전용입니다. 변환만 허용하려면 `plugins.entries.docwen.config.writeTools` 값을 `["docwen_convert"]`로 설정하세요. Gateway의 제한은 계속 적용됩니다.

   읽기 전용으로 쓰려면 [설정 예시](../../openclaw-config.example.json5)의 쓰기 도구 이름을 `tools.deny`에 추가하고 기존 항목은 유지하세요. `docwen_info`를 찾을 수 없다면 [도구 접근 설정(영어)](../technical-details.md#tool-access)을 참고하세요.

   `docwen_convert`처럼 쓰기 도구 하나를 켜려면 해당 에이전트에 적용되는 차단 목록에서 그 항목을 제거하세요. 프로필이 해당 도구를 제외한다면 `alsoAllow`로 프로필을 확장하세요. 명시적인 `allow` 목록도 적용된다면 그 목록에도 도구를 추가하세요. 두 키가 모두 필요하다면 서로 다른 설정 범위에 두세요.

4. **파일을 변경하지 않고 연결을 확인하세요.** OpenClaw에 `docwen_info`를 실행하도록 요청해 DocWen이 준비되었는지 확인합니다. 그런 다음 `docwen_inspect`로 파일을 검사하거나, `docwen_resources`로 형식이나 템플릿을 찾거나, `docwen_validate_markdown`으로 Markdown을 검사할 수 있습니다. 파일을 변환할 때는 해당 도구를 허용하고 출력 폴더를 선택하세요.

변환에는 Gateway 컴퓨터의 절대 경로를 사용합니다. 실행할 때마다 새 출력 폴더를 선택하세요. 기존 폴더와 입력 파일은 그대로 유지됩니다. 쓰기 결과를 확실히 알 수 없으면 플러그인은 자동으로 다시 시도하지 않습니다. 자주 사용하는 작업은 [사용 예제](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.ko-KR.md)를, 설정 항목은 [설정 참고 문서(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration)를 확인하세요.

Linux에서 출력 파일시스템을 지원하지 않는다는 메시지가 나오면 Linux 자체 파일시스템에 있는 폴더를 선택하세요. Windows 드라이브를 WSL에 마운트한 경우 이런 문제가 발생할 수 있습니다.

인수 없이 `docwen_info`를 실행하면 DocWen 상태, 플러그인이 제공하는 변환 대상 형식, DocWen Core가 공개하는 기능별 ID·작업·사용 가능 여부가 표시됩니다. 기능의 입력과 옵션을 확인하려면 정확한 ID를 `capabilityId`로 지정하세요. OpenClaw에서 작업을 실행할 때는 현재 에이전트에 허용된 등록 도구를 선택하고 해당 도구의 입력 항목을 따르세요.

**Markdown 이미지:** Markdown을 Word로 변환하기 전에 `docwen_info`에 `{"capabilityId":"convert.markdown_source.to_docx"}`를 전달해 기능을 사용할 수 있는지와 지원 옵션을 확인하세요. Markdown은 `source` 문서로, 각 참조 이미지는 별도의 `linked_resource`로 제공하고 `logicalPath`는 Markdown에 적힌 이미지 경로와 맞춰야 합니다. 실제 파일은 Gateway 컴퓨터에 있어야 하며 플러그인은 옆 폴더를 자동 검색하지 않습니다. `keepImages`, `ocr`, `ocrLanguage`는 선택한 기능에서 해당 옵션을 명시적으로 제공할 때만 지정하세요.

`docwen_validate_markdown`은 규칙별 문제 수를 보여 줍니다. Markdown을 다시 검사하고 자세한 JSON 보고서를 저장하려면 Gateway 컴퓨터의 터미널에서 `DocWenCLI validate input.md --report report.json`을 실행하세요. 이번 검사는 로컬 DocWen 설정을 사용합니다. OpenClaw에서 선택한 규칙과 건너뛰기 옵션은 이전 호출에만 적용됩니다. 기호 교정을 지정하려면 `--check symbol`을 추가하세요. 터미널에서 `DocWenCLI`를 찾을 수 없다면 `binaryPath`에 설정한 실행 파일의 전체 경로를 사용하세요. Windows PowerShell에서는 실행 파일 경로를 따옴표로 묶고 그 앞에 `&`를 붙이세요.

## 작동 방식

OpenClaw는 로컬 DocWen 실행 파일을 호출합니다. 파일을 검사할 때는 원본을 그대로 유지합니다. 파일을 변환하거나 합칠 때는 출력 폴더를 선택하세요. 플러그인은 결과를 검증한 뒤 저장하며 결과가 불확실한 쓰기를 자동으로 반복하지 않습니다.

경로는 OpenClaw에 연결된 다른 기기가 아니라 **Gateway 컴퓨터**의 파일을 가리켜야 합니다. 정확한 입력 규칙, 취소 시 동작, 복구 상태는 [기술 및 안전 세부 사항(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)을 확인하세요.

## 도구

| 도구                          | 기능                                              | 파일 접근 |
| ----------------------------- | ------------------------------------------------- | --------- |
| `docwen_info`                 | DocWen 설치 상태와 사용 가능한 기능 확인          | 읽기 전용 |
| `docwen_inspect`              | 파일 형식과 가능한 작업 확인                      | 읽기 전용 |
| `docwen_resources`            | 형식, 템플릿, 번호 매기기 방식 조회               | 읽기 전용 |
| `docwen_validate_markdown`    | Markdown을 검사하고 규칙별 문제 수 집계           | 읽기 전용 |
| `docwen_convert`              | 파일을 선택한 형식으로 변환                       | 결과 저장 |
| `docwen_validate_docx`        | 기존 DOCX를 교정하고 주석이 있는 사본 저장        | 결과 저장 |
| `docwen_number_markdown`      | Markdown 제목 번호 추가 또는 제거                 | 결과 저장 |
| `docwen_merge_pdfs`           | 지정한 순서대로 PDF 병합                          | 결과 저장 |
| `docwen_split_pdf`            | 선택한 페이지와 나머지 페이지를 별도의 PDF로 저장 | 결과 저장 |
| `docwen_merge_tables`         | 스프레드시트 합치기                               | 결과 저장 |
| `docwen_merge_images_to_tiff` | 여러 이미지를 하나의 TIFF로 합치기                | 결과 저장 |

기존 Word 파일에 교정 주석을 추가하려면 `docwen_validate_docx`를 허용하고 별도의 `outputDir`를 선택하세요. 원본은 보존되며 `output.preferred_artifact`가 주석이 있는 사본을 가리킵니다. Markdown → DOCX에서는 선택 사항인 `docwen_convert.proofread` 객체에 `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule`, `enableSensitiveWord`를 지정할 수 있습니다. 생략한 규칙은 설치된 DocWen의 기본값을 사용하며 생성된 Word 문서만 교정합니다. 기능 목록에서 `validate.docx`를 확인하고 `docwen_info`의 `capabilityId`로 선택한 변환의 옵션을 조회하세요. `validate.docx` 또는 선택한 변환의 `proofread` 옵션이 없으면 사용 전에 DocWen을 업데이트하세요. 이 옵션은 스프레드시트 내보내기에 적용되지 않습니다.

사용 가능한 변환은 설치된 DocWen에 따라 달라집니다. 플러그인은 작업을 시작하기 전에 DocWen이 제공하는 기능을 확인합니다. 입력 항목과 쓰기 작업의 보호 장치는 [기술 세부 사항(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)을 확인하세요.

## 로컬 개발

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

설정 구조는 `openclaw-config.example.json5`를 참고하세요. 테스트 범위와 배포 패키지로 설치한 DocWen을 대상으로 한 검증은 [테스트 및 패키지 검증(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance)을 확인하세요.

## 릴리스

[GitHub Releases 페이지](https://github.com/ZHYX91/docwen-openclaw/releases)에서 플러그인 릴리스를 설치하세요. 릴리스 빌드, 테스트, 검증, 배포 절차는 [유지보수자용 릴리스 가이드(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md)에 나와 있습니다. 이 플러그인을 설치해도 DocWen이 설치되거나 업그레이드되지는 않습니다.

소스 파일의 구성은 [기술 세부 사항(영어)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)을 확인하세요.

## 문의 및 제안

질문, 오류 신고, 제안은 [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose)에 올려 주세요. 민감한 사안이나 의심되는 취약점은 [비공개 신고 양식](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new)으로만 알려 주세요. 저장소 소유자와 초대받은 협업자만 풀 리퀘스트를 제출할 수 있습니다.
