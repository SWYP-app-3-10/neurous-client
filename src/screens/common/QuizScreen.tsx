/**
 * 퀴즈 화면 (QuizScreen.tsx)
 *
 * 글을 읽은 후 퀴즈를 풀고, 정답 여부에 따라 포인트와 경험치를 획득하는 화면이다.
 *
 * 주요 기능:
 *   1. 퀴즈 문제 및 선택지 표시
 *   2. 정답 제출 및 피드백 표시
 *   3. 포인트 및 경험치 획득
 *   4. 레벨업 정보 저장
 *   5. 난이도 피드백 모달 (하루 1회)
 *   6. 난이도 제안 시스템 (실시간 분석)
 *
 * 화면 상태:
 *   - question: 문제 화면 (선택지 선택 가능)
 *   - feedback: 정답 체크 화면 (정답/오답 표시)
 *
 * 처리 흐름:
 *   1. 퀴즈 화면 진입과 동시에 난이도 평가 팝업 표시 (하루 1회)
 *   2. 난이도 선택 → 피드백 저장 → 즉시 분석 → 조건 충족 시 난이도 제안 팝업
 *   3. 퀴즈 데이터 로드 (fetchQuiz API)
 *   4. 사용자가 선택지 선택
 *   5. "다음" 버튼 클릭 → 완독 체크 API 호출 → submitQuiz API 호출
 *   6. 포인트/경험치 지급 (로컬 상태) → 정답 체크 화면으로 전환
 *   7. "완료" 버튼 클릭 → 리워드 팝업 표시
 *   8. 리워드 팝업 "확인" 클릭 → 팝업 제거 후 원래 화면으로 이동 (mission 또는 search)
 *
 * 보상 정책:
 *   - 퀴즈 보상은 같은 글 기준 첫 제출 때 한 번만 지급된다.
 *   - 글 읽기 경험치는 글 상세 진입 시점에 별도로 지급되며, 퀴즈 보상에는 포함되지 않는다.
 *   - 같은 글의 퀴즈를 다시 제출하면 서버가 409를 반환한다 → 안내 토스트 후 원래 화면으로 이동.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, scaleWidth, BORDER_RADIUS } from '../../styles/global';
import {
  Body_16M,
  Body_16SB,
  Caption_14R,
  Heading_18EB_Round,
  Heading_20EB_Round,
  Heading_22EB_Round,
  Heading_24EB_Round,
  Heading_26EB_Round,
} from '../../styles/typography';
import {
  SUCCESS_TOAST_PRESET,
  NOTICE_TOAST_PRESET,
} from '../../components/toastPresets';
import Header from '../../components/Header';
import Button from '../../components/Button';
import BottomCtaBar from '../../components/BottomCtaBar';
import QuizOptionCard from '../../components/QuizOptionCard';
import QuizQuestion from '../../components/QuizQuestion';
import Spacer from '../../components/Spacer';
import { Modal_IMG, CheckIcon, LevelChangeCheckIcon } from '../../icons';
import {
  useShowModal,
  useShowRewardModal,
  useShowToastModal,
  useHideModal,
} from '../../store/modalStore';
import DifficultySelectionModal, {
  Difficulty,
} from '../../components/DifficultySelectionModal';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { usePointStore } from '../../store/pointStore';
import { useExperienceStore } from '../../store/experienceStore';
import {
  useDifficultySubmit,
  checkCanSubmitDifficulty,
} from '../../hooks/useDifficultySubmit';
import { createQuizCompleteNavigation } from '../../utils/quizNavigation';
import { useLevelUpStore } from '../../store/levelUpStore';
import { levelList } from '../character/criteria/level/levelData';
import {
  QUIZ_CORRECT_EXPERIENCE,
  QUIZ_CORRECT_POINT,
  QUIZ_INCORRECT_EXPERIENCE,
  QUIZ_INCORRECT_POINT,
} from '../../config/rewards';
import { fetchQuiz, QuizResponse, submitQuiz } from '../../api/missionApi';
import { getUserInfo } from '../../services/authService';
import { logEvent, logScreenView } from '../../services/analyticsService';
import { FullScreenStackParamList } from '../../navigation/types';
import { RouteNames } from '../../../routes';
import { useDifficultyFeedbackCheck } from '../../hooks/useDifficultyFeedbackCheck';
import { useDifficultySuggestion } from '../../hooks/useDifficultySuggestion';
import { saveDifficultyFeedback } from '../../services/difficultyFeedbackService';
import { useOnboardingStore } from '../../store/onboardingStore';
import { prefetchCharacterAfterReward } from '../../hooks/useCharacter';
import { prefetchPointHistoryAfterReward } from '../../hooks/usePointHistory';
import { LevelCategory, LevelCategoryNames } from '../../types/interests';
import LevelSuggestionModal from '../../components/LevelSuggestionModal';
import { trackEvent } from '../../services/mixpanelService';

// ──────────────────────────────────────────────
// 타입 정의
// ──────────────────────────────────────────────

/** 퀴즈 화면의 두 가지 상태 */
type QuizState = 'question' | 'feedback';

/** 퀴즈 선택지 인터페이스 */
interface QuizOption {
  id: number;
  text: string;
}

type NavigationProp = NativeStackNavigationProp<FullScreenStackParamList>;
type QuizRouteProp = RouteProp<
  FullScreenStackParamList,
  typeof RouteNames.QUIZ
>;

const QuizScreen: React.FC = () => {
  const route = useRoute<QuizRouteProp>();
  const navigation = useNavigation<NavigationProp>();

  // ──────────────────────────────────────────────
  // Route Params (타입 안전)
  // ──────────────────────────────────────────────

  /** 퀴즈를 풀 글 ID */
  const articleId = route.params.articleId;

  /** 퀴즈 완료 후 돌아갈 화면 ('mission' | 'search' | 'read') */
  const returnTo = route.params.returnTo || 'mission';

  /** 퀴즈 진입 경로 (읽은 글에서 다시 푸는 흐름을 분리) */
  const quizEntrySource =
    returnTo === 'read' ? 'read_article_detail' : 'article_detail';

  // ──────────────────────────────────────────────
  // State
  // ──────────────────────────────────────────────

  /** API로 조회한 퀴즈 데이터 */
  const [quizData, setQuizData] = useState<QuizResponse | null>(null);

  /** 사용자가 선택한 선택지 ID */
  const [selectedOptionId, setSelectedOptionId] = useState<number | null>(null);

  /** 현재 화면 상태 (문제 화면 or 정답 체크 화면) */
  const [quizState, setQuizState] = useState<QuizState>('question');

  /** 사용자가 선택한 난이도 (난이도 피드백 모달용) */
  const [selectedDifficulty, setSelectedDifficulty] =
    useState<Difficulty | null>(null);

  /**
   * 퀴즈 제출 결과 (API 응답)
   * - correctChoiceNo: 정답 선택지 번호
   * - isAnswerCorrect: 사용자가 맞췄는지 여부
   */
  const [quizResult, setQuizResult] = useState<{
    correctChoiceNo: number;
    isAnswerCorrect: boolean;
  } | null>(null);

  /** 퀴즈 제출로 획득한 보상 (리워드 팝업 Mixpanel 이벤트용) */
  const [earnedReward, setEarnedReward] = useState<{
    point: number;
    exp: number;
  } | null>(null);

  // ──────────────────────────────────────────────
  // Hooks
  // ──────────────────────────────────────────────

  const showModal = useShowModal();
  const showRewardModal = useShowRewardModal();
  const showToastModal = useShowToastModal();
  const hideModal = useHideModal();
  const { addPoints, setPoints } = usePointStore();
  const { addExperience } = useExperienceStore();
  const setPendingLevelUp = useLevelUpStore(state => state.setPendingLevelUp);
  const pendingLevelUp = useLevelUpStore(state => state.pendingLevelUp);
  const clearPendingLevelUp = useLevelUpStore(
    state => state.clearPendingLevelUp,
  );
  const { submitDifficultyToServer } = useDifficultySubmit();

  /** 난이도 제안 관련 훅 */
  const { handleAcceptSuggestion, handleDeclineSuggestion } =
    useDifficultySuggestion();

  const { checkAfterFeedback } = useDifficultyFeedbackCheck();

  /** 현재 난이도 가져오기 */
  const currentDifficulty = useOnboardingStore(state => state.difficulty);

  /** 난이도 모달 타이머 (모달 닫기 지연용) */
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 퀴즈 제출 중인지 여부 (버튼 연타로 인한 중복 제출 방지) */
  const isSubmittingQuizRef = useRef(false);

  /** 난이도 평가 제출 중인지 여부 (선택지 연타로 인한 중복 제출 방지) */
  const isSubmittingDifficultyRef = useRef(false);

  // ──────────────────────────────────────────────
  // Effect 1: 화면 상태에 따른 analytics 로그
  // ──────────────────────────────────────────────

  /**
   * 정답 체크 화면으로 전환될 때만 로그 기록
   *
   * 'question' 상태는 RootNavigator에서 이미 '퀴즈'로 자동 로그가 기록되므로
   * 여기서는 'feedback' 상태로 변경될 때만 별도 로그를 남긴다.
   */
  useEffect(() => {
    if (quizState === 'feedback') {
      logScreenView('Quiz_Answer', undefined, true);
    }
  }, [quizState]);

  // ──────────────────────────────────────────────
  // Effect 2: 퀴즈 데이터 로드
  // ──────────────────────────────────────────────

  /**
   * 화면 진입 시 퀴즈 데이터를 API로 조회한다.
   *
   * 처리 흐름:
   *   1. articleId 유효성 검사
   *   2. getUserInfo()로 현재 사용자 정보 조회
   *   3. fetchQuiz() API 호출
   *   4. 응답 데이터를 quizData 상태에 저장
   *
   * 에러 처리:
   *   - articleId 없음: 조기 리턴
   *   - 사용자 정보 없음: 조기 리턴
   *   - API 실패: 콘솔 에러 로그만 남김 (UI에는 영향 없음)
   */
  useEffect(() => {
    const loadQuiz = async () => {
      if (!articleId) {
        return;
      }

      try {
        const userInfo = await getUserInfo();
        if (!userInfo || !userInfo.userId) {
          return;
        }

        const response = await fetchQuiz(userInfo.userId, articleId);
        console.log('[퀴즈 조회 API] 요청:', {
          userId: userInfo.userId,
          articleId,
        });
        console.log('[퀴즈 조회 API] 응답:', JSON.stringify(response, null, 2));

        if (response.data) {
          console.log('[퀴즈 조회 API] 데이터:', {
            quizId: response.data.quizId,
            quizContent: response.data.quizContent,
            choicesCount: response.data.choices?.length,
            choices: response.data.choices,
          });
          setQuizData(response.data);

          // Mixpanel: 퀴즈 화면 진입
          const userDifficulty = useOnboardingStore.getState().difficulty;
          trackEvent('quiz_enter', {
            article_id: articleId,
            category: response.data.quizCategory,
            entry_source: quizEntrySource,
            difficulty: userDifficulty
              ? LevelCategoryNames[userDifficulty]
              : null,
          });
        }
      } catch (err: any) {
        console.error('[퀴즈] 로드 실패:', err);
      }
    };

    loadQuiz();
  }, [articleId, quizEntrySource]);

  // ──────────────────────────────────────────────
  // Effect 3: articleId 변경 시 제출 관련 상태 초기화
  // ──────────────────────────────────────────────

  /**
   * articleId가 변경되면 퀴즈 제출 관련 상태를 초기화한다.
   *
   * 이유:
   *   - 같은 QuizScreen에서 다른 글의 퀴즈를 풀 수 있음
   *   - 글마다 제출 처리는 독립적으로 실행되어야 함
   *
   * 리셋 항목:
   *   - 퀴즈 제출 진행 여부
   */
  useEffect(() => {
    isSubmittingQuizRef.current = false;
  }, [articleId]);

  // ──────────────────────────────────────────────
  // Effect 4: 화면 진입 시 난이도 피드백 모달 표시
  // ──────────────────────────────────────────────

  /**
   * 퀴즈 화면 진입과 동시에 난이도 평가 팝업을 표시한다.
   *
   * 처리 흐름:
   *   1. checkCanSubmitDifficulty()로 오늘 이미 난이도를 제출했는지 확인
   *   2. 이미 제출했으면 모달 표시 없이 종료
   *   3. 제출하지 않았으면 난이도 선택 모달 표시
   *   4. 사용자가 난이도 선택 시:
   *      - submitDifficultyToServer() 서버 제출 및 오늘 제출 날짜 기록
   *      - saveDifficultyFeedback() 피드백 저장
   *      - checkAfterFeedback() 즉시 분석
   *      - 조건 충족 시 난이도 제안 팝업 (LevelSuggestionModal)
   *      - 제안 조건 미달이면 0.2초 후 모달 닫기
   *
   * 변경 사유:
   *   - 기존: 퀴즈 완료 후 "완료" 버튼 클릭 시 표시
   *   - 변경: 퀴즈 화면 진입과 동시에 표시 (기획 변경)
   */
  useEffect(() => {
    const showDifficultyModalOnEnter = async () => {
      // 하루 한 번만 표시
      const canSubmit = await checkCanSubmitDifficulty();
      if (!canSubmit) {
        return;
      }

      const feedbackViewProperties = {
        article_id: articleId,
      };
      logEvent('difficulty_feedback_view', feedbackViewProperties);
      trackEvent('difficulty_feedback_view', feedbackViewProperties);

      showModal({
        title: '이번 글의 난이도는\n 어떠셨나요?',
        titleStyle: {
          ...Heading_18EB_Round,
        },
        description: '글의 난이도에 반영해드려요!',
        descriptionColor: COLORS.gray600,
        titleDescriptionGapSize: scaleWidth(8),
        closeOnBackdropPress: false,
        children: (
          <DifficultySelectionModal
            initialDifficulty={selectedDifficulty}
            onSelect={async difficulty => {
              if (isSubmittingDifficultyRef.current) {
                return;
              }

              isSubmittingDifficultyRef.current = true;
              setSelectedDifficulty(difficulty);

              // 평가 제출이 성공해야 일일 제출 날짜가 기록된다. 서버 전송에
              // 실패한 선택은 로컬 제안 통계에도 포함하지 않아 재시도할 수 있게 한다.
              const didSubmit = await submitDifficultyToServer(
                articleId,
                difficulty,
              );
              if (!didSubmit) {
                isSubmittingDifficultyRef.current = false;
                return;
              }

              const feedbackSubmitProperties = {
                article_id: articleId,
                difficulty,
              };
              logEvent('difficulty_feedback_submit', feedbackSubmitProperties);
              trackEvent(
                'difficulty_feedback_submit',
                feedbackSubmitProperties,
              );

              // Step 1: 서버 제출이 완료된 피드백만 로컬 분석 이력에 저장
              let feedbackType: 'easy' | 'normal' | 'hard';
              if (difficulty === 'easy') {
                feedbackType = 'easy';
              } else if (difficulty === 'normal') {
                feedbackType = 'normal';
              } else {
                feedbackType = 'hard';
              }

              // AsyncStorage에 피드백 저장 (최근 20개 유지)
              await saveDifficultyFeedback(
                articleId,
                currentDifficulty || LevelCategory.BEGINNER,
                feedbackType,
              );

              // Step 2: 즉시 분석 실행
              const analysis = await checkAfterFeedback();

              // Step 3: 제안 조건 충족 시 제안 팝업 표시
              if (
                analysis &&
                analysis.shouldSuggest &&
                analysis.suggestedLevel
              ) {
                logEvent('Show_Level_Suggestion_Modal');
                const suggestedLevel = analysis.suggestedLevel;

                // 기존 난이도 선택 모달 닫기
                hideModal();

                // 0.3초 후 제안 모달 표시 (모달 충돌 방지)
                setTimeout(() => {
                  const suggestionTitle =
                    analysis.reason === 'easy'
                      ? '조금 더 어려운 글도 읽어볼까요?'
                      : '조금 더 편하게 읽어볼까요?';

                  // Mixpanel: 난이도 변경 제안 팝업 노출
                  const difficultyBefore =
                    useOnboardingStore.getState().difficulty;
                  trackEvent('difficulty_recommendation_view', {
                    current_difficulty: difficultyBefore
                      ? LevelCategoryNames[difficultyBefore]
                      : null,
                    recommended_difficulty: LevelCategoryNames[suggestedLevel],
                  });

                  showModal({
                    title: suggestionTitle,
                    titleStyle: {
                      ...Heading_18EB_Round,
                    },
                    titleDescriptionGapSize: scaleWidth(16),
                    // 수락/거절 처리를 거치지 않고 이력 초기화를 우회하지 않도록
                    // 제안 모달은 명시적인 버튼으로만 닫는다.
                    closeOnBackdropPress: false,
                    children: React.createElement(LevelSuggestionModal, {
                      suggestedLevel,
                      reason: analysis.reason as 'easy' | 'hard',
                      stats: analysis.stats,

                      onAccept: async () => {
                        const didAccept =
                          await handleAcceptSuggestion(suggestedLevel);
                        if (!didAccept) {
                          return;
                        }

                        logEvent('Accept_Level_Suggestion');
                        trackEvent('difficulty_recommendation_accepted', {
                          difficulty_before: difficultyBefore
                            ? LevelCategoryNames[difficultyBefore]
                            : null,
                          difficulty_after: LevelCategoryNames[suggestedLevel],
                        });

                        hideModal();
                        showToastModal({
                          ...SUCCESS_TOAST_PRESET,
                          message: '난이도 설정이 완료되었어요',
                          icon: <LevelChangeCheckIcon />,
                        });
                      },

                      onDecline: async () => {
                        await handleDeclineSuggestion();

                        logEvent('Decline_Level_Suggestion');
                        trackEvent('difficulty_recommendation_dismissed', {
                          current_difficulty: difficultyBefore
                            ? LevelCategoryNames[difficultyBefore]
                            : null,
                          recommended_difficulty:
                            LevelCategoryNames[suggestedLevel],
                        });

                        hideModal();
                      },
                    }),
                    primaryButton: undefined,
                  });
                }, 300);

                return;
              }

              // Step 4: 제안이 없으면 선택 상태를 잠시 보여준 뒤 모달 닫기
              setTimeout(() => {
                hideModal();
              }, 200);
            }}
          />
        ),
      });
    };

    showDifficultyModalOnEnter();
    // 진입 시 1회만 실행 (articleId는 Effect 3에서 변경 시 초기화되므로 의존성에서 제외)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ──────────────────────────────────────────────
  // 핸들러: 선택지 선택
  // ──────────────────────────────────────────────

  /**
   * 사용자가 선택지를 클릭했을 때 호출된다.
   *
   * 문제 화면(question)에서만 선택 가능하며,
   * 정답 체크 화면(feedback)에서는 선택 불가능하다.
   *
   * @param optionId 선택한 선택지 ID
   */
  const handleOptionSelect = (optionId: number) => {
    if (quizState === 'question') {
      setSelectedOptionId(optionId);
    }
  };

  // ──────────────────────────────────────────────
  // 핸들러: "다음" 버튼 클릭 (퀴즈 제출)
  // ──────────────────────────────────────────────

  /**
   * "다음" 버튼 클릭 시 퀴즈를 제출하고 결과를 처리한다.
   *
   * 처리 흐름:
   *   1. 선택지 유효성 검사
   *   2. 버튼 연타로 인한 중복 제출 방지
   *   3. 현재 사용자 정보 조회
   *   4. 퀴즈 제출 시점에 완독 체크 API 호출
   *   5. submitQuiz API 호출
   *   6. 포인트 및 경험치 추가 (로컬 상태)
   *   7. 레벨업 정보가 있으면 전역 store(levelUpStore)에 기록
   *   8. 리워드 팝업 표시
   *   9. 리워드 팝업 "확인" 클릭 → 정답 체크 화면으로 전환
   *
   * 변경된 보상 처리 방식:
   *   - ArticleDetailScreen에서는 퀴즈 화면 이동만 처리
   *   - QuizScreen에서 퀴즈 제출 API가 성공했을 때 포인트/경험치를 지급
   *   - 글 읽기 경험치(5xp)는 퀴즈 보상에 포함되지 않음 (글 상세 진입 시 별도 지급)
   *
   * 에러 처리:
   *   - 완독 체크 API 호출에 실패해도 퀴즈 제출은 계속 진행
   *   - 퀴즈 제출 API가 실패하면 보상 지급 및 정답 체크 화면 전환을 하지 않음
   *   - 409(이미 제출한 퀴즈): 보상 없이 안내 토스트를 띄우고 원래 화면으로 이동
   */
  const handleNext = async () => {
    console.log('[QuizScreen] 퀴즈 제출 버튼 클릭');
    if (!selectedOptionId || !quiz || !quizData) {
      return;
    }

    if (isSubmittingQuizRef.current) {
      return;
    }

    isSubmittingQuizRef.current = true;

    try {
      const userInfo = await getUserInfo();
      if (!userInfo || !userInfo.userId) {
        console.error('[퀴즈] 사용자 정보 없음');
        isSubmittingQuizRef.current = false;
        return;
      }

      // 선택한 선택지의 choiceNo 찾기
      const selectedChoice = quizData.choices.find(
        choice => choice.quizChoiceId === selectedOptionId,
      );
      if (!selectedChoice) {
        console.error('[퀴즈] 선택한 선택지를 찾을 수 없습니다.');
        isSubmittingQuizRef.current = false;
        return;
      }

      // ──────────────────────────────────────────────
      // 퀴즈 제출 API 호출
      // ──────────────────────────────────────────────

      const submitRequest = {
        quizId: quiz.id,
        selectedNo: selectedChoice.choiceNo,
        readContentId: articleId,
      };
      const submitProperties = {
        article_id: articleId,
        quiz_id: quiz.id,
        entry_source: quizEntrySource,
      };
      logEvent('quiz_submit', submitProperties);
      trackEvent('quiz_submit', submitProperties);

      const response = await submitQuiz(userInfo.userId, submitRequest);
      console.log('[퀴즈 제출 API] 응답:', JSON.stringify(response, null, 2));

      const { quizResultResponse, userLevelInformation } = response.data;

      // 보상 필드 정규화
      // TODO(API): 서버 응답 확인 필요 — 신규 reward와 기존 rewardResponse 중 실제로 내려오는
      //            필드를 확인한 뒤, 사용하지 않는 쪽 분기를 제거할 것.
      const rawReward = response.data.reward ?? response.data.rewardResponse;
      const rewardResponse = rawReward
        ? {
            earnedPoint: rawReward.earnedPoint ?? 0,
            earnedExp: rawReward.earnedExp ?? 0,
          }
        : undefined;
      // 서버가 보상 반영 후 최종 잔액을 내려주는 경우에만 존재 (신규 reward 필드)
      const rewardTotalPoint = response.data.reward?.totalPoint;

      console.log('[퀴즈 제출 API] 데이터:', {
        isAnswerCorrect: quizResultResponse?.isAnswerCorrect,
        correctChoiceNo: quizResultResponse?.correctChoiceNo,
        earnedPoint: rewardResponse?.earnedPoint,
        earnedExp: rewardResponse?.earnedExp,
        userLevelInformation,
      });

      // 퀴즈 결과 저장 (정답 체크 화면에서 정답 판단용)
      if (quizResultResponse) {
        setQuizResult({
          correctChoiceNo: quizResultResponse.correctChoiceNo,
          isAnswerCorrect: quizResultResponse.isAnswerCorrect,
        });
      }

      // ──────────────────────────────────────────────
      // Step 3: 퀴즈 제출 성공 시 포인트 및 경험치 지급
      // ──────────────────────────────────────────────

      /**
       * submitQuiz API 응답으로 받은 보상을 로컬 상태에 반영한다.
       *
       * 주의:
       *   - 경험치는 ArticleDetailScreen에서 지급하지 않는다.
       *   - 퀴즈 제출 API가 성공했을 때만 지급한다.
       */
      if (rewardResponse) {
        // 서버 최종 잔액이 있으면 그 값으로 맞추고, 없으면 획득량만큼 로컬에 더한다
        if (typeof rewardTotalPoint === 'number') {
          setPoints(rewardTotalPoint);
        } else {
          addPoints(rewardResponse.earnedPoint);
        }
        addExperience(rewardResponse.earnedExp);

        // 캐릭터 탭 진입 전 미리 최신 정보를 백그라운드로 받아둠
        // (퀴즈 보상은 submitQuiz API 응답 기반이라 서버에는 이미 반영된 상태지만,
        //  캐릭터 탭 진입 시 체감 로딩을 줄이기 위해 동일하게 프리페치)
        prefetchCharacterAfterReward();
        // "받은 내역 확인하기" 화면도 같은 시점에 함께 프리페치
        prefetchPointHistoryAfterReward();

        // 리워드 팝업 Mixpanel 이벤트용으로 보상 내역 저장
        setEarnedReward({
          point: rewardResponse.earnedPoint,
          exp: rewardResponse.earnedExp,
        });
      }

      // 레벨업 정보가 있으면 전역 store에 기록해둔다.
      // "완료" 버튼을 눌러 리워드 모달을 띄우는 시점(handleComplete)에
      // 이 store를 확인해서 폭죽 UI 대신 레벨업 UI로 바꿔서 보여준다.
      if (userLevelInformation) {
        setPendingLevelUp({
          levelCode: userLevelInformation.levelCode,
          characterName: userLevelInformation.characterName,
        });
      }

      // ──────────────────────────────────────────────
      // Step 4: 정답 체크 화면으로 전환
      // ──────────────────────────────────────────────

      // Mixpanel: 퀴즈 완료 (정답 여부와 관계없이 결과 화면 이동 시 발생)
      {
        const userDifficulty = useOnboardingStore.getState().difficulty;
        trackEvent('quiz_complete', {
          article_id: articleId,
          quiz_id: quiz.id,
          category: quizData.quizCategory,
          entry_source: quizEntrySource,
          difficulty: userDifficulty
            ? LevelCategoryNames[userDifficulty]
            : null,
          is_correct: quizResultResponse?.isAnswerCorrect ?? false,
        });
        logEvent('quiz_complete', {
          article_id: articleId,
          quiz_id: quiz.id,
          entry_source: quizEntrySource,
          is_correct: quizResultResponse?.isAnswerCorrect ?? false,
        });
      }

      // 정답 체크 화면으로 전환 (리워드 팝업은 "완료" 버튼 클릭 시 표시)
      setQuizState('feedback');
    } catch (error: any) {
      console.error('[퀴즈] 제출 실패:', error);

      // 409: 같은 글의 퀴즈를 이미 제출한 경우 (보상은 첫 제출 때만 지급됨)
      // 문제 화면에 머무르면 계속 409가 반복되므로, 안내 후 원래 화면으로 돌려보낸다.
      // (axios 인터셉터의 공통 오류 토스트는 모달이 하나만 표시되는 구조라 이 토스트로 대체됨)
      if (error?.response?.status === 409) {
        // TODO(API): 서버 응답 확인 필요 — 409 응답 바디의 message 필드 유무/문구를 확인할 것.
        // TODO(QA): Figma 퀴즈 재제출 안내 토스트 문구 확인 필요 (아래 기본 문구는 임시값)
        const serverMessage = error.response?.data?.message;
        showToastModal({
          ...NOTICE_TOAST_PRESET,
          message:
            typeof serverMessage === 'string' && serverMessage.length > 0
              ? serverMessage
              : '이미 제출한 퀴즈예요',
          duration: 2200,
        });
        navigation.dispatch(createQuizCompleteNavigation(returnTo, articleId));
        return;
      }

      isSubmittingQuizRef.current = false;
    }
  };

  // ──────────────────────────────────────────────
  // 핸들러: "완료" 버튼 클릭
  // ──────────────────────────────────────────────

  /**
   * "완료" 버튼 클릭 시 리워드 팝업을 표시한다.
   *
   * 처리 흐름:
   *   1. 리워드 팝업 표시
   *   2. "지금은 괜찮아요" 클릭 → 팝업 제거 후 원래 화면으로 이동
   */
  const handleComplete = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    const rewardProperties = {
      article_id: articleId,
      category: quizData?.quizCategory,
      reward_type:
        earnedReward && earnedReward.exp > 0 && earnedReward.point > 0
          ? 'xp_point'
          : earnedReward && earnedReward.exp > 0
            ? 'xp'
            : 'point',
      reward_source: quizResult?.isAnswerCorrect
        ? 'quiz_correct'
        : 'quiz_wrong',
      xp_amount: earnedReward?.exp ?? 0,
      point_amount: earnedReward?.point ?? 0,
      is_level_up: !!pendingLevelUp,
      modal_variant: pendingLevelUp ? 'split' : 'compact',
    };
    logEvent('reward_popup_view', rewardProperties);
    trackEvent('reward_popup_view', rewardProperties);

    // 아티클 "다 읽었어요" 보상 모달과 같은 공용 컴포넌트를 사용한다. 다만 퀴즈를
    // 이미 풀고 난 직후라 "퀴즈 풀고 더 얻기" 보조 액션은 표시하지 않는다.
    //
    // 칩에 표시할 보상은 퀴즈 제출 API가 실제로 지급한 값(earnedReward)을 우선 사용한다.
    // 서버 보상 값을 받지 못한 경우에만 config/rewards.ts 기준값(정답/오답)으로 대체한다.
    // (기준값만 쓰면 서버 보상 정책이 바뀔 때 실제 지급액과 표시가 어긋나기 때문)
    const exp =
      earnedReward?.exp ??
      (quizResult?.isAnswerCorrect
        ? QUIZ_CORRECT_EXPERIENCE
        : QUIZ_INCORRECT_EXPERIENCE);
    const point =
      earnedReward?.point ??
      (quizResult?.isAnswerCorrect ? QUIZ_CORRECT_POINT : QUIZ_INCORRECT_POINT);

    // 이번 제출로 레벨업이 발생했으면(levelUpStore에 기록돼있으면) 폭죽 UI 대신
    // 레벨업 UI(캐릭터 이미지 + "축하해요! 레벨 업!")로 바꿔서 보여준다.
    // 리워드 칩/버튼 구성은 레벨업 여부와 무관하게 동일하게 유지한다.
    const isLevelUp = !!pendingLevelUp;
    const levelUpMatch = pendingLevelUp?.levelCode?.match(/LEVEL_(\d+)/);
    const newLevelId = levelUpMatch ? parseInt(levelUpMatch[1], 10) : null;
    const newLevelData = newLevelId
      ? levelList.find(level => level.id === newLevelId)
      : undefined;

    if (isLevelUp) {
      const levelProperties = {
        level_before: null,
        level_after: newLevelId,
        reward_source: quizResult?.isAnswerCorrect
          ? 'quiz_correct'
          : 'quiz_wrong',
        level_result_source: 'server',
      };
      logEvent('level_up_popup_view', levelProperties);
      trackEvent('level_up_popup_view', levelProperties);
    }

    const trackRewardAction = (
      action: 'confirm' | 'next_article' | 'dismiss',
    ) => {
      const actionProperties = {
        article_id: articleId,
        reward_source: quizResult?.isAnswerCorrect
          ? 'quiz_correct'
          : 'quiz_wrong',
        action,
        is_level_up: isLevelUp,
      };
      logEvent('reward_popup_action', actionProperties);
      trackEvent('reward_popup_action', actionProperties);
    };

    showRewardModal({
      layout: isLevelUp ? 'split' : 'compact',
      imagePlacement: isLevelUp ? 'levelUp' : 'reward',
      // 레벨업이면 레벨별 전용 이미지(levelUpImage)를 사용하고, 없으면 기존 캐릭터로 대체
      image:
        isLevelUp && newLevelData ? (
          (newLevelData.levelUpImage ?? newLevelData.character)(
            styles.levelUpCharacterImage,
          )
        ) : (
          <Modal_IMG />
        ),
      // 레벨업 이미지(260x164)는 시안상 폭죽 이미지보다 크고, 카드 상단 블록에 걸치듯
      // 겹쳐 보인다. RewardModal 컨테이너 크기도 이미지 사이즈(levelUpCharacterImage)와
      // 같은 값으로 맞추고, 카드 자체 레이아웃(topBlock paddingTop 등)은 공통 스타일 그대로 쓴다.
      imageSize: isLevelUp
        ? { width: scaleWidth(260), height: scaleWidth(164) }
        : undefined,
      closeOnBackdropPress: false,
      topContent: isLevelUp ? (
        <>
          <Text style={styles.levelUpCaptionText}>축하해요! 레벨 업!</Text>
          <Spacer num={6} />
          <Text style={styles.levelUpTitleText}>
            {newLevelData?.title ?? pendingLevelUp?.characterName}
          </Text>
        </>
      ) : (
        <Text style={styles.rewardModalDescriptionText}>
          포인트 &amp; 경험치 획득!
        </Text>
      ),
      // 레벨업 모달은 상단 블록이 "축하해요! 레벨 업!" 문구로 채워지면서
      // 일반 모달의 "+ XP" 문구가 밀려나므로, 같은 문구를 리워드 칩 "위"
      // (bottomTopContent)로 옮겨서 보여준다 — 칩/버튼 구성 자체는 동일.
      bottomTopContent: isLevelUp ? (
        <Text style={styles.levelUpXpText}>+ {exp} XP</Text>
      ) : undefined,
      rewards: isLevelUp
        ? [
            { label: '퀴즈', value: exp, unit: 'XP' },
            { label: '포인트', value: point, unit: 'P', tone: 'point' },
          ]
        : [
            {
              label: '경험치',
              value: exp,
              unit: 'XP',
              tone: 'experience',
            },
            { label: '포인트', value: point, unit: 'P', tone: 'point' },
          ],
      primaryAction: {
        title: isLevelUp ? '다음 글 보기' : '확인',
        onPress: () => {
          trackRewardAction(isLevelUp ? 'next_article' : 'confirm');
          hideModal();
          if (isLevelUp) {
            Linking.openURL('https://www.naver.com');
            return;
          }
          navigation.dispatch(
            createQuizCompleteNavigation(returnTo, articleId),
          );
        },
      },
      dismissAction: isLevelUp
        ? {
            title: '지금은 괜찮아요',
            onPress: () => {
              trackRewardAction('dismiss');
              hideModal();
              navigation.dispatch(
                createQuizCompleteNavigation(returnTo, articleId),
              );
            },
          }
        : undefined,
    });

    // 레벨업 UI로 소비했으면 store를 비워 다음 진입 때 재노출되지 않게 한다.
    if (isLevelUp) {
      clearPendingLevelUp();
    }
  };

  // ──────────────────────────────────────────────
  // 유틸리티 함수
  // ──────────────────────────────────────────────

  /**
   * 문자열 끝의 마침표를 제거한다.
   *
   * API에서 받은 퀴즈 문제와 선택지에 마침표가 포함되어 있을 수 있는데,
   * UI에서는 마침표 없이 표시하기 위해 제거한다.
   *
   * @param text 원본 문자열
   * @returns 마침표가 제거된 문자열
   */
  const removeTrailingPeriod = (text: string | undefined): string => {
    if (!text) {
      return '';
    }
    return text.endsWith('.') ? text.slice(0, -1) : text;
  };

  // ──────────────────────────────────────────────
  // API 응답을 UI용 Quiz 구조로 변환
  // ──────────────────────────────────────────────

  /**
   * API 응답(QuizResponse)을 UI 렌더링용 Quiz 객체로 변환한다.
   *
   * 변환 내용:
   *   - quizId → id
   *   - quizContent → question (마침표 제거)
   *   - choices → options (마침표 제거)
   *   - correct 필드를 찾아 correctAnswerId 설정
   *
   * 이렇게 변환하는 이유:
   *   - 기존 코드에서 사용하던 Quiz 인터페이스와 호환성 유지
   *   - 컴포넌트 렌더링 로직을 단순화
   */
  const quiz = quizData
    ? {
        id: quizData.quizId,
        question: removeTrailingPeriod(quizData.quizContent),
        options: quizData.choices.map(choice => ({
          id: choice.quizChoiceId,
          text: removeTrailingPeriod(choice.choiceText),
        })),
        correctAnswerId:
          quizData.choices.find(choice => choice.correct)?.quizChoiceId || 0,
      }
    : null;

  // ──────────────────────────────────────────────
  // 정답 판단 함수
  // ──────────────────────────────────────────────

  /**
   * 특정 선택지가 정답인지 판단한다.
   *
   * 판단 로직:
   *   - 문제 화면(question): 초기 데이터의 correct 필드 사용
   *   - 정답 체크 화면(feedback): API 응답의 correctChoiceNo 사용
   *
   * 정답 체크 화면에서 API 응답을 사용하는 이유:
   *   - 서버에서 실제로 정답으로 판정한 선택지를 표시하기 위함
   *   - 초기 데이터와 서버 판정이 다를 수 있음 (드물지만 발생 가능)
   *
   * @param optionId 확인할 선택지 ID
   * @returns 정답 여부
   */
  const isCorrect = (optionId: number) => {
    if (!quiz || !quizData) {
      return false;
    }

    // 정답 체크 화면: API 응답의 correctChoiceNo 사용
    if (quizState === 'feedback' && quizResult) {
      const option = quizData.choices.find(
        choice => choice.quizChoiceId === optionId,
      );
      return option?.choiceNo === quizResult.correctChoiceNo;
    }

    // 문제 화면: 초기 데이터의 correct 필드 사용
    return optionId === quiz.correctAnswerId;
  };

  // ──────────────────────────────────────────────
  // 선택지 렌더링 함수
  // ──────────────────────────────────────────────

  /**
   * 퀴즈 선택지를 렌더링한다.
   *
   * 화면 상태에 따라 다른 스타일 적용:
   *   - question (문제 화면):
   *     - 선택 여부에 따라 스타일 변경
   *     - 체크 아이콘 표시 (선택됨 / 선택 안 됨)
   *     - 클릭 가능
   *
   *   - feedback (정답 체크 화면):
   *     - 정답/오답에 따라 스타일 변경
   *     - QuizOptionCard 컴포넌트 사용 (정답 표시 아이콘 포함)
   *     - 클릭 불가능
   *
   * analytics 이벤트:
   *   - 모든 선택지는 `quiz_choice_select`로 기록하고 `choice_position`으로 구분
   *
   * @param option 선택지 객체
   * @param index 선택지 순서 (0부터 시작)
   * @returns 렌더링된 선택지 컴포넌트
   */
  const renderOption = (option: QuizOption, index: number) => {
    if (quizState === 'question') {
      // 문제 화면: 선택 여부에 따라 스타일 변경
      const isSelected = selectedOptionId === option.id;

      return (
        <Pressable
          key={option.id}
          style={[styles.optionCard, isSelected && styles.optionCardSelected]}
          onPress={() => {
            // analytics 이벤트 로그
            const choiceProperties = {
              article_id: articleId,
              quiz_id: quiz.id,
              choice_position: index + 1,
            };
            logEvent('quiz_choice_select', choiceProperties);
            trackEvent('quiz_choice_select', choiceProperties);
            handleOptionSelect(option.id);
          }}
        >
          <Text style={styles.optionText}>{option.text}</Text>
          <View style={[styles.checkIcon]}>
            <View
              style={[
                styles.checkIconContainer,
                {
                  backgroundColor: isSelected
                    ? COLORS.puple.main
                    : COLORS.gray300,
                },
              ]}
            >
              <CheckIcon color={isSelected ? COLORS.white : COLORS.gray100} />
            </View>
          </View>
        </Pressable>
      );
    } else {
      // 정답 체크 화면: 정답/오답에 따라 스타일 변경
      const correct = isCorrect(option.id);
      return (
        <QuizOptionCard key={option.id} option={option} isCorrect={correct} />
      );
    }
  };

  // ──────────────────────────────────────────────
  // UI 렌더링
  // ──────────────────────────────────────────────

  // 퀴즈 데이터가 없으면 아무것도 렌더링하지 않음
  if (!quiz) {
    return null;
  }

  return (
    <SafeAreaView style={styles.container}>
      <Header
        iconColor={COLORS.gray800}
        backEventName="Back_ConfirmStandard_Quiz"
      />
      <Spacer num={40} />
      <ScrollView
        bounces={false}
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Q 아이콘과 문제 */}
        <QuizQuestion question={quiz.question} />

        <Spacer num={40} />

        {/* 선택지 */}
        {quiz.options.map((option, index) => {
          return (
            <View key={option.id}>
              {renderOption(option, index)}
              {/* 마지막 선택지가 아니면 간격 추가 */}
              {index !== quiz.options.length - 1 && <Spacer num={16} />}
            </View>
          );
        })}

        <Spacer num={48} />
      </ScrollView>

      {/* 하단 버튼 (공통 CTA 컨테이너) */}
      <BottomCtaBar>
        <Button
          title={quizState === 'question' ? '다음' : '완료'}
          onPress={quizState === 'question' ? handleNext : handleComplete}
          variant="primary"
          // 문제 화면에서 선택지를 선택하지 않으면 버튼 비활성화
          disabled={quizState === 'question' && !selectedOptionId}
        />
      </BottomCtaBar>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: scaleWidth(20),
    paddingBottom: scaleWidth(48), // 본문 <-> CTA 기본 간격
  },
  questionContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: scaleWidth(20),
    paddingHorizontal: scaleWidth(24),
    paddingVertical: scaleWidth(20),
    borderRadius: BORDER_RADIUS[16],
    backgroundColor: COLORS.gray100,
    borderWidth: 1,
    borderColor: 'transparent', // 기본적으로 투명한 border로 크기 유지
  },
  optionCardSelected: {
    borderColor: COLORS.puple.main,
    backgroundColor: COLORS.puple[3],
  },
  optionCardCorrect: {
    borderColor: COLORS.blue.main,
    backgroundColor: COLORS.blue[3],
    borderWidth: 1,
  },
  optionCardIncorrect: {
    borderColor: COLORS.red.main,
    backgroundColor: COLORS.red[3],
  },
  checkIconContainer: {
    width: scaleWidth(28),
    height: scaleWidth(28),
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BORDER_RADIUS[99],
    backgroundColor: COLORS.gray300,
  },
  correctIconContainer: {
    width: scaleWidth(28),
    height: scaleWidth(28),
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BORDER_RADIUS[99],
    backgroundColor: COLORS.blue.main,
  },
  incorrectIconContainer: {
    width: scaleWidth(28),
    height: scaleWidth(28),
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BORDER_RADIUS[99],
    backgroundColor: COLORS.red.main,
  },
  optionText: {
    ...Body_16M,
    color: COLORS.black,
    flex: 1,
  },
  checkIcon: {
    width: scaleWidth(28),
    height: scaleWidth(28),
    borderRadius: BORDER_RADIUS[99],
    justifyContent: 'center',
    alignItems: 'center',
  },
  feedbackIcon: {
    width: scaleWidth(24),
    height: scaleWidth(24),
    borderRadius: scaleWidth(12),
    justifyContent: 'center',
    alignItems: 'center',
  },
  feedbackIconCorrect: {
    backgroundColor: 'blue',
  },
  feedbackIconIncorrect: {
    backgroundColor: 'red',
  },
  circleIcon: {
    width: scaleWidth(12),
    height: scaleWidth(12),
    borderRadius: scaleWidth(6),
    backgroundColor: COLORS.white,
  },
  xIconText: {
    color: COLORS.white,
    fontSize: scaleWidth(16),
    fontWeight: 'bold',
  },
  buttonContainer: {
    paddingHorizontal: scaleWidth(20),
    paddingBottom: scaleWidth(20),
    paddingTop: scaleWidth(16),
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.gray200,
  },
  difficultyOptionsContainer: {
    width: '100%',
  },
  difficultyOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: scaleWidth(68),
    paddingHorizontal: scaleWidth(32),
    borderRadius: BORDER_RADIUS[16],
    backgroundColor: COLORS.gray100,
  },
  difficultyOptionSelected: {
    borderColor: COLORS.puple.main,
    backgroundColor: COLORS.puple[3],
    borderWidth: 1,
  },
  difficultyOptionText: {
    ...Body_16SB,
    color: COLORS.black,
  },
  difficultyCheckContainer: {
    width: scaleWidth(28),
    height: scaleWidth(28),
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BORDER_RADIUS[99],
  },
  rewardModalXpText: {
    ...Heading_26EB_Round,
    textAlign: 'center',
  },
  rewardModalDescriptionText: {
    ...Heading_20EB_Round,
    color: COLORS.black,
    textAlign: 'center',
  },
  levelUpCaptionText: {
    ...Caption_14R,
    color: COLORS.gray800,
    textAlign: 'center',
  },
  levelUpTitleText: {
    ...Heading_24EB_Round,
    color: COLORS.black,
    textAlign: 'center',
  },
  levelUpXpText: {
    ...Heading_22EB_Round,
    color: COLORS.puple.main,
    textAlign: 'center',
  },
  // 레벨업 모달 이미지 사이즈 260x164 (RewardModal.imageSize와 동일 값)
  levelUpCharacterImage: {
    width: scaleWidth(260),
    height: scaleWidth(164),
  },
});

export default QuizScreen;
