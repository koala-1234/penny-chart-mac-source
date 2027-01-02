# 원작 4.2.1에서 바꾼 것

2027-01-01 ~ 2027-01-02에 고쳤습니다. 원작 `fa42c17`과 비교한 내용이고, 조사와 수정은 Claude Code로 했습니다.
"이슈"는 원작 저장소에 이미 올린 제보 번호입니다([1](https://github.com/koala-1234/penny-chart-mac-source/issues/1), [2](https://github.com/koala-1234/penny-chart-mac-source/issues/2), [3](https://github.com/koala-1234/penny-chart-mac-source/issues/3)). "새로 찾음"은 아직 제보하지 않은 것입니다.

## 원작과 가장 다른 점: 알람이 오는 길

원작 맥판은 차트 알람을 맥 알림으로 보여 주고, 밖에서 받으려면 디스코드 웹훅이나 휴대폰 연결용 중계 서버를 씁니다. 모두 맥 앱이 켜져 있어야 합니다. 이 버전은 **개인 알람 서버와 아이폰 푸시**를 더했습니다. **디스코드는 없애지 않았고, 원하면 그대로 쓸 수 있습니다.**

| 받는 방법 | 맥 앱이 꺼져 있어도 | 필요한 것 | 원작에 있었나 |
|---|---|---|---|
| 맥 알림 | 아니요 | 없음 | 있음 |
| 디스코드 (맥 앱이 보냄) | 아니요 | 디스코드 웹훅. 설정의 "Discord로 알람 보내기" | 있음, 그대로 둠 |
| 아이폰 푸시 (알람 서버가 보냄) | 예 | 알람 서버, 아이폰 앱, 유료 애플 개발자 계정 | 새로 넣음 |
| 디스코드 (알람 서버가 보냄) | 예 | 알람 서버, 디스코드 웹훅. 애플 계정은 필요 없음 | 새로 넣음 |

- 처음 상태에서는 알람 서버와 디스코드가 모두 꺼져 있습니다. 필요한 것만 켜면 됩니다.
- 디스코드를 맥 앱과 알람 서버 양쪽에 켜면 같은 알람이 두 번 올 수 있습니다. 한쪽만 켜세요.
- 서버를 띄우는 방법은 [아이폰 저장소의 `alarm-server` 폴더](https://github.com/ssjh6310-gif/penny-chart-ios-source/tree/main/alarm-server)에 있습니다.

## 새로 넣은 기능

- **앱 자체 알람**: 보고 있지 않은 탭이나 종목의 가격·수평선·박스 알람도 울립니다. (`renderer/tab-alerts.mjs`)
- **차트에서 알람 고치기**: 알람 선이나 이름표를 누르면 수정, 켜기·끄기, 삭제 메뉴가 나옵니다. (`renderer/alert-menu.mjs`)
- **AI로 알람 다루기**: AI가 알람을 보고, 만들고, 고치고, 지울 수 있습니다. (`renderer/alarm-tools.mjs`, `mcp_tools.json`)
- **맥과 아이폰 알람 맞추기**: 만들기, 끄기, 삭제, 울림이 두 기기에서 같아집니다. 개인 알람 서버를 띄우면 둘 다 꺼져 있어도 폰으로 푸시가 옵니다. (`renderer/alarm-link.mjs`, `renderer/account-sync.mjs`, `account_sync.rs`)
- **창 자리 기억**: 메인 창이 마지막 크기와 위치로 열립니다. (`window_manager.rs`)

## 원작에 있는 버그를 고친 것

### 시세와 연결
| 문제 | 원인 | 고친 곳 | 이슈 |
|---|---|---|---|
| 코스닥 일부 종목(247540, 263750, 214150)이 2024년 7월에 멈춘 가격으로 나옴 | 야후가 `.KS`로도 옛 가격을 내주는데 먼저 응답한 쪽을 씀 | `free_engine.rs` `yahoo_symbol`: 더 최근에 거래된 쪽을 씀 | 새로 찾음 |
| OpenDART 연결 확인이 항상 `fetch failed` | 서버가 rustls가 지원하지 않는 암호 방식만 받음 | `rust-core/src/http.rs`: 이 주소만 시스템 TLS 사용 | 1 |
| 상장폐지된 코인이 하나 있으면 코인 시세가 전부 멈춤 | 거래소가 목록 전체를 거절함 | `crypto_backend.rs` `quotes()` | 3 |
| 관심종목 코인이 51번째부터 가격이 없음 | 앞의 50개만 물음 | `renderer/watch-table.mjs` | 3 |

### 화면 (맥의 WebKit에서)
| 문제 | 고친 곳 | 이슈 |
|---|---|---|
| 가격축을 우클릭하면 메뉴가 차트 칸 경계에서 잘림 | `renderer/context-reset.mjs` | 새로 찾음 |
| 화면을 위아래로 나누면(2x1, 2x2) 아래 고정 버튼이 그리기 도구를 전부 가림. 맥만의 문제는 아님 | `renderer/engine-compact.css` | 새로 찾음 |
| 트랙패드로 오므리고 벌려도 차트 확대가 거의 되지 않음 | `rust-host/shim.js` | 새로 찾음 |
| 알림을 만든 뒤 알림 목록이 짧게 줄어든 채로 남음 | `renderer/popout.mjs`, `engine-compact.css` | 새로 찾음 |
| 보조지표 창이 차트 칸 경계에서 잘림 | `renderer/indicator-dropdown.mjs` | 2 |
| 색 팔레트가 설정 창 뒤에 열려 보이지 않음 | `renderer/popout.mjs` | 2 |
| 과거 AI 대화를 열면 몇 초 뒤 사라짐 | `renderer/ai-panel.mjs`, `penny-assistant.mjs` | 2 |
| 스크리너 상자가 오른쪽으로 20px 밀림 | `renderer/screener-filter-ui.css` | 3 |

### 맥 동작
| 문제 | 고친 곳 | 이슈 |
|---|---|---|
| 소셜 새 글 알림이 울리지 않음 | `renderer/social-board.mjs` | 3 |
| 알림에 소리가 없음 | `background.rs` | 3 |
| 다른 창이 떠 있으면 Dock 아이콘으로 숨은 메인 창을 열 수 없음 | `main.rs`, `background.rs` | 새로 찾음 |
| 떼어 낸 설정·알림 창이 Cmd+W로 닫히지 않음 | `renderer/popout.mjs` | 새로 찾음 |
| PowerShell, 탐색기, 트레이, Ctrl 같은 윈도우 안내가 나옴. 맥에서 동작하지 않는 받아쓰기 버튼이 보임 | `i18n.mjs`, `main_locale.rs`, `judge-panel.mjs`, `ai-attach.mjs` | 새로 찾음 |

### 알람과 동기화
| 문제 | 고친 곳 | 이슈 |
|---|---|---|
| 보고 있지 않은 차트의 알림이 울리지 않음 | `renderer/tab-alerts.mjs` (새 파일) | 3 |

## 차트 엔진(OpenAlgo Charts)에서 바꾼 것

- `renderer/vendor/openalgo-charts.mjs`: 그림에 건 알람은 이름표를 눌러야만 반응합니다(선을 옮기는 것을 막지 않으려고). 알람 선의 화면 위치를 알 수 있게 했습니다. 끌어 옮긴 가격 알람은 가격축과 같은 자릿수로 반올림합니다.
- `renderer/vendor/openalgo-charts.widget.mjs`: 봉 간격을 바꿔도 가격 알람이 차트에 남습니다.

## 알아둘 한계

- 주봉·월봉에 건 그림 알림이 휴대폰과 맞지 않는 문제(이슈 3)는 이 맥 소스가 아니라 아이폰 쪽에서 이름을 바꿔 읽도록 고쳤습니다.
- 지표에 건 알람은 맥 앱이 켜져 있어야 울립니다.
- "매번" 반복하는 알람은 맥 앱이 꺼져 있으면 첫 번째만 폰으로 옵니다.
- Apple Silicon 맥 한 대에서만 써 봤습니다. Dock으로 숨은 창 열기, Cmd+W, 트랙패드 확대는 코드와 시험 환경에서만 확인했습니다.
- 인텔 맥과 윈도우에서는 확인하지 않았습니다.
