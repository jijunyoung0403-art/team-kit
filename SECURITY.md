# 보안

## 막는 것

### 실행기

- Codex는 `read-only` 또는 `workspace-write` 샌드박스로 실행하며, 개인 설정의 MCP 서버와 앱 연결을 불러오지 않습니다.
- Antigravity는 셸, 파일 쓰기와 수정, MCP, URL 내려받기와 실행을 거부하는 세션 설정으로 실행하고, 작업 폴더가 바뀌면 실패로 처리합니다.
- Codex의 Windows 샌드박스는 사용자가 정한 방식(`elevated`, `unelevated`, 새 버전의 `mxc`)을 따릅니다. 설정이 없으면 관리자 권한이 필요 없는 `unelevated`를 쓰며, 격리는 `elevated`가 더 강합니다.
- 작업자는 `.git`이 없는 복사본에서 일합니다. 실행기는 사용자의 저장소에 쓰지 않고, Git 필터나 훅을 실행하지 않습니다.
- `.claude`, `.codex`, `.agents`, `.gemini` 같은 에이전트 설정 폴더는 복사하지 않습니다(숨은 시작 훅 방지).
- Codex가 쓸 수 있는 곳은 작업 폴더와 실행별 전용 임시 폴더뿐입니다(Windows 임시 폴더 전체는 제외).
- 작업 폴더에 링크나 `.git`이 생기면 실패로 처리하고, 링크를 따라가 읽거나 지우지 않습니다.
- 작업자에게 넘기지 않는 환경 변수: 이름에 KEY, TOKEN, SECRET, PASSWORD, AUTH, SESSION, DSN 등이 들어간 것, GitHub·AWS·Azure·npm·SSH·Docker 계정 변수, `NODE_OPTIONS`, 값에 비밀번호가 든 URL. 해당 작업자의 API 키만 예외입니다.
- 복사와 `--input`은 프로젝트 밖의 파일, 링크, 비밀로 보이는 파일(`.env`, `.envrc`, 키와 인증서, 서비스 계정 파일 등)을 거부합니다.
- 작업자 프로그램과 Git은 PATH의 절대 경로에서만 찾고, 현재 프로젝트 안에 있는 것은 쓰지 않습니다. `TEAM_KIT_CODEX`, `TEAM_KIT_AGY`가 프로젝트 안을 가리키면 거부합니다.
- 읽기 전용 실행에서 작업 폴더가 바뀌면 실패로 처리합니다.

### 결과 반영

- 반영하기 전에 `check`가 프로젝트 밖, 링크, 비밀 파일, 에이전트 설정 폴더를 건드리는 변경을 거부합니다.
- 에이전트 지시 파일(`CLAUDE.md`, `AGENTS.md`, `.mcp.json`, Copilot 지시 등), IDE 자동 작업(`.vscode/`, `*.code-workspace` 등), Git 훅과 설정(`.husky/`, `.pre-commit-config.yaml`, `.gitattributes` 등), 패키지 도구 설정(`.yarnrc.yml`, `.cargo/`), CI(GitHub, GitLab, CircleCI, Azure, Jenkins, Bitbucket)가 바뀌면 `check`가 종료 코드 3을 돌려주고, Claude는 바뀐 내용을 보여 주고 동의를 받은 뒤에만 반영합니다.
- `check`는 실행 잠금을 잡은 채 패치의 파일 목록이 실행 결과와 같은지 확인하고 패치의 SHA-256을 출력합니다. Claude는 같은 패치인지 확인한 뒤 반영합니다.
- 반영은 `core.fsmonitor`와 `core.symlinks`를 끈 `git apply`로 합니다.

### 설치

- README의 설치 절차는 키트를 내려받기만 한 상태에서 출처(이 저장소)와 파일 목록, 설정 항목을 확인하고, 훅이나 MCP 서버 같은 자동 실행 구성이 없을 때만 설치합니다.
- `install.ps1`은 빠지거나 오래된 것만 공식 배포처에서 설치합니다: winget(`Git.Git`, `OpenJS.NodeJS.LTS`), npm(`@openai/codex`, 설치 스크립트 실행 안 함), Google 공식 Antigravity 설치 스크립트.
- 프로그램은 PATH의 드라이브 절대 경로에서만 찾고, 현재 폴더와 그 안은 제외합니다(현재 폴더가 홈이나 드라이브 루트면 그 안은 허용). 시스템 폴더는 환경 변수가 아니라 Windows에서 직접 얻고, Windows PowerShell은 System32의 것을 씁니다.
- Antigravity 설치 스크립트는 TLS 1.2로 임시 파일에 받아 형식을 확인한 뒤 실행하고 지웁니다.
- Codex와 Antigravity는 실행하기 **전에** 발행자가 정확히 `OpenAI OpCo, LLC`, `Google LLC`인 유효한 전자 서명을 확인하고, 아니면 실행하지 않고 실패로 알립니다. Codex는 서명된 실행 파일을 확인하며, 그것을 부르는 npm의 JavaScript 실행기는 서명이 없습니다.
- 로그인과 Claude Code 설정은 건드리지 않습니다. 실행 전에 `-DryRun`으로 계획을 보여 줍니다.

## 막지 못하는 것
- 같은 Windows 계정에서 실행 중인 다른 악성 프로그램. 그런 프로그램은 키트 없이도 파일을 읽고 지울 수 있습니다.
- 부모보다 오래 살아남은 하위 프로세스의 강제 종료. 감지되면 `leftover_process`로 실패 처리합니다.
- 이름이나 형식으로 알아볼 수 없는 비밀이 작업자에게 전달되는 것. 환경 변수 필터는 격리가 아니라 거르는 장치입니다.
- 작업자 자신의 사용자 설정. Antigravity는 사용자 프로필의 훅(예: 세션 시작 훅)을 그대로 실행할 수 있습니다.
- 사용자 저장소의 Git 설정(필터 등). `check`와 반영(`git apply`)은 그 저장소의 설정을 따릅니다. 출처를 모르는 `.git` 폴더가 든 프로젝트에서는 쓰지 마세요.
- 작업자가 작업 폴더 밖의 파일을 **읽는 것**
- 작업 폴더에 전달된 내용이 해당 AI 서비스로 전송되는 것
- 프로젝트 파일에 숨은 악성 지시(프롬프트 인젝션). 프로젝트의 `AGENTS.md`는 작업자가 읽습니다. 믿을 수 없는 저장소에서는 사용하지 마세요.
- 작업자 CLI 자체의 취약점
- 배포처(winget, npm, Google)가 오염된 경우. Google 설치 스크립트는 서명이 없고, 설치 과정에서 Antigravity를 한 번 실행합니다. 그래서 키트의 서명 확인은 그 뒤에 이상을 **알려 줄** 뿐 그 실행을 막지는 못합니다.
- 이 저장소 소유자의 계정이 탈취된 경우. 새로 설치하거나 업데이트하는 사람에게 변조된 키트가 전달될 수 있습니다. 자동 업데이트를 켜지 말고, 업데이트 전에 변경 내용을 확인하세요.

## 신고
보안 문제는 공개 이슈에 올리지 마세요. 이 저장소의 **Security** 탭에서 **Report a vulnerability**로 비공개 신고하거나, 키트를 공유한 사람에게 직접 알려 주세요.
