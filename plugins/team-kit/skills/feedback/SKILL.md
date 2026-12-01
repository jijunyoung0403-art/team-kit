---
name: feedback
description: team-kit 피드백 기록을 켜고 끄고, 확인하고, 내보내고, 삭제
argument-hint: <status|on|off|solo|export|forget>
disable-model-invocation: true
---

요청: $ARGUMENTS

실행기: `node "${CLAUDE_PLUGIN_ROOT}/scripts/team.mjs"` (이하 `team`). 요청이 비어 있으면 `team consent status` 결과와 아래 명령을 안내합니다.

- **status**: `team consent status`
- **on**: 먼저 아래 내용을 **그대로 보여 주고 동의하는지 묻습니다.** 명확히 동의한 경우에만 `team consent on`을 실행합니다.
  > - 저장하는 것: 무작위 익명 ID, 날짜, 키트 버전, 작업 유형, 난이도, 방식, 작업자, 모드, 대화 턴 번호, 소요 시간, 성공 여부, 오류 종류, 변경 파일 수, 만족도, 채택 여부, 직접 쓴 한 줄 의견
  > - 저장하지 않는 것: 지시문, 답변, 코드, 로그, 파일명, 경로, 이름, 이메일
  > - 이 PC에만 저장되고 자동으로 전송되지 않습니다. 내보낸 파일을 확인하고 직접 보낼 때만 전달됩니다.
  > - 참여는 자유이며 언제든 끄거나 삭제할 수 있습니다. 키트 개선에만 사용합니다.
- **off**: `team consent off`
- **solo**: Claude 혼자 한 작업을 비교용으로 기록합니다. **작업을 시작하기 전에** 사용합니다. 사용자에게 작업 유형과 난이도를 확인해 `team task start <유형> <난이도> solo`를 실행하고, 작업이 끝나면 만족도와 채택 여부를 물어 `team task finish`로 저장합니다.
- **export**: `team export`를 실행하고 **파일 경로만 안내합니다.** 파일을 직접 열어 의견에 개인정보가 없는지 확인하라고 알립니다. 사용자가 부탁하지 않는 한 파일 내용을 읽지 않으며, 대신 보내거나 공개 이슈에 올리지 않습니다.
- **forget**: 삭제할 내용을 알리고 확인받은 뒤 `team forget --yes`를 실행합니다. 출력된 익명 ID를 사용자에게 알려 줍니다.
