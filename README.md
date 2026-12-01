# team-kit

Claude Code가 지휘자가 되어 작업을 **Codex**와 **Antigravity**에 나눠 맡기고, **서로 대화하며 다듬은 뒤** 결과를 검증해 하나로 합치는 Windows용 플러그인입니다. 코딩, 조사, 글쓰기, 디자인, 이미지, 발표 자료, 데이터 작업에 쓸 수 있습니다.

| 에이전트 | 맡는 일 | 필요 여부 |
|---|---|---|
| Claude | 계획, 디자인, 발표 자료, 통합, 검증 | 필수 |
| Codex | 구현, 문서 초안, 이미지, 독립 검토 | 선택 |
| Antigravity | 조사, 대안 비교, 반론 (읽기 전용) | 선택 |

Codex와 Antigravity 중 하나만 있어도 되고, 둘 다 없으면 Claude 혼자 작업합니다. **사용량과 비용은 각자의 계정에서 차감됩니다.**

## 설치

1. [Claude Code](https://claude.com/claude-code), [Node.js](https://nodejs.org) 20 이상, [Git for Windows](https://git-scm.com/download/win) 2.41 이상을 설치합니다.
2. 사용할 작업자를 설치하고 로그인합니다.
   - Codex: 터미널에서 `npm install -g @openai/codex`, 이어서 `codex login`
   - Antigravity: [공식 설치 안내](https://antigravity.google/docs/cli/install)에 따라 PowerShell에서 `irm https://antigravity.google/cli/install.ps1 | iex`를 실행하고, `agy`를 한 번 실행해 로그인
3. 비공개 저장소이므로 초대를 수락한 GitHub 계정으로 이 PC에서 한 번 로그인합니다. [GitHub CLI](https://cli.github.com)를 설치한 뒤 터미널에서 `gh auth login`과 `gh auth setup-git`을 실행하면 됩니다.
4. Claude Code에서 아래 명령을 한 줄씩 실행합니다.

   ```
   /plugin marketplace add jijunyoung0403-art/team-kit
   /plugin install team-kit@team-kit
   ```

5. Claude Code를 다시 시작하고, 작업할 폴더에서 이렇게 입력합니다.

   ```
   /team-kit:team 이 폴더의 내용을 소개하는 짧은 글을 써줘
   ```

## 사용 예

```
/team-kit:team 로그인 화면의 버그를 찾아 고치고, 다른 에이전트에게 검토받아줘
/team-kit:team 전기자전거 시장을 조사하고 5장짜리 발표 자료로 만들어줘
/team-kit:team 이 카페의 메뉴판 문구와 표지 이미지를 만들어줘
/team-kit:team survey.csv를 분석해서 핵심만 정리해줘
```

### 작업별로 기대할 수 있는 것

| 작업 | 처리 방식 | 한계 |
|---|---|---|
| 코딩, 코드 검토 | Codex 구현·검토, Claude 통합 | Git 프로젝트에서 가장 잘 동작 |
| 조사 | Antigravity 조사, Claude 출처 확인 | 로그인이 필요한 자료는 불가 |
| 글쓰기, 데이터 | Codex 초안·처리, Claude 검증 | 추가 입력 합계 50MB, Git 프로젝트 300MB, 필요한 프로그램은 미리 설치 |
| 이미지 | Codex 이미지 생성 | 계정에서 이미지 생성을 지원해야 함 |
| 디자인, 발표 자료 | Claude가 만들고 다른 에이전트가 검토 | Claude Code에 관련 스킬이 있으면 더 좋음 |
| 3D, 데스크톱 앱 | 붙여 넣을 지시문 작성 | 앱을 자동으로 조작하지 않음 |

작은 작업은 Claude 혼자 하는 편이 더 빠르고 저렴합니다.

Rhino나 Photoshop처럼 **데스크톱 앱을 직접 조작하는 작업**은 작업자에게 자동으로 맡기지 않습니다. 대신 해당 도구에 붙여 넣을 지시문을 만들어 줍니다.

## 안전하게 쓰기

- 작업자는 프로젝트의 복사본에서 일하고, Claude가 검토한 변경만 프로젝트에 반영합니다. 커밋, 업로드, 삭제는 요청할 때만 합니다.
- **작업자에게 전달한 내용은 OpenAI 또는 Google 서비스로 전송됩니다.** 비밀번호, 개인정보, 회사 기밀이 있는 폴더에서는 사용하지 마세요.
- 작업 폴더는 변경을 격리하지만 **읽기까지 완전히 막지는 못합니다.** 작업자가 PC의 다른 파일을 읽을 가능성이 있습니다.
- `.env`, `*.pem`처럼 **이름으로** 알아볼 수 있는 비밀 파일은 전달하지 않습니다. 일반 파일 안에 적힌 비밀은 걸러내지 못합니다.

자세한 내용은 [SECURITY.md](SECURITY.md)에 있습니다.

## 피드백 참여 (선택)

기록은 **기본으로 꺼져 있습니다.** 참여하려면 `/team-kit:feedback on`을 실행하세요. 저장할 항목을 확인하고 동의해야 켜집니다.

| 명령 | 하는 일 |
|---|---|
| `/team-kit:feedback status` | 켜짐 여부 확인 |
| `/team-kit:feedback solo` | Claude 혼자 할 작업을 **시작하기 전에** 실행해 비교용으로 기록 |
| `/team-kit:feedback export` | 기록을 파일로 만들기 |
| `/team-kit:feedback off` | 기록 끄기 |
| `/team-kit:feedback forget` | 저장된 기록 삭제 |

지시문, 답변, 코드, 파일명, 경로, 이름, 이메일은 저장하지 않습니다(한 줄 의견에 직접 쓴 내용은 저장됨). 자동 전송도 없습니다. 파일을 열어 확인한 뒤 키트를 공유한 사람에게 **직접** 보내 주세요. 공개 이슈에는 올리지 마세요. 자세한 내용은 [PRIVACY.md](PRIVACY.md)에 있습니다.

## 문제가 생기면

`/team-kit:manage doctor`로 설치 상태를, `/team-kit:manage list`로 실행 기록을 확인합니다.

| 증상 | 해결 |
|---|---|
| `codex: 로그인 필요` | 터미널에서 `codex login` |
| 작업자가 파일을 못 찾음 | Git이 추적하지 않는 파일이거나 Git이 없는 폴더입니다. 필요한 파일을 알려 주면 Claude가 함께 전달합니다. |
| `timeout` | 작업을 더 작게 나누거나 제한 시간을 늘려 달라고 요청 |
| `denied` | 작업자의 동작이 차단됐거나 권한 관련 경고가 있었습니다. 결과를 그대로 믿지 마세요. |
| 설치했는데 `설치되지 않음` | 환경 변수 `TEAM_KIT_CODEX` 또는 `TEAM_KIT_AGY`에 실행 파일의 전체 경로(`.exe` 또는 `codex.js`)를 지정 |

실행 결과는 `%LOCALAPPDATA%\team-kit`에 남으며 자동으로 지워지지 않습니다. `/team-kit:manage clean`으로 정리합니다.

**제거:** `/plugin uninstall team-kit@team-kit` 실행 후 `%LOCALAPPDATA%\team-kit` 폴더를 삭제합니다.

## 라이선스

[MIT](LICENSE)
