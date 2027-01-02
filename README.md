# Penny Chart 4.2.1 for Mac (소스)

주식·코인 차트 프로그램의 Mac용 소스입니다. Tauri 2(Rust)와 JavaScript로 만들었습니다.

> **원작을 고친 비공식 버전입니다.** 원작은 코알라(dorytossy) 님의 [penny-chart-mac-source](https://github.com/koala-1234/penny-chart-mac-source)이고, 이 버전은 4.2.1(`fa42c17`)에서 시작했습니다. 원작자가 만들거나 보증한 버전이 아닙니다.
> 바꾼 것과 고친 버그는 [CHANGES.md](CHANGES.md)에 있습니다. 아래 설명은 원작 README에 이 버전의 내용을 더한 것입니다.
>
> **오픈소스 · AGPL-3.0.** 범위별 라이선스는 [LICENSING.md](LICENSING.md)에 있습니다.
> 이 버전은 `.dmg`를 나눠 주지 않습니다. 소스를 받아 직접 빌드합니다.

## 빌드 (Apple Silicon, macOS 13.3 이상)

준비물: Xcode 명령줄 도구(`xcode-select --install`), Rust(stable), Node.js 20 이상, `cargo install tauri-cli --locked`

```bash
export MACOSX_DEPLOYMENT_TARGET=13.3
node scripts/pack.cjs
cd src-tauri
cargo tauri build --config ../pack/tauri.pack.json
```

`Penny Chart.app`은 `src-tauri/target/release/bundle/macos/`에, `.dmg`는 `src-tauri/target/release/bundle/dmg/`에 생깁니다.

개발자가 아니라면 AI에게 점검과 빌드를 맡길 수 있습니다. 그대로 붙여 넣는 지시문은 [홈페이지](https://penny-chart.dorytossy.workers.dev/#open)에 있습니다.

## 이 버전을 쓸 때 알아둘 점

- 원작의 공식 `.dmg`를 덮어 설치하면 이 버전에서 고친 것이 사라집니다.
- 임시 서명으로 다시 빌드해 바꿔 넣으면 macOS가 키체인 접근을 다시 물을 수 있습니다. 답할 때까지 계정 동기화가 멈춥니다. 본인의 Apple 개발 인증서로 서명하면 처음 한 번만 물었습니다.
- 알람은 맥 알림, 디스코드, 아이폰 푸시 중에서 골라 받습니다. 원작의 디스코드 알람은 그대로 있습니다(설정의 "Discord로 알람 보내기"). 방법별 차이는 [CHANGES.md](CHANGES.md)의 표를 보세요.
- 맥과 아이폰을 둘 다 꺼도 오는 알람을 쓰려면 각자 알람 서버를 띄워야 합니다. 방법은 [아이폰 저장소의 `alarm-server` 폴더](https://github.com/ssjh6310-gif/penny-chart-ios-source/tree/main/alarm-server)에 있습니다. 서버 주소와 키는 `~/Library/Application Support/penny-chart-rust/alarm-server.json`에 `{"url":"https://…","key":"…"}`로 넣습니다. 이 파일이 없으면 서버 기능은 꺼져 있고, 나머지는 그대로 동작합니다.

## 처음 열 때

Apple 공증이 없는 임시 서명(ad-hoc)입니다. 내려받은 앱은 처음 열 때 막힙니다. 한 번 열어 본 뒤 **시스템 설정 > 개인정보 보호 및 보안**에서 "그래도 열기"를 누르세요. 직접 빌드한 앱은 그 Mac에서 바로 열립니다.

## 폴더

| 폴더 | 내용 |
|---|---|
| `src-tauri` | 앱 본체(창, 시세·증권사 연결, 저장, 보안). Mac 전용 코드는 `src/mac.rs`, `src/mac_text.rs` |
| `rust-core` | 계산과 자료 처리 |
| `renderer` | 화면 |
| `rust-host`, `*preload.cjs` | 화면과 앱을 잇는 코드 |
| `brokers` | 대신증권 연결용 파이썬 코드(Windows에서만 동작) |

## 애드온

지표와 보조창을 앱을 다시 빌드하지 않고 추가할 수 있습니다. 만드는 법은 [docs/ADDONS.md](docs/ADDONS.md), 예제는 `examples/addons`에 있습니다. 애드온 파일은 윈도우판과 같습니다.

## 알아두실 점

- 이동평균, RSI, MACD 같은 기본 지표만 들어 있습니다. 다른 지표는 Pine·JavaScript 코드나 애드온으로 추가합니다.
- 레이더 탭의 목록은 제작자가 운영하는 공개 주소(`renderer/signal-feed.mjs`)에서 받아 옵니다.
- 휴대폰 연결용 중계 서버 주소가 비어 있습니다. 직접 운영하는 서버가 있으면 `PENNY_RELAY_URL` 환경 변수를 넣고 빌드합니다.
- 앱 안 업데이트가 꺼져 있습니다(`update-config.json`). 새 버전은 `.dmg`를 다시 받아 바꿉니다.
- 화면 녹화 버튼은 Mac에서 동작하지 않습니다. macOS의 화면 녹화(Shift+Cmd+5)를 쓰세요.
- API 키는 들어 있지 않습니다. 앱 설정에서 각자 넣습니다.

## 라이선스

- 앱 코드: [AGPL-3.0](LICENSE). 누구나 쓰고, 고치고, 나눌 수 있습니다. 고친 앱을 나눠 주거나 웹 서비스로 운영하면 고친 소스도 AGPL-3.0으로 공개해야 합니다.
- 저작자 표시: 나눠 주거나 고쳐서 운영할 때 저작권 표시와 정보 화면의 "Based on Penny Chart" 한 줄을 남겨야 합니다. 자세한 내용은 [LICENSING.md](LICENSING.md)에 있습니다.
- `renderer/pine/libraries.mjs`에 담긴 Pine 라이브러리 원본 2개: MPL 2.0
- 차트 엔진(`renderer/vendor`, OpenAlgo Charts)과 TradingAgents에서 온 부분: Apache 2.0

그 밖의 타사 코드와 라이선스는 `NOTICE`와 `renderer/pine/THIRD-PARTY.md`에 있습니다.
