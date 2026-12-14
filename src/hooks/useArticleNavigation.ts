/**
 * 아티클 클릭 및 네비게이션 처리 커스텀 훅
 *
 * 아티클 카드 클릭 시 접근 권한 확인 → 모달 표시 → 화면 이동까지의
 * 전체 흐름을 통합 관리함.
 *
 * [처리 흐름]
 * 아티클 클릭
 *   ↓
 * fetchContentAccess로 접근 권한 확인
 *   ↓ 이미 읽은 글       → ReadArticleDetail 이동 (접근 권한 확인 생략)
 *   ↓ 무료 열람 가능     → ArticleDetail 이동 (openType: 'free')
 *   ↓ 포인트 충분        → "새 글 읽기" 모달 → 포인트 구매 → ArticleDetail 이동
 *   ↓ 포인트 부족        → "광고 시청" 모달  → AdLoading 이동
 *   ↓ 에러 발생          → Alert 표시
 *
 * [화면 교체 옵션 — replaceCurrent]
 * 글 상세 화면의 "다음 글 보기"처럼 전체 화면 스택 안에서 다른 글로 넘어갈 때 사용함.
 * 같은 이름의 화면(ArticleDetail)으로 navigate하면 기존 화면이 params만 바뀐 채 재사용되어
 * 화면 내부 상태(보상 ref 등)가 이전 글 기준으로 남는 문제가 있어,
 * 현재 화면을 새 화면으로 교체(StackActions.replace)해 완전히 새로 마운트되게 함.
 * 광고 해제 경로도 현재 화면을 광고 로딩 화면으로 교체하고, 광고 로딩 화면이 다시
 * 글 상세로 교체하므로 스택에 이전 글이 쌓이지 않음.
 */
import React, { useCallback, useRef } from 'react';
import { Alert, ActivityIndicator, View } from 'react-native';
import { StackActions, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useShowModal, useHideModal } from '../store/modalStore';
import { RouteNames } from '../../routes';
import { RootStackParamList } from '../navigation/types';
import { ARTICLE_READ_POINT_COST } from '../config/rewards';
import {
  ArticlePointModalContent,
  ArticlePointModalContentGet,
} from '../components/ArticlePointModalContent';
import { COLORS } from '../styles/global';
import { Heading_16B } from '../styles/typography';
import {
  fetchContentAccess,
  purchaseContentWithPoint,
} from '../api/missionApi';
import { getUserInfo } from '../services/authService';
import { usePointStore } from '../store/pointStore';
import { logEvent, logScreenView } from '../services/analyticsService';
import { trackEvent, ArticleEntrySource } from '../services/mixpanelService';

/**
 * 아티클 읽기 후 돌아갈 화면
 * - 'mission' : 미션 화면
 * - 'search'  : 검색 화면
 */
type ReturnTo = 'mission' | 'search';

/**
 * useArticleNavigation 훅 옵션
 *
 * @property returnTo     아티클 읽기 완료 후 돌아갈 화면
 * @property entrySource  진입 경로 (Mixpanel article_start의 entry_source)
 *                        home: 홈 추천 글 / explore: 탐색 / search: 검색 결과
 * @property replaceCurrent true면 현재 화면을 교체하며 이동 (전체 화면 스택 안에서 호출할 때만 사용,
 *                          기본값 false — 탭 화면에서는 기존처럼 전체 화면 스택을 새로 연다)
 */
interface UseArticleNavigationOptions {
  returnTo: ReturnTo;
  entrySource: ArticleEntrySource;
  replaceCurrent?: boolean;
}

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

/**
 * 아티클 클릭 및 네비게이션 처리 커스텀 훅
 *
 * [중복 호출 방지]
 * isProcessingRef를 사용해 동일 아티클에 대한 중복 클릭을 차단함.
 * state가 아닌 ref를 쓰는 이유: 리렌더링 없이 즉시 값을 갱신해야 하기 때문.
 *
 * [포인트 우선순위]
 * fetchContentAccess 응답의 currentPoints를 우선 사용하고,
 * 값이 없으면 pointStore의 로컬 포인트를 fallback으로 사용함.
 *
 * @param returnTo  아티클 읽기 완료 후 돌아갈 화면 ('mission' | 'search')
 * @returns         handleArticlePress — 아티클 카드에 연결할 클릭 핸들러
 */
export const useArticleNavigation = ({
  returnTo,
  entrySource,
  replaceCurrent = false,
}: UseArticleNavigationOptions): {
  handleArticlePress: (
    articleId: number,
    isRead?: boolean,
    category?: string,
  ) => void;
} => {
  const navigation = useNavigation<NavigationProp>();
  const showModal = useShowModal();
  const hideModal = useHideModal();

  // 중복 클릭 방지 플래그 (state 대신 ref 사용 — 리렌더링 없이 즉시 갱신)
  const isProcessingRef = useRef(false);
  const { points: storePoints, setPoints } = usePointStore();

  /**
   * 전체 화면 스택의 화면으로 이동한다.
   *
   * replaceCurrent가 true면 현재 화면을 교체하고(새로 마운트됨),
   * false면 기존처럼 전체 화면 스택을 열어 해당 화면으로 이동한다.
   *
   * @param screen 이동할 화면 이름
   * @param params 화면 파라미터
   */
  const navigateToFullScreen = useCallback(
    (
      screen:
        | typeof RouteNames.ARTICLE_DETAIL
        | typeof RouteNames.READ_ARTICLE_DETAIL
        | typeof RouteNames.AD_LOADING,
      params: Record<string, unknown>,
    ) => {
      if (replaceCurrent) {
        navigation.dispatch(StackActions.replace(screen, params));
        return;
      }
      navigation.navigate(RouteNames.FULL_SCREEN_STACK, {
        screen,
        params,
      } as any);
    },
    [navigation, replaceCurrent],
  );

  /**
   * 아티클 카드 클릭 핸들러
   *
   * [처리 순서]
   * 1. 이미 읽은 글이면 ReadArticleDetailScreen으로 바로 이동
   * 2. 중복 클릭 방지 (isProcessingRef)
   * 3. 유저 정보 조회
   * 4. fetchContentAccess로 접근 권한 및 포인트 확인
   * 5-A. readable === true → 무료 열람권 / 이미 구매한 글 → ArticleDetail 이동
   * 5-B. 포인트 충분 → 포인트 사용 확인 모달 → 구매 후 ArticleDetail 이동
   * 5-C. 포인트 부족 → 광고 시청 안내 모달 → AdLoading 이동
   */
  const handleArticlePress = useCallback(
    async (articleId: number, isRead?: boolean, category?: string) => {
      // 이미 읽은 글이면 접근 권한 확인 없이 바로 이동
      if (isRead === true) {
        console.log(
          '[useArticleNavigation] 이미 읽은 글 → ReadArticleDetailScreen 이동',
        );
        navigateToFullScreen(RouteNames.READ_ARTICLE_DETAIL, {
          articleId,
          entrySource,
        });
        return;
      }

      // 이전 요청이 아직 처리 중이면 무시 (빠른 연속 클릭 방지)
      if (isProcessingRef.current) {
        console.log('[useArticleNavigation] 이미 처리 중, 중복 호출 방지');
        return;
      }

      isProcessingRef.current = true;

      try {
        const userInfo = await getUserInfo();
        if (!userInfo) {
          Alert.alert('오류', '사용자 정보를 찾을 수 없습니다.');
          return;
        }

        // 접근 권한 확인: 읽기 가능 여부 + 현재 포인트 조회
        const accessResponse = await fetchContentAccess(
          userInfo.userId,
          articleId,
        );

        const accessData = accessResponse.data;

        // API 응답의 currentPoints가 없으면 pointStore 로컬 값으로 fallback
        const currentPoints =
          accessData.currentPoints !== undefined
            ? accessData.currentPoints
            : storePoints;

        console.log('[useArticleNavigation] 포인트 확인:', {
          accessData,
          apiPoints: accessData.currentPoints,
          storePoints,
          currentPoints,
        });

        /**
         * readable === true: 추가 결제 없이 바로 읽을 수 있는 글
         * - 무료 열람권 잔여 횟수 있음 (accessType: null)
         * - 이미 포인트/광고로 구매한 글
         */
        if (accessData.readable) {
          navigateToFullScreen(RouteNames.ARTICLE_DETAIL, {
            articleId,
            returnTo,
            openType: 'free',
            entrySource,
          });

          isProcessingRef.current = false; // 네비게이션 완료 후 클릭 허용
          return;
        }

        if (currentPoints >= ARTICLE_READ_POINT_COST) {
          // ───────────────────────────────────────────
          // 포인트 충분 → 포인트 사용 확인 모달
          // ───────────────────────────────────────────
          await logScreenView('Popup_Reading', undefined, true);
          const pointPopupProperties = {
            article_id: articleId,
            category,
          };
          logEvent('point_use_popup_view', pointPopupProperties);
          trackEvent('point_use_popup_view', pointPopupProperties);
          isProcessingRef.current = false; // 모달 표시 시점에 처리 완료 → 모달 내 버튼 클릭 허용

          showModal({
            title: '새로운 글을 읽으시겠어요?',
            description: `사용 가능한 포인트: ${currentPoints}p`,
            descriptionColor: COLORS.gray600,
            closeButton: true,
            children: React.createElement(ArticlePointModalContent),
            primaryButton: {
              title: '새 글 읽기',
              textStyle: Heading_16B,
              onPress: async () => {
                // 모달 내 버튼도 중복 클릭 방지
                if (isProcessingRef.current) {
                  console.log(
                    '[useArticleNavigation] 포인트 구매 이미 처리 중, 중복 호출 방지',
                  );
                  // 처리 중 로딩 모달로 교체
                  showModal({
                    title: '처리 중...',
                    children: React.createElement(
                      View,
                      { style: { paddingVertical: 20, alignItems: 'center' } },
                      React.createElement(ActivityIndicator, {
                        size: 'large',
                        color: COLORS.puple.main,
                      }),
                    ),
                    closeButton: false,
                    closeOnBackdropPress: false,
                  });
                  logEvent('ReadNewArticle_Popup_Reading');
                  return;
                }

                isProcessingRef.current = true;

                // 포인트 사용해 글 읽기 선택
                const pointConfirmProperties = {
                  article_id: articleId,
                  category,
                };
                logEvent('point_use_confirm', pointConfirmProperties);
                trackEvent('point_use_confirm', pointConfirmProperties);

                // 구매 처리 중 로딩 모달 표시
                showModal({
                  title: '처리 중...',
                  children: React.createElement(
                    View,
                    { style: { paddingVertical: 20, alignItems: 'center' } },
                    React.createElement(ActivityIndicator, {
                      size: 'large',
                      color: COLORS.puple.main,
                    }),
                  ),
                  closeButton: false,
                  closeOnBackdropPress: false,
                });

                try {
                  const purchaseUserInfo = await getUserInfo();
                  if (!purchaseUserInfo) {
                    hideModal();
                    Alert.alert('오류', '사용자 정보를 찾을 수 없습니다.');
                    isProcessingRef.current = false;
                    return;
                  }

                  // 포인트 차감 및 읽기 권한 부여
                  const purchaseResponse = await purchaseContentWithPoint(
                    purchaseUserInfo.userId,
                    articleId,
                  );

                  console.log(
                    '[useArticleNavigation] 포인트 구매 응답:',
                    purchaseResponse,
                  );

                  // TODO(API): 서버 응답 확인 필요 — 해제 결과가 data 래퍼 안에 오는지 확인할 것
                  //            (래퍼 없이 오면 purchaseResponse 자체가 해제 결과).
                  const purchaseResult = purchaseResponse?.data;

                  // 서버가 계산한 처리 후 최종 잔액으로 로컬 포인트를 맞춘다.
                  // (예전에는 포인트 해제 시 로컬 차감이 없어서 앱 잔액이 서버보다 커지는 문제가 있었음)
                  if (typeof purchaseResult?.totalPoint === 'number') {
                    setPoints(purchaseResult.totalPoint);
                  }

                  // ALREADY_OWNED: 이미 해제된 글이라 차감이 없었으므로 "포인트 사용" 토스트를 띄우지 않는다.
                  const isAlreadyOwned =
                    purchaseResult?.purchaseStatus === 'ALREADY_OWNED';

                  // 구매 성공 → ArticleDetail 화면으로 이동
                  navigateToFullScreen(RouteNames.ARTICLE_DETAIL, {
                    articleId,
                    returnTo,
                    openType: isAlreadyOwned ? undefined : 'point',
                    entrySource,
                    // 토스트 문구에 실제 차감 포인트를 표시하기 위해 서버값 전달
                    usedPoint: purchaseResult?.usedPoint,
                  });
                } catch (error: any) {
                  console.error(
                    '[useArticleNavigation] 포인트 구매 에러:',
                    error,
                  );
                  hideModal();
                  Alert.alert(
                    '오류',
                    error.response?.data?.message ||
                      '포인트 구매에 실패했습니다.',
                  );
                } finally {
                  hideModal();
                  // 네비게이션 완료 후 1초 뒤 플래그 리셋 (연속 클릭 방지)
                  setTimeout(() => {
                    isProcessingRef.current = false;
                  }, 1000);
                }
              },
            },
          });
        } else {
          // ───────────────────────────────────────────
          // 포인트 부족 → 광고 시청 안내 모달
          // ───────────────────────────────────────────
          await logScreenView('Popup_Advertisement', undefined, true);
          const adPopupProperties = {
            article_id: articleId,
            category,
          };
          logEvent('ad_popup_view', adPopupProperties);
          trackEvent('ad_popup_view', adPopupProperties);
          isProcessingRef.current = false; // 모달 표시 시점에 처리 완료 → 모달 내 버튼 클릭 허용

          showModal({
            title: '광고를 보고 포인트 받으시겠어요?',
            description: `부족한 포인트:${ARTICLE_READ_POINT_COST - currentPoints}p`,
            descriptionColor: COLORS.gray600,
            closeButton: true,
            children: React.createElement(ArticlePointModalContentGet),
            primaryButton: {
              title: '포인트 받고 글 읽기',
              textStyle: Heading_16B,
              onPress: () => {
                logEvent('GetAndRead_Popup_Advertisement');
                // 광고 로딩 화면으로 이동 (광고 시청 완료 후 아티클 접근)
                navigateToFullScreen(RouteNames.AD_LOADING, {
                  articleId,
                  returnTo,
                  entrySource,
                });
              },
            },
          });
        }
      } catch (error: any) {
        console.error('[useArticleNavigation] 에러:', error);
        isProcessingRef.current = false; // fetchContentAccess 에러 시 즉시 리셋 → 재시도 가능
        Alert.alert('오류', '글 접근 권한을 확인하는 중 오류가 발생했습니다.');
      }
    },
    [
      showModal,
      hideModal,
      navigateToFullScreen,
      returnTo,
      entrySource,
      storePoints,
      setPoints,
    ],
  );

  return { handleArticlePress };
};
