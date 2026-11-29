# 레벨/경험치 플로우

> 최종 갱신: 2026-11-05. 이 문서는 "지금 코드가 실제로 어떻게 동작하는가"를 최대한 상세히 기록합니다.
> 2026-11 백엔드 보상 API 변경(출석·글 읽기 보상을 서버가 지급)을 반영한 내용입니다.
> 팀이 확정한 최종 목표 아키텍처("전역 모달(포인트+레벨업) 플로우")와, 그중 아직 구현되지 않은 부분(임시 조치로 대체된 부분)을 구분해서 읽어주세요.

## 목차

1. [한눈에 보는 요약](#한눈에-보는-요약)
2. [전체 아키텍처](#전체-아키텍처)
3. [데이터 소스 3층 구조](#데이터-소스-3층-구조)
4. [액션별 상세 흐름](#액션별-상세-흐름)
   - [4.1 퀴즈 제출 (정식 지원)](#41-퀴즈-제출-정식-지원)
   - [4.2 일일·위클리 출석 (서버 지급, 레벨업은 클라이언트 추정)](#42-일일위클리-출석-서버-지급-레벨업은-클라이언트-추정)
   - [4.3 글 읽기 (서버 지급, 레벨업은 클라이언트 추정)](#43-글-읽기-서버-지급-레벨업은-클라이언트-추정)
5. [클라이언트 레벨업 추정 알고리즘 상세](#클라이언트-레벨업-추정-알고리즘-상세)
6. [기존 문제점과 해결 상태](#기존-문제점과-해결-상태)
7. [팀 확정 목표 아키텍처 vs 현재 구현 상태](#팀-확정-목표-아키텍처-vs-현재-구현-상태)
8. [이전 구조와 바꾼 이유](#이전-구조와-바꾼-이유)
9. [백엔드 API 레퍼런스 (레벨·보상 관련)](#백엔드-api-레퍼런스-레벨보상-관련)
10. [알려진 제약 / 향후 확장](#알려진-제약--향후-확장)
11. [주요 파일](#주요-파일)

<br />

## 한눈에 보는 요약

- 레벨업을 유발할 수 있는 액션은 **퀴즈 제출, 일일 출석, 위클리 출석, 글 읽기** 4가지입니다.
- 2026-11부터 **네 액션 모두 보상(경험치/포인트) 지급은 서버가 처리**합니다.
  - 퀴즈: `POST /api/quiz/submit` 제출 시
  - 출석: `GET /api/content/explore`(탐색) 그날 첫 호출 시 → 응답의 `attendanceReward`
  - 글 읽기: `GET /api/content/{contentId}`(글 상세) 처음 진입 시 → 응답의 `reward` (5XP)
- 다만 **서버가 레벨업 여부를 직접 알려주는 응답은 여전히 `submitQuiz`(`userLevelInformation`) 하나뿐**입니다.
- 그래서 출석·글 읽기는 **서버가 이미 경험치를 지급한 뒤의 현재 경험치에서 이번 보상을 뺀 "지급 전 경험치" 기준 레벨과, 서버의 현재 레벨을 비교**해서 레벨업 여부를 추정합니다(임시 조치). 예전에는 "현재 경험치 + 로컬로 더할 경험치"로 예측했는데, 지급 주체가 서버로 바뀌면서 비교 기준도 바뀌었습니다.
- 레벨업 UI는 공용 컴포넌트 `RewardModal`을 재사용합니다. 레벨업과 글 읽기는 2단 `split`, 출석·퀴즈의 일반 포인트/경험치 모달은 단일 흰 카드 `compact` 레이아웃을 사용합니다.
- 서버·클라이언트의 최종 목표 계약과 전역 보상 큐 설계는 [`REWARD_SYSTEM_DESIGN.md`](./REWARD_SYSTEM_DESIGN.md)에 정리했습니다.

<br />

## 전체 아키텍처

```mermaid
flowchart LR
    Article["글 상세 진입<br/>GET /api/content/:contentId<br/>(reward)"]
    Quiz["퀴즈 제출<br/>POST /api/quiz/submit<br/>(reward / rewardResponse)"]
    Explore["탐색 진입<br/>GET /api/content/explore<br/>(attendanceReward)"]

    ExpStore["experienceStore /<br/>pointStore (로컬, 서버 응답값으로 동기화)"]
    LevelUpStore["levelUpStore<br/>(QuizScreen 전용,<br/>감지 시점≠표시 시점일 때만 사용)"]

    CharAPI["GET /api/characters/standards/level<br/>(fetchCharacterData)<br/>= 레벨업 여부 추정용 조회"]

    RewardModalNormal["RewardModal<br/>일반 UI"]
    RewardModalLevelUp["RewardModal<br/>레벨업 UI"]

    Article -->|"보상 있을 때 조회"| CharAPI
    Explore -->|"보상 있을 때 조회<br/>(useAttendanceReward)"| CharAPI
    Quiz -.->|"조회 안 함<br/>(서버가 이미 알려줌)"| CharAPI

    Article --> ExpStore
    Explore --> ExpStore
    Quiz --> ExpStore

    Quiz -- "userLevelInformation 있음" --> LevelUpStore
    LevelUpStore -->|"완료 버튼 클릭 시 소비"| RewardModalLevelUp

    CharAPI -->|"현재 레벨 > 지급 전 레벨"| RewardModalLevelUp
    CharAPI -->|"현재 레벨 = 지급 전 레벨"| RewardModalNormal
    Quiz -.->|"userLevelInformation 없음"| RewardModalNormal

    ExpStore -.->|"캐릭터 탭 표시용<br/>(서버 값이 진실 공급원)"| CharacterScreen["CharacterScreen"]
```

**읽는 법**: 퀴즈는 서버가 레벨업 여부를 직접 알려주고, 출석·글 읽기는 서버 지급 후 `fetchCharacterData`로 현재 레벨/경험치를 조회해 레벨업 여부를 스스로 계산한 뒤 레벨업 UI/일반 UI 중 하나로 분기합니다.

<br />

## 데이터 소스 3층 구조

레벨업과 관련된 데이터는 성격이 다른 3개 층으로 나뉘고, 각 층의 소스가 다릅니다. 이 구분을 모르면 "왜 경험치 값이 화면마다 다르게 보이지?" 같은 혼란이 생기기 쉽습니다.

| 층                 | 내용                                     | 소스                                                                                | 진실 공급원 여부                                                                                   |
| ------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| ① 현재 레벨        | "지금 몇 레벨인가"                       | `useCharacterMe()` → `userGrowthInfo.levelEnum` (예: `"LEVEL_3"`)                   | ✅ 서버가 진실 공급원                                                                              |
| ② 레벨별 표시 정보 | 레벨별 캐릭터 이름/이미지/타이틀 문구    | `src/screens/character/criteria/level/levelData.ts`의 `levelList` (로컬 하드코딩)   | ❌ 로컬 고정값                                                                                     |
| ③ 경험치 누적값    | "지금 경험치가 몇인가"                   | `experienceStore`(zustand, 클라이언트가 낙관적으로 누적)                            | ⚠️ 부분적 — 서버 지급값으로 맞추지만, 화면 표시는 서버 `currentExp`를 재조회해 사용                |
| ④ 레벨 기준표      | "레벨 N이 되려면 경험치가 얼마 필요한가" | `fetchCharacterLevel`(`GET /api/characters/standards/level`)의 `levelStandard` 배열 | ✅ 서버가 진실 공급원                                                                              |

레벨업 **판단**에는 ①(현재 레벨, 서버)과 ④(레벨 기준표, 서버)를 쓰고, 레벨업 **화면 표시**에는 ②(로컬 `levelData.ts`)를 씁니다. 즉 "레벨업했다/안 했다"는 서버 값 기반으로 계산하지만, 그 결과를 그려주는 이미지·이름·문구는 로컬 상수에서 가져옵니다 — 서버가 캐릭터 리뉴얼 등으로 레벨 표시 정보를 바꾸면 앱 업데이트 없이는 반영되지 않습니다.

<br />

## 액션별 상세 흐름

### 4.1 퀴즈 제출 (정식 지원)

유일하게 서버가 레벨업 여부를 직접 알려주는 경로입니다.

```mermaid
sequenceDiagram
    participant U as 사용자
    participant Q as QuizScreen
    participant API as 서버 (POST /api/quiz/submit)
    participant LU as levelUpStore
    participant M as RewardModal

    U->>Q: 답안 선택 후 제출
    Q->>API: POST /api/quiz/submit?userId={userId}<br/>body: {quizId, selectedNo, readContentId}
    API-->>Q: 200 OK<br/>{status, message, data: {quizResultResponse,<br/>reward 또는 rewardResponse,<br/>userLevelInformation?}}
    Q->>Q: setPoints(totalPoint) 또는 addPoints(earnedPoint)<br/>addExperience(earnedExp)
    alt userLevelInformation 있음 (레벨업 발생)
        Q->>LU: setPendingLevelUp({levelCode, characterName, ...})
    end
    Note over Q,U: 사용자에게 정답/오답 채점 결과(quizResultResponse) 화면 표시
    U->>Q: "완료" 버튼 클릭
    Q->>LU: pendingLevelUp 조회 (isLevelUp = !!pendingLevelUp)
    alt pendingLevelUp 있음
        Q->>M: 레벨업 UI 표시<br/>(레벨 캐릭터 이미지 + "축하해요! 레벨 업!" + Lv.N 캐릭터명)
        Q->>LU: clearPendingLevelUp()
    else 없음
        Q->>M: 일반(폭죽) UI 표시<br/>("+earnedExp XP" + "경험치를 획득했어요!")
    end
```

**요청/응답 상세**:

- 엔드포인트: `POST /api/quiz/submit?userId={userId}`
- 요청 바디(`SubmitQuizRequest`): `{ quizId: number, selectedNo: number, readContentId: number }`
- 응답(`SubmitQuizApiResponse.data`, 타입 `SubmitQuizData`):
  - `quizResultResponse: { quizId, selectedNo, isAnswerCorrect, correctChoiceNo, correctChoiceText }` — 채점 결과
  - `reward?: EarnedReward | null` / `rewardResponse?: { earnedPoint, earnedExp }` — 이번 제출로 획득한 포인트/경험치. 공지상 `reward`가 새로 추가돼 `reward ?? rewardResponse` 순서로 읽습니다(실제 필드는 미확인). 기준값은 정답 30P/20XP, 오답 15P/10XP이며 **글 읽기 경험치 5XP는 더 이상 포함되지 않습니다.** 실제 지급값은 응답값을 그대로 신뢰합니다.
  - `reward.totalPoint`가 있으면 `setPoints`로 서버 잔액에 맞추고, 없으면 `addPoints(earnedPoint)`를 호출합니다.
- 같은 글의 퀴즈를 다시 제출하면 **409**가 옵니다. 안내 토스트("이미 제출한 퀴즈예요", 서버 메시지 우선) 후 원래 화면으로 돌려보냅니다.
  - `userLevelInformation?: { title, message, profileUrl, levelCode, characterName }` — **레벨업이 발생했을 때만 존재**. 없으면(`undefined`) 레벨업이 아님.

**왜 감지 시점과 표시 시점이 다른가**: `addPoints`/`addExperience`는 API 응답을 받는 즉시 호출되지만, 사용자는 아직 정답/오답 피드백 화면을 보고 있는 중이라 레벨업 모달을 바로 띄울 수 없습니다. 그래서 감지 결과(`userLevelInformation`)를 `levelUpStore`에 잠깐 보관해뒀다가, 사용자가 "완료" 버튼을 눌러 리워드 모달을 띄우는 시점에 꺼내 씁니다. 이게 `levelUpStore`가 존재하는 유일한 이유이며, 출석/글 읽기는 감지와 표시가 같은 함수 안에서 동기적으로 끝나기 때문에 이 store를 쓰지 않습니다.

리워드 칩(포인트/경험치 표시)과 하단 버튼("다음 글 보기" / "지금은 괜찮아요") 구성·동작은 레벨업 여부와 무관하게 동일합니다. 바뀌는 건 상단 이미지와 문구뿐입니다.

<br />

### 4.2 일일·위클리 출석 (서버 지급, 레벨업은 클라이언트 추정)

출석 처리와 보상 지급은 **서버가 탐색 API(`GET /api/content/explore`) 호출 시점에** 처리합니다. 클라이언트는 탐색 화면(`SearchScreen`)에서 응답의 `attendanceReward`를 감지해 `useAttendanceReward` 훅으로 안내만 합니다.

```mermaid
sequenceDiagram
    participant S as SearchScreen
    participant ExploreAPI as GET /api/content/explore
    participant H as useAttendanceReward
    participant LevelAPI as GET /api/characters/standards/level
    participant RM as RewardModal

    S->>ExploreAPI: 탐색 목록 조회 (useExploreContents)
    ExploreAPI-->>S: {contents, ..., attendanceReward}
    Note over ExploreAPI: 그날 첫 호출에만 값이 있음<br/>이미 출석/처리 오류면 null
    alt attendanceReward 있음
        S->>H: handleAttendanceReward(attendanceReward)
        H->>H: 이미 처리한 보상 객체면 무시 (모듈 스코프 WeakSet)
        H->>H: setPoints(totalPoint) 또는 addPoints(earnedPoint)<br/>addExperience(earnedExp)
        H->>LevelAPI: fetchCharacterData()
        LevelAPI-->>H: {currentUserExp, characterLevel, levelStandard[]}
        Note over H: expBefore = currentExp - earnedExp<br/>expBefore 기준 레벨 < currentLevel 이면 레벨업
        alt isLevelUp
            H->>RM: showRewardModal (split 레벨업 UI, 버튼 "확인" 1개)
        else
            H->>RM: showRewardModal (compact 포인트·경험치, 버튼 "확인" 1개)
        end
    end
```

**요청/응답 상세**:

- 출석 판정과 지급은 서버가 합니다. 예전에 홈(`MissionScreen` Effect 4)에서 AsyncStorage(`@daily_mission_entry`)로 하루 1회를 판단하고 로컬 지급하던 로직은 제거됐습니다. 일요일 주간 출석표 확인은 분석 이벤트 구분 용도로만 `useAttendanceReward`에 남아 있습니다.
- `attendanceReward`: 공통 보상 타입 `EarnedReward`(`{ earnedPoint?, earnedExp?, totalPoint? }`). 필드가 비어 있으면 데일리 기준값(10P/5XP)으로 대체합니다. 위클리 보상이 합산돼서 오는지는 미확인입니다.
- 레벨업 추정에 `GET /api/characters/standards/level?userId={userId}` 호출(`fetchCharacterData`). 알고리즘은 [아래](#클라이언트-레벨업-추정-알고리즘-상세) 참고.
- 중복 표시 방지: React Query가 같은 응답 객체를 캐시에서 계속 재사용하므로, 처리한 보상 객체를 `WeakSet`에 기록합니다. 탭 재진입·리렌더링에도 모달은 한 번만 뜹니다.
- 분석 이벤트(`reward_popup_view`, `reward_popup_action`, `level_up_popup_view`)는 `reward_source: daily_attendance`로 전송합니다. 일요일이면 `fetchCharacterMe`로 주간 출석표(나의 레벨 화면과 같은 서버 `attendance`)를 조회해 월~토가 전부 출석이면 `weekly_attendance` 이벤트를 별도로 전송하고, `reward_popup_action`에 `includes_weekly_reward`를 포함합니다. 이 판정은 분석 이벤트에만 쓰고 지급·잔액에는 영향을 주지 않습니다.

<br />

### 4.3 글 읽기 (서버 지급, 레벨업은 클라이언트 추정)

글 읽기 보상(5XP)은 **서버가 글 상세 진입 시점(`fetchContentDetail`)에 지급**합니다. 처음 읽는 글이면 응답에 `reward`가 담겨 오고, 다시 읽는 글이면 `null`입니다(무료/포인트/광고 해제 여부와 무관). `ArticleDetailScreen`은 이 값을 보관해두었다가 안내만 합니다.

**진입 시**:

- `reward`를 `readRewardRef`에 보관하고, 값이 있으면 `addExperience(earnedExp)`로 로컬 경험치를 맞춘 뒤 캐릭터/내역 데이터를 프리페치합니다.
- 예전의 AsyncStorage dedup(`@article_read_reward_{articleId}`)과 클라이언트 지급 함수(`grantArticleReadReward`)는 제거됐습니다. 중복 지급 방지는 서버가 담당합니다.

**경로 A — "다 읽었어요" 버튼 클릭**:

```mermaid
sequenceDiagram
    participant U as 사용자
    participant A as ArticleDetailScreen
    participant LevelAPI as GET /api/characters/standards/level
    participant RM as RewardModal

    Note over A: 진입 시 fetchContentDetail 응답의 reward를 readRewardRef에 보관
    U->>A: "다 읽었어요" 버튼 클릭
    A->>A: hasShownReadRewardRef = true<br/>readRewardExp = reward?.earnedExp ?? 5 (보상 없으면 0)
    alt 보상 있음 (처음 읽는 글)
        A->>LevelAPI: fetchCharacterData()
        LevelAPI-->>A: {currentUserExp, characterLevel, levelStandard[]}
        Note over A: expBefore = currentExp - readRewardExp<br/>expBefore 기준 레벨 < currentLevel 이면 레벨업
        alt isLevelUp
            A->>RM: 레벨업 UI (버튼 2개 유지: "다음 글 보기" / "퀴즈 풀고 더 얻기")
        else
            A->>RM: 일반 UI "+N XP" + 칩 "글 읽기 +N" (버튼 2개)
        end
    else 보상 없음 (다시 읽는 글)
        A->>RM: "글을 다 읽었어요!" 문구만, 칩 없음 (버튼 2개)
    end
```

**경로 B — "다 읽었어요"를 누르지 않고 화면 이탈**:

`useFocusEffect` cleanup에서, 받은 보상이 있고 아직 안내하지 않았으면 옛 `showModal` + `ExperienceModalContent`(버튼 "확인" 1개)로 "경험치 획득!" 팝업을 **한 번만** 띄웁니다. 지급은 진입 시 이미 끝났으므로 안내 역할만 합니다. 이 경로는 레벨업 UI가 없습니다.

**요청/응답 상세**:

- `GET /api/content/:contentId?userId={userId}&isFromHome={isFromHome}` (`fetchContentDetail`). 이 호출이 서버의 "완독 처리"와 **글 읽기 보상 지급**을 겸합니다.
- 응답 `data.reward`: 공통 보상 타입 `EarnedReward`. 경험치 필드가 없으면 기준값 5XP로 대체합니다. `reward`가 `data` 안에 오는지 같은 레벨에 오는지는 미확인입니다.
- 리워드 칩에는 `{ label: '글 읽기', value: N }`만 표시합니다 — 이 시점에 실제로 지급되는 보상이 글 읽기 경험치 하나뿐이기 때문입니다.
- 글 읽기 경험치는 **퀴즈 보상에 합산되지 않습니다.** "퀴즈 풀고 더 얻기"로 이동해도 퀴즈 모달에는 퀴즈 보상만 표시됩니다.

**버튼 구성이 출석/퀴즈와 다른 이유**: 팀이 공유한 다이어그램에서, 퀴즈·출석의 레벨업 모달은 버튼 1개로 줄어들지만 **글 읽기 모달만 예외적으로 버튼 2개("다음 글 보기"+"퀴즈 풀고 더 얻기")를 유지**하도록 명시되어 있습니다(2026-08-30 확인). "다음 글 보기"는 백엔드가 다음 글 id를 내려주기 전까지 임시 링크로 연결돼 있습니다.

**더 읽을 추천 글이 없을 때**: 글 상세 응답의 `nextContentId`(필드명 미확정, 코드에 `TODO(API)`)가 `null`이면 "다음 글 보기"를 빼고, 버튼 영역 위에 "추천 글을 다 읽었어요!" 안내 문구를 넣은 뒤 "퀴즈 풀고 더 얻기"를 주 버튼으로 보여줍니다("지금은 괜찮아요"는 유지). 필드가 아직 없으면(`undefined`) 기존 구성 그대로이고, 레벨업 UI일 때도 같은 규칙을 적용합니다. 안내 문구는 `RewardModal`의 `actionsTopContent` prop으로 전달합니다.

분석 이벤트는 Firebase와 Mixpanel에 같은 이름으로 전송합니다. `다 읽었어요`에서 `article_read_complete`, 팝업 노출에서 `reward_popup_view`(`xp_amount`는 서버 지급값, 다시 읽는 글은 0), 팝업 선택에서 `reward_popup_action`, 레벨업 UI가 표시되면 `level_up_popup_view`가 발생합니다. 클라이언트 추정 경로는 `level_result_source: client_estimate`, 퀴즈 서버 판정은 `server`로 구분합니다.

<br />

## 클라이언트 레벨업 추정 알고리즘 상세

출석(`useAttendanceReward`)과 글 읽기(`ArticleDetailScreen`)는 **같은 알고리즘을 각자 파일에 구현**하고 있습니다. 서버가 이미 경험치를 지급한 상태이므로, "지급 전"과 "지급 후(현재)" 레벨을 비교합니다.

```
0. 이번 보상 경험치(earnedExp)가 0이면 추정하지 않음 (레벨업 아님)

1. try { const { currentLevel, currentExp, levelStandard } = await fetchCharacterData() }
   - fetchCharacterData는 fetchCharacterLevel(GET /api/characters/standards/level)을 감싸
     { currentLevel(number), currentExp(number), nextLevelExp, levelStandard } 형태로 반환
   - 서버가 이미 지급했으므로 currentExp/currentLevel은 "지급 후" 값
   - 실패 시 catch에서 isLevelUp = false로 유지하고 일반 모달 표시

2. expBeforeReward = max(0, currentExp - earnedExp)   // 지급 전 경험치

3. levelStandard(오름차순)를 뒤에서부터 순회해 expBeforeReward >= levelStandard[i].exp 를
   처음 만족하는 항목 = 지급 전 레벨 기준 (standardBefore)

4. standardBefore.characterLevel("LEVEL_N")을 /LEVEL_(\d+)/로 파싱 → levelBeforeReward

5. if (levelBeforeReward && currentLevel > levelBeforeReward):
     isLevelUp = true
     newLevelData = levelList.find(level => level.id === currentLevel)  // 로컬 levelData.ts의 표시 정보
```

**예전 방식과 달라진 점**: 예전에는 클라이언트가 로컬로만 경험치를 더했기 때문에 "서버 현재 경험치 + 더할 경험치"로 **미래 레벨을 예측**했습니다. 이제는 서버가 실제로 지급한 뒤라 **과거(지급 전) 레벨을 역산**합니다. 예측이 아니라 실제 반영 결과를 기준으로 하므로 정확도가 높아졌습니다.

**남은 위험**:

- `fetchCharacterData` 호출 전에 다른 경로(다른 기기의 동시 요청 등)로 경험치가 더 늘었다면, 지급 전 경험치 역산이 틀릴 수 있습니다.
- 서버 응답의 경험치 필드(`earnedExp`)가 없어 기준값으로 대체한 경우, 실제 지급값과 다르면 역산이 틀릴 수 있습니다.
- 정식 해결은 각 보상 응답이 퀴즈처럼 레벨업 정보를 함께 내려주는 것입니다(코드에 `TODO(API)`로 표시).

<br />

## 기존 문제점과 해결 상태

| #   | 기존 문제                                                                     | 상태          | 비고                                                                                                       |
| --- | ----------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | 출석·글 읽기 보상이 서버에 통보되지 않음 (로컬 전용 지급)                     | ✅ 해결       | 서버가 탐색/글 상세 진입 시 지급                                                                           |
| 2   | 레벨업 예측이 실제 서버 반영과 무관함                                         | ⚠️ 개선       | 서버 지급 후 결과를 기준으로 역산. 서버가 레벨업 정보를 직접 주기 전까지는 추정                            |
| 3   | 서버·프론트가 출석을 각각 독립적으로 처리 (`DAILY_MISSION_ENTRY_KEY` vs 서버) | ✅ 해결       | 클라이언트 출석 판정 제거, 서버 기준으로 일원화                                                            |
| 4   | 레벨업 모달 JSX·추정 알고리즘 코드 중복                                       | ⚠️ 부분 개선  | 출석 로직은 `useAttendanceReward`로 분리. 퀴즈/글 읽기/설정/출석 훅 사이 모달 props 중복은 남아 있음        |
| 5   | `LevelUpInfo` 죽은 타입                                                       | 🔲 그대로     | `missionApi.ts`에 미사용 타입으로 남아 있음                                                                |
| 6   | `UserGrowthInfo.showLevelUpModal` 필드 미사용                                 | 🔲 그대로     | 백엔드에 의미 확인 필요                                                                                    |
| 7   | `experienceStore` 값 신뢰도 (로컬 전용 보상 섞임)                             | ✅ 개선       | 모든 보상이 서버 지급값 기준으로 반영됨. 화면 표시는 여전히 서버 재조회                                    |

<br />

## 팀 확정 목표 아키텍처 vs 현재 구현 상태

| 항목                               | 목표(다이어그램)                                            | 현재 구현                                                                 | 상태                         |
| ---------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------- |
| 퀴즈 레벨업 모달                   | RewardModal 계열, 버튼 1개                                  | `RewardModal`, 버튼 1개                                                   | ✅ 완료                      |
| 출석 레벨업 모달                   | RewardModal 계열, 버튼 1개                                  | `RewardModal`, 버튼 1개 (`useAttendanceReward`, 클라이언트 추정 기반)     | ⚠️ 임시 조치로 완료          |
| 글 읽기 레벨업 모달                | RewardModal 계열, **버튼 2개 유지**                         | `RewardModal`, 버튼 2개 (클라이언트 추정 기반)                            | ⚠️ 임시 조치로 완료          |
| 출석의 일반(레벨업 아님) 모달      | 단일 흰 카드 포인트·경험치 모달                             | `RewardModal`의 `compact` 레이아웃, 버튼 `확인`                           | ✅ 완료                      |
| 글 읽기의 일반(레벨업 아님) 모달   | RewardModal 계열                                            | `RewardModal` 사용                                                        | ✅ 완료                      |
| 서버·프론트 출석 이원화 문제       | (다이어그램에 문제로 명시)                                  | 서버가 탐색 API 호출 시 출석 처리, 클라이언트 판정 제거                   | ✅ 해결 (2026-11)            |
| 보상 지급을 서버가 처리            | 모든 보상 지급을 서버 트랜잭션으로                          | 퀴즈·출석·글 읽기·광고 모두 서버 지급                                     | ✅ 해결 (2026-11)            |
| 레벨업 판단을 서버 API가 직접 응답 | 모든 보상 API가 `userLevelInformation`류 필드를 응답에 포함 | 퀴즈만 해당, 출석/글 읽기는 클라이언트 추정                               | 🔲 백엔드 작업 필요          |

> 참고: 팀에서 출석 기준을 "학습(읽기+퀴즈) 1회 완료 시 출석"으로 바꾸기로 했지만(2026-11), 현재 구현은 우선 전달받은 백엔드 명세(탐색 진입 시 출석)를 따릅니다. 기준이 바뀌면 출석 보상을 받는 위치만 `SearchScreen`에서 퀴즈/글 상세로 옮기면 됩니다(`useAttendanceReward`는 그대로 재사용 가능).

<br />

## 이전 구조와 바꾼 이유

**예전 구조**: `RootNavigator`가 전역에서 `experience` 값 변화를 감시하다가, AsyncStorage의 `@pending_level_up` 키가 있으면 별도 모달(`showModal` + `LevelUpModalContent`)을 띄웠습니다. 이 키는 퀴즈 제출 시에만 기록됐습니다.

**문제점**:

1. `experience`는 전역 store라 퀴즈 제출 시 `addExperience()`가 호출되는 순간 바로 effect가 실행됩니다. 그런데 사용자는 아직 정답/오답 피드백 화면도 보지 못한 시점이라, 화면 전환 전에 레벨업 팝업이 먼저 튀어나오는 문제가 있었습니다.
2. 이후 사용자가 "완료" 버튼을 눌러 QuizScreen 자체 리워드 모달을 띄우면, 방금 뜬 레벨업 모달과 이중으로 겹쳐 노출됐습니다.
3. `experience`는 소스와 무관한 전역 값이기 때문에, 퀴즈가 아닌 다른 액션(출석 등)으로 경험치가 올라도 감시 effect 자체는 실행됩니다. 다만 실제 레벨업 여부 판단은 여전히 퀴즈가 남긴 `@pending_level_up` 값에만 의존했습니다. 즉, 어떤 이유로 이 플래그가 곧바로 소비되지 못하고 AsyncStorage에 남아있었다면, 그 다음 번 경험치 변화(예: 다음 날 출석 체크) 시점에 뒤늦게 튀어나올 수 있었습니다.
   - **"출석으로 레벨업했는데 홈에서 레벨업 모달이 떴다"는 이전 테스트 관찰은 이 케이스였을 가능성이 높습니다.** 출석 자체가 레벨업을 감지한 게 아니라, 이전 퀴즈 세션에서 남아있던 플래그가 무관한 타이밍에 뒤늦게 소비된 것으로 추정됩니다 (출석 API에는 애초에 레벨업 정보가 없습니다).

**현재 구조**: 각 화면이 자기 보상을 지급하는 시점에 레벨업 여부를 판단(퀴즈는 서버 응답으로, 출석·글 읽기는 클라이언트 추정으로)하고, 자기 리워드 모달을 띄우는 시점에 바로 UI만 전환합니다. 표시 순서가 화면 자체 로직에 종속되므로 위 1)·2)번 문제가 구조적으로 재발하지 않습니다. 3)번 문제(전역 플래그가 엉뚱한 시점에 소비됨)도 전역 감시 effect 자체가 사라졌으므로 재발하지 않습니다.

<br />

## 백엔드 API 레퍼런스 (레벨·보상 관련)

### `POST /api/quiz/submit?userId={userId}`

- 함수: `submitQuiz` (`src/api/missionApi.ts`)
- 요청 바디: `{ quizId: number, selectedNo: number, readContentId: number }`
- 응답: `{ status, message, data: { quizResultResponse: { quizId, selectedNo, isAnswerCorrect, correctChoiceNo, correctChoiceText }, reward?: EarnedReward | null, rewardResponse?: { earnedPoint, earnedExp }, userLevelInformation?: { title, message, profileUrl, levelCode, characterName } } }`
- 같은 글 재제출 시 **409**. 보상은 첫 제출 때만 지급되고, 글 읽기 경험치는 포함되지 않습니다.
- **레벨업 여부를 서버가 직접 알려주는 유일한 API.**

### `GET /api/content/:contentId?userId={userId}&isFromHome={isFromHome}`

- 함수: `fetchContentDetail` (`src/api/missionApi.ts`)
- 응답 `data`(`ContentDetail`): 글 정보 + `reward?: EarnedReward | null` — 처음 읽을 때만 값이 있음(5XP).
- 이 호출이 서버의 완독 처리와 글 읽기 보상 지급을 겸합니다.

### `GET /api/content/explore` (`/explore/:category`)

- 함수: `fetchExploreContents` (`src/api/contentApi.ts`), 훅 `useExploreContents`
- 응답(매핑 후 `ExploreResponse`): 목록·페이지 메타 + `attendanceReward?: EarnedReward | null` — 그날 첫 호출에만 값이 있고, 이미 출석했거나 출석 처리 오류면 `null`.

### `GET /api/characters/me?userId={userId}`

- 함수: `fetchCharacterMe` (`useCharacterMe` 훅으로 감쌈), `src/api/characterApi.ts`
- 응답: `{ status, message?, data: { userGrowthInfo: { levelName, levelEnum, characterVideoUrl, progressPercent, currentExp, currentPoint, showLevelUpModal }, attendance: { monday..sunday }, missions: [...] } }`
- `userGrowthInfo.levelEnum`("LEVEL_N" 형식)이 **현재 레벨의 진실 공급원.**
- `attendance`는 서버 출석 기록으로, 캐릭터(나의 레벨) 화면의 주간 출석 표시와 위클리 출석 분석 이벤트 판정(`useAttendanceReward`)에 사용됩니다.
- `showLevelUpModal`은 타입에만 존재, 코드에서 미사용.

### `GET /api/characters/standards/level?userId={userId}`

- 함수: `fetchCharacterLevel` → 이를 가공하는 `fetchCharacterData`(`useCharacterData` 훅), `src/api/characterApi.ts`
- 응답(`CharacterLevelResponse`): `{ currentUserExp, characterLevel, levelStandard: [{ characterLevel, characterName, characterImgUrl, exp, lv1Message }] }` (`levelStandard`는 오름차순)
- 출석/글 읽기의 **레벨업 클라이언트 추정에 사용되는 핵심 API.** `CharacterScreen`의 경험치 바 계산, `MyPageScreen`의 프로필 이미지 선택에도 사용됩니다.

### `GET /api/characters/standards/reward`

- 함수: `fetchCharacterReward`, 훅 `useCharacterReward` (`src/api/characterApi.ts`, `src/hooks/useCharacter.ts`)
- 응답(`CharacterRewardResponse`): `{ descriptions: [{ rewardType, description }], rewards: [{ type, item, point, exp }] }`
  - `type`: `ATTENDANCE_TODAY` / `ATTENDANCE_WEEK` / `READ_CONTENT` / `QUIZ_CORRECT` / `QUIZ_WRONG` / `WATCH_AD`
- 기준 확인 화면(`PointCriteriaScreen`)에서 사용합니다. 자세한 내용은 [`POINT_FLOW.md`](./POINT_FLOW.md)의 "보상 기준값 관리" 참고.

> **주의**: `src/api/userApi.ts`에도 "level"이 등장하지만(`LevelCategory`: BEGINNER/INTERMEDIATE/ADVANCED, `updateUserLevel`, `/api/levels/:level`), 이건 온보딩에서 고르는 **콘텐츠 난이도** 설정이라 캐릭터 성장 레벨과는 이름만 같을 뿐 완전히 다른 시스템입니다.

<br />

## 알려진 제약 / 향후 확장

- 출석·글 읽기의 레벨업 판단은 클라이언트 추정입니다. 각 보상 응답이 퀴즈의 `userLevelInformation`과 같은 형태의 필드를 내려주면, 해당 화면에서 `levelUpStore.setPendingLevelUp()` 호출 또는 직접 분기로 바꾸고 추정 로직을 걷어낼 수 있습니다.
- 레벨업 모달을 만드는 JSX/스타일이 `QuizScreen`/`ArticleDetailScreen`/`useAttendanceReward`/`SettingScreen`에 거의 동일하게 중복돼 있습니다. 공용 모달 props 빌더로 뽑아내는 리팩터가 필요합니다.
- 응답 필드 중 실제 서버 응답으로 확인하지 못한 항목은 코드에 `TODO(API)`로 표시했습니다(목록은 [`POINT_FLOW.md`](./POINT_FLOW.md)의 "미확인 사항" 참고).
- `UserGrowthInfo.showLevelUpModal` 필드가 실제로 채워지는지, 정확한 의미는 백엔드 확인이 필요합니다.
- 설정 화면(`SettingScreen`)의 DEV 섹션에서 실제 보상 지급 없이 모달 UI만 미리 확인할 수 있습니다.
  - "레벨업 모달 다시 보기"(현재 레벨 + 1), Lv.2~5 배지, "다음글x" 배지(다음 추천 글이 없을 때의 레벨업 모달)
  - "경험치 모달 다시 보기"와 "다음글o"/"다음글x" 배지(글 상세 "다 읽었어요" 경험치 모달의 다음 글 유무별 구성)

<br />

## 주요 파일

- `src/store/levelUpStore.ts` — 레벨업 정보를 담아두는 전역 store (QuizScreen 전용)
- `src/store/experienceStore.ts`, `src/store/pointStore.ts` — 경험치/포인트 로컬 상태
- `src/screens/common/QuizScreen.tsx` — 서버 `userLevelInformation`으로 레벨업을 정식 소비하는 화면
- `src/screens/common/ArticleDetailScreen.tsx` — 글 읽기 보상 안내(서버 `reward`), 레벨업 임시 추정 ("다 읽었어요" 경로만)
- `src/hooks/useAttendanceReward.tsx` — 출석 보상 안내(서버 `attendanceReward`), 레벨업 임시 추정, 출석 모달
- `src/screens/search/SearchScreen.tsx` — 탐색 응답의 출석 보상 감지
- `src/screens/myPage/SettingScreen.tsx` — "레벨업 모달 다시 보기"(도움말 섹션)
- `src/screens/character/criteria/level/levelData.ts` — 레벨별 표시 정보(로컬 소스)
- `src/api/missionApi.ts` — `EarnedReward`, `ContentDetail.reward`, `SubmitQuizData`, 미사용 `LevelUpInfo` 타입
- `src/api/contentApi.ts` — `ExploreResponse.attendanceReward`
- `src/api/characterApi.ts` — `UserGrowthInfo`(서버 레벨 진실 공급원), `fetchCharacterLevel`/`fetchCharacterData`, `fetchCharacterReward`
- `src/hooks/useCharacter.ts` — `useCharacterMe`, `useCharacterData`, `useCharacterReward` 등 캐릭터/레벨 관련 훅 모음
- `src/components/RewardModal.tsx` — 공용 보상/레벨업 모달 컴포넌트
- `src/config/rewards.ts` — 보상 기준 대체값(`DEFAULT_REWARDS_CONFIG`, 서버 기준표와 동일하게 유지)
