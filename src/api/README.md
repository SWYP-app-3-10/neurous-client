# 📡 api/ — 백엔드 통신 레이어

> 서버와 직접 통신 담당 (HTTP 요청 보내고 응답 받기)

---

## 📁 파일 구성

| 파일                 | 역할                                             |
| -------------------- | ------------------------------------------------ |
| `client.ts`          | Axios 인스턴스 + 인터셉터 설정 (모든 API의 기반) |
| `authApi.ts`         | 로그인 / 토큰 갱신 / 로그아웃                    |
| `characterApi.ts`    | 캐릭터 정보 조회 및 리워드                       |
| `contentApi.ts`      | 아티클/콘텐츠 목록·상세 조회                     |
| `missionApi.ts`      | 미션·퀴즈 처리, 콘텐츠 난이도 평가 제출          |
| `notificationApi.ts` | 알림 조회 및 SSE 구독                            |
| `pointHistoryApi.ts` | 포인트 내역 조회                                 |
| `userApi.ts`         | 유저 정보 조회·수정, 사용자 콘텐츠 난이도 변경   |
| `withdrawApi.ts`     | 회원 탈퇴                                        |

---

## 🔧 client.ts — Axios 인스턴스

앱 전체에서 사용하는 **공용 HTTP 클라이언트**  
모든 API 파일은 이 `client`를 import해 사용함

```ts
const client = axios.create({
  baseURL: IS_PRODUCTION ? PROD_URL : DEV_URL,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
});
```

### 인터셉터 구성

| 구분          | 📬 Request Interceptor (요청 인터셉터)                            | 📨 Response Interceptor (응답 인터셉터)                                                                                     |
| ------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **실행 시점** | 요청을 서버로 보내기 **직전**                                     | 서버 응답이 **돌아왔을 때**                                                                                                 |
| **주요 역할** | AsyncStorage에서 Access Token 꺼내 Authorization 헤더에 자동 첨부 | 성공 응답은 그대로 반환, 실패 응답은 토큰 갱신 로직 실행                                                                    |
| **예외 처리** | `/api/auth/refresh` 요청은 헤더 첨부 생략                         | `_retry` 플래그로 무한루프 방지, `isRefreshing` 플래그로 중복 요청 방지                                                     |
| **성공 시**   | 헤더가 추가된 요청을 서버로 전송                                  | 응답 그대로 반환                                                                                                            |
| **실패 시**   | —                                                                 | Refresh Token으로 새 Access Token 재발급 후 원래 요청 재시도, 재발급 실패 시 AsyncStorage 전체 삭제 후 로그인 화면으로 이동 |
| **DEV 로그**  | 요청 URL, 파라미터, 데이터 출력                                   | 응답 데이터 출력                                                                                                            |

### 🍞 공통 에러 토스트 (utils/errorToast.ts)

401/403(토큰 재발급) 흐름을 제외한 나머지 에러는 요청 종류·엔드포인트와 무관하게 응답 인터셉터 마지막 단계에서 공통 토스트로 자동 노출된다. 화면마다 에러 UI를 따로 구현하지 않아도 최소한의 사용자 피드백이 보장된다.

| 상황                                                                 | 호출 함수                | 문구                                             |
| --------------------------------------------------------------------- | ------------------------- | ------------------------------------------------ |
| 서버 응답 자체를 못 받음 (타임아웃/연결 끊김, 재시도 없이 즉시 처리) | `showNetworkErrorToast()` | "네트워크 상태를 확인한 후 다시 시도해주세요"    |
| 그 외 401/403이 아닌 미분류 에러 (400/404/409/500 등)                 | `showGeneralErrorToast()` | "일시적인 오류가 발생했어요 잠시 후 다시 시도해주세요" |

- 로그인(`/api/auth/login/`), 토큰 재발급(`/api/auth/refresh`) 요청도 예외 없이 포함된다. 예: 소셜 로그인 API가 500을 반환하면 `LoginScreen`의 자체 Alert와 별개로 이 토스트도 함께 뜬다 — 화면별 UI가 놓치는 경우에도 사용자에게 최소한의 피드백이 항상 보이도록 하기 위함이다.
- 화면에서 더 구체적인 에러 메시지가 필요하면 이 공통 토스트와 별개로 화면 자체에서 추가로 처리하면 된다 — 이 토스트는 어디서든 항상 뜨는 최소 기본값(fallback)이다.
- MVP 단계에서는 이 두 케이스만 다루며, 운영 중 필요한 케이스가 생기면 `errorToast.ts`에 상황에 맞게 추가한다.

```
요청 흐름:
화면에서 API 호출
    ↓
Request Interceptor 실행
    ↓ AsyncStorage에서 토큰 꺼냄
    ↓ Authorization: Bearer <token> 헤더 추가
    ↓
서버로 전송
    ↓
Response Interceptor 실행
    ↓ 성공(2xx) → 응답 그대로 반환
    ↓ 실패(401/403) → 토큰 갱신 시도 → 원래 요청 재시도
```

### ⚠️ 무한루프 방지 메커니즘

```ts
let isRefreshing = false;    // 이미 재발급 중이면 추가 시도 안 함
_retry?: boolean             // 같은 요청이 두 번 재시도 안 하도록
```

---

## 🔑 authApi.ts — 인증 API

### `loginWithProvider(provider, loginData)`

- 소셜 로그인 API 호출 (`POST /api/auth/login/{provider}`)
- provider: `google` | `kakao` | `naver` | `apple`
- 응답으로 `accessToken`, `refreshToken`, `userInfo` 받음

### `refreshToken(refreshTokenValue)`

- 만료된 Access Token 갱신 (`POST /api/auth/refresh`)
- `client.ts` 인터셉터에서 자동 호출됨 (수동 호출 거의 없음)

### `logoutFromServer(userId)`

- 서버 측 세션/토큰 무효화 (`POST /api/auth/logout`)
- 클라이언트 로컬 데이터 삭제는 `authService.logout()`에서 처리

---

## 📌 핵심 원칙

### 난이도 관련 API

| 함수 | 엔드포인트 | 책임 |
| --- | --- | --- |
| `submitDifficulty` (`missionApi.ts`) | `POST /api/content/:contentId/difficulty?userId=&difficulty=` | 특정 글에 대한 체감 평가 `EASY`/`MEDIUM`/`HARD` 제출 |
| `updateUserLevel` (`userApi.ts`) | `PATCH /api/user/update/level?userId=` | 사용자의 콘텐츠 난이도 `BEGINNER`/`INTERMEDIATE`/`ADVANCED` 변경 |
| `fetchDifficultyInfo` (`userApi.ts`) | `GET /api/levels/:level` | 난이도별 설명·읽기 시간 가이드 조회 |

API 모듈은 HTTP 요청과 응답 반환만 담당합니다. 하루 1회 제한, 로컬 평가 이력, 제안 분석, Zustand 갱신은 훅·서비스·화면 계층의 책임입니다. 전체 흐름은 `docs/DIFFICULTY_FLOW.md` 참고.

> **api/ 폴더는 HTTP 통신만 담당함**  
> 비즈니스 로직(토큰 저장, 상태 업데이트 등)은 `services/`나 `hooks/`에서 처리

```
❌ 잘못된 예: api 파일 안에서 AsyncStorage 직접 저장
✅ 올바른 예: api 파일은 응답 데이터만 return, 저장은 service에서
```

---

### 보상 응답 타입 (`missionApi.ts`)

글 읽기(`fetchContentDetail`)와 퀴즈 제출(`submitQuiz`) 응답은 학습 보상 타입 `LearningReward`를 사용합니다. 보상 내역·레벨업·미션·출석 결과가 한 객체에 담깁니다. 글 읽기는 이미 다 읽은 글이면 `reward`가 `null`이고, 퀴즈 제출은 항상 값이 있습니다.

| 타입 | 필드 | 사용 위치 |
| --- | --- | --- |
| `LearningReward` | `earnedPoint`, `earnedExp`, `details`, `totalPoint`, `totalExp`, `currentLevel`, `isLevelUp`, `levelUp`, `isMissionCompleted`, `isAllMissionCompleted`, `isDailyAttendance`, `isWeeklyAttendance` | `ContentDetail.reward`, `SubmitQuizData.reward` |
| `RewardDetail` | `type`(`RewardDetailType`), `message`, `point`, `exp` | `LearningReward.details` — 보상 모달 배지 하나 = 항목 하나 |
| `LevelUpResult` | `previousLevel`, `newLevel`, `characterName`, `profileUrl`, `characterVideoUrl` | `LearningReward.levelUp` (레벨업 없으면 `null`) |
| `EarnedReward` | `earnedPoint?`, `earnedExp?`, `totalPoint?` | `PurchaseResult.reward` (광고 해제 보상) |
| `PurchaseResult` | `purchaseStatus`(`PURCHASED`/`ALREADY_OWNED`), `usedPoint`, `totalPoint`, `reward` | `purchaseContentWithPoint`, `purchaseContentWithAd` 응답 |

- 글 상세(`ContentDetail`)에는 `source`(출처 언론사명)와 `nextContentId`(다음 글 ID)도 함께 옵니다. 둘 다 없으면 `null`입니다.
- 탐색 응답(`ExploreResponse`)의 `attendanceReward`는 삭제됐습니다. 출석 보상은 퀴즈 제출 응답의 `reward`로 옵니다.
- `details` → 보상 모달 배지 변환은 `src/utils/rewardDetails.ts`의 `toRewardChips`를 사용합니다.

응답 필드 중 실제 서버 응답으로 확인하지 못한 부분은 코드에 `TODO(API)` 주석으로 표시했습니다. 전체 흐름은 `docs/POINT_FLOW.md` 참고.

---

## 🔗 의존 관계

```
screens / hooks
    ↓
hooks (React Query)
    ↓
api/ ← 여기
    ↓
서버 (백엔드)
```
