/**
 * 글 상세 화면 (ArticleDetailScreen.tsx)
 *
 * 사용자가 선택한 글의 전체 내용을 표시하고, 다 읽은 뒤 다음 행동(다음 글 보기 /
 * 퀴즈 풀고 더 얻기 / 그만 보기)을 고를 수 있는 모달로 이어준다.
 *
 * 주요 기능:
 *   1. 글 내용 표시 (API로 조회)
 *   2. 광고를 통해 열린 글인 경우 토스트 메시지 표시
 *   3. 원문 기사 확인하기 버튼 (현재는 테스트로 네이버에 연결, 추후 실제 원문 URL로 교체)
 *   4. 출처(언론사명) 표시 (서버가 source를 내려준 경우에만)
 *   5. "다 읽었어요" 버튼 → 글 읽기 보상 안내 + 다음 행동 선택 모달 표시
 *   6. "다음 글 보기" → 서버가 정해준 다음 글(nextContentId)로 현재 화면을 교체하며 이동
 *
 * 보상 처리 방식:
 *   - 글 읽기 보상은 서버가 "글 상세 진입 시점"(fetchContentDetail)에 지급한다.
 *     * 처음 읽는 글이면 응답에 reward가 담겨 오고, 이미 다 읽은 글이면 reward가 null이다.
 *       (무료/포인트/광고 해제 여부와 무관하게 동일하게 지급됨)
 *     * reward에는 글 읽기 보상과 함께 미션 보상, 레벨업 결과까지 합산돼 담겨 온다.
 *       클라이언트는 지급/레벨업을 판단하지 않고, 응답의 잔액(totalPoint/totalExp)으로
 *       로컬 상태를 맞춘 뒤 보상 안내(모달/팝업)만 담당한다.
 *     * "다 읽었어요" 버튼을 누르면(hasShownReadRewardRef): 받은 보상을 다음 행동 선택 모달에서 보여준다.
 *       이번에 받은 보상이 없으면(다시 읽는 글) 보상 문구 없이 같은 모달을 띄운다.
 *     * "다 읽었어요"를 누르지 않고 뒤로가기 등으로 이탈한 경우: 받은 보상이 있으면
 *       경험치 획득 팝업으로 안내한다 (지급은 진입 시 이미 끝났으므로 안내 역할만 함).
 *     * 이동 방식과 무관하게 React Navigation 스택 구조상 퀴즈로 push해도 이 화면은
 *       언마운트되지 않고 blur만 되므로, useFocusEffect의 cleanup으로 이탈을 감지한다.
 *   - 퀴즈·출석 보상(서버값)은 QuizScreen에서 퀴즈 제출 성공 시 별도로 지급된다.
 *
 * 제거된 기능:
 *   - 난이도별 읽기 시간 타이머
 *   - 읽기 시간 감지
 *   - 타이머 기반 완독 처리
 *   - 화면 포커스 기반 타이머 제어
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useRoute,
  useNavigation,
  useFocusEffect,
  RouteProp,
} from '@react-navigation/native';
import { COLORS, scaleWidth, BORDER_RADIUS } from '../../styles/global';
import {
  Body_16M,
  Heading_20EB_Round,
  Heading_22EB_Round,
  Heading_26EB_Round,
  Heading_24EB_Round,
  Caption_14R,
} from '../../styles/typography';
import { NOTICE_TOAST_PRESET } from '../../components/toastPresets';
import Header from '../../components/Header';
import Button from '../../components/Button';
import { BOTTOM_CTA_PADDING } from '../../components/BottomCtaBar';
import Spacer from '../../components/Spacer';
import { RouteNames } from '../../../routes';
import { FullScreenStackParamList } from '../../navigation/types';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  useShowToastModal,
  useShowModal,
  useShowRewardModal,
  useHideModal,
} from '../../store/modalStore';
import {
  fetchContentDetail,
  ContentDetail,
  LearningReward,
} from '../../api/missionApi';
import { getUserInfo } from '../../services/authService';
import ArticleContent from '../../components/ArticleContent';
import ArticleSource from '../../components/ArticleSource';
import { logEvent } from '../../services/analyticsService';
import { trackEvent } from '../../services/mixpanelService';
import { useOnboardingStore } from '../../store/onboardingStore';
import { LevelCategoryNames } from '../../types/interests';
import { useExperienceStore } from '../../store/experienceStore';
import { usePointStore } from '../../store/pointStore';
import {
  AD_REWARD_POINTS,
  ARTICLE_READ_POINT_COST,
} from '../../config/rewards';
import { ExperienceModalContent } from '../../components/ArticlePointModalContent';
import { Modal_IMG } from '../../icons';
import { prefetchCharacterAfterReward } from '../../hooks/useCharacter';
import { prefetchPointHistoryAfterReward } from '../../hooks/usePointHistory';
import { createQuizCompleteNavigation } from '../../utils/quizNavigation';
import {
  toRewardChips,
  getExtraRewardEventProperties,
} from '../../utils/rewardDetails';
import { useArticleNavigation } from '../../hooks/useArticleNavigation';
import { parseLevelNumber } from '../../api/characterApi';
import { levelList } from '../character/criteria/level/levelData';

// ──────────────────────────────────────────────
// 타입 정의
// ──────────────────────────────────────────────

type NavigationProp = NativeStackNavigationProp<FullScreenStackParamList>;
type ArticleDetailRouteProp = RouteProp<
  FullScreenStackParamList,
  typeof RouteNames.ARTICLE_DETAIL
>;

// ──────────────────────────────────────────────
// 헬퍼
// ──────────────────────────────────────────────

/**
 * 서버가 내려준 글 읽기 보상에서 화면에 표시할 총 경험치를 꺼낸다.
 *
 * earnedExp는 글 읽기 + 미션 보상 등 이번 요청으로 받은 경험치의 합계다.
 *
 * @param reward 글 상세 응답의 reward (이미 다 읽은 글이면 null)
 * @returns      표시할 총 경험치 (보상이 없으면 0)
 */
const getReadRewardExp = (reward: LearningReward | null): number =>
  reward?.earnedExp ?? 0;

const ArticleDetailScreen = () => {
  const route = useRoute<ArticleDetailRouteProp>();
  const navigation = useNavigation<NavigationProp>();
  const showToastModal = useShowToastModal();
  const showModal = useShowModal();
  const showRewardModal = useShowRewardModal();
  const hideModal = useHideModal();
  const { setExperience } = useExperienceStore();
  const { setPoints } = usePointStore();

  // ──────────────────────────────────────────────
  // Route Params (타입 안전)
  // ──────────────────────────────────────────────

  /** 표시할 글 ID */
  const articleId = route.params.articleId;

  /** 글을 읽은 후 돌아갈 화면 ('mission' | 'search') */
  const returnTo = route.params.returnTo;

  /** 홈(미션) 화면에서 진입했는지 여부 — 서버 미션 달성 카운트 처리에 사용 */
  const isFromHome = returnTo === 'mission';

  /**
   * 글 오픈 방식
   * free : 무료 열람권
   * ad : 광고 시청 후 열람
   * point : 포인트 사용 열람
   */
  const openType = route.params.openType;

  /**
   * 글 해제 시 서버가 내려준 포인트 정보 (열기 안내 토스트 문구용)
   * usedPoint   : 해제에 사용된 포인트
   * earnedPoint : 광고 시청으로 획득한 포인트 (광고 해제인 경우만)
   */
  const { usedPoint, earnedPoint } = route.params;

  /** 진입 경로 (Mixpanel article_start의 entry_source) */
  const entrySource = route.params.entrySource;

  /**
   * "다음 글 보기" 이동용 훅
   *
   * 다음 글도 열람권/포인트/광고 해제 확인이 필요하므로 카드 클릭과 같은 흐름을 재사용한다.
   * replaceCurrent: 같은 ArticleDetail 화면이 재사용되면 보상 ref 등이 이전 글 기준으로 남으므로,
   * 현재 화면을 교체해 다음 글 화면이 새로 마운트되도록 한다.
   * 진입 경로(entrySource)는 처음 글을 연 경로를 그대로 이어받는다.
   */
  const { handleArticlePress: openNextArticle } = useArticleNavigation({
    returnTo: returnTo || 'mission',
    entrySource: entrySource ?? 'home',
    replaceCurrent: true,
  });

  // ──────────────────────────────────────────────
  // State
  // ──────────────────────────────────────────────

  /** 글 상세 내용 (API 응답 데이터) */
  const [contentDetail, setContentDetail] = useState<ContentDetail | null>(
    null,
  );

  /** 글 로딩 중 여부 */
  const [isLoading, setIsLoading] = useState(true);

  /** 에러 메시지 */
  const [error, setError] = useState<string | null>(null);

  // ──────────────────────────────────────────────
  // Refs (글 읽기 보상 트리거 제어)
  // ──────────────────────────────────────────────

  /**
   * 글 상세 API가 성공적으로 로드됐는지 여부
   *
   * 로드 실패/에러 상태로 화면을 벗어날 때는 보상 안내를 띄우지 않기 위한 가드
   */
  const hasLoadedContentRef = useRef(false);

  /**
   * 글 상세 진입 시 서버가 지급한 글 읽기 보상
   *
   * 처음 읽는 글이면 값이 있고, 이미 다 읽은 글이면 null.
   * "다 읽었어요" 모달과 이탈 시 팝업에서 이 값을 그대로 보여준다.
   */
  const readRewardRef = useRef<LearningReward | null>(null);

  /**
   * 글 읽기 보상 안내를 이미 보여줬는지 여부
   *
   * true면 화면 이탈(blur) 시 별도 글 읽기 보상 팝업을 띄우지 않는다.
   * ("다 읽었어요" 모달에서 이미 보여줬거나, 이탈 팝업을 이미 한 번 띄운 경우)
   */
  const hasShownReadRewardRef = useRef(false);

  // ──────────────────────────────────────────────
  // 글 읽기 보상 안내 팝업 함수
  // ──────────────────────────────────────────────

  /**
   * "다 읽었어요"를 누르지 않고 화면을 벗어날 때 글 읽기 보상 획득을 안내한다.
   *
   * 실제 지급은 글 상세 진입 시점에 서버가 이미 처리했으므로(readRewardRef),
   * 여기서는 지급하지 않고 팝업과 분석 이벤트만 담당한다.
   * 이번에 받은 보상이 없으면(다시 읽는 글) 아무것도 하지 않는다.
   */
  const showArticleReadRewardPopup = useCallback(() => {
    if (!articleId || !contentDetail || !readRewardRef.current) {
      return;
    }

    const rewardProperties = {
      article_id: articleId,
      category: contentDetail.categoryName,
      reward_type: 'xp',
      reward_source: 'article_read',
      xp_amount: getReadRewardExp(readRewardRef.current),
      point_amount: readRewardRef.current.earnedPoint,
      is_level_up: readRewardRef.current.isLevelUp,
      modal_variant: 'compact',
    };
    logEvent('reward_popup_view', rewardProperties);
    trackEvent('reward_popup_view', rewardProperties);

    // 글 읽기 보상 안내 팝업 표시 (경험치만 표시)
    // 서버가 실제로 지급한 총 경험치(earnedExp)를 넘겨 기준값 대신 표시한다.
    // 시안 지시대로 배경 터치로는 닫히지 않도록 처리 (확인 버튼으로만 닫힘)
    showModal({
      title: '경험치 획득!',
      image: <Modal_IMG />,
      titleStyle: {
        ...Heading_20EB_Round,
      },
      titleDescriptionGapSize: scaleWidth(20),
      closeOnBackdropPress: false,
      children: React.createElement(ExperienceModalContent, {
        articleRead: true,
        experience: getReadRewardExp(readRewardRef.current),
      }),
      primaryButton: { title: '확인', onPress: () => {} },
    });
  }, [articleId, contentDetail, showModal]);

  // ──────────────────────────────────────────────
  // Effect 1: 글 상세 정보 API 조회
  // ──────────────────────────────────────────────

  /**
   * 화면 진입 시 글 상세 정보를 API로 조회한다.
   *
   * 처리 흐름:
   *   1. articleId 유효성 검사
   *   2. getUserInfo()로 현재 사용자 정보 조회
   *   3. fetchContentDetail() API 호출
   *   4. 응답 데이터를 contentDetail 상태에 저장
   *
   * 에러 처리:
   *   - articleId 없음: "컨텐츠 ID가 없습니다" 에러
   *   - 사용자 정보 없음: "사용자 정보를 찾을 수 없습니다" 에러
   *   - API 실패: "글을 불러오는데 실패했습니다" 에러
   *
   * 글 읽기 보상:
   *   서버가 이 API 호출 시점에 이미 지급하므로, 응답의 reward를 readRewardRef에 보관하고
   *   로컬 포인트/경험치를 서버 잔액(totalPoint/totalExp)으로 맞춘다.
   *   (보상 안내는 "다 읽었어요"/화면 이탈 시점에 처리)
   */
  useEffect(() => {
    const loadContentDetail = async () => {
      if (!articleId) {
        setError('컨텐츠 ID가 없습니다.');
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        setError(null);

        const userInfo = await getUserInfo();
        if (!userInfo || !userInfo.userId) {
          setError('사용자 정보를 찾을 수 없습니다.');
          setIsLoading(false);
          return;
        }

        const response = await fetchContentDetail(
          userInfo.userId,
          articleId,
          isFromHome,
        );
        if (response.data) {
          setContentDetail(response.data);
          hasLoadedContentRef.current = true;

          // 글 읽기 보상: 서버가 이미 지급했으므로 로컬 상태만 서버 잔액으로 맞춘다.
          // (처음 읽는 글일 때만 값이 있고, 이미 다 읽은 글이면 null)
          // 미션 보상으로 포인트가 함께 지급될 수 있어 포인트도 같이 맞춘다.
          const readReward = response.data.reward ?? null;
          readRewardRef.current = readReward;
          if (readReward) {
            setPoints(readReward.totalPoint);
            setExperience(readReward.totalExp);
            // 캐릭터 탭 / "받은 내역 확인하기" 화면 진입 전 최신 정보를 미리 받아둠
            prefetchCharacterAfterReward();
            prefetchPointHistoryAfterReward();
          }

          // Mixpanel: 콘텐츠 상세 페이지 진입
          const userDifficulty = useOnboardingStore.getState().difficulty;
          trackEvent('article_start', {
            article_id: articleId,
            category: response.data.categoryName,
            difficulty: userDifficulty
              ? LevelCategoryNames[userDifficulty]
              : null,
            entry_source: entrySource,
          });
        }
      } catch (err: any) {
        console.error('[글 상세] 로드 실패:', err);
        setError('글을 불러오는데 실패했습니다.');
      } finally {
        setIsLoading(false);
      }
    };

    loadContentDetail();
  }, [articleId, isFromHome, entrySource, setPoints, setExperience]);

  // ──────────────────────────────────────────────
  // Effect 1-1: 화면 이탈 시 글 읽기 보상 안내 ("다 읽었어요"를 누르지 않은 경우)
  // ──────────────────────────────────────────────

  /**
   * 이 화면이 포커스를 잃을 때(blur) 글 읽기 보상 획득을 안내한다.
   *
   * useFocusEffect의 cleanup을 쓰는 이유:
   *   - React Navigation 스택 구조상 퀴즈 화면으로 push해도 이 화면은 언마운트되지 않고
   *     blur만 되므로, 일반 useEffect의 unmount cleanup으로는 감지할 수 없다.
   *   - 뒤로가기(pop)든 퀴즈로 이동(push)이든 전부 blur를 거치므로 이 cleanup 하나로
   *     "화면을 벗어나는 모든 경우"를 감지할 수 있다.
   *
   * hasShownReadRewardRef로 분기:
   *   - 이미 안내한 경우("다 읽었어요" 모달 또는 이전 이탈 팝업): 스킵
   *   - 그 외 이탈(뒤로가기 등): 받은 보상이 있으면 팝업으로 한 번만 안내
   */
  useFocusEffect(
    useCallback(() => {
      return () => {
        if (!hasShownReadRewardRef.current && hasLoadedContentRef.current) {
          // 같은 화면에서 blur가 여러 번 일어나도 팝업은 한 번만 뜨도록 먼저 표시해 둔다
          hasShownReadRewardRef.current = true;
          showArticleReadRewardPopup();
        }
      };
    }, [showArticleReadRewardPopup]),
  );

  // ──────────────────────────────────────────────
  // Effect 2: 열린 글 토스트 메시지 표시
  // ──────────────────────────────────────────────

  /**
   * 글 오픈 방식에 따라 토스트 메시지를 다르게 표시한다.
   *
   * free  :
   *   - 무료 열람권 사용
   *   - 현재는 토스트 표시하지 않음
   *
   * ad :
   *   - 광고 시청 후 글 열람
   *   - 광고 보상 + 포인트 사용 안내 표시
   *
   * point :
   *   - 포인트만 사용하여 글 열람
   *   - 포인트 차감 안내 표시
   *
   * 포인트 수치는 해제 API 응답값(usedPoint/earnedPoint)을 사용하고,
   * 값이 없으면(구버전 응답 등) config/rewards.ts 기준값(열람 비용 / 광고 보상)으로 대체한다.
   */
  useEffect(() => {
    let message = '';

    switch (openType) {
      case 'ad': {
        const earned = earnedPoint ?? AD_REWARD_POINTS;
        const used = usedPoint ?? ARTICLE_READ_POINT_COST;
        // 이미 해제된 글이라 차감이 없었으면(usedPoint 0) 사용 안내는 생략
        message =
          used > 0
            ? `${earned}P 획득! 🥳 · ${used}P를 사용해 글을 열었어요`
            : `${earned}P 획득! 🥳`;
        break;
      }

      case 'point':
        message = `${usedPoint ?? ARTICLE_READ_POINT_COST}P를 사용해 글을 열었어요`;
        break;

      case 'free':
        message = '무료 열람권을 사용해 글을 열었어요';
        break;
      default:
        return;
    }

    showToastModal({
      ...NOTICE_TOAST_PRESET,
      message,
      duration: 2200,
    });
  }, [openType, usedPoint, earnedPoint, showToastModal]);

  // ──────────────────────────────────────────────
  // 퀴즈 풀기 버튼 처리
  // ──────────────────────────────────────────────

  /**
   * "원문 기사 확인하기" 버튼을 눌렀을 때 실행된다.
   *
   * 백엔드가 아직 원문 URL 필드를 내려주지 않아서, 우선 네이버로 테스트 연결해두고
   * 실제 URL 필드가 추가되면 그 값으로 교체한다.
   */
  const handlePressOriginalArticleButton = () => {
    const properties = {
      article_id: articleId,
      category: contentDetail?.categoryName ?? null,
      entry_source: entrySource ?? null,
      link_status: 'placeholder',
    };
    logEvent('original_article_click', properties);
    trackEvent('original_article_click', properties);
    Linking.openURL('https://www.naver.com');
  };

  /**
   * "다 읽었어요" 버튼을 눌렀을 때 실행된다.
   *
   * 처리 흐름:
   *   1. hasShownReadRewardRef를 true로 세팅 (화면 이탈 시 별도 글 읽기 팝업이 뜨지 않도록)
   *   2. 진입 시 서버가 지급한 보상(readRewardRef)을 꺼낸다 — 이미 다 읽은 글이면 보상 없음
   *   3. "다음 글 보기 / 퀴즈 풀고 더 얻기 / 지금은 괜찮아요" 액션 모달 표시
   *      - 배지: reward.details 항목마다 하나 (경험치만 표시)
   *      - 레벨업: reward.isLevelUp / reward.levelUp 기준으로 상단 이미지/문구만 레벨업 UI로 전환
   *        (버튼 구성은 동일하게 유지)
   *      - 보상이 없으면 보상 문구/배지 없이 같은 버튼 구성의 모달을 띄운다.
   *   4. 다음 글이 없으면(nextContentId === null) "다음 글 보기"를 빼고
   *      "추천 글을 다 읽었어요!" 안내와 함께 "퀴즈 풀고 더 얻기"를 주 버튼으로 보여준다.
   *
   * 주의:
   *   - 완독 체크(서버)와 퀴즈 자체의 보상 지급은 QuizScreen의 퀴즈 제출 버튼에서 처리한다.
   */
  const handlePressDoneReadingButton = () => {
    hasShownReadRewardRef.current = true;

    // 진입 시 서버가 지급한 보상 (이미 다 읽은 글이면 null)
    const readReward = readRewardRef.current;
    const readRewardExp = getReadRewardExp(readReward);
    const hasReadReward = readRewardExp > 0;

    const articleProperties = {
      article_id: articleId,
      category: contentDetail?.categoryName ?? null,
      entry_source: entrySource ?? null,
    };
    logEvent('article_read_complete', articleProperties);
    trackEvent('article_read_complete', articleProperties);

    // 레벨업 여부와 정보는 서버 응답(reward.isLevelUp / reward.levelUp)을 그대로 사용한다.
    // 한 번에 두 단계 이상 오를 수 있으므로 화면에는 새 레벨(newLevel) 기준으로 보여준다.
    const levelUp = readReward?.isLevelUp ? readReward.levelUp : null;
    const isLevelUp = !!levelUp;
    const levelBefore = levelUp
      ? parseLevelNumber(levelUp.previousLevel)
      : null;
    const levelAfter = levelUp ? parseLevelNumber(levelUp.newLevel) : null;
    const newLevelData = levelAfter
      ? levelList.find(level => level.id === levelAfter)
      : undefined;

    const rewardProperties = {
      ...articleProperties,
      reward_type: 'xp',
      reward_source: 'article_read',
      xp_amount: readRewardExp,
      // 미션 보상이 함께 지급되면 포인트도 생길 수 있어 서버 합계를 그대로 기록
      point_amount: readReward?.earnedPoint ?? 0,
      is_level_up: isLevelUp,
      modal_variant: 'split',
    };
    logEvent('reward_popup_view', rewardProperties);
    trackEvent('reward_popup_view', rewardProperties);

    // 미션 보상이 함께 지급됐으면 보상 출처별 이벤트를 추가로 남긴다 (모달은 하나로 표시)
    getExtraRewardEventProperties(readReward?.details).forEach(extra => {
      const extraProperties = { ...rewardProperties, ...extra };
      logEvent('reward_popup_view', extraProperties);
      trackEvent('reward_popup_view', extraProperties);
    });

    if (isLevelUp) {
      const levelProperties = {
        level_before: levelBefore,
        level_after: levelAfter,
        reward_source: 'article_read',
        level_result_source: 'server',
      };
      logEvent('level_up_popup_view', levelProperties);
      trackEvent('level_up_popup_view', levelProperties);
    }

    const trackRewardAction = (
      action: 'next_article' | 'start_quiz' | 'dismiss',
    ) => {
      const actionProperties = {
        ...articleProperties,
        reward_source: 'article_read',
        action,
        is_level_up: isLevelUp,
      };
      logEvent('reward_popup_action', actionProperties);
      trackEvent('reward_popup_action', actionProperties);
    };

    /**
     * 서버가 정해준 다음 글 ID (조건에 맞는 글이 없으면 null)
     *   - null   : 다음 글 없음 → 안내 문구 + 퀴즈 버튼만 표시
     *   - number : 다음 글 있음 → "다음 글 보기" 표시
     */
    const nextContentId = contentDetail?.nextContentId ?? null;
    const hasNoNextArticle = nextContentId === null;

    /** "다음 글 보기" 액션 — 열람권/포인트/광고 확인을 거쳐 다음 글로 현재 화면을 교체 */
    const nextArticleAction = {
      title: '다음 글 보기',
      onPress: () => {
        trackRewardAction('next_article');
        hideModal();
        if (nextContentId !== null) {
          openNextArticle(nextContentId);
        }
      },
    };

    /** "퀴즈 풀고 더 얻기" 액션 — 현재 글의 퀴즈 화면으로 이동 */
    const quizAction = {
      title: '퀴즈 풀고 더 얻기',
      onPress: () => {
        trackRewardAction('start_quiz');
        hideModal();
        const quizStartProperties = {
          article_id: articleId,
          entry_source: 'article_detail',
        };
        logEvent('quiz_start', quizStartProperties);
        trackEvent('quiz_start', quizStartProperties);
        navigation.navigate(RouteNames.QUIZ, {
          articleId,
          returnTo: returnTo || 'mission',
        });
      },
    };

    showRewardModal({
      layout: 'split',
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
      imageSize:
        isLevelUp && newLevelData ? styles.levelUpCharacterImage : undefined,
      closeOnBackdropPress: false,
      // 상단 연보라 블록
      //   - 레벨업: 축하 문구
      //   - 보상 있음: "+N XP" 헤드라인 (이번에 받은 총 경험치 earnedExp)
      //   - 보상 없음(이미 다 읽은 글): 완독 안내 문구만 표시
      topContent:
        isLevelUp && newLevelData ? (
          <>
            <Text style={styles.levelUpCaptionText}>축하해요! 레벨 업!</Text>
            <Spacer num={6} />
            <Text style={styles.levelUpTitleText}>{newLevelData.title}</Text>
          </>
        ) : hasReadReward ? (
          <>
            <Text
              style={[styles.rewardModalXpText, { color: COLORS.puple.main }]}
            >
              + {readRewardExp} XP
            </Text>
            <Spacer num={8} />
            <Text style={styles.rewardModalDescriptionText}>
              경험치를 획득했어요!
            </Text>
          </>
        ) : (
          <Text style={styles.rewardModalDescriptionText}>
            글을 다 읽었어요!
          </Text>
        ),
      // 레벨업이면 하단 흰 블록의 칩 "위"에 "+XP" 문구를 추가로 보여준다
      // (상단 블록이 축하 문구로 채워지면서 XP 표시가 이 자리로 내려온다)
      bottomTopContent:
        isLevelUp && newLevelData ? (
          <Text style={styles.levelUpXpText}>+ {readRewardExp} XP</Text>
        ) : undefined,
      // 배지 — 서버 보상 내역(details) 항목마다 하나씩, 경험치만 표시한다.
      // (예: "글 읽기 +15 XP", "미션 완료 +5 XP")
      // 이미 다 읽은 글이라 받은 보상이 없으면 배지를 표시하지 않는다.
      rewards: toRewardChips(readReward?.details),
      // 버튼 구성은 레벨업 여부와 무관하게 동일하게 유지한다
      // (다이어그램상 글 읽기 레벨업 모달은 "다음 글 보기 / 퀴즈 풀기" 둘 다 유지 —
      //  퀴즈/출석 레벨업 모달이 버튼 1개로 줄어드는 것과는 다른 패턴)
      // 단, 다음 글이 없으면 "다음 글 보기"를 빼고 퀴즈 버튼을 주 버튼으로 올린다.
      actionsTopContent: hasNoNextArticle ? (
        <Text style={styles.noNextArticleText}>추천 글을 다 읽었어요!</Text>
      ) : undefined,
      primaryAction: hasNoNextArticle ? quizAction : nextArticleAction,
      secondaryAction: hasNoNextArticle ? undefined : quizAction,
      // "지금은 괜찮아요" — 모달을 닫고 원래 들어왔던 곳(홈/탐색)으로 돌아간다.
      dismissAction: {
        title: '지금은 괜찮아요',
        onPress: () => {
          trackRewardAction('dismiss');
          hideModal();
          navigation.dispatch(
            createQuizCompleteNavigation(returnTo || 'mission'),
          );
        },
      },
    });
  };

  // ──────────────────────────────────────────────
  // UI 렌더링
  // ──────────────────────────────────────────────

  /**
   * 글 상세 API 호출 중에는 로딩 화면을 표시한다.
   */
  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <Header iconColor={COLORS.gray800} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.puple.main} />
          <Spacer num={16} />
          <Text>글을 불러오는 중...</Text>
        </View>
      </SafeAreaView>
    );
  }

  /**
   * 에러가 발생했거나 글 상세 데이터가 없는 경우 에러 화면을 표시한다.
   */
  if (error || !contentDetail) {
    return (
      <SafeAreaView style={styles.container}>
        <Header iconColor={COLORS.gray800} />
        <View style={styles.errorContainer}>
          <Text>{error || '기사를 찾을 수 없습니다.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  /**
   * 글 상세 데이터가 정상적으로 로드된 경우 본문과 퀴즈 버튼을 표시한다.
   */
  return (
    <SafeAreaView style={styles.container}>
      <Header
        iconColor={COLORS.gray800}
        backEventName="Back_ConfirmStandard_Reading"
      />

      <ScrollView
        bounces={false}
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 글 본문 */}
        <ArticleContent content={contentDetail} showReconstructedBanner />

        <Spacer num={24} />

        {/* 원문 기사 확인하기 — 우선 네이버로 테스트 연결, 추후 실제 원문 URL로 교체 */}
        <Button
          title="원문 기사 확인하기"
          onPress={handlePressOriginalArticleButton}
          variant="ghost"
          style={styles.originalArticleButton}
          textStyle={Body_16M}
        />

        {/* 출처 (언론사명) — 서버가 출처를 내려준 경우에만 표시 (Figma: 버튼 아래 32 간격) */}
        {contentDetail.source ? (
          <>
            <Spacer num={32} />
            <ArticleSource source={contentDetail.source} />
          </>
        ) : null}

        <Spacer num={44} />
      </ScrollView>

      {/* "다 읽었어요" — 누르면 다음 행동 선택 모달(다음 글 보기 / 퀴즈 풀고 더 얻기 / 지금은 괜찮아요) 표시 */}
      <View style={styles.doneReadingButtonContainer}>
        <Button
          title="다 읽었어요"
          onPress={handlePressDoneReadingButton}
          variant="primary"
          style={styles.doneReadingButton}
        />
      </View>
    </SafeAreaView>
  );
};

// ──────────────────────────────────────────────
// Styles
// ──────────────────────────────────────────────

const styles = StyleSheet.create({
  /** 전체 화면 컨테이너 */
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },

  /** 글 본문 스크롤 영역 */
  scrollView: {
    flex: 1,
  },

  /** ScrollView 내부 컨텐츠 영역 */
  content: {
    paddingBottom: scaleWidth(48),
  },

  /** 로딩 화면 컨테이너 */
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  /** 에러 화면 컨테이너 */
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: scaleWidth(20),
  },

  /* 원문 기사 확인하기 버튼
   * height ->'auto'로 무효화해서 padding 값에 따라 실제 높이가 결정되도록 함.
   */
  originalArticleButton: {
    alignSelf: 'center',
    height: 'auto',
    paddingHorizontal: scaleWidth(24),
    paddingVertical: scaleWidth(12),
    borderRadius: BORDER_RADIUS[12],
    backgroundColor: COLORS.puple[3],
  },

  /** 하단 "다 읽었어요" 버튼 영역 — Safe Area를 제외한 Figma 상하 여백 */
  doneReadingButtonContainer: {
    borderTopWidth: 1,
    borderTopColor: COLORS.gray200,
    paddingTop: BOTTOM_CTA_PADDING.top,
    paddingBottom: BOTTOM_CTA_PADDING.bottom,
  },

  /** 하단 "다 읽었어요" 버튼 */
  doneReadingButton: {
    marginHorizontal: scaleWidth(20),
  },

  /** 보상 모달 상단 블록 — "+25 XP" 헤드라인 */
  rewardModalXpText: {
    ...Heading_26EB_Round,
    textAlign: 'center',
  },
  /** 보상 모달 상단 블록 — "경험치를 획득했어요!" 안내 문구 */
  rewardModalDescriptionText: {
    ...Heading_20EB_Round,
    color: COLORS.black,
    textAlign: 'center',
  },
  // 다음 글이 없을 때 버튼 위에 표시하는 안내 문구
  noNextArticleText: {
    ...Body_16M,
    color: COLORS.gray700,
    textAlign: 'center',
  },
  // 글 읽기 레벨업 모달 전용 스타일 — QuizScreen과 동일한 값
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

export default ArticleDetailScreen;
