# 레벨/경험치 플로우

> 최종 갱신: 2026-12-12. 이 문서는 "지금 코드가 실제로 어떻게 동작하는가"를 최대한 상세히 기록합니다.
> 2026-12 백엔드 "학습 보상 응답" 변경을 반영한 내용입니다. 이제 레벨업 여부는 **글 읽기·퀴즈 제출 응답의 `reward.isLevelUp` / `reward.levelUp`** 으로 서버가 직접 알려주며, 클라이언트 레벨업 추정 로직은 모두 제거됐습니다.

## 목차

1. [한눈에 보는 요약](#한눈에-보는-요약)
2. [전체 아키텍처](#전체-아키텍처)
3. [레벨 기준과 데이터 소스](#레벨-기준과-데이터-소스)
4. [액션별 상세 흐름](#액션별-상세-흐름)
   - [4.1 글 읽기](#41-글-읽기)
   - [4.2 퀴즈 제출](#42-퀴즈-제출)
5. [보상 모달 구성 규칙](#보상-모달-구성-규칙)
6. [기존 문제점과 해결 상태](#기존-문제점과-해결-상태)
7. [이전 구조와 바꾼 이유](#이전-구조와-바꾼-이유)
8. [백엔드 API 레퍼런스 (레벨·보상 관련)](#백엔드-api-레퍼런스-레벨보상-관련)
9. [DEV 모달 미리보기](#dev-모달-미리보기)
10. [알려진 제약 / 향후 확장](#알려진-제약--향후-확장)
11. [주요 파일](#주요-파일)

<br />

## 한눈에 보는 요약

- 경험치를 주는 응답은 **글 읽기(`GET /api/content/{id}`)와 퀴즈 제출(`POST /api/quiz/submit`)** 두 가지이고, 둘 다 같은 `reward` 구조로 보상·레벨업 결과를 함께 내려줍니다.
  - 글 읽기: 글 읽기 경험치 + 미션 보상
  - 퀴즈 제출: 퀴즈 보상 + 데일리/위클리 출석 + 미션 보상
- 같은 요청에서 받은 항목은 한 번에 지급되고, **레벨업 판정도 서버가 합산 후 한 번만** 합니다. 한 번에 두 단계 이상 오를 수 있어 `levelUp.previousLevel`과 `levelUp.newLevel`을 함께 줍니다.
- 클라이언트는 레벨업을 판단하지 않고, 응답을 그대로 보여줍니다. 예전의 "지급 전 경험치 역산" 추정 로직과, 이를 위한 `fetchCharacterData` 추가 호출은 제거됐습니다.
- 탐색 진입 시 출석 보상(`attendanceReward`)과 `useAttendanceReward` 훅은 삭제됐습니다. 출석은 퀴즈 제출 응답의 배지로 안내합니다.
- 레벨 기준은 **LEVEL_1 0 · LEVEL_2 100 · LEVEL_3 300 · LEVEL_4 700 · LEVEL_5 1300XP**입니다.
- 레벨업 UI는 공용 컴포넌트 `RewardModal`을 재사용합니다.

<br />

## 전체 아키텍처

```mermaid
flowchart LR
    Article["글 상세 진입<br/>GET /api/content/:contentId<br/>(reward)"]
    Quiz["퀴즈 제출<br/>POST /api/quiz/submit<br/>(reward)"]

    Store["experienceStore / pointStore<br/>(reward.totalExp / totalPoint로 동기화)"]
    LevelUpStore["levelUpStore<br/>(QuizScreen 전용,<br/>감지 시점≠표시 시점)"]

    ModalNormal["RewardModal<br/>일반 UI"]
    ModalLevelUp["RewardModal<br/>레벨업 UI"]

    Article --> Store
    Quiz --> Store

    Article -- "isLevelUp = true" --> ModalLevelUp
    Article -- "isLevelUp = false" --> ModalNormal

    Quiz -- "isLevelUp = true" --> LevelUpStore
    LevelUpStore -->|"완료 버튼 클릭 시 소비"| ModalLevelUp
    Quiz -.->|"isLevelUp = false"| ModalNormal

    Store -.->|"캐릭터 탭 표시용<br/>(서버 값이 진실 공급원)"| CharacterScreen["CharacterScreen"]
```

**읽는 법**: 두 경로 모두 서버가 레벨업 여부를 알려줍니다. 글 읽기는 "다 읽었어요"를 누른 시점에 같은 화면에서 바로 모달을 띄우고, 퀴즈는 채점 화면을 먼저 보여줘야 해서 `levelUpStore`에 잠시 보관했다가 "완료" 시점에 꺼내 씁니다.

<br />

## 레벨 기준과 데이터 소스

| 층                 | 내용                                       | 소스                                                                                   | 진실 공급원 여부      |
| ------------------ | ------------------------------------------ | -------------------------------------------------------------------------------------- | --------------------- |
| ① 레벨업 결과      | "이번 행동으로 레벨업했나, 몇 레벨이 됐나" | 글 읽기·퀴즈 제출 응답의 `reward.isLevelUp` / `reward.levelUp` / `reward.currentLevel` | ✅ 서버               |
| ② 현재 레벨        | "지금 몇 레벨인가"                         | `useCharacterMe()` → `userGrowthInfo.levelEnum` (예: `"LEVEL_3"`)                      | ✅ 서버               |
| ③ 레벨별 표시 정보 | 레벨별 캐릭터 이름/이미지/타이틀 문구      | `src/screens/character/criteria/level/levelData.ts`의 `levelList` (로컬)               | ❌ 로컬 고정값        |
| ④ 경험치 누적값    | "지금 경험치가 몇인가"                     | `experienceStore` — 응답의 `reward.totalExp`로 덮어씀                                  | ⚠️ 서버 값으로 동기화 |
| ⑤ 레벨 기준표      | "레벨 N이 되려면 경험치가 얼마 필요한가"   | `GET /api/characters/standards/level`의 `levelStandard`                                | ✅ 서버               |

- 레벨업 **판단**은 서버(①), 레벨업 **화면 표시**(이미지·이름·문구)는 로컬 `levelData.ts`(③)를 씁니다. 레벨 코드(`"LEVEL_3"`)는 `parseLevelNumber`(`src/api/characterApi.ts`)로 숫자로 바꿔 `levelList`에서 찾습니다.
- `levelData.ts`의 `requiredExp`는 서버 레벨 기준과 같은 값(0/100/300/700/1300)으로 맞춰 두었습니다. 서버 기준이 바뀌면 함께 수정해야 합니다.

<br />

## 액션별 상세 흐름

### 4.1 글 읽기

글 읽기 보상(15XP)과 미션 보상은 **서버가 글 상세 진입 시점(`fetchContentDetail`)에 지급**합니다. 처음 다 읽는 글이면 응답에 `reward`가 담겨 오고, 이미 다 읽은 글이면 `null`입니다. `ArticleDetailScreen`은 이 값을 `readRewardRef`에 보관해두었다가 안내만 합니다.

**진입 시**: `reward`가 있으면 `setPoints(totalPoint)`, `setExperience(totalExp)`로 로컬 상태를 맞추고 캐릭터/내역 데이터를 프리페치합니다.

**경로 A — "다 읽었어요" 버튼 클릭**:

```mermaid
sequenceDiagram
    participant U as 사용자
    participant A as ArticleDetailScreen
    participant RM as RewardModal

    Note over A: 진입 시 fetchContentDetail 응답의 reward를 readRewardRef에 보관
    U->>A: "다 읽었어요" 버튼 클릭
    alt reward 있음 (처음 다 읽는 글)
        alt reward.isLevelUp
            A->>RM: 레벨업 UI (levelUp.newLevel 기준 캐릭터 + "+earnedExp XP" + details 배지)
        else
            A->>RM: 일반 UI ("+earnedExp XP" + "경험치를 획득했어요!" + details 배지)
        end
    else reward = null (이미 다 읽은 글)
        A->>RM: "글을 다 읽었어요!" 문구만, 배지 없음
    end
    Note over RM: 버튼: 다음 글 보기 / 퀴즈 풀고 더 얻기 / 지금은 괜찮아요<br/>nextContentId = null이면 안내 문구 + 퀴즈 버튼
```

**경로 B — "다 읽었어요"를 누르지 않고 화면 이탈**: `useFocusEffect` cleanup에서, 받은 보상이 있고 아직 안내하지 않았으면 `showModal` + `ExperienceModalContent`로 "경험치 획득!" 팝업을 **한 번만** 띄웁니다. 표시 경험치는 서버 지급값(`earnedExp`)입니다. 이 경로는 레벨업 UI가 없습니다.

**"다음 글 보기"**: 응답의 `nextContentId`로 이동합니다. 열람권/포인트/광고 해제 확인이 필요하므로 `useArticleNavigation`을 `replaceCurrent: true`로 재사용해, 현재 화면을 다음 글 화면으로 교체합니다(같은 화면이 재사용되면 보상 ref가 이전 글 기준으로 남기 때문). 자세한 내용은 [`POINT_FLOW.md`](./POINT_FLOW.md)의 "포인트 사용(차감) 흐름" 참고.

**다시 읽기 화면(`ReadArticleDetailScreen`)**: 마이페이지 읽은 글에서 들어오는 화면으로, 보상·레벨업이 없습니다(`reward`는 항상 `null`).

<br />

### 4.2 퀴즈 제출

```mermaid
sequenceDiagram
    participant U as 사용자
    participant Q as QuizScreen
    participant API as 서버 (POST /api/quiz/submit)
    participant LU as levelUpStore
    participant M as RewardModal

    U->>Q: 답안 선택 후 제출
    Q->>API: POST /api/quiz/submit?userId={userId}<br/>body: {quizId, selectedNo, readContentId}
    API-->>Q: {quizResultResponse, reward, nextContentId}
    Q->>Q: setPoints(reward.totalPoint)<br/>setExperience(reward.totalExp)
    alt reward.isLevelUp
        Q->>LU: setPendingLevelUp({levelCode: newLevel, previousLevelCode, characterName})
    end
    Note over Q,U: 정답/오답 채점 화면 표시
    U->>Q: "완료" 버튼 클릭
    alt pendingLevelUp 있음
        Q->>M: 레벨업 UI + details 배지<br/>다음 글 있음: "다음 글 보기" / "지금은 괜찮아요"<br/>다음 글 없음: "추천 글을 다 읽었어요!" + "확인"
        Q->>LU: clearPendingLevelUp()
    else 없음
        Q->>M: 일반 UI ("+earnedExp XP" + "경험치를 획득했어요!" + details 배지), 버튼 "확인"
    end
```

- 퀴즈 제출 응답의 배지에는 퀴즈 보상과 함께 **데일리/위클리 출석, 미션 보상**이 들어갈 수 있습니다. 별도 출석 모달은 없습니다.
- 구버전 앱용 `userLevelInformation`, `rewardResponse`는 새 화면에서 사용하지 않습니다.
- **감지 시점과 표시 시점이 다른 이유**: 응답을 받는 순간 사용자는 아직 채점 화면을 보고 있어서 레벨업 모달을 바로 띄울 수 없습니다. 그래서 레벨업 결과를 `levelUpStore`에 잠깐 보관했다가 "완료" 버튼으로 보상 모달을 띄우는 시점에 꺼내 씁니다. 글 읽기는 감지와 표시가 같은 함수 안에서 끝나기 때문에 이 store를 쓰지 않습니다.
- 같은 글의 퀴즈를 다시 제출하면 **409**가 옵니다. 안내 토스트(서버 메시지 우선, 없으면 "이미 제출한 퀴즈예요") 후 원래 화면으로 돌려보냅니다.

<br />

## 보상 모달 구성 규칙

| 요소             | 사용하는 값                                      | 비고                                                             |
| ---------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| 배지             | `reward.details` 항목마다 하나 (`toRewardChips`) | 시안의 짧은 라벨, **경험치만** 표시                              |
| 획득한 총 경험치 | `reward.earnedExp`                               | 일반 UI는 상단 헤드라인, 레벨업 UI는 배지 위(`bottomTopContent`) |
| 레벨업           | `reward.isLevelUp`, `reward.levelUp.newLevel`    | 두 단계 이상 올라도 새 레벨 기준으로 표시                        |
| 다음 글          | `nextContentId`                                  | null이면 "다음 글 없음" 구성 (아래)                              |

**다음 글이 없을 때(`nextContentId === null`)**: 버튼 영역 위에 "추천 글을 다 읽었어요!" 안내 문구를 `RewardModal`의 `actionsTopContent` prop으로 넣습니다.

- 글 상세: "다음 글 보기"를 빼고 "퀴즈 풀고 더 얻기"를 주 버튼으로 올립니다("지금은 괜찮아요"는 유지). 레벨업 UI일 때도 같은 규칙입니다.
- 퀴즈 레벨업 모달: 퀴즈는 이미 풀었으므로 "퀴즈 풀고 더 얻기" 대신 "확인" 버튼 하나로 원래 화면에 돌아갑니다.

**버튼 구성이 화면마다 다른 이유**: 팀이 공유한 다이어그램에서 글 읽기 모달은 "다음 글 보기"+"퀴즈 풀고 더 얻기"를 유지하고, 퀴즈 모달은 버튼이 줄어들도록 정해져 있습니다(2026-08-30 확인).

<br />

## 기존 문제점과 해결 상태

| #   | 기존 문제                                                 | 상태         | 비고                                                                        |
| --- | --------------------------------------------------------- | ------------ | --------------------------------------------------------------------------- |
| 1   | 출석·글 읽기 보상이 서버에 통보되지 않음 (로컬 전용 지급) | ✅ 해결      | 서버가 글 읽기·퀴즈 제출 시 지급                                            |
| 2   | 출석·글 읽기 레벨업을 클라이언트가 역산해 추정            | ✅ 해결      | 응답의 `isLevelUp`/`levelUp` 사용, 추정 로직 제거                           |
| 3   | 서버·프론트가 출석을 각각 독립적으로 처리                 | ✅ 해결      | 출석은 퀴즈 제출 응답 기준으로 일원화                                       |
| 4   | 레벨업 모달 JSX 코드 중복                                 | ⚠️ 부분 개선 | 출석 훅 삭제로 줄었지만, 퀴즈/글 읽기/설정 사이 모달 props 중복은 남아 있음 |
| 5   | `LevelUpInfo` 죽은 타입                                   | 🔲 그대로    | `missionApi.ts`에 미사용 타입으로 남아 있음                                 |
| 6   | `UserGrowthInfo.showLevelUpModal` 필드 미사용             | 🔲 그대로    | 백엔드에 의미 확인 필요                                                     |
| 7   | `experienceStore` 값 신뢰도                               | ✅ 개선      | 응답의 `totalExp`로 덮어씀. 화면 표시는 여전히 서버 재조회                  |

<br />

## 이전 구조와 바꾼 이유

**1차 구조 (전역 감시)**: `RootNavigator`가 전역에서 `experience` 변화를 감시하다가 AsyncStorage의 `@pending_level_up` 키가 있으면 모달을 띄웠습니다. 채점 화면 전에 레벨업 팝업이 먼저 뜨거나, 퀴즈 보상 모달과 이중으로 겹치거나, 남아 있던 플래그가 엉뚱한 시점(다음 날 출석 등)에 소비되는 문제가 있었습니다.

**2차 구조 (2026-11, 화면별 판단 + 클라이언트 추정)**: 각 화면이 자기 보상 모달을 띄우는 시점에 레벨업 여부를 판단하도록 바꿨습니다. 다만 서버가 레벨업 정보를 퀴즈에서만 줬기 때문에, 출석(탐색 진입)과 글 읽기는 서버 현재 경험치에서 이번 보상을 빼 "지급 전 레벨"을 역산하는 임시 추정을 썼습니다.

**현재 구조 (2026-12, 서버 응답 기준)**: 글 읽기·퀴즈 제출 응답이 레벨업 결과를 직접 내려주면서 추정 로직과 추가 API 호출이 사라졌습니다. 출석도 퀴즈 제출 응답으로 들어와서, 레벨업을 유발하는 모든 경로가 서버 판정 하나로 통일됐습니다.

<br />

## 백엔드 API 레퍼런스 (레벨·보상 관련)

### `GET /api/content/:contentId?userId={userId}&isFromHome={isFromHome}`

- 함수: `fetchContentDetail` (`src/api/missionApi.ts`)
- 응답 `data`(`ContentDetail`): 글 정보 + `source`(언론사명, null 가능) + `nextContentId`(null 가능) + `reward: LearningReward | null`
- 이 호출이 서버의 완독 처리와 글 읽기 보상 지급을 겸합니다. 이미 다 읽은 글이면 `reward`는 `null`입니다.

### `POST /api/quiz/submit?userId={userId}`

- 함수: `submitQuiz` (`src/api/missionApi.ts`)
- 요청 바디: `{ quizId: number, selectedNo: number, readContentId: number }`
- 응답 `data`(`SubmitQuizData`): `{ quizResultResponse, reward: LearningReward, nextContentId: number | null, rewardResponse?(구버전), userLevelInformation?(구버전) }`
- 같은 글 재제출 시 **409**.

### `reward.levelUp` (`LevelUpResult`)

- `{ previousLevel, newLevel, characterName, profileUrl, characterVideoUrl }` — 레벨업이 없으면 `null`.

### `GET /api/characters/me?userId={userId}`

- 함수: `fetchCharacterMe` (`useCharacterMe` 훅), `src/api/characterApi.ts`
- `userGrowthInfo.levelEnum`("LEVEL_N" 형식)이 현재 레벨의 진실 공급원. `attendance`는 캐릭터(나의 레벨) 화면의 주간 출석 표시에 사용됩니다.
- `showLevelUpModal`은 타입에만 존재, 코드에서 미사용.

### `GET /api/characters/standards/level?userId={userId}`

- 함수: `fetchCharacterLevel` → `fetchCharacterData`(`useCharacterData` 훅)
- 응답(`CharacterLevelResponse`): `{ currentUserExp, characterLevel, levelStandard: [{ characterLevel, characterName, characterImgUrl, exp, lv1Message }] }`
- `CharacterScreen`의 경험치 바 계산, `MyPageScreen`의 프로필 이미지 선택 등에 사용합니다(레벨업 판단에는 더 이상 쓰지 않음).

### `GET /api/characters/standards/reward`

- 함수: `fetchCharacterReward`, 훅 `useCharacterReward`
- 기준 확인 화면(`PointCriteriaScreen`)에서 사용합니다. 자세한 내용은 [`POINT_FLOW.md`](./POINT_FLOW.md)의 "보상 기준값 관리" 참고.

> **주의**: `src/api/userApi.ts`에도 "level"이 등장하지만(`LevelCategory`: BEGINNER/INTERMEDIATE/ADVANCED), 이건 온보딩에서 고르는 **콘텐츠 난이도** 설정이라 캐릭터 성장 레벨과는 다른 시스템입니다.

<br />

## DEV 모달 미리보기

설정 화면(`SettingScreen`)의 DEV 섹션에서 실제 보상 지급 없이 모달 UI만 확인할 수 있습니다. 예시 배지는 실제 모달과 같은 규칙(`details` → `toRewardChips`)으로 그립니다.

- "레벨업 모달 다시 보기"(현재 레벨 + 1), Lv.2~5 배지, "다음글x" 배지 — 예시 보상: 퀴즈 정답 + 데일리 출석 + 미션 달성
- "경험치 모달 다시 보기"와 "다음글o"/"다음글x" 배지 — 예시 보상: 글 읽기 + 미션 달성

<br />

## 알려진 제약 / 향후 확장

- 레벨 기준이 낮아져서, 배포 직후 기존 사용자가 다음 글 읽기나 퀴즈에서 레벨업 모달을 받을 수 있습니다(서버 안내 사항).
- 레벨업 모달을 만드는 JSX/스타일이 `QuizScreen`/`ArticleDetailScreen`/`SettingScreen`에 비슷하게 중복돼 있습니다. 공용 모달 props 빌더로 뽑아내는 리팩터가 필요합니다.
- 레벨별 표시 정보(`levelData.ts`)는 로컬 고정값이라, 서버가 캐릭터 정보를 바꾸면 앱 업데이트가 필요합니다.
- `UserGrowthInfo.showLevelUpModal` 필드의 의미는 백엔드 확인이 필요합니다.

<br />

## 주요 파일

- `src/store/levelUpStore.ts` — 퀴즈 레벨업 정보를 담아두는 전역 store
- `src/store/experienceStore.ts`, `src/store/pointStore.ts` — 경험치/포인트 로컬 상태
- `src/screens/common/QuizScreen.tsx` — 퀴즈·출석·미션 보상 및 레벨업 모달
- `src/screens/common/ArticleDetailScreen.tsx` — 글 읽기 보상 안내, 레벨업 모달, 다음 글 이동
- `src/screens/myPage/SettingScreen.tsx` — DEV 모달 미리보기
- `src/screens/character/criteria/level/levelData.ts` — 레벨별 표시 정보(로컬 소스)
- `src/utils/rewardDetails.ts` — `details` → 배지 변환
- `src/api/missionApi.ts` — `LearningReward`, `RewardDetail`, `LevelUpResult`, `ContentDetail`, `SubmitQuizData`
- `src/api/characterApi.ts` — `UserGrowthInfo`, `fetchCharacterLevel`/`fetchCharacterData`, `fetchCharacterReward`, `parseLevelNumber`
- `src/hooks/useCharacter.ts` — 캐릭터/레벨 관련 훅 모음
- `src/components/RewardModal.tsx` — 공용 보상/레벨업 모달 컴포넌트
- `src/config/rewards.ts` — 보상 기준 대체값(`DEFAULT_REWARDS_CONFIG`)
