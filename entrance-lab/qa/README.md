# UNIZ WORLD 웹 입구 검수

대상은 B01-02 멤버 소개, B01-03 차원문과 다시 보기, B04-01 첫 거실 연출이다. Git에 포함된 코드와 Node.js 24만 있으면 원화 없이 로컬 화면과 23개 단위 시험을 확인할 수 있다. 원화 검수는 별도 자료가 있을 때만 실행한다.

## Git 파일만으로 시작하기

PowerShell을 프런트엔드 저장소의 최상위 폴더에서 열고 실행한다. 아래 명령은 기존 `entry-lab`과 새 `entrance-lab`이 같은 위치에 있는 구성을 가정한다. 브라우저 자동화를 제외한 명령은 별도 패키지 설치가 필요 없다.

```powershell
node --test --test-isolation=none --test-reporter=spec ./entrance-lab/qa/unit.mjs
node ./entrance-lab/qa/serve.cjs --qa
```

콘솔이 출력하는 로컬 주소를 브라우저에서 연다. 종료할 때 Ctrl+C를 누른다. `--qa`를 생략하면 비로그인 상황이 된다. 원화가 없으면 장면 설명으로 대체하며 이름, 다음·이전, 건너뛰기, 입장 버튼을 사용할 수 있다. 별도 후보를 시험할 때만 `--entry <기존 entry-lab 폴더>`를 추가한다.

## 검수용 원화가 있는 PC

`--kit`에 `SHA256SUMS.txt`와 `Entrance/site/assets`가 있는 Kit 디렉터리를 지정한다. `--art`에는 로컬 검수 전용 보관 폴더를 지정한다. 다음 명령의 경로는 예시다. 원화와 캡처는 저장소·Kit 밖에 보관한다.

```powershell
$kit = '../../Kit'
$art = '../preview-files/entrance-art'
node ./entrance-lab/qa/prepare-art.cjs --kit $kit --art $art
node ./entrance-lab/qa/serve.cjs --art $art --qa
```

준비 도구는 Kit 해시와 `qa/art-list.json`의 파일명·크기·SHA256을 모두 대조한다. 이미 존재하는 다른 파일은 덮어쓰지 않는다. 정상인 그림 10개는 총 1,851,448바이트다. 원화 승인은 이 검수 범위에 포함되지 않는다. 서버가 제공하는 경로는 `/entrance-review-art/`다. 개별 원화가 없으면 해당 장면에만 설명이 나타난다. `--no-art`로 전부 누락된 상태도 확인할 수 있다.

## 자동 화면 검수

로컬 Chrome과 이미 설치된 `playwright-core` 또는 `playwright`를 쓴다. 패키지가 다른 프로젝트에 있으면 해당 프로젝트 루트를 `--playwright`에 지정한다. Chrome 자동 탐색이 안 되면 `--chrome`에 실행 파일을 지정한다. 검수기는 패키지나 브라우저를 다운로드하지 않는다. 아래 두 명령은 각각 다른 확인용이며 자체 임시 서버를 실행한다.

```powershell
node ./entrance-lab/qa/browser.cjs --out ../preview-files/no-art
node ./entrance-lab/qa/browser.cjs --art $art --out ../preview-files/with-art
```

- Chrome 한 개와 한 탭을 사용한다. 네 화면 폭 360·390·432·1280에서 조작과 이탈을 검증한다. 합성 계정 A/B와 비로그인, 중복 탭, 늦은 응답, 최초 거실과 다시 보기, 로더 누락과 기존 로그인 입구까지 대조한다. 테스트 중 외부 요청은 차단한다.
- `--out` 폴더에 `browser-report.json`과 `captures`의 화면 11개가 남는다. 새 출력 경로를 지정하면 직전 자료와 구분하기 쉽다. `passed=true`인 경우에도 `mode=fallback-only`는 대체 안내만 통과한 것이다.
- 원화 검수에는 `mode=verified-images`, `pictures=6` 및 각 `artChecks` 결과가 필요하다. 디코딩 완료·원본 주소·가시 범위·캡처 픽셀을 함께 확인한다. 내부 캡처와 브라우저가 표시한 원본의 비율·잘림을 맞춰 불투명한 4×4 영역의 색상 평균 오차를 비교한다. 전체 오차 19 이하, 어두운 영역 30 이하가 현재 검수 기준이다. 설명 대체 장면에서는 원화 없이 본문과 설명이 모두 보이는지 확인한다.
- 03에서 선택된 아이토와 아이의 초상·소개가 보이고, 06에서 마지막 침실 컷, 07에서 도착 후 거실 그림이 보여야 한다. 10은 의도적으로 그림을 차단해 대체 안내를 본다.

## 화면 동작과 권한 범위

언어는 헤더의 별 표시 메뉴 하나에서 고른다. 저장한 한국어·영어를 우선하고, 기기 언어 미지원 시 영어를 사용한다. 기존 로더와 `uniz-entrance-language`만 공유한다. 멤버와 스크롤 위치, 동작 감소 선택, 첫 거실 검수 진행은 탭에서 유지한다. 저장소가 차단되면 현재 화면의 메모리로 제한된다.

검수 도구는 새 계정을 만들지 않는다. `GET /user/me` 결과가 활성 QA이고 24자리 계정 키가 유효해야 첫 거실 검수로 진입한다. 다시 보기로 지급이나 방 배정을 실행하지 않는다. 마지막 장면과 건너뛰기는 같은 계정인지 재확인한 뒤 같은 도착 상태를 표시한다. 같은 탭의 계정별 표시는 원래 회원 식별값을 저장하지 않도록 임의값과 해시를 쓴다. 실제 서버의 첫 지급·오프닝 종료 기록과는 독립적이다.

로컬 모의 서버에서는 Unity를 제공하지 않아 게임 파일 누락 안내가 정상이다. 실제 검수 서버에서 기존 게임 입구를 누르면 같은 출처의 로더·프레임워크·데이터·WebAssembly 파일을 HEAD로 확인하고 마지막으로 현재 계정을 다시 읽는다. 준비된 경우에만 기존 `/?unizMeal=review`로 이동한다. 이 도구는 게임의 실제 초기화, 다른 기기의 첫 지급, 회원 등록, 물품 수령 또는 방 배정을 검증하지 않는다.

## 오프닝 효과음 검수

첫 화면과 컷 안에서 ‘오프닝 효과음’을 켤 수 있다. 기본은 꺼짐이며 `uniz.entrance.effects.v1`에 켜짐·꺼짐만 저장한다. 저장소 접근 거부 시 현재 화면에서만 유지한다. 켜는 동작으로 소리가 나지 않는다. 첫 화면에서 켠 뒤 오프닝을 열거나, 컷 안에서 켠 뒤 이전·다음으로 이동하면 해당 장면의 소리가 난다.

| 장면 | 로컬 파일 | 길이 |
|---|---|---|
| fridge · 벼리의 냉장고 | `sfx/FridgeKnock.wav` | 0.788초 |
| arrival · 눈보라와 다섯 친구 | `sfx/SnowGust.wav` | 1.584초 |
| key · dinner · rooms · 도착 후 거실 | 없음 | 무음 |

오프닝과 QA 첫 거실의 현재 다섯 컷을 유지한다. 샤워 컷은 이 판본에 없다. 시작 화면은 소리를 미리 요청하지 않는다. 설정을 켜고 실제 사용자 조작으로 두 장면 중 하나에 도착하면 같은 출처에서 해당 WAV만 읽는다. 로그인 정보는 보내지 않으며 두 파일은 현재 문서에서만 메모리에 보관한다. 장면이 바뀌거나 닫힘·건너뛰기·화면 숨김·효과음 끄기가 발생하면 진행 중인 요청과 재생을 중단한다. 언어 변경, 스크롤, 복귀로 재생하지 않는다. 장치 접근 거부, 누락, 디코딩 실패, 사용자 입력 후 3초를 넘긴 늦은 응답은 조용히 건너뛴다.

기존 시험과 효과음 전용 시험을 다음 명령으로 실행한다. 브라우저 검수는 기존과 같은 Chrome 및 Playwright를 쓰고 저장소 바깥에 결과를 저장한다. `--art`를 생략해도 효과음 전용 시험은 대체 안내로 실행할 수 있다. `--entry`, `--chrome`, `--playwright`의 사용법은 기존 검수와 같다.

```powershell
node --test --test-isolation=none --test-reporter=spec ./entrance-lab/qa/unit.mjs ./entrance-lab/qa/effects.test.mjs
node ./entrance-lab/qa/effects.browser.cjs --out ../preview-files/opening-sound-check
```

`effects-report.json`의 `passed`, `starts`, `requests`, `profileReads`를 확인한다. 실제 AudioContext에서 디코딩한 두 WAV의 길이·신호·재생 시작·중단과 페이지 복귀를 확인한다. 스피커 음질이나 기기별 체감 음량은 별도 청취가 필요하다. 이 검수판은 Unity 로더, 로그인 권한, 서버 지급·회원 상태를 변경하지 않는다.
