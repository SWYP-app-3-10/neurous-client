/**
 * 보상 관련 상수 정의
 * 경험치(XP)와 포인트(P) 획득/차감 기준
 *
 * 원본은 서버 보상 기준표(GET /api/characters/standards/reward)이며,
 * 이 값들은 서버 값을 받지 못했을 때(오프라인/에러/필드 누락)의 대체값으로만 사용한다.
 * 서버 기준표가 바뀌면 이 기본값도 함께 맞춰둘 것.
 *
 * 참고:
 *   - 실제 지급액은 글 읽기/퀴즈 제출 응답의 reward(details)를 기준으로 표시하며,
 *     이 값들은 응답을 받지 못했을 때의 대체값과 보상 기준표 기본값으로만 쓴다.
 *   - 글 읽기 경험치는 퀴즈 보상에 합산되지 않는다 (글 상세 진입 시 별도 지급).
 *   - articleReadPointCost(글 해제 비용)는 보상 기준표 항목이 아니라 해제 정책 값이다.
 *   - 괄호 안 이름은 학습 보상 응답의 details.type 이름이다.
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

  // 오늘의 미션 하나 달성
  missionExperience: number;
  missionPoint: number;

  // 오늘의 미션 전부 달성 (하루 한 번, 미션 하나 달성 보상과 별도로 추가 지급)
  allMissionExperience: number;
  allMissionPoint: number;
}

// 기본 리워드 설정
export const DEFAULT_REWARDS_CONFIG: RewardsConfig = {
  // 기사 읽기 관련 (articleReadExperience = READ_THE_CONTENT)
  articleReadPointCost: 25,
  articleReadExperience: 15,

  // 광고 시청 관련 (WATCH_AD)
  adRewardPoints: 40,

  // 퀴즈 관련 (QUIZ_ANSWERS / QUIZ_CHALLENGE)
  quizCorrectExperience: 10,
  quizCorrectPoint: 30,
  quizIncorrectExperience: 5,
  quizIncorrectPoint: 15,

  // 데일리 출석 (ATTENDANCE_COMPLETED_TODAY)
  dailyAttendanceExperience: 5,
  dailyAttendancePoint: 10,

  // 위클리 출석 (ATTENDANCE_COMPLETED_THIS_WEEK)
  weeklyAttendanceExperience: 5,
  weeklyAttendancePoint: 40,

  // 미션 하나 달성 (MISSION_ACCOMPLISHED_TODAY)
  missionExperience: 5,
  missionPoint: 10,

  // 미션 전부 달성 (MISSION_ALL_ACCOMPLISHED_TODAY)
  allMissionExperience: 5,
  allMissionPoint: 30,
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
  missionExperience,
  missionPoint,
  allMissionExperience,
  allMissionPoint,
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
export const MISSION_EXPERIENCE = missionExperience;
export const MISSION_POINT = missionPoint;
export const ALL_MISSION_EXPERIENCE = allMissionExperience;
export const ALL_MISSION_POINT = allMissionPoint;
