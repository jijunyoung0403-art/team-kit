---
name: manage
description: team-kit 설치 상태 확인, 실행 기록 보기와 정리
argument-hint: <doctor|list|clean>
disable-model-invocation: true
---

요청: $ARGUMENTS

실행기: `node "${CLAUDE_PLUGIN_ROOT}/scripts/team.mjs"` (이하 `team`). 요청이 비어 있으면 doctor를 실행합니다.

- **doctor**: `team doctor`를 실행하고 문제가 있으면 해결 방법을 설명합니다. 설치는 사용자가 요청할 때만 합니다.
- **list**: `team list`
- **clean**: 먼저 `team list`를 보여 주고 지울 대상을 확인받습니다. 아직 반영하지 않은 결과가 있으면 알립니다. 확인받은 뒤에만 `team clean <실행 ID> --yes` 또는 `team clean all --yes`를 실행합니다.
