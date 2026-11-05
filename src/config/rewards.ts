/**
 * 보상 관련 상수 정의
 * 경험치(XP)와 포인트(P) 획득/차감 기준
 *
 * 원본은 서버 보상 기준표(GET /api/characters/standards/reward)이며,
 * 이 값들은 서버 값을 받지 못했을 때(오프라인/에러/필드 누락)의 대체값으로만 사용한다.
 * 서버 기준표가 바뀌면 이 기본값도 함께 맞춰둘 것.
 *
 * 참고:
 *   - 글 읽기 경험치는 퀴즈 보상에 합산되지 않는다 (글 상세 진입 시 별도 지급).
 *   - articleReadPointCost(글 해제 비용)는 보상 기준표 항목이 아니라 해제 정책 값이다.
 */

/**
 * 리워드 설정 타입
 */
export interface RewardsConfig {
  // 기사 읽기 관련
  articleReadPointCost: number;
  articleReadExperience: number;

  // 광고 시청 관련
  adRewardPoints: number;

  // 퀴즈 관련
  quizCorrectExperience: number;
  quizCorrectPoint: number;
  quizIncorrectExperience: number;
  quizIncorrectPoint: number;

  // 데일리 출석
  dailyAttendanceExperience: number;
  dailyAttendancePoint: number;

  // 위클리 출석
  weeklyAttendanceExperience: number;
  weeklyAttendancePoint: number;
}

// 기본 리워드 설정
export const DEFAULT_REWARDS_CONFIG: RewardsConfig = {
  // 기사 읽기 관련 (articleReadExperience = READ_CONTENT)
  articleReadPointCost: 30,
  articleReadExperience: 5,

  // 광고 시청 관련 (WATCH_AD)
  adRewardPoints: 40,

  // 퀴즈 관련 (QUIZ_CORRECT / QUIZ_WRONG)
  quizCorrectExperience: 20,
  quizCorrectPoint: 30,
  quizIncorrectExperience: 10,
  quizIncorrectPoint: 15,

  // 데일리 출석 (ATTENDANCE_TODAY)
  dailyAttendanceExperience: 5,
  dailyAttendancePoint: 10,

  // 위클리 출석 (ATTENDANCE_WEEK)
  weeklyAttendanceExperience: 10,
  weeklyAttendancePoint: 40,
};

// 하위 호환성을 위한 개별 상수 export
const {
  articleReadPointCost,
  articleReadExperience,
  adRewardPoints,
  quizCorrectExperience,
  quizCorrectPoint,
  quizIncorrectExperience,
  quizIncorrectPoint,
  dailyAttendanceExperience,
  dailyAttendancePoint,
  weeklyAttendanceExperience,
  weeklyAttendancePoint,
} = DEFAULT_REWARDS_CONFIG;

export const ARTICLE_READ_POINT_COST = articleReadPointCost;
export const ARTICLE_READ_EXPERIENCE = articleReadExperience;
export const AD_REWARD_POINTS = adRewardPoints;
export const QUIZ_CORRECT_EXPERIENCE = quizCorrectExperience;
export const QUIZ_CORRECT_POINT = quizCorrectPoint;
export const QUIZ_INCORRECT_EXPERIENCE = quizIncorrectExperience;
export const QUIZ_INCORRECT_POINT = quizIncorrectPoint;
export const DAILY_ATTENDANCE_EXPERIENCE = dailyAttendanceExperience;
export const DAILY_ATTENDANCE_POINT = dailyAttendancePoint;
export const WEEKLY_ATTENDANCE_EXPERIENCE = weeklyAttendanceExperience;
export const WEEKLY_ATTENDANCE_POINT = weeklyAttendancePoint;
