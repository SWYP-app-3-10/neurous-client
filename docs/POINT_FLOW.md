# 포인트 플로우

> 최종 갱신: 2026-12-12. 이 문서는 "지금 코드가 실제로 어떻게 동작하는가"를 최대한 상세히 기록합니다.
> 2026-12 백엔드 "학습 보상 응답" 변경(글 읽기·퀴즈 제출 응답 하나로 보상·출석·미션·레벨업·다음 글 전달)을 반영한 내용입니다.
> 서버 응답 형식 중 아직 문서/실제 응답으로 확인하지 못한 부분은 [미확인 사항](#미확인-사항-todoapi)에 모아두었고, 코드에는 `TODO(API)` 주석으로 남아 있습니다.

## 목차

1. [한눈에 보는 요약](#한눈에-보는-요약)
2. [전체 아키텍처](#전체-아키텍처)
3. [학습 보상 응답 (reward)](#학습-보상-응답-reward)
4. [포인트 지급 경로별 상세](#포인트-지급-경로별-상세)
   - [4.1 글 읽기](#41-글-읽기)
   - [4.2 퀴즈 제출 (퀴즈·출석·미션)](#42-퀴즈-제출-퀴즈출석미션)
   - [4.3 광고 시청 리워드](#43-광고-시청-리워드)
5. [포인트 사용(차감) 흐름 — 아티클 포인트 구매](#포인트-사용차감-흐름--아티클-포인트-구매)
6. [진실 공급원: 서버 vs 로컬 pointStore](#진실-공급원-서버-vs-로컬-pointstore)
7. [기존 문제점과 해결 상태](#기존-문제점과-해결-상태)
8. [포인트 획득 내역 조회](#포인트-획득-내역-조회)
9. [보상 기준값 관리](#보상-기준값-관리)
10. [미확인 사항 (TODO(API))](#미확인-사항-todoapi)
11. [알려진 제약 / 위험](#알려진-제약--위험)
12. [주요 파일](#주요-파일)

<br />

## 한눈에 보는 요약

- 포인트는 **퀴즈 정답/오답, 데일리/위클리 출석, 오늘의 미션 달성, 광고 시청 리워드**에서 지급되고, **아티클(글) 잠금 해제**에 사용(차감)됩니다.
- **모든 지급은 서버가 처리하고, 응답으로 지급 결과를 알려줍니다.** 클라이언트는 지급 여부를 판단하지 않고, 응답의 잔액으로 로컬 상태를 맞춘 뒤 안내(모달/토스트)만 담당합니다.
  - 글 읽기: `GET /api/content/{contentId}` 응답의 `reward` (글 읽기 경험치 + 미션 보상)
  - 퀴즈 제출: `POST /api/quiz/submit` 응답의 `reward` (퀴즈 + 데일리/위클리 출석 + 미션 보상)
  - 광고: `POST /api/content/:contentId/purchase/ad` 응답의 `reward`
- **출석은 학습 1회(글을 다 읽고 퀴즈 제출) 기준**입니다. 예전처럼 탐색 화면 진입 시 지급되지 않으며, 탐색 응답의 `attendanceReward`와 이를 처리하던 `useAttendanceReward` 훅은 삭제됐습니다.
- 보상 모달은 `reward.details` 항목마다 배지 하나를 그리고, 배지에는 **경험치만** 표시합니다(라벨은 시안의 짧은 문구, `src/utils/rewardDetails.ts`).
- 해제(차감)·보상 응답이 **처리 후 최종 잔액(`totalPoint`, `totalExp`)** 을 내려주므로, 로컬 `pointStore`/`experienceStore`는 서버 잔액으로 덮어씁니다(`setPoints`, `setExperience`).
- 글 열람 비용은 **25P**, 광고 시청 보상은 **40P**입니다.

<br />

## 전체 아키텍처

```mermaid
flowchart LR
    Read["글 읽기<br/>GET /api/content/{id}<br/>(reward: 글 읽기 + 미션)"]
    Quiz["퀴즈 제출<br/>POST /api/quiz/submit<br/>(reward: 퀴즈 + 출석 + 미션)"]
    Ad["광고 시청 해제<br/>POST /purchase/ad<br/>(reward + totalPoint)"]
    Purchase["포인트 해제<br/>POST /purchase/point<br/>(usedPoint + totalPoint)"]

    Server["서버 (지급·차감·레벨업 판정)<br/>= 잔액 진실 공급원"]
    Store["pointStore / experienceStore (로컬)<br/>응답의 totalPoint / totalExp로 동기화"]

    Read --> Server
    Quiz --> Server
    Ad --> Server
    Purchase --> Server
    Server -->|"응답값으로 동기화"| Store
    Server -->|"화면 표시"| CharacterScreen["CharacterScreen 등"]
    Store -.->|"fetchContentAccess가 currentPoints를<br/>안 내려줄 때만 fallback으로 읽힘"| ArticleNav["useArticleNavigation"]
```

<br />

## 학습 보상 응답 (reward)

글 읽기와 퀴즈 제출 응답은 같은 `reward` 구조(`LearningReward`, `src/api/missionApi.ts`)를 사용합니다.

| 필드                    | 타입             | 설명                                                                       |
| ----------------------- | ---------------- | -------------------------------------------------------------------------- |
| `earnedPoint`           | number           | 이번 요청으로 받은 포인트 합계                                             |
| `earnedExp`             | number           | 이번 요청으로 받은 경험치 합계 (모달의 "획득한 총 경험치")                 |
| `details`               | array            | 항목별 내역 `{ type, message, point, exp }` — 배지 하나 = 항목 하나        |
| `totalPoint`            | number           | 지급 후 보유 포인트                                                        |
| `totalExp`              | number           | 지급 후 보유 경험치                                                        |
| `currentLevel`          | string           | 지급 후 레벨 (`LEVEL_1` ~ `LEVEL_5`)                                       |
| `isLevelUp` / `levelUp` | boolean / object | 레벨업 여부와 정보 ([`LEVEL_UP_FLOW.md`](./LEVEL_UP_FLOW.md) 참고)         |
| `isMissionCompleted`    | boolean          | 이번 요청으로 미션 하나를 완료했는지                                       |
| `isAllMissionCompleted` | boolean          | 이번 요청으로 오늘 미션을 모두 완료했는지                                  |
| `isDailyAttendance`     | boolean          | 이번 요청으로 오늘 출석이 처리됐는지 (퀴즈 제출에서만 true 가능)           |
| `isWeeklyAttendance`    | boolean          | 이번 요청으로 이번 주(월~일) 출석을 모두 채웠는지 (일요일 퀴즈 제출에서만) |

**보상 항목 (`details[].type`)과 배지 라벨**

| type                             | 포인트 | 경험치 | 나오는 응답        | 배지 라벨      |
| -------------------------------- | ------ | ------ | ------------------ | -------------- |
| `READ_THE_CONTENT`               | 0      | 15     | 글 읽기            | 글 읽기        |
| `QUIZ_ANSWERS`                   | 30     | 10     | 퀴즈 제출          | 퀴즈           |
| `QUIZ_CHALLENGE`                 | 15     | 5      | 퀴즈 제출          | 퀴즈           |
| `ATTENDANCE_COMPLETED_TODAY`     | 10     | 5      | 퀴즈 제출          | 데일리 출석    |
| `ATTENDANCE_COMPLETED_THIS_WEEK` | 40     | 5      | 퀴즈 제출          | 위클리 출석    |
| `MISSION_ACCOMPLISHED_TODAY`     | 10     | 5      | 글 읽기, 퀴즈 제출 | 미션 완료      |
| `MISSION_ALL_ACCOMPLISHED_TODAY` | 30     | 5      | 글 읽기, 퀴즈 제출 | 미션 모두 완료 |

- 매핑에 없는 새 type이 오면 서버 `message`를 라벨로 사용합니다.
- 배지 값은 경험치(`exp`)만 표시하고, 경험치가 0인 항목은 배지를 만들지 않습니다(`toRewardChips`).

<br />

## 포인트 지급 경로별 상세

### 4.1 글 읽기

```mermaid
sequenceDiagram
    participant D as ArticleDetailScreen
    participant API as GET /api/content/{id}?isFromHome=

    D->>API: 글 상세 조회 (진입 시점)
    API-->>D: {..., source, nextContentId, reward}
    alt 처음 다 읽는 글 (reward 있음)
        D->>D: setPoints(reward.totalPoint)<br/>setExperience(reward.totalExp)
        D->>D: "다 읽었어요" → 보상 모달 (details 배지, earnedExp 헤드라인)
    else 이미 다 읽은 글 (reward = null)
        D->>D: "다 읽었어요" → 보상 없이 "글을 다 읽었어요!" 모달
    end
```

- 글 읽기에서 받을 수 있는 보상은 **글 읽기(0P/15XP)와 미션 보상**뿐이며, 출석 보상은 없습니다.
- 미션 보상으로 포인트가 함께 지급될 수 있어, 글 읽기에서도 포인트 잔액을 맞춥니다.
- "다 읽었어요"를 누르지 않고 이탈하면 경험치 획득 팝업(`ExperienceModalContent`)에 서버 지급값(`earnedExp`)을 표시합니다.
- 다시 읽기(`GET /api/content/{id}/read`)는 같은 구조를 `data.content`로 내려주며, 이미 읽은 글이라 `reward`는 항상 `null`입니다.

### 4.2 퀴즈 제출 (퀴즈·출석·미션)

```mermaid
sequenceDiagram
    participant Q as QuizScreen
    participant API as POST /api/quiz/submit

    Q->>API: userId={userId}<br/>body: {quizId, selectedNo, readContentId}
    alt 첫 제출
        API-->>Q: {data: {quizResultResponse, reward, nextContentId, (구버전용 필드)}}
        Q->>Q: setPoints(reward.totalPoint)<br/>setExperience(reward.totalExp)
        Q->>Q: reward.isLevelUp이면 levelUpStore에 기록
        Q->>Q: "완료" → 보상 모달 (퀴즈 / 데일리·위클리 출석 / 미션 배지)
    else 같은 글 재제출
        API-->>Q: 409
        Q->>Q: 안내 토스트("이미 제출한 퀴즈예요") 후 원래 화면으로 이동
    end
```

- 엔드포인트: `POST /api/quiz/submit?userId={userId}`, 함수 `submitQuiz`(`src/api/missionApi.ts`).
- 퀴즈 보상은 항상 지급되므로 `reward`는 null이 아닙니다. 구버전 앱용 `rewardResponse`, `userLevelInformation`은 새 화면에서 사용하지 않습니다.
- **출석 보상은 이 응답으로만 지급됩니다.**
  - 데일리: 다 읽은 글의 퀴즈를 그날 처음 제출할 때 (`isDailyAttendance`, `ATTENDANCE_COMPLETED_TODAY`)
  - 위클리: 월~일을 모두 채우는 일요일 퀴즈 제출 때 즉시 (`isWeeklyAttendance`, `ATTENDANCE_COMPLETED_THIS_WEEK`)
  - 글을 다 읽지 않고 퀴즈만 풀면 출석으로 인정되지 않습니다(서버 판단).
- 출석·미션 보상은 별도 모달 없이 **퀴즈 보상 모달의 배지로 함께 안내**합니다.
- 보상은 같은 글 기준 **첫 제출 때 한 번만** 지급되고, 재제출하면 서버가 409를 반환합니다. 문제 화면에 머무르면 409가 반복되므로 안내 토스트 후 원래 화면(홈/탐색/읽은 글)으로 돌려보냅니다.

### 4.3 광고 시청 리워드

```mermaid
sequenceDiagram
    participant U as 사용자
    participant AL as AdLoadingScreen
    participant API as POST /api/content/:contentId/purchase/ad
    participant D as ArticleDetailScreen

    U->>AL: 광고 시청 완료 (광고 닫힘)
    AL->>API: userId={userId}
    API-->>AL: {purchaseStatus, usedPoint, totalPoint,<br/>reward: {earnedPoint, totalPoint}}
    AL->>AL: setPoints(reward.totalPoint ?? totalPoint)
    AL->>AL: ad_watch_complete 이벤트 (point_amount = earnedPoint)
    AL->>D: replace (openType: ad, usedPoint, earnedPoint)
    D->>D: 토스트 "40P 획득! 🥳 · 25P를 사용해 글을 열었어요"
```

- **광고 보상 지급(+)과 해제 차감(-)을 서버가 한 번에 처리**하고, 결과를 하나의 응답으로 내려줍니다.
- 상세 화면 토스트는 응답의 `earnedPoint`/`usedPoint`로 문구를 만들고, 값이 없으면 `config/rewards.ts` 기준값(광고 40P / 열람 25P)으로 대체합니다. `usedPoint`가 0이면(이미 해제된 글) 차감 안내는 생략합니다.
- 해제 응답은 학습 보상 문서 범위 밖이라, 형식 확인이 필요한 부분은 [미확인 사항](#미확인-사항-todoapi)에 남아 있습니다.

<br />

## 포인트 사용(차감) 흐름 — 아티클 포인트 구매

`useArticleNavigation` 훅이 아티클 클릭 시 접근 권한을 확인하고 분기합니다. 글 상세·퀴즈 모달의 "다음 글 보기"도 같은 훅을 사용합니다(아래 참고).

```mermaid
flowchart TD
    Click["아티클 클릭 / 다음 글 보기"] --> Access["GET /api/content/:contentId/access?userId=<br/>(fetchContentAccess)"]
    Access -->|이미 읽은 글| Read["ReadArticleDetail 이동<br/>(접근 권한 확인 자체를 생략)"]
    Access -->|readable=true<br/>무료 열람 가능| Free["ArticleDetail 이동 (openType: free)"]
    Access -->|포인트 충분| PointModal["'새 글 읽기' 모달<br/>(ArticlePointModalContent, 25포인트)"]
    Access -->|포인트 부족| AdModal["'광고 시청' 모달<br/>(ArticlePointModalContentGet)"]
    PointModal --> Purchase["POST /api/content/:contentId/purchase/point<br/>?userId= (purchaseContentWithPoint)"]
    Purchase --> Sync["setPoints(totalPoint)"]
    Sync -->|PURCHASED| Detail["ArticleDetail 이동<br/>(openType: point, usedPoint)"]
    Sync -->|ALREADY_OWNED| DetailNoToast["ArticleDetail 이동<br/>(openType 없음 → 토스트 없음)"]
    AdModal --> AdLoading["AdLoadingScreen 이동"]
```

**요청/응답 상세**:

- 접근 확인: `GET /api/content/:contentId/access?userId={userId}` (`fetchContentAccess`). 응답(`ContentAccessResponse`): `{ accessType, title, message, currentPoints, requiredPoints, lackOfPoints, rewardPoints, readable }`.
  - `readable`이 분기의 기준. `currentPoints`(서버 현재 포인트)와 해제 비용(`ARTICLE_READ_POINT_COST` = 25)을 비교해 포인트 충분/부족 모달을 고릅니다.
- 해제: `POST /api/content/:contentId/purchase/point?userId={userId}` (`purchaseContentWithPoint`). 요청 바디 없음.
  - 응답 해제 결과(`PurchaseResult`): `{ purchaseStatus: 'PURCHASED' | 'ALREADY_OWNED', usedPoint: number, totalPoint: number, reward: EarnedReward | null }`
  - `totalPoint`(처리 후 최종 잔액)로 `pointStore`를 덮어씁니다.

**"다음 글 보기"에서 호출할 때 (`replaceCurrent: true`)**

- 같은 이름의 화면(`ArticleDetail`)으로 `navigate`하면 기존 화면이 params만 바뀐 채 재사용되어 보상 ref 등이 이전 글 기준으로 남습니다. 그래서 현재 화면을 `StackActions.replace`로 교체해 다음 글 화면이 새로 마운트되게 합니다.
- 광고 경로는 현재 화면 → 광고 로딩 화면 → 글 상세 순서로 교체되므로 스택에 이전 글이 쌓이지 않습니다. 뒤로가기 시에는 이전 글이 아니라 홈/탐색으로 돌아갑니다.

<br />

## 진실 공급원: 서버 vs 로컬 pointStore

- **화면에 표시되는 포인트**는 전부 서버 값입니다. 예: `CharacterScreen`은 `useCharacterMe()`의 `userGrowthInfo.currentPoint`를 직접 사용합니다.
- **`pointStore.points` / `experienceStore.experience`** 는 보상·해제 응답의 잔액으로 덮어씁니다.
  - `setPoints` 호출 지점: 글 읽기(`ArticleDetailScreen`), 퀴즈(`QuizScreen`), 포인트 해제(`useArticleNavigation`), 광고 해제(`AdLoadingScreen`)
  - `setExperience` 호출 지점: 글 읽기(`ArticleDetailScreen`), 퀴즈(`QuizScreen`)
- `pointStore` 값이 실제로 읽히는 곳은 `useArticleNavigation`의 fallback 하나입니다(`fetchContentAccess` 응답에 `currentPoints`가 없을 때만 `storePoints` 사용).

<br />

## 기존 문제점과 해결 상태

| #   | 기존 문제                                                     | 상태      | 비고                                                              |
| --- | ------------------------------------------------------------- | --------- | ----------------------------------------------------------------- |
| 1   | 포인트 차감이 로컬에 반영되지 않음 (해제 응답에 잔액 없음)    | ✅ 해결   | 해제 응답의 `totalPoint`로 `setPoints`                            |
| 2   | 출석·광고 포인트 지급이 서버에 통보되지 않음 (로컬 전용 지급) | ✅ 해결   | 서버가 지급하고 응답으로 알려줌                                   |
| 3   | 광고 포인트(로컬)와 콘텐츠 접근 권한(서버)이 분리 기록됨      | ✅ 해결   | 서버가 하나의 요청으로 보상·차감·해제를 처리                      |
| 4   | 보상 기준값이 전부 로컬 하드코딩                              | ✅ 해결   | 모달은 응답의 `details`/`earnedExp`, 기준 화면은 서버 기준표 사용 |
| 5   | 미션 달성 보상이 없음 / 기준 화면에 임시 하드코딩             | ✅ 해결   | 응답의 `MISSION_*` 항목으로 지급·안내, 기준 화면 두 줄로 정리     |
| 6   | 레벨업 여부를 클라이언트가 역산해 추정                        | ✅ 해결   | 응답의 `isLevelUp`/`levelUp` 사용                                 |
| 7   | 획득 내역 API에 차감(구매) 이력이 포함되는지 불명확           | 🔲 미확인 | 실제 서버 데이터로 확인 필요                                      |

<br />

## 포인트 획득 내역 조회

- 엔드포인트: `GET /api/characters/history?userId={userId}` (`fetchPointHistory`, `src/api/pointHistoryApi.ts`).
- 응답(`PointHistoryApiResponse`): `{ status, message, data: [{ historyId, point, exp, reason, createdAt(ISO 8601) }] }` — 최신순 배열.
- `usePointHistory` 훅으로 조회하고 `PointHistoryScreen`("받은 내역 확인하기")에서 목록으로 보여줍니다. 각 줄 문구는 서버 `reason`을 그대로 사용합니다.
- 보상 지급 시점(글 상세 진입, 퀴즈 제출)마다 `prefetchPointHistoryAfterReward()`로 내역을 미리 받아둡니다.

<br />

## 보상 기준값 관리

- 실제 지급액은 **응답의 `reward`** 를 기준으로 표시합니다. 기준 확인 화면(`PointCriteriaScreen`)은 서버 보상 기준표(`GET /api/characters/standards/reward`)를 사용합니다.
  - 줄 순서: 미션 달성 → 미션 모두 달성 → 글 읽기 → 퀴즈 정답 → 퀴즈 오답 → 데일리 출석 → 위클리 출석 → 광고 시청
  - 줄 라벨은 이 화면 전용 짧은 문구를 클라이언트에서 `type`별로 매핑합니다.
  - 기준표 API의 type 이름이 바뀌었는지는 문서에 없어, 학습 보상 기준 이름(`READ_THE_CONTENT` 등)과 이전 이름(`READ_CONTENT` 등)을 모두 인식합니다.
- `src/config/rewards.ts`의 `DEFAULT_REWARDS_CONFIG`는 서버 값을 받지 못했을 때의 **대체값**이며, 학습 보상 기준과 같은 값으로 맞춰두었습니다:

| 상수                         | 값  | details.type                     | 의미                  |
| ---------------------------- | --- | -------------------------------- | --------------------- |
| `articleReadPointCost`       | 25  | (기준표 항목 아님)               | 글 해제 비용          |
| `articleReadExperience`      | 15  | `READ_THE_CONTENT`               | 글 읽기 경험치        |
| `adRewardPoints`             | 40  | `WATCH_AD`                       | 광고 시청 포인트      |
| `quizCorrectExperience`      | 10  | `QUIZ_ANSWERS`                   | 퀴즈 정답 경험치      |
| `quizCorrectPoint`           | 30  | `QUIZ_ANSWERS`                   | 퀴즈 정답 포인트      |
| `quizIncorrectExperience`    | 5   | `QUIZ_CHALLENGE`                 | 퀴즈 오답 경험치      |
| `quizIncorrectPoint`         | 15  | `QUIZ_CHALLENGE`                 | 퀴즈 오답 포인트      |
| `dailyAttendanceExperience`  | 5   | `ATTENDANCE_COMPLETED_TODAY`     | 데일리 출석 경험치    |
| `dailyAttendancePoint`       | 10  | `ATTENDANCE_COMPLETED_TODAY`     | 데일리 출석 포인트    |
| `weeklyAttendanceExperience` | 5   | `ATTENDANCE_COMPLETED_THIS_WEEK` | 위클리 출석 경험치    |
| `weeklyAttendancePoint`      | 40  | `ATTENDANCE_COMPLETED_THIS_WEEK` | 위클리 출석 포인트    |
| `missionExperience`          | 5   | `MISSION_ACCOMPLISHED_TODAY`     | 미션 하나 달성 경험치 |
| `missionPoint`               | 10  | `MISSION_ACCOMPLISHED_TODAY`     | 미션 하나 달성 포인트 |
| `allMissionExperience`       | 5   | `MISSION_ALL_ACCOMPLISHED_TODAY` | 미션 전부 달성 경험치 |
| `allMissionPoint`            | 30  | `MISSION_ALL_ACCOMPLISHED_TODAY` | 미션 전부 달성 포인트 |

<br />

## 미확인 사항 (TODO(API))

학습 보상 응답(글 읽기·퀴즈 제출)은 백엔드 문서로 확정돼 관련 `TODO(API)`는 정리했습니다. 아래는 문서 범위 밖이라 남아 있는 항목입니다.

- 해제 결과가 `{ status, message, data }` 래퍼 안에 오는지.
- 광고 해제 시 최상위 `totalPoint`와 `reward.totalPoint` 중 최종 잔액이 어느 쪽인지, `reward`의 경험치 필드 포함 여부.
- 포인트 해제 시 `reward`가 항상 `null`인지.
- 퀴즈 재제출 409 응답 바디의 `message` 유무.
- 보상 기준표 `descriptions[].rewardType` 실제 값, 기준표 type 이름 변경 여부.

<br />

## 알려진 제약 / 위험

- 레벨 기준이 낮아져서(0/100/300/700/1300XP), 배포 직후 기존 사용자가 다음 글 읽기나 퀴즈에서 레벨업 모달을 받을 수 있습니다(서버 안내 사항).
- 운영 서버는 앱 배포와 같은 날 반영됩니다. 그 전까지 운영 서버 응답에는 새 필드가 없으므로, 테스트는 개발 서버로 진행합니다.
- 기존 사용자 기기에는 더 이상 읽지 않는 AsyncStorage 키(`@daily_mission_entry`, `@article_read_reward_{articleId}`)가 남아 있습니다. 동작에는 영향이 없습니다.
- 409 시 공통 오류 토스트가 아주 잠깐 보였다가 안내 토스트로 대체될 수 있습니다.

<br />

## 주요 파일

- `src/store/pointStore.ts`, `src/store/experienceStore.ts` — 포인트/경험치 로컬 상태 (서버 잔액으로 동기화)
- `src/config/rewards.ts` — 보상 기준 대체값 (`DEFAULT_REWARDS_CONFIG`)
- `src/utils/rewardDetails.ts` — `details` → 배지 변환(`toRewardChips`), 출석·미션 분석 이벤트 속성(`getExtraRewardEventProperties`)
- `src/hooks/useArticleNavigation.ts` — 아티클 접근 권한 확인, 포인트 해제, "다음 글 보기" 화면 교체 이동
- `src/api/missionApi.ts` — `LearningReward`, `RewardDetail`, `LevelUpResult`, `EarnedReward`, `PurchaseResult`, `submitQuiz` 등
- `src/api/characterApi.ts` — `UserGrowthInfo.currentPoint`(서버 진실 공급원), 보상 기준표 `fetchCharacterReward`, `parseLevelNumber`
- `src/screens/common/ArticleDetailScreen.tsx` — 글 읽기 보상 반영·완독 모달·다음 글 이동
- `src/screens/common/QuizScreen.tsx` — 퀴즈·출석·미션 보상 반영, 409 처리
- `src/screens/common/AdLoadingScreen.tsx` — 광고 해제 + 서버 잔액 동기화
- `src/screens/character/criteria/expAndPoint/PointCriteriaScreen.tsx` — 보상 기준 확인 화면
- `src/api/pointHistoryApi.ts`, `src/hooks/usePointHistory.ts`, `src/screens/character/history/PointHistoryScreen.tsx` — 포인트/경험치 획득 내역
