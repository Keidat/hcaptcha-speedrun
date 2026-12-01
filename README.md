# CAPTCHA SPRINT

실제 hCaptcha 공식 위젯으로 **서버 인증 10회 완료 시간**을 기록하는 개인 웹게임입니다. PokéAPI 및 이전 프로젝트를 사용하지 않습니다. 프론트엔드는 HTML/CSS/vanilla JavaScript이고, GitHub Pages에 `public/`만 배포합니다. Cloudflare Workers + SQLite Durable Object가 검증과 진행도를 담당합니다. Flask나 상시 실행 서버가 필요하지 않습니다.

## 현재 상태

소스와 단위 테스트가 완성되어 있습니다. 기본값은 의도적으로 미설정 상태입니다. 실제 사이트키·시크릿과 Cloudflare/GitHub 계정 연결, 배포는 사용자가 수행해야 합니다. **실제 CAPTCHA 풀이 또는 실서비스 10회 통과를 자동으로 수행하거나 검증했다고 주장하지 않습니다.** 공식 테스트 키는 이 게임에서 차단합니다. 테스트 키는 같은 통과 토큰을 반복할 수 있어 재사용 방지 검증 및 실제 플레이에 적합하지 않습니다.

## 서비스 동작과 정책 확인 (2026-11-24)

- [공식 JavaScript 설정/API](https://docs.hcaptcha.com/configuration): `render`, `reset`, 성공·오류·만료 콜백을 제공합니다. 위젯 수명 주기만 사용하며 `execute`로 반복 실행하거나 문제·난이도·출제를 강제하지 않습니다.
- [공식 개발자 가이드](https://docs.hcaptcha.com/): 서버에서 URL-encoded POST로 `siteverify`를 호출합니다. 토큰은 한 번 사용하며, 만료나 오류 뒤에는 새 토큰이 필요합니다. 브라우저 성공 콜백만으로 라운드를 인정하지 않습니다.
- [이용약관](https://www.hcaptcha.com/terms): 서비스 이용 조건과 제한이 적용됩니다. 문서에 `reset`이 존재한다는 사실은 **스피드런 게임 용도나 무제한 반복 인증의 별도 승인**이 아닙니다. 해당 게임 용도가 명시적으로 승인된다는 근거는 확인하지 못했습니다. 공개 운영자는 이용 목적·트래픽·계약 조건을 hCaptcha에 확인하고, 제한 시 운영을 중단해야 합니다.
- 이미지·문자·도형 등 어떤 챌린지가 나오는지, 퍼즐이 나오는지 자체도 서비스가 결정합니다. 10개의 퍼즐을 보장하지 않습니다. 반복 인증이 제한되면 우회하거나 강제하지 않습니다. 다음 라운드와 재시도는 사람이 버튼으로 시작합니다. 결과는 문제 및 네트워크 조건에 따라 달라져 공정한 온라인 순위로 쓰지 않습니다.
- [Cloudflare Durable Objects 상태](https://developers.cloudflare.com/durable-objects/api/state/) 및 [요금](https://developers.cloudflare.com/durable-objects/platform/pricing/): SQLite DO 저장소와 직렬 처리를 사용합니다. 계정별 사용량·요금을 확인하세요.

## 파일

```text
public/                 GitHub Pages에 올리는 파일만 포함
  index.html            한국어 게임 화면
  styles.css            모바일 대응 디자인
  config.js             공개 사이트키 + API 주소
  app.js                위젯, 타이머, 오류 복구, 개인 기록
worker/index.js         Worker 라우팅 + Durable Object
wrangler.toml           Worker / DO / CORS 설정
.dev.vars.example       로컬 서버 환경변수 예시 (비밀값 없음)
tests/                  Node 내장 서버·화면 로직 테스트 (외부 응답 모의)
.github/workflows/      GitHub Pages 배포 워크플로
scripts/serve.mjs       개발용 정적 서버
```

## 1. hCaptcha 키 준비

1. [hCaptcha 대시보드](https://dashboard.hcaptcha.com/)에서 계정 및 사이트를 만듭니다. 사이트키는 공개 값, 시크릿은 서버 전용 값입니다.
2. 운영 호스트 `YOUR_NAME.github.io` 또는 사용자 도메인을 사이트 설정에 등록합니다. 도메인 허용 목록 기능이 계정에서 제공된다면 활성화하세요. `https://`와 `/repository/` 경로는 호스트에 넣지 않습니다. 이 프로젝트는 서버에서도 응답 `hostname`을 별도로 확인합니다.
3. 로컬 실인증용으로 `captcha.local.test`도 설정하거나 별도 개발용 사이트키를 만드세요. 운영 키와 개발 키를 분리하는 것을 권장합니다.
4. 시크릿은 `public/`, Git, GitHub Pages 환경, URL, 브라우저 입력창에 넣지 마세요. Worker 비밀 환경변수에만 보관합니다.

## 2. Cloudflare Worker 배포

Node.js 22 이상과 npm, Cloudflare 계정이 필요합니다. 프로젝트 루트에서:

```sh
npm install
npx wrangler login
```

`wrangler.toml`의 공개 설정을 수정합니다:

```toml
[vars]
ALLOWED_ORIGINS = "https://YOUR_NAME.github.io"
HCAPTCHA_SITEKEY = "YOUR_REAL_PUBLIC_SITEKEY"
ALLOWED_HOSTNAMES = "YOUR_NAME.github.io"
```

여러 호스트/출처는 쉼표로 구분합니다. Origin은 스킴+호스트+선택적 포트이며 끝 슬래시나 저장소 경로가 없습니다. 호스트 목록은 호스트명만 넣습니다. 와일드카드는 지원하지 않습니다.

```sh
npx wrangler secret put HCAPTCHA_SECRET
npm run deploy:worker
```

명령이 묻는 입력창에 실제 시크릿을 입력하세요. 명령 인자에 시크릿을 쓰지 않습니다. 초기 Worker가 없어 secret 명령이 생성을 요청하면 생성한 후 배포합니다. 배포 시 Durable Object와 `v1` SQLite 마이그레이션이 적용됩니다. Worker URL을 복사합니다.

`public/config.js`를 수정합니다:

```js
window.CAPTCHA_CONFIG = {
  sitekey: "YOUR_REAL_PUBLIC_SITEKEY",
  apiBase: "https://captcha-sprint-api.YOUR_SUBDOMAIN.workers.dev"
};
```

프론트엔드와 Worker의 사이트키는 같아야 합니다. API는 `/start`, `/status`, `/verify` POST만 사용합니다. 허용 Origin에만 CORS 응답을 주며 OPTIONS 프리플라이트를 지원합니다. 쿠키를 사용하지 않습니다. CORS는 봇 방지나 신원 인증이 아닙니다.

## 3. GitHub Pages 배포

새 GitHub 저장소를 만들고 **이 프로젝트 폴더의 내용**을 저장소 루트에 넣습니다. 기존 PokéAPI 저장소를 재사용하지 않아도 됩니다.

1. 기본 브랜치를 `main`으로 설정합니다.
2. 저장소 Settings → Pages → Build and deployment → Source에서 **GitHub Actions**를 선택합니다.
3. `main`에 push하거나 `Deploy static frontend` 워크플로를 수동 실행합니다.
4. 공개 주소는 보통 `https://YOUR_NAME.github.io/REPOSITORY/`입니다. 모든 정적 자원 경로가 상대 경로라 하위 경로에서도 동작합니다.
5. 사용자 도메인을 쓰면 hCaptcha 호스트, Worker의 Origin/hostname 목록도 함께 수정하고 Worker를 다시 배포합니다.

워크플로는 `public/`만 업로드합니다. Worker 코드·설정·시크릿 파일은 정적 호스팅 대상이 아닙니다. `.dev.vars`는 반드시 Git에서 제외하세요. `npm install`로 생성되는 lockfile은 저장소에 포함해 후속 설치를 고정할 수 있습니다.

## 4. 로컬 테스트

단위 테스트는 외부 호출·실제 CAPTCHA 없이 실행됩니다:

```sh
npm test
```

게임 화면만 보려면:

```sh
npm run dev
```

`http://127.0.0.1:8080`에서 미설정 화면을 볼 수 있습니다. **실제 hCaptcha 테스트에는 localhost/127.0.0.1 또는 file://를 쓰지 마세요.** 공식 가이드에 따라 hosts 파일에 개발 호스트를 연결합니다. Windows에서는 관리자 권한 편집기로 `C:\Windows\System32\drivers\etc\hosts`에 다음 한 줄을 추가합니다:

```text
127.0.0.1 captcha.local.test
```

1. `.dev.vars.example`을 `.dev.vars`로 복사하고 실제 개발용 사이트키·시크릿을 입력합니다. 제공된 로컬 Origin과 hostname을 유지합니다.
2. 로컬에서만 `public/config.js`의 `apiBase`를 `http://captcha.local.test:8787`, sitekey를 개발용 사이트키로 변경합니다.
3. 별도 터미널 두 개에서 `npm run worker:dev`, `npm run dev`를 실행합니다.
4. `http://captcha.local.test:8080`을 엽니다. Worker는 로컬에서 실행되지만 실제 검증은 hCaptcha로 전송되므로 인터넷 연결이 필요합니다.
5. 테스트 후 공개 설정을 운영 값으로 복원한 뒤 배포합니다.

공식 테스트 키를 이용한 별도 통합 실험은 [공식 테스트 키 문서](https://docs.hcaptcha.com/#integration-testing-test-keys)를 참고하세요. 이 앱에는 테스트 키로 기록을 인정하는 우회 모드가 없습니다.

## 동작과 보안

- `/start`에서 서버가 시작 시간을 기록합니다. 화면 타이머는 부드러운 표시용이며, 최종 기록은 10번째 검증 성공 시 서버 시간입니다. 네트워크, 다음 버튼 대기, 재시도, 탭 비활성 시간도 포함됩니다. 일시정지는 없습니다. 새로고침하면 화면 세션을 복원하지 않으며 새 도전을 시작합니다.
- 게임 ID는 추측하기 어려운 랜덤 UUID이며 세션 접근 권한 역할을 합니다. URL·localStorage에 저장하지 않습니다. 30분 후 만료됩니다.
- Durable Object 하나가 모든 검증을 직렬화합니다. SHA-256 토큰 해시를 외부 호출 **전에** 저장해 동시 제출 및 세션 간 재사용을 막습니다. 원문 토큰·시크릿을 로그나 저장소에 기록하지 않습니다.
- hCaptcha에도 사이트키와 가능할 때 Cloudflare가 제공하는 remoteip를 전달하고 `success === true`, hostname을 검사합니다. 마지막 라운드 이후 진행도는 고정됩니다.
- 타임아웃이면 토큰을 다시 제출하지 않습니다. 상태 조회로 성공 반영 여부를 확인한 후 새 위젯을 시작합니다. 네트워크 응답 손실로 이미 성공한 라운드가 중복 계산되지 않습니다.
- IP 해시 기준 시작 요청은 30초 간격, 세션 검증은 1.5초 간격으로 제한합니다. 자동 재시도나 인증 루프는 없습니다. 입력 본문은 20KB로 제한합니다.
- 30분 세션/토큰 해시/제한 정보는 주기적 alarm으로 삭제됩니다. 이는 hCaptcha 토큰의 기본 120초 유효기간보다 긴 재사용 방지 보관 기간입니다. 정책이 바뀌면 보관 기간도 검토해야 합니다.
- localStorage에는 최근 최대 10개의 완료 시간·날짜와 별도의 전체 최고 기록을 저장합니다. 개인 기록은 사용자가 수정할 수 있으며 신뢰 가능한 온라인 순위가 아닙니다.
- hCaptcha SDK와 Google Fonts가 외부에 연결됩니다. IP 등 인증 관련 데이터는 hCaptcha로 전달될 수 있습니다. UI에 hCaptcha 정책 링크를 제공합니다.
- 소규모 개인용 설계입니다. 하나의 DO가 네트워크 검증 동안 다른 요청을 대기시키므로 대규모 운영에는 적합하지 않습니다. 공개 트래픽 확대 시 Cloudflare 방화벽/요청 제한·예산 알림 및 구조 재설계가 필요합니다. CORS와 앱 내 제한만으로 분산 남용을 막을 수 없습니다.

## 직접 확인할 시나리오

- 실제 키 연결 후 사람이 10회를 완료하고 서버 응답 round만큼만 진행되는지 확인합니다.
- 인증 중 네트워크를 끊었다 복구한 뒤 상태 확인/새 인증이 동작하는지 확인합니다.
- 만료·취소·서비스 제한 시 기록이 늘지 않고 재시도/중단 안내가 나오는지 확인합니다.
- 320px 모바일 화면에서 compact 위젯, 큰 화면에서 normal 위젯을 확인합니다.
- localStorage가 차단되어도 완료 화면이 표시되는지 확인합니다.
- 브라우저 네트워크에서 secret이 없는지 확인합니다. 실제 secret은 Worker→hCaptcha 요청에만 있습니다.

## 문제 해결

| 증상 | 확인 사항 |
| --- | --- |
| 연결 대기 중 | public/config.js의 두 공개 값을 설정 |
| 서버 설정 필요 | Worker secret, 사이트키, 호스트 목록 설정; 테스트 키 사용 금지 |
| CORS/Failed to fetch | HTTPS, Worker URL, 정확한 Origin, 방화벽 확인 |
| hostname 불일치 | hCaptcha 응답 호스트와 Worker 허용 목록 일치 |
| 토큰 재사용/만료 | 상태 조회 후 새 인증; 이전 토큰 재전송 금지 |
| 퍼즐이 안 나옴 | 서비스가 결정한 정상 흐름일 수 있음; 강제 출제 불가 |
| 제한/오류 반복 | 도전 중단 후 나중에 재시도; hCaptcha 지원팀 문의 |

## 검증 범위

`npm test`는 모의 hCaptcha 응답과 메모리 저장소로 10회 완료, 실패/잘못된 호스트/외부 오류, 동시 중복 제출, 세션 간 토큰 재사용, 만료, CORS, 제한, 본문 크기, 테스트 키 거부, 정리 로직을 검사합니다. 화면 로직의 응답 손실 복구와 기록 저장도 검사합니다. 실제 Cloudflare DO 런타임 및 실제 계정 CAPTCHA의 통합 검증을 대체하지 않습니다. 수행한 검증과 미확인 항목은 `VERIFICATION.md`에 기록했습니다.
