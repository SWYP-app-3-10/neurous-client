# 포인트 플로우

> 최종 갱신: 2026-11-05. 이 문서는 "지금 코드가 실제로 어떻게 동작하는가"를 최대한 상세히 기록합니다.
> 2026-11 백엔드 보상 API 변경(출석·글 읽기·해제·퀴즈 응답에 보상 필드 추가)을 반영한 내용입니다.
> 서버 응답 형식 중 아직 실제 응답으로 확인하지 못한 부분은 [미확인 사항](#미확인-사항-todoapi)에 모아두었고, 코드에는 `TODO(API)` 주석으로 남아 있습니다.

## 목차

1. [한눈에 보는 요약](#한눈에-보는-요약)
2. [전체 아키텍처](#전체-아키텍처)
3. [포인트 지급 경로별 상세](#포인트-지급-경로별-상세)
   - [3.1 퀴즈 제출](#31-퀴즈-제출)
   - [3.2 일일·위클리 출석](#32-일일위클리-출석)
   - [3.3 광고 시청 리워드](#33-광고-시청-리워드)
4. [포인트 사용(차감) 흐름 — 아티클 포인트 구매](#포인트-사용차감-흐름--아티클-포인트-구매)
5. [진실 공급원: 서버 vs 로컬 pointStore](#진실-공급원-서버-vs-로컬-pointstore)
6. [기존 문제점과 해결 상태](#기존-문제점과-해결-상태)
7. [포인트 획득 내역 조회](#포인트-획득-내역-조회)
8. [보상 기준값 관리](#보상-기준값-관리)
9. [미확인 사항 (TODO(API))](#미확인-사항-todoapi)
10. [알려진 제약 / 위험](#알려진-제약--위험)
11. [주요 파일](#주요-파일)

<br />

## 한눈에 보는 요약

- 포인트는 **퀴즈 정답/오답, 일일/위클리 출석, 광고 시청 리워드** 세 경로에서 지급되고, **아티클(글) 잠금 해제**에 사용(차감)됩니다.
- 2026-11부터 **세 경로 모두 서버가 지급하고, 응답으로 지급 결과를 알려줍니다.** 클라이언트는 지급 여부를 판단하지 않고, 응답값으로 로컬 상태를 맞춘 뒤 안내(모달/토스트)만 담당합니다.
  - 퀴즈: `POST /api/quiz/submit` 응답의 보상 필드 (재제출 시 409)
  - 출석: `GET /api/content/explore`(탐색) 응답의 `attendanceReward` (그날 첫 호출에만 값이 있음)
  - 광고: `POST /api/content/:contentId/purchase/ad` 응답의 `reward`
- 해제(차감) 응답이 **처리 후 최종 잔액(`totalPoint`)** 을 내려주므로, 포인트/광고 해제 후 `pointStore`를 서버 잔액으로 덮어씁니다(`setPoints`).
- 화면에 표시되는 잔액(`userGrowthInfo.currentPoint`, `fetchContentAccess.currentPoints`)은 예전과 동일하게 서버 값을 매번 조회합니다.
- 서버·클라이언트의 최종 목표 계약과 전역 보상 큐 설계는 [`REWARD_SYSTEM_DESIGN.md`](./REWARD_SYSTEM_DESIGN.md)를 참고하세요.

<br />

## 전체 아키텍처

```mermaid
flowchart LR
    Quiz["퀴즈 정답/오답<br/>POST /api/quiz/submit<br/>(reward / rewardResponse)"]
    Daily["일일/위클리 출석<br/>GET /api/content/explore<br/>(attendanceReward)"]
    Ad["광고 시청 해제<br/>POST /purchase/ad<br/>(reward + totalPoint)"]
    Purchase["포인트 해제<br/>POST /purchase/point<br/>(usedPoint + totalPoint)"]

    Server["서버 (지급·차감 처리)<br/>= 잔액 진실 공급원"]
    PointStore["pointStore (로컬)<br/>응답의 totalPoint로 setPoints,<br/>없으면 earnedPoint만큼 addPoints"]

    Quiz --> Server
    Daily --> Server
    Ad --> Server
    Purchase --> Server
    Server -->|"응답값으로 동기화"| PointStore
    Server -->|"화면 표시"| CharacterScreen["CharacterScreen 등"]
    PointStore -.->|"fetchContentAccess가 currentPoints를<br/>안 내려줄 때만 fallback으로 읽힘"| ArticleNav["useArticleNavigation"]
```

<br />

## 포인트 지급 경로별 상세

### 3.1 퀴즈 제출

```mermaid
sequenceDiagram
    participant Q as QuizScreen
    participant API as POST /api/quiz/submit

    Q->>API: userId={userId}<br/>body: {quizId, selectedNo, readContentId}
    alt 첫 제출
        API-->>Q: {data: {quizResultResponse, reward 또는 rewardResponse, userLevelInformation?}}
        Q->>Q: reward.totalPoint 있으면 setPoints(totalPoint)<br/>없으면 addPoints(earnedPoint)
        Q->>Q: addExperience(earnedExp)
    else 같은 글 재제출
        API-->>Q: 409
        Q->>Q: 안내 토스트("이미 제출한 퀴즈예요") 후 원래 화면으로 이동
    end
```

- 엔드포인트: `POST /api/quiz/submit?userId={userId}`, 함수 `submitQuiz`(`src/api/missionApi.ts`).
- 요청 바디: `{ quizId: number, selectedNo: number, readContentId: number }`
- 응답의 보상 필드: 공지상 `reward`가 새로 추가됐고, 기존 `rewardResponse`(`{ earnedPoint, earnedExp }`)도 남아 있을 수 있어 **`reward ?? rewardResponse` 순서로 읽습니다.**
- **글 읽기 경험치(5XP)는 더 이상 퀴즈 보상에 포함되지 않습니다**(글 상세 진입 시 별도 지급). 예전 정답 25XP/오답 15XP는 이 5XP가 합산된 값이었습니다.
- 보상은 같은 글 기준 **첫 제출 때 한 번만** 지급되고, 재제출하면 서버가 409를 반환합니다. 문제 화면에 머무르면 409가 반복되므로 안내 토스트 후 원래 화면(홈/탐색/읽은 글)으로 돌려보냅니다.
  - axios 인터셉터(`client.ts`)가 409에도 공통 오류 토스트를 띄우지만, 모달 스토어가 한 번에 하나만 표시하는 구조라 화면의 안내 토스트로 바로 대체됩니다.
- "완료" 후 보상 모달의 칩 숫자는 서버 지급값(`earnedReward`)을 우선 사용하고, 없을 때만 `config/rewards.ts` 기준값으로 대체합니다.

### 3.2 일일·위클리 출석

```mermaid
sequenceDiagram
    participant S as SearchScreen (탐색 탭)
    participant API as GET /api/content/explore
    participant H as useAttendanceReward
    participant RM as RewardModal

    S->>API: 탐색 목록 조회 (useExploreContents)
    API-->>S: {contents, ..., attendanceReward}
    Note over API: 그날 첫 호출에만 값이 있음<br/>이미 출석했거나 출석 처리 오류면 null
    alt attendanceReward 있음
        S->>H: handleAttendanceReward(attendanceReward)
        H->>H: 이미 처리한 객체면 무시 (WeakSet)
        H->>H: totalPoint 있으면 setPoints, 없으면 addPoints<br/>addExperience(earnedExp)
        H->>RM: 레벨업이면 split 모달, 아니면 compact 모달
    end
```

- **출석 처리와 보상 지급은 서버가 탐색 API 호출 시점에 처리합니다.** 예전처럼 홈(`MissionScreen`) 진입 시 클라이언트가 AsyncStorage(`@daily_mission_entry`)로 하루 1회를 판단하고 로컬 지급하던 로직은 제거됐습니다.
- 서버는 출석 처리 중 오류가 나도 탐색 목록은 정상 응답하고, 이때 `attendanceReward`는 `null`입니다.
- React Query는 같은 응답 객체를 캐시에서 계속 재사용하므로, `useAttendanceReward`가 처리한 보상 객체를 모듈 스코프 `WeakSet`에 기록해 같은 보상으로 모달이 두 번 뜨지 않게 합니다.
- 보상 필드가 비어 있으면 데일리 기준값(10P/5XP)으로 대체합니다.
- 위클리 출석 여부는 분석 이벤트 구분용으로만 판정합니다. 일요일에 나의 레벨 화면의 주간 출석표(`GET /api/characters/me`의 `attendance`)상 월~토가 전부 출석이면 `weekly_attendance` 이벤트를 별도로 남깁니다. 지급·잔액에는 영향이 없습니다.
- **동작 변화**: 홈만 보고 앱을 닫으면 출석 팝업이 뜨지 않고, 탐색 탭에 들어가야 뜹니다(서버 명세 기준).
- 레벨업 여부 추정 방식은 [`LEVEL_UP_FLOW.md`](./LEVEL_UP_FLOW.md)의 "4.2 일일·위클리 출석" 참고.

### 3.3 광고 시청 리워드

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
    D->>D: 토스트 "40P 획득! 🥳 · 30P를 사용해 글을 열었어요"
```

- **광고 보상 지급(+)과 해제 차감(-)을 서버가 한 번에 처리**하고, 결과를 하나의 응답으로 내려줍니다. 예전처럼 로컬에서 고정값 60P를 더하던 로직(`addPoints(AD_REWARD_POINTS)`)은 제거됐습니다.
- 응답 예시: `{ "purchaseStatus": "PURCHASED", "usedPoint": 30, "totalPoint": 50, "reward": { "earnedPoint": 40, "totalPoint": 80 } }`
  - 최상위 `totalPoint`와 `reward.totalPoint`가 다르게 올 수 있어, 현재는 보상까지 반영된 `reward.totalPoint`를 우선 사용합니다(미확인 사항 참고).
- 상세 화면 토스트는 응답의 `earnedPoint`/`usedPoint`로 문구를 만듭니다. `usedPoint`가 0이면(이미 해제된 글) 차감 안내는 생략합니다.

<br />

## 포인트 사용(차감) 흐름 — 아티클 포인트 구매

`useArticleNavigation` 훅이 아티클 클릭 시 접근 권한을 확인하고 분기합니다.

```mermaid
flowchart TD
    Click["아티클 클릭"] --> Access["GET /api/content/:contentId/access?userId=<br/>(fetchContentAccess)"]
    Access -->|이미 읽은 글| Read["ReadArticleDetail 이동<br/>(접근 권한 확인 자체를 생략)"]
    Access -->|readable=true<br/>무료 열람 가능| Free["ArticleDetail 이동 (openType: free)"]
    Access -->|포인트 충분| PointModal["'새 글 읽기' 모달<br/>(ArticlePointModalContent)"]
    Access -->|포인트 부족| AdModal["'광고 시청' 모달<br/>(ArticlePointModalContentGet)"]
    PointModal --> Purchase["POST /api/content/:contentId/purchase/point<br/>?userId= (purchaseContentWithPoint)"]
    Purchase --> Sync["setPoints(totalPoint)"]
    Sync -->|PURCHASED| Detail["ArticleDetail 이동<br/>(openType: point, usedPoint)"]
    Sync -->|ALREADY_OWNED| DetailNoToast["ArticleDetail 이동<br/>(openType 없음 → 토스트 없음)"]
    AdModal --> AdLoading["AdLoadingScreen 이동"]
```

**요청/응답 상세**:

- 접근 확인: `GET /api/content/:contentId/access?userId={userId}` (`fetchContentAccess`). 응답(`ContentAccessResponse`): `{ accessType, title, message, currentPoints, requiredPoints, lackOfPoints, rewardPoints, readable }`.
  - `readable`이 분기의 기준. `currentPoints`(서버 현재 포인트)와 `requiredPoints`(해제 비용, `ARTICLE_READ_POINT_COST`=30과 대응)를 비교해 포인트 충분/부족 모달을 고릅니다.
- 해제: `POST /api/content/:contentId/purchase/point?userId={userId}` (`purchaseContentWithPoint`). 요청 바디 없음.
  - 응답 해제 결과(`PurchaseResult`): `{ purchaseStatus: 'PURCHASED' | 'ALREADY_OWNED', usedPoint: number, totalPoint: number, reward: EarnedReward | null }`
  - `PURCHASED`: 이번에 해제됨(포인트 차감). `ALREADY_OWNED`: 이미 해제된 글이라 차감 없음(`usedPoint` = 0).
  - `totalPoint`(처리 후 최종 잔액)로 `pointStore`를 덮어씁니다. 예전에는 응답이 문자열뿐이라 로컬에 차감을 반영할 방법이 없었습니다.

<br />

## 진실 공급원: 서버 vs 로컬 pointStore

- **화면에 표시되는 포인트**는 전부 서버 값입니다. 예: `CharacterScreen`은 `useCharacterMe()`의 `userGrowthInfo.currentPoint`를 직접 사용합니다.
- **`pointStore.points`** 는 이제 보상/해제 응답에 `totalPoint`가 있으면 `setPoints()`로 서버 잔액에 맞춰지고, 없을 때만 `addPoints()`로 획득량을 더합니다.
  - `setPoints` 호출 지점: 포인트 해제(`useArticleNavigation`), 광고 해제(`AdLoadingScreen`), 출석(`useAttendanceReward`), 퀴즈(`QuizScreen`, `reward.totalPoint`가 있을 때)
- 이 값이 실제로 읽히는 곳은 여전히 `useArticleNavigation`의 fallback 하나입니다(`fetchContentAccess` 응답에 `currentPoints`가 없을 때만 `storePoints` 사용). 해제 후 잔액이 동기화되면서, 이 fallback이 실제보다 높은 값을 보여줄 위험이 크게 줄었습니다.

<br />

## 기존 문제점과 해결 상태

| #   | 기존 문제                                                                         | 상태                    | 비고                                                                                   |
| --- | --------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------- |
| 1   | 포인트 차감이 로컬에 반영되지 않음 (해제 응답에 잔액 없음)                        | ✅ 해결                 | 해제 응답의 `totalPoint`로 `setPoints`                                                 |
| 2   | 출석·광고 포인트 지급이 서버에 통보되지 않음 (로컬 전용 지급)                     | ✅ 해결                 | 서버가 지급하고 응답으로 알려줌                                                        |
| 3   | 광고 포인트(로컬)와 콘텐츠 접근 권한(서버)이 분리 기록됨                          | ✅ 해결                 | 서버가 하나의 요청으로 보상·차감·해제를 처리                                           |
| 4   | 보상 기준값이 전부 로컬 하드코딩                                                  | ⚠️ 부분 해결            | 기준 확인 화면은 서버 기준표 사용. 일부 표시(이탈 팝업 등)는 여전히 기준값 고정 표시   |
| 5   | 획득 내역 API에 차감(구매) 이력이 포함되는지 불명확                               | 🔲 미확인               | 실제 서버 데이터로 확인 필요                                                           |

<br />

## 포인트 획득 내역 조회

- 엔드포인트: `GET /api/characters/history?userId={userId}` (`fetchPointHistory`, `src/api/pointHistoryApi.ts`).
- 응답(`PointHistoryApiResponse`): `{ status, message, data: [{ historyId, point, exp, reason, createdAt(ISO 8601) }] }` — 최신순 배열.
- `usePointHistory` 훅으로 조회하고 `PointHistoryScreen`("받은 내역 확인하기")에서 목록으로 보여줍니다. 각 줄 문구는 서버 `reason`을 그대로 사용합니다.
- 보상 지급 시점(글 상세 진입, 퀴즈 제출, 출석 안내)마다 `prefetchPointHistoryAfterReward()`로 내역을 미리 받아둬서, "받은 내역 확인하기" 진입 시 로딩 없이 바로 보이게 합니다.

<br />

## 보상 기준값 관리

- **원본은 서버 보상 기준표**(`GET /api/characters/standards/reward`)입니다. 응답 구조:

```json
{
  "descriptions": [
    { "rewardType": "경험치", "description": "..." },
    { "rewardType": "포인트", "description": "..." }
  ],
  "rewards": [
    { "type": "ATTENDANCE_TODAY", "item": "오늘 출석을 완료했어요", "point": 10, "exp": 5 },
    { "type": "ATTENDANCE_WEEK", "item": "이번 주 출석을 완료했어요", "point": 40, "exp": 10 },
    { "type": "READ_CONTENT", "item": "글을 읽었어요", "point": 0, "exp": 5 },
    { "type": "QUIZ_CORRECT", "item": "퀴즈를 맞혔어요", "point": 30, "exp": 20 },
    { "type": "QUIZ_WRONG", "item": "퀴즈에 도전했어요", "point": 15, "exp": 10 },
    { "type": "WATCH_AD", "item": "광고 시청했어요", "point": 40, "exp": 0 }
  ]
}
```

- 기준 확인 화면(`PointCriteriaScreen`)은 `useCharacterReward()`로 이 기준표를 받아 수치를 표시합니다.
  - 줄 라벨은 이 화면 전용 짧은 문구("데일리 출석 시" 등)를 클라이언트에서 `type`별로 매핑합니다. 서버 `item` 문구는 받은 내역 화면용이라 여기서는 쓰지 않습니다.
  - 줄 순서는 기존 화면 순서(미션 → 글 읽기 → 퀴즈 정답 → 오답 → 데일리 → 위클리 → 광고)를 유지합니다.
  - "미션 달성 시" 줄은 서버 기준표에 없어 임시로 하드코딩(40XP/40P)돼 있습니다(서버 문의 중).
- `src/config/rewards.ts`의 `DEFAULT_REWARDS_CONFIG`는 서버 값을 받지 못했을 때의 **대체값**이며, 서버 기준표와 같은 값으로 맞춰두었습니다:

| 상수                         | 값  | 서버 type         | 의미                                     |
| ---------------------------- | --- | ----------------- | ---------------------------------------- |
| `articleReadPointCost`       | 30  | (기준표 항목 아님) | 글 해제 비용                             |
| `articleReadExperience`      | 5   | `READ_CONTENT`    | 글 읽기 경험치                           |
| `adRewardPoints`             | 40  | `WATCH_AD`        | 광고 시청 포인트                         |
| `quizCorrectExperience`      | 20  | `QUIZ_CORRECT`    | 퀴즈 정답 경험치 (글 읽기 5XP 미포함)    |
| `quizCorrectPoint`           | 30  | `QUIZ_CORRECT`    | 퀴즈 정답 포인트                         |
| `quizIncorrectExperience`    | 10  | `QUIZ_WRONG`      | 퀴즈 오답 경험치 (글 읽기 5XP 미포함)    |
| `quizIncorrectPoint`         | 15  | `QUIZ_WRONG`      | 퀴즈 오답 포인트                         |
| `dailyAttendanceExperience`  | 5   | `ATTENDANCE_TODAY` | 일일 출석 경험치                        |
| `dailyAttendancePoint`       | 10  | `ATTENDANCE_TODAY` | 일일 출석 포인트                        |
| `weeklyAttendanceExperience` | 10  | `ATTENDANCE_WEEK` | 위클리 출석 경험치                       |
| `weeklyAttendancePoint`      | 40  | `ATTENDANCE_WEEK` | 위클리 출석 포인트                       |

<br />

## 미확인 사항 (TODO(API))

서버 응답은 IP 제한으로 외부에서 확인할 수 없어, 아래 항목은 공지 내용 기준으로 구현하고 코드에 `TODO(API)` 주석으로 남겨두었습니다. 확인 후 해당 주석 위치를 정리합니다.

- `reward`/`attendanceReward` 내부 필드 구성 — 경험치 필드(`earnedExp`) 포함 여부. 없으면 각 기준값으로 대체 중.
- 해제 결과가 `{ status, message, data }` 래퍼 안에 오는지.
- 광고 해제 시 최상위 `totalPoint`와 `reward.totalPoint` 중 최종 잔액이 어느 쪽인지.
- 포인트 해제 시 `reward`가 항상 `null`인지.
- 퀴즈 제출 응답에서 실제로 내려오는 필드가 `reward`인지 `rewardResponse`인지, 409 응답 바디의 `message` 유무.
- 위클리 출석 보상이 `attendanceReward`에 합산돼서 오는지, 카테고리 탐색(`/explore/:category`)에서도 내려오는지.
- 보상 기준표 `descriptions[].rewardType` 실제 값, `data` 래퍼 유무.
- 미션 달성 보상이 서버 기준표에 포함되는지 (서버 문의 중).

<br />

## 알려진 제약 / 위험

- 출석 보상은 탐색 탭 진입 시에만 안내됩니다. 홈만 보고 앱을 닫는 사용자는 출석 처리 자체가 되지 않습니다(서버 명세 기준).
- 글 상세 이탈 시 뜨는 "경험치 획득!" 팝업(`ExperienceModalContent`)은 기준값(5XP)을 고정으로 그립니다. 서버 지급값이 기준값과 달라지면 컴포넌트 수정이 필요합니다.
- 기존 사용자 기기에는 더 이상 읽지 않는 AsyncStorage 키(`@daily_mission_entry`, `@article_read_reward_{articleId}`)가 남아 있습니다. 동작에는 영향이 없습니다.
- 409 시 공통 오류 토스트가 아주 잠깐 보였다가 안내 토스트로 대체될 수 있습니다. 거슬리면 `client.ts`에서 409를 예외 처리하는 방법이 있습니다.

<br />

## 주요 파일

- `src/store/pointStore.ts` — 포인트 로컬 상태 (`setPoints`로 서버 잔액 동기화, 없으면 `addPoints`)
- `src/config/rewards.ts` — 보상 기준 대체값 (`DEFAULT_REWARDS_CONFIG`, 서버 기준표와 동일하게 유지)
- `src/hooks/useArticleNavigation.ts` — 아티클 접근 권한 확인 및 포인트 해제 플로우
- `src/hooks/useAttendanceReward.tsx` — 서버 출석 보상 안내 (잔액 동기화, 중복 방지, 출석 모달)
- `src/api/missionApi.ts` — `EarnedReward`, `PurchaseResult`, `fetchContentAccess`, `purchaseContentWithPoint`, `purchaseContentWithAd`, `submitQuiz`
- `src/api/contentApi.ts` — 탐색 응답 `attendanceReward` 매핑
- `src/api/characterApi.ts` — `UserGrowthInfo.currentPoint`(서버 진실 공급원), 보상 기준표 `fetchCharacterReward`
- `src/screens/common/AdLoadingScreen.tsx` — 광고 해제 + 서버 잔액 동기화
- `src/screens/common/QuizScreen.tsx` — 퀴즈 보상 반영, 409 처리
- `src/screens/search/SearchScreen.tsx` — 탐색 응답의 출석 보상 감지
- `src/screens/character/criteria/expAndPoint/PointCriteriaScreen.tsx` — 보상 기준 확인 화면
- `src/api/pointHistoryApi.ts`, `src/hooks/usePointHistory.ts`, `src/screens/character/history/PointHistoryScreen.tsx` — 포인트/경험치 획득 내역
