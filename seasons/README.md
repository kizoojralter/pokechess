# 시즌 만들기

게임 엔진(전투 진행, 상점, 경제, AI, 화면, 온라인 대전)은 시즌 내용을 모릅니다.
기물·시너지·기술처럼 세대마다 바뀌는 것은 모두 `seasons/<시즌 id>/` 폴더 하나에 들어 있습니다.

## 새 시즌 추가 순서

1. `seasons/_template/` 폴더를 `seasons/<새 id>/`로 복사합니다(예: `seasons/gen5/`).
2. 아래 표의 파일을 채웁니다. **필수는 `units.mjs`, `stats.mjs`뿐**이고, 나머지는 비워 둬도 돌아갑니다.
   - 기술을 안 넣은 기물은 "대상 1.0P 단일 피해" 기본 기술을 씁니다.
   - 효과를 안 넣은 시너지는 숫자만 세고 효과는 없습니다.
3. `seasons/index.mjs`의 `SEASONS`에 한 줄 등록합니다.
   ```js
   {id:'gen5', name:'5세대 · 하나', tag:'GEN V'},
   ```
4. 로비의 **시즌** 선택에 새 시즌이 나옵니다. 주소에 `?season=gen5`를 붙여도 바로 열립니다.
5. AI 강도표를 만듭니다. 시간이 조금 걸리고 `seasons/gen5/ai-power.mjs`가 생깁니다.
   ```
   POKECHESS_SEASON=gen5 node tools/power-table.mjs
   ```
   생성한 뒤 `index.mjs`에서 `aiPower`로 연결합니다.

## 폴더 구성

| 파일 | 내용 | 필수 |
|---|---|---|
| `index.mjs` | 시즌 이름·로비 문구와 아래 파일들을 묶어 엔진에 넘김 | ✔ |
| `units.mjs` | 기물 목록과 시너지 목록 | ✔ |
| `stats.mjs` | 기물 능력치(체력·공격·사거리·PP·기술 예산) | ✔ |
| `skill-table.mjs` | 기술 설명 문구, 표시 계수 | |
| `trait-text.mjs` | 시너지 설명 문구 | |
| `battle-rules.mjs` | 시너지 효과, 기물 기술, 기물 고유 능력 | |
| `fx.mjs` | 기술 이펙트 연결(단계·팔레트·범위 모양) | |
| `evolution.mjs` | 별 등급별 진화 모습 | |
| `game-rules.mjs` | 앵커 칸, 승급할 때 생기는 일 등 전투 밖 규칙 | |
| `ai-power.mjs` | AI 기물 강도표(도구로 생성) | |

4세대(`seasons/gen4/`)가 모든 항목을 쓰는 완성 예시입니다.

## 시즌마다 바뀌는 것, 공통인 것

**시즌마다 바뀌는 것:**
- 기물, 능력치, 시너지, 기술과 그 계수
- 진화 모습, 특수 규칙(이브이 같은 변신 기물, 풀밭 같은 앵커 칸, 베이비친구 같은 승급 효과)
- 5코 3성 궁극기, 기술 이펙트 연결
- 로비 제목·배경, AI 강도표

**공통(엔진)인 것:**
- 경제(골드·이자·레벨·확률), 라운드 구성, 회전초밥, 증강
- 아이템 재료·조합·효과, 전투 규칙(타게팅·이동·치명타·방어 공식), 화면

아이템은 `common/items.mjs`의 공통 표를 기본으로 씁니다. 시즌의 `index.mjs`에 `items:{components, recipes, notes}`를 넣으면 그 시즌만 덮어씁니다.
새 아이템 *효과*를 만들려면 `combat.mjs`의 아이템 코드를 고쳐야 합니다.

## 그림

그림 팩의 파일 이름은 기물 id 기준입니다:
- 기물: `assets/<id>.png`
- 진화 모습: `assets/evolution/<도감번호>.png`
- 시너지 아이콘: `assets/traits/<이름>.png`
- 폼: `assets/forms/<이름>.png`

여러 시즌이 같은 그림 팩을 함께 써도 됩니다. 그림이 없으면 이름 글자 토큰으로 보입니다.

## 전투 규칙 연결 지점

`battle-rules.mjs`의 `rules`는 두 종류입니다.

- **정적 규칙**(전투 전 계산):
  - `roleOf`, `unitInit`, `setupTeam`
  - `powerBonus`, `fixedSpeed`, `speedFactor`
  - `formOf`, `bleedKeys`
- **`battle(api)`**:
  - 전투 한 판마다 불리며, 시점별 함수 묶음을 돌려줍니다.
  - 기술은 `cast`, 기술 적중은 `skillHit`, 매 틱은 `tickUnit`, 전투 시작은 `battleStart` 등입니다.
  - 전체 목록과 기본값은 `common/default-rules.mjs`에 있습니다.

`api`에는 피해·회복·제어·투사체·예약 실행 같은 엔진 도구가 들어 있습니다(`_template/battle-rules.mjs` 주석 참고).
같은 전투 계산을 하는 한 엔진을 고칠 필요는 없습니다.

## 확인

```
POKECHESS_SEASON=gen5 node -e "import('./local-server.mjs')"   # 불러오기 오류 확인
```

템플릿 시즌도 AI 게임 한 판이 끝까지 도는 것을 확인했습니다.

## 5세대에서 추가된 연결 지점

전투 규칙(`rules`)
- `prepareBoard(board, side)`: 전투 직전 보드 조정(예: 신체교환 별 +1). 새 배열을 돌려주세요.
- `unitInit(u, base, piece)`: 세 번째 인자로 보드 기물(`piece`)을 받습니다. `piece.obj`인 물체는 `u.inert=true`로 두면 행동하지 않고, 승패·생존 수에서 빠지며 적은 공격할 수 있습니다.
- `setupTeam(team, {recount})`: `recount({속성:1})`로 시너지를 다시 셉니다(유전자쐐기처럼 기물을 빼거나 속성을 더할 때).
- 전투 훅: `takenFactor(u, t, kind, skill)`(받는 피해 배율), `moveDelay(u, base)`(이동 간격), `u.blind`(실명: 일반 공격 불가), `u.reviveAt` + `api.respawn(u, piece, mult)`(그 자리 부활).

게임 규칙(시즌 index)
- `decorateBoard(api)`: 전투에 나가는 보드 복사본에 정보를 붙이거나 물체를 세웁니다.
- `afterCombat(api)`: 전투가 끝난 뒤 플레이어마다 한 번(`won`, `foe`, `battle`, `side`). 영구 기록은 `p.seasonState`에 둡니다.
- `syncPlayer(api)`: 준비 단계마다 플레이어 상태를 맞출 때.
- `traitStatus(name, p)`: 시너지 설명창에 보일 현재 상태 문구.
- `objects`: 전투 때만 놓이는 물체 기물 id 목록(AI 표 생성에서 빠짐).
