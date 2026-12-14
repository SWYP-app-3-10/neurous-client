/**
 * 미션 관련 API 모듈
 *
 * 오늘의 미션/추천 콘텐츠 조회, 글 상세/접근 권한/구매,
 * 완독 체크, 난이도 제출, 퀴즈 조회/제출 등
 * 미션 화면 전반에서 사용하는 서버 API 호출 함수 정의
 */

import client from './client';
import { getImageUrl } from '../utils/imageUtils';

// ─────────────────────────────────────────────────────────────
// 타입 정의
// ─────────────────────────────────────────────────────────────

/**
 * 오늘의 미션 화면 - 추천 콘텐츠 아이템 타입
 *
 * @property contentId       콘텐츠 고유 ID
 * @property contentTitle    글 제목
 * @property contentImg      썸네일 이미지 URL
 * @property contentCategory 카테고리 코드 (예: "ECONOMY")
 * @property contentDate     발행일
 * @property readingTime     예상 읽기 시간 (분)
 */
export interface MissionContent {
  contentId: number;
  contentTitle: string;
  contentImg: string;
  contentCategory: string;
  contentDate: string;
  readingTime: number;
}

/**
 * 오늘의 미션 아이템 타입
 *
 * @property missionType     미션 식별 타입 (예: "READ_ARTICLE")
 * @property title           미션 제목
 * @property currentProgress 현재 진행 수치
 * @property targetGoal      목표 수치
 * @property isCompleted     완료 여부
 * @property isLocked        잠김 여부 (전 단계 미완료 시 true)
 */
export interface MissionToday {
  missionType: string;
  title: string;
  currentProgress: number;
  targetGoal: number;
  isCompleted: boolean;
  isLocked: boolean;
}

/**
 * 오늘의 미션 API 응답 data 필드 타입
 *
 * @property contents  오늘의 추천 콘텐츠 목록
 * @property missions  오늘의 미션 목록
 */
export interface MissionTodayResponse {
  contents: MissionContent[];
  missions: MissionToday[];
}

/**
 * 오늘의 미션 API 전체 응답 타입
 *
 * @property status   HTTP 상태 코드
 * @property message  안내 메시지
 * @property data     추천 콘텐츠 및 미션 목록
 */
export interface MissionTodayApiResponse {
  status: number;
  message: string;
  data: MissionTodayResponse;
}

/**
 * 보상 항목 타입 (details[].type)
 *
 * 서버가 보상을 지급한 사유. 항목 하나가 보상 모달의 배지 하나에 대응함.
 *
 * - READ_THE_CONTENT               : 글을 처음 다 읽음 (0P / 15XP, 글 읽기 응답)
 * - QUIZ_ANSWERS                   : 퀴즈 정답 (30P / 10XP, 퀴즈 제출 응답)
 * - QUIZ_CHALLENGE                 : 퀴즈 오답 (15P / 5XP, 퀴즈 제출 응답)
 * - ATTENDANCE_COMPLETED_TODAY     : 그날 첫 학습 완료로 데일리 출석 (10P / 5XP, 퀴즈 제출 응답)
 * - ATTENDANCE_COMPLETED_THIS_WEEK : 월~일 모두 출석한 일요일 (40P / 5XP, 퀴즈 제출 응답)
 * - MISSION_ACCOMPLISHED_TODAY     : 오늘의 미션 하나 완료 (10P / 5XP, 두 응답 모두)
 * - MISSION_ALL_ACCOMPLISHED_TODAY : 오늘의 미션 전부 완료 (30P / 5XP, 두 응답 모두)
 *
 * 서버에 새 항목이 추가돼도 앱이 깨지지 않도록 임의의 문자열도 허용함.
 */
export type RewardDetailType =
  | 'READ_THE_CONTENT'
  | 'QUIZ_ANSWERS'
  | 'QUIZ_CHALLENGE'
  | 'ATTENDANCE_COMPLETED_TODAY'
  | 'ATTENDANCE_COMPLETED_THIS_WEEK'
  | 'MISSION_ACCOMPLISHED_TODAY'
  | 'MISSION_ALL_ACCOMPLISHED_TODAY'
  | (string & {});

/**
 * 보상 항목별 내역 타입
 *
 * @property type    보상 사유
 * @property message 서버 안내 문구 (예: "글을 읽었어요")
 * @property point   이 항목으로 받은 포인트
 * @property exp     이 항목으로 받은 경험치
 */
export interface RewardDetail {
  type: RewardDetailType;
  message: string;
  point: number;
  exp: number;
}

/**
 * 레벨업 결과 타입
 *
 * 한 번의 요청으로 두 단계 이상 오를 수 있으므로 previousLevel과 newLevel을 함께 내려줌.
 *
 * @property previousLevel     이전 레벨 코드 (예: "LEVEL_2")
 * @property newLevel          새 레벨 코드 (예: "LEVEL_3")
 * @property characterName     새 레벨 캐릭터 이름
 * @property profileUrl        새 레벨 프로필 이미지 URL
 * @property characterVideoUrl 레벨업 캐릭터 영상 URL
 */
export interface LevelUpResult {
  previousLevel: string;
  newLevel: string;
  characterName: string;
  profileUrl: string;
  characterVideoUrl: string;
}

/**
 * 학습 보상 타입 (글 읽기 / 퀴즈 제출 응답의 reward)
 *
 * 보상 모달에 필요한 정보(배지, 총 경험치, 레벨업, 미션·출석 달성 여부)를 한 번에 담음.
 * 같은 요청에서 받은 항목은 한 번에 지급되고, 레벨업 판정도 합산 후 한 번만 이뤄짐.
 *
 * @property earnedPoint           이번 요청으로 받은 포인트 합계
 * @property earnedExp             이번 요청으로 받은 경험치 합계 (모달의 "획득한 총 경험치")
 * @property details               항목별 내역 (배지 하나 = 항목 하나)
 * @property totalPoint            지급 후 보유 포인트
 * @property totalExp              지급 후 보유 경험치
 * @property currentLevel          지급 후 레벨 코드 ("LEVEL_1" ~ "LEVEL_5")
 * @property isLevelUp             이번 요청으로 레벨업했는지
 * @property levelUp               레벨업 정보 (레벨업이 없으면 null)
 * @property isMissionCompleted    이번 요청으로 미션 하나를 완료했는지
 * @property isAllMissionCompleted 이번 요청으로 오늘 미션을 모두 완료했는지
 * @property isDailyAttendance     이번 요청으로 오늘 출석이 처리됐는지 (퀴즈 제출에서만 true 가능)
 * @property isWeeklyAttendance    이번 요청으로 이번 주 출석을 모두 채웠는지 (일요일 퀴즈 제출에서만 true 가능)
 */
export interface LearningReward {
  earnedPoint: number;
  earnedExp: number;
  details: RewardDetail[];
  totalPoint: number;
  totalExp: number;
  currentLevel: string;
  isLevelUp: boolean;
  levelUp: LevelUpResult | null;
  isMissionCompleted: boolean;
  isAllMissionCompleted: boolean;
  isDailyAttendance: boolean;
  isWeeklyAttendance: boolean;
}

/**
 * 콘텐츠 해제(광고 시청) 응답의 보상 타입
 *
 * 학습 보상(LearningReward)과 달리 포인트 정보만 담김.
 *
 * TODO(API): 서버 응답 확인 필요 — 해제 응답은 학습 보상 문서 범위 밖이라,
 *            광고 해제 응답 예시({ earnedPoint, totalPoint }) 기준으로 정의함.
 *
 * @property earnedPoint 이번에 획득한 포인트
 * @property earnedExp   이번에 획득한 경험치 (서버가 내려주는 경우에만 존재)
 * @property totalPoint  보상 반영 후 최종 보유 포인트
 */
export interface EarnedReward {
  earnedPoint?: number;
  earnedExp?: number;
  totalPoint?: number;
}

/**
 * 글 상세 정보 타입
 *
 * userApi의 ReadContentDetailContent에서 재사용됨.
 *
 * @property contentId       콘텐츠 고유 ID
 * @property title           글 제목
 * @property content         본문 내용
 * @property contentCategory 카테고리 코드 (예: "ECONOMY")
 * @property categoryName    카테고리 이름 (예: "경제")
 * @property contentDate     발행일
 * @property hits            조회수
 * @property imageUrl        대표 이미지 URL
 * @property source          출처 언론사명 (예: "연합뉴스", 없으면 null)
 * @property nextContentId   이어서 읽을 다음 글 ID (조건에 맞는 글이 없으면 null)
 * @property reward          글 읽기 보상 (글을 처음 열 때만 값이 있고, 이미 다 읽은 글이면 null)
 */
export interface ContentDetail {
  contentId: number;
  title: string;
  content: string;
  contentCategory: string;
  categoryName: string;
  contentDate: string;
  hits: number;
  imageUrl: string;
  source: string | null;
  nextContentId: number | null;
  reward: LearningReward | null;
}

/**
 * 글 상세 조회 API 응답 타입
 */
export interface ContentDetailResponse {
  status: number;
  message: string;
  data: ContentDetail;
}

/**
 * 글 접근 권한 확인 응답 타입
 *
 * 유저가 해당 글을 읽을 수 있는지, 포인트가 부족한지 등을 담음.
 *
 * @property accessType     접근 타입 (예: "POINT_USE" — 포인트 소모 필요)
 * @property title          안내 제목
 * @property message        안내 메시지
 * @property currentPoints  현재 보유 포인트
 * @property requiredPoints 읽기에 필요한 포인트
 * @property lackOfPoints   부족한 포인트 (음수일 때 의미 있음)
 * @property rewardPoints   읽기 완료 시 획득 포인트
 * @property readable       현재 읽기 가능 여부
 */
export interface ContentAccessResponse {
  accessType: string;
  title: string;
  message: string;
  currentPoints: number;
  requiredPoints: number;
  lackOfPoints: number;
  rewardPoints: number;
  readable: boolean;
}

/**
 * 글 접근 권한 확인 API 응답 타입
 */
export interface ContentAccessApiResponse {
  status: number;
  message: string;
  data: ContentAccessResponse;
}

/**
 * 콘텐츠 해제 결과 상태
 *
 * - PURCHASED     : 이번 요청으로 새로 해제됨 (포인트 차감 발생)
 * - ALREADY_OWNED : 이미 해제된 글이라 차감 없이 통과 (usedPoint = 0)
 */
export type PurchaseStatus = 'PURCHASED' | 'ALREADY_OWNED';

/**
 * 콘텐츠 해제 결과 타입 (포인트/광고 공통)
 *
 * TODO(API): 서버 응답 확인 필요 — 공지 예시에는 이 객체만 표기돼 있어,
 *            기존처럼 { status, message, data } 래퍼 안에 들어오는지 확인할 것.
 *            래퍼 없이 오면 purchase 함수의 반환 타입을 PurchaseResult로 바로 바꿔야 함.
 *
 * @property purchaseStatus 해제 처리 결과 상태
 * @property usedPoint      이번에 차감된 포인트 (이미 해제된 글이면 0)
 * @property totalPoint     해제 처리 후 최종 보유 포인트
 * @property reward         해제와 함께 지급된 보상 (광고 해제 시 광고 시청 보상, 없으면 null)
 */
export interface PurchaseResult {
  purchaseStatus: PurchaseStatus;
  usedPoint: number;
  totalPoint: number;
  // TODO(API): 서버 응답 확인 필요 — 포인트 해제 시 reward가 항상 null인지 확인할 것.
  //            광고 해제 시 최상위 totalPoint와 reward.totalPoint 중 어느 쪽이 최종 잔액인지 확인할 것.
  reward: EarnedReward | null;
}

/**
 * 콘텐츠 해제 API 응답 타입 (포인트/광고 공통)
 *
 * @property status   HTTP 상태 코드
 * @property message  안내 메시지
 * @property data     해제 처리 결과
 */
export interface PurchaseContentResponse {
  status: number;
  message: string;
  data: PurchaseResult;
}

/**
 * 레벨업 정보 타입
 *
 * 완독 체크 또는 퀴즈 제출 응답에서 레벨업이 발생한 경우 포함됨.
 *
 * @property title         레벨업 안내 제목
 * @property message       레벨업 안내 메시지
 * @property profileUrl    새 레벨 캐릭터 이미지 URL
 * @property levelCode     새 레벨 코드 (예: "LEVEL_2")
 * @property characterName 새 레벨 캐릭터 이름
 */
export interface LevelUpInfo {
  title: string;
  message: string;
  profileUrl: string;
  levelCode: string;
  characterName: string;
}

/**
 * 난이도 전송 API 응답 타입
 */
export interface SubmitDifficultyResponse {
  status: number;
  message: string;
  data: string;
}

/**
 * 퀴즈와 연결된 아티클 정보 타입
 */
export interface QuizContent {
  contentId: number;
  title: string;
  content: string;
  contentDate: string;
  contentCategory: string;
  contentLevel: string;
  imageUrl: string;
  batchTime: string;
  hits: number;
}

/**
 * 퀴즈 선택지 타입
 *
 * @property quizChoiceId 선택지 고유 ID
 * @property choiceNo     선택지 번호 (1~4)
 * @property choiceText   선택지 텍스트
 * @property quiz         연결된 퀴즈 식별자
 * @property correct      정답 여부
 */
export interface QuizChoice {
  quizChoiceId: number;
  choiceNo: number;
  choiceText: string;
  quiz: string;
  correct: boolean;
}

/**
 * 퀴즈 조회 응답 타입
 *
 * @property quizId       퀴즈 고유 ID
 * @property quizNum      퀴즈 번호
 * @property content      퀴즈와 연결된 아티클 정보
 * @property quizContent  퀴즈 질문 텍스트 (구버전 필드명 question에서 변경됨)
 * @property quizDiff     퀴즈 난이도
 * @property quizCategory 퀴즈 카테고리
 * @property choices      선택지 배열
 */
export interface QuizResponse {
  quizId: number;
  quizNum: number;
  content: QuizContent;
  quizContent: string; // question → quizContent로 필드명 변경됨
  quizDiff: string;
  quizCategory: string;
  choices: QuizChoice[];
}

/**
 * 퀴즈 조회 API 응답 타입
 */
export interface QuizApiResponse {
  status: number;
  message: string;
  data: QuizResponse;
}

/**
 * 퀴즈 제출 요청 바디 타입
 *
 * @property quizId        제출할 퀴즈 ID
 * @property selectedNo    선택한 답안 번호
 * @property readContentId 읽은 콘텐츠 ID (퀴즈와 연결된 아티클)
 */
export interface SubmitQuizRequest {
  quizId: number;
  selectedNo: number;
  readContentId: number;
}

/**
 * 퀴즈 채점 결과 타입
 *
 * @property quizId            제출된 퀴즈 ID
 * @property selectedNo        선택한 답안 번호
 * @property isAnswerCorrect   정답 여부
 * @property correctChoiceNo   정답 선택지 번호
 * @property correctChoiceText 정답 선택지 텍스트
 */
export interface QuizResultResponse {
  quizId: number;
  selectedNo: number;
  isAnswerCorrect: boolean;
  correctChoiceNo: number;
  correctChoiceText: string;
}

/**
 * [구버전 앱용] 퀴즈 제출 리워드 타입
 *
 * reward.earnedPoint / reward.earnedExp와 같은 값. 새 화면은 reward를 사용함.
 *
 * @property earnedPoint 퀴즈 제출로 획득한 포인트
 * @property earnedExp   퀴즈 제출로 획득한 경험치
 */
export interface RewardResponse {
  earnedPoint: number;
  earnedExp: number;
}

/**
 * [구버전 앱용] 퀴즈 제출 시 레벨업 정보 타입
 *
 * 새 화면은 reward.levelUp(LevelUpResult)을 사용함.
 */
export interface UserLevelInformation {
  title: string;
  message: string;
  profileUrl: string;
  levelCode: string;
  characterName: string;
}

/**
 * 퀴즈 제출 응답 data 필드 타입
 *
 * reward에 퀴즈 보상과 함께 데일리/위클리 출석, 미션 보상, 레벨업 결과가 모두 담김.
 * 퀴즈 보상은 항상 지급되므로 reward는 null이 아님.
 * 같은 글의 퀴즈를 다시 제출하면 서버가 409를 반환하며, 보상은 첫 제출 때만 지급됨.
 *
 * @property quizResultResponse   채점 결과
 * @property reward               이번 제출로 받은 보상 전체 (퀴즈 + 출석 + 미션)
 * @property nextContentId        다음 글 ID (조건에 맞는 글이 없으면 null)
 * @property rewardResponse       [구버전 앱용] 획득 리워드 — 새 화면에서는 사용하지 않음
 * @property userLevelInformation [구버전 앱용] 레벨업 정보 — 새 화면에서는 사용하지 않음
 */
export interface SubmitQuizData {
  quizResultResponse: QuizResultResponse;
  reward: LearningReward;
  nextContentId: number | null;
  rewardResponse?: RewardResponse;
  userLevelInformation?: UserLevelInformation | null;
}

/**
 * 퀴즈 제출 API 응답 타입
 */
export interface SubmitQuizApiResponse {
  status: number;
  message: string;
  data: SubmitQuizData;
}

// ─────────────────────────────────────────────────────────────
// API 함수
// ─────────────────────────────────────────────────────────────

/**
 * 오늘의 미션 화면 조회
 *
 * [엔드포인트] GET /api/mission/today?userId={userId}
 *
 * 오늘의 추천 콘텐츠 목록과 미션 목록을 한 번에 반환함.
 *
 * @param userId  현재 로그인된 유저 ID
 * @returns       추천 콘텐츠 목록 + 미션 목록
 * @throws        네트워크 오류 또는 서버 에러 시 에러
 */
export const fetchMissionToday = async (
  userId: number,
): Promise<MissionTodayApiResponse> => {
  try {
    const response = await client.get<MissionTodayApiResponse>(
      `/api/mission/today?userId=${userId}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[오늘의 미션 API] 에러:', error);
    if (error.response) {
      console.error('[오늘의 미션 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 특정 미션 조회
 *
 * [엔드포인트] GET /missions/:missionId
 *
 * @param missionId  조회할 미션 ID
 * @returns          미션 데이터 또는 null (에러 시 null 반환)
 */
export const fetchMissionById = async (
  missionId: number,
): Promise<any | null> => {
  try {
    const response = await client.get<any>(`/missions/${missionId}`);
    return response.data;
  } catch (error) {
    console.error('미션 조회 실패:', error);
    return null; // 에러 시 null 반환 (상위에서 처리)
  }
};

/**
 * 미션 진행도 업데이트
 *
 * ⚠️ 미구현 상태 (TODO). 호출 시 에러 throw됨.
 */
export const updateMissionProgress = async (
  _missionId: number,
  _current: number,
): Promise<any> => {
  // TODO: 미션 진행도 업데이트 API 구현
  throw new Error('Not implemented');
};

/**
 * 글 상세 정보 조회
 *
 * [엔드포인트] GET /api/content/:contentId?userId={userId}&isFromHome={isFromHome}
 *
 * 응답의 imageUrl을 getImageUrl 유틸로 변환해 절대 URL로 보정함.
 * isFromHome은 홈(미션) 화면에서 진입했는지 여부를 서버에 전달해
 * 미션 달성 카운트 처리에 사용됨.
 *
 * @param userId     현재 로그인된 유저 ID
 * @param contentId  조회할 콘텐츠 ID
 * @param isFromHome 홈(미션) 화면에서 진입했는지 여부 (기본값 false)
 * @returns          글 상세 데이터 (이미지 URL 보정 포함)
 * @throws           네트워크 오류 또는 서버 에러 시 에러
 */
export const fetchContentDetail = async (
  userId: number,
  contentId: number,
  isFromHome: boolean,
): Promise<ContentDetailResponse> => {
  try {
    console.log(
      `[글 상세 API] 요청: /api/content/${contentId}?userId=${userId}&isFromHome=${isFromHome}`,
    );

    const response = await client.get<ContentDetailResponse>(
      `/api/content/${contentId}?userId=${userId}&isFromHome=${isFromHome}`,
    );

    // 이미지 URL이 상대 경로로 오는 경우 절대 URL로 변환
    if (response.data.data?.imageUrl) {
      response.data.data.imageUrl = getImageUrl(response.data.data.imageUrl);
    }

    return response.data;
  } catch (error: any) {
    console.error('[글 상세 API] 에러:', error);
    if (error.response) {
      console.error('[글 상세 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 글 접근 권한 확인
 *
 * [엔드포인트] GET /api/content/:contentId/access?userId={userId}
 *
 * 유저가 해당 글을 읽을 수 있는지(포인트 충분 여부 등)를 확인함.
 * 응답의 readable 값으로 구매 모달 표시 여부 결정.
 *
 * @param userId     현재 로그인된 유저 ID
 * @param contentId  접근 권한을 확인할 콘텐츠 ID
 * @returns          접근 가능 여부 및 포인트 정보
 * @throws           네트워크 오류 또는 서버 에러 시 에러
 */
export const fetchContentAccess = async (
  userId: number,
  contentId: number,
): Promise<ContentAccessApiResponse> => {
  try {
    const response = await client.get<ContentAccessApiResponse>(
      `/api/content/${contentId}/access?userId=${userId}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[글 접근 권한 API] 에러:', error);
    if (error.response) {
      console.error('[글 접근 권한 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 포인트로 콘텐츠 구매
 *
 * [엔드포인트] POST /api/content/:contentId/purchase/point?userId={userId}
 *
 * 유저의 포인트를 차감하고 해당 콘텐츠 읽기 권한을 부여함.
 *
 * @param userId     현재 로그인된 유저 ID
 * @param contentId  구매할 콘텐츠 ID
 * @returns          해제 결과 (purchaseStatus / usedPoint / totalPoint / reward)
 * @throws           포인트 부족 / 네트워크 오류 시 에러
 */
export const purchaseContentWithPoint = async (
  userId: number,
  contentId: number,
): Promise<PurchaseContentResponse> => {
  try {
    const response = await client.post<PurchaseContentResponse>(
      `/api/content/${contentId}/purchase/point?userId=${userId}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[포인트 구매 API] 에러:', error);
    if (error.response) {
      console.error('[포인트 구매 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 광고 시청으로 콘텐츠 구매
 *
 * [엔드포인트] POST /api/content/:contentId/purchase/ad?userId={userId}
 *
 * 광고 시청 완료 후 호출. 포인트 대신 광고 시청으로 읽기 권한 부여.
 *
 * @param userId     현재 로그인된 유저 ID
 * @param contentId  구매할 콘텐츠 ID
 * @returns          해제 결과 (purchaseStatus / usedPoint / totalPoint / reward)
 * @throws           네트워크 오류 또는 서버 에러 시 에러
 */
export const purchaseContentWithAd = async (
  userId: number,
  contentId: number,
): Promise<PurchaseContentResponse> => {
  try {
    const response = await client.post<PurchaseContentResponse>(
      `/api/content/${contentId}/purchase/ad?userId=${userId}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[광고 구매 API] 에러:', error);
    if (error.response) {
      console.error('[광고 구매 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 난이도 전송
 *
 * [엔드포인트] POST /api/content/:contentId/difficulty?userId={userId}&difficulty={difficulty}
 *
 * 유저가 글을 읽고 느낀 난이도를 서버에 전송함.
 * 향후 콘텐츠 추천 알고리즘에 활용됨.
 *
 * @param userId      현재 로그인된 유저 ID
 * @param contentId   난이도를 전송할 콘텐츠 ID
 * @param difficulty  선택한 난이도 ('EASY' | 'MEDIUM' | 'HARD')
 * @returns           처리 결과
 * @throws            네트워크 오류 또는 서버 에러 시 에러
 */
export const submitDifficulty = async (
  userId: number,
  contentId: number,
  difficulty: 'EASY' | 'MEDIUM' | 'HARD',
): Promise<SubmitDifficultyResponse> => {
  try {
    const response = await client.post<SubmitDifficultyResponse>(
      `/api/content/${contentId}/difficulty?userId=${userId}&difficulty=${difficulty}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[난이도 전송 API] 에러:', error);
    if (error.response) {
      console.error('[난이도 전송 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 퀴즈 조회
 *
 * [엔드포인트] GET /api/quiz/:contentId?userId={userId}
 *
 * 특정 콘텐츠에 연결된 퀴즈 문제와 선택지를 가져옴.
 *
 * @param userId     현재 로그인된 유저 ID
 * @param contentId  퀴즈를 조회할 콘텐츠 ID
 * @returns          퀴즈 문제 및 선택지
 * @throws           네트워크 오류 또는 서버 에러 시 에러
 */
export const fetchQuiz = async (
  userId: number,
  contentId: number,
): Promise<QuizApiResponse> => {
  try {
    const response = await client.get<QuizApiResponse>(
      `/api/quiz/${contentId}?userId=${userId}`,
    );
    return response.data;
  } catch (error: any) {
    console.error('[퀴즈 조회 API] 에러:', error);
    if (error.response) {
      console.error('[퀴즈 조회 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

/**
 * 퀴즈 정답 제출
 *
 * [엔드포인트] POST /api/quiz/submit?userId={userId}
 *
 * 유저가 선택한 답안을 제출하고 채점 결과와 보상(퀴즈·출석·미션·레벨업)을 받음.
 * 레벨업 여부는 응답의 reward.isLevelUp / reward.levelUp으로 판단함.
 *
 * @param userId       현재 로그인된 유저 ID
 * @param requestBody  제출할 퀴즈 ID, 선택 답안, 연결 콘텐츠 ID
 * @returns            채점 결과, 학습 보상, 다음 글 ID
 * @throws             같은 글 퀴즈 재제출 시 409 / 네트워크 오류 또는 서버 에러 시 에러
 */
export const submitQuiz = async (
  userId: number,
  requestBody: SubmitQuizRequest,
): Promise<SubmitQuizApiResponse> => {
  try {
    const response = await client.post<SubmitQuizApiResponse>(
      `/api/quiz/submit?userId=${userId}`,
      requestBody,
    );
    return response.data;
  } catch (error: any) {
    console.error('[퀴즈 제출 API] 에러:', error);
    if (error.response) {
      console.error('[퀴즈 제출 API] 서버 응답:', {
        status: error.response.status,
        data: error.response.data,
      });
    }
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────
// 변환 함수
// ─────────────────────────────────────────────────────────────

/**
 * MissionToday → 미션 화면용 형식 변환
 *
 * 서버 MissionToday 객체를 미션 화면 컴포넌트가 기대하는 형태로 변환함.
 *
 * @param missionToday  변환할 MissionToday 객체
 * @param index         배열 내 인덱스 (id 생성: index + 1)
 * @returns             화면용 미션 객체
 *                      - status: "완료" | "진행 중" | null(잠김)
 */
export const convertMissionTodayToMission = (
  missionToday: MissionToday,
  index: number,
): any => {
  return {
    id: index + 1, // 임시 ID (missionType 기반으로 변경 가능)
    title: missionToday.title,
    current: missionToday.currentProgress,
    total: missionToday.targetGoal,
    // isCompleted → "완료" / isLocked → null(잠김) / 그 외 → "진행 중"
    status: missionToday.isCompleted
      ? '완료'
      : missionToday.isLocked
        ? null
        : '진행 중',
  };
};

/**
 * MissionContent → ArticleCard 형식 변환
 *
 * 미션 화면의 추천 콘텐츠를 ArticleCard 컴포넌트가 기대하는 형태로 변환함.
 * 카테고리 코드(영문)를 한글 이름으로 매핑하며,
 * 매핑되지 않은 코드는 원본 값을 그대로 사용.
 *
 * @param content  변환할 MissionContent 객체
 * @param index    배열 내 인덱스 (임시 id 생성에 사용)
 * @returns        ArticleCard 형식 객체
 */
export const convertMissionContentToArticle = (
  content: MissionContent,
  index: number,
): {
  id: number;
  title: string;
  category: string;
  readTime: string;
  date: string;
  imageUrl: string;
  contentId: number;
} => {
  // 서버 카테고리 코드 → 화면 표시용 한글 이름 매핑
  const categoryMap: Record<string, string> = {
    LIFE_CULTURE: '생활/문화',
    SOCIETY: '사회',
    ECONOMY: '경제',
    POLITICS: '정치',
    IT_SCIENCE: 'IT/과학',
    WORLD: '세계',
  };

  return {
    id: index, // 임시 ID
    title: content.contentTitle,
    category: categoryMap[content.contentCategory] || content.contentCategory,
    readTime: `${content.readingTime ?? 0}분`,
    date: content.contentDate,
    imageUrl: getImageUrl(content.contentImg), // 절대 URL로 변환
    contentId: content.contentId,
  };
};
