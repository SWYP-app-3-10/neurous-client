/**
 * 미션 화면 (MissionScreen.tsx)
 *
 * 앱의 메인 홈 화면으로, 오늘의 미션과 추천 아티클을 표시한다.
 *
 * 주요 기능:
 *   1. 오늘의 미션 캐러셀 (수평 스크롤)
 *   2. 추천 아티클 목록 (수직 스크롤)
 *   3. 레벨업 모달 표시 (AsyncStorage에서 감지)
 *   4. Android 뒤로가기 종료 처리 (2초 내 두 번 누르면 종료)
 *
 * 일일 출석:
 *   - 예전에는 이 화면 진입 시 클라이언트가 출석을 판단하고 보상을 직접 지급했지만,
 *     이제 서버가 탐색 API 호출 시점에 처리한다 (SearchScreen + useAttendanceReward 참고).
 *
 * 캐러셀 구조:
 *   - 첫 번째/마지막 카드: 353px 너비 (더 넓음)
 *   - 중간 카드: 348px 너비
 *   - 카드 간격: 10px
 *   - Snap 효과: 각 카드가 화면 중앙에 정렬
 *   - 카드 순서: 서버 응답 순서 그대로 고정 (상태가 바뀌어도 위치 불변)
 *   - 초기 포커스: 진행 중인 미션 카드가 처음부터 화면 중앙에 보이도록 위치
 *
 * 온보딩 리셋 조건:
 *   - 컨텐츠가 빈 배열이고
 *   - 온보딩이 완료된 상태이며
 *   - 관심분야가 선택되지 않았을 때
 *   → 관심분야 선택 단계로 리셋
 */

import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from 'react';
import {
  View,
  Text,
  ScrollView,
  Dimensions,
  ActivityIndicator,
  StyleSheet,
  BackHandler,
  Platform,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, scaleWidth, BORDER_RADIUS } from '../../styles/global';
import { Heading_24EB_Round, Body_16M } from '../../styles/typography';
import Spacer from '../../components/Spacer';
import { useMissions } from '../../hooks/useMissions';
import { MissionCard, ArticleCard } from '../../components';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useArticleNavigation } from '../../hooks/useArticleNavigation';
import { convertMissionContentToArticle } from '../../api/missionApi';
import {
  MainTabNavigationProp,
  MissionStackParamList,
} from '../../navigation/types';
import { RouteNames } from '../../../routes';
import { useShowToastModal } from '../../store/modalStore';
import { useOnboardingStore } from '../../store/onboardingStore';

import IconButton from '../../components/IconButton';
import { AlarmIcon } from '../../icons';
import { logEvent, logScreenView } from '../../services/analyticsService';

// ──────────────────────────────────────────────
// 상수 정의
// ──────────────────────────────────────────────

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/** 첫 번째와 마지막 미션 카드 너비 (더 넓음) */
const WIDTH_EDGE = scaleWidth(353);

/** 중간 미션 카드 너비 */
const WIDTH_MID = scaleWidth(348);

/** 카드 사이 간격 */
const GAP = scaleWidth(10);

/** 스크롤 이벤트 쓰로틀링 (60fps) */
const SCROLL_EVENT_THROTTLE = 16;

/**
 * 첫 번째 카드를 화면 중앙에 배치하기 위한 좌우 여백
 *
 * 계산식:
 *   SIDE_SPACING = (화면 너비 - 첫 카드 너비) / 2
 *
 * 이렇게 하면 첫 카드가 화면 중앙에 정확히 위치한다.
 */
const SIDE_SPACING = (SCREEN_WIDTH - WIDTH_EDGE) / 2;

// 퀴즈 보상 상수 re-export
export {
  QUIZ_CORRECT_EXPERIENCE,
  QUIZ_CORRECT_POINT,
  QUIZ_INCORRECT_EXPERIENCE,
  QUIZ_INCORRECT_POINT,
} from '../../config/rewards';

const MissionScreen = () => {
  const navigation =
    useNavigation<MainTabNavigationProp<MissionStackParamList>>();

  // ──────────────────────────────────────────────
  // Refs
  // ──────────────────────────────────────────────

  /** 미션 캐러셀 ScrollView 참조 (수평 스크롤) */
  const scrollViewRef = useRef<ScrollView>(null);

  /** 전체 ScrollView 참조 (수직 스크롤) */
  const verticalScrollViewRef = useRef<ScrollView>(null);

  /**
   * Android 뒤로가기 종료 타이머
   *
   * 2초 내에 두 번째 뒤로가기를 누르면 앱 종료
   */
  const backPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * 빈 컨텐츠 체크 완료 여부 플래그
   *
   * 온보딩 리셋을 한 번만 실행하도록 방지
   */
  const hasCheckedEmptyContentsRef = useRef(false);

  /**
   * 진행 중 미션으로의 초기 스크롤 대기 플래그
   *
   * 캐러셀의 콘텐츠 레이아웃이 끝나기 전에 scrollTo를 호출하면
   * (특히 Android에서) 무시될 수 있어, 레이아웃 완료 시점
   * (onContentSizeChange)에 한 번 더 스크롤하기 위해 사용한다.
   * 사용자가 직접 스와이프를 시작하면 해제되어 사용자 조작을 덮어쓰지 않는다.
   */
  const pendingFocusRef = useRef(false);

  // ──────────────────────────────────────────────
  // State
  // ──────────────────────────────────────────────

  /**
   * 현재 캐러셀에서 선택된 미션 인덱스
   *
   * 캐러셀 인디케이터 표시에 사용
   */
  const [currentIndex, setCurrentIndex] = useState(0);

  // ──────────────────────────────────────────────
  // Hooks
  // ──────────────────────────────────────────────

  /** 아티클 클릭 핸들러 (글 읽기 화면으로 이동) */
  const { handleArticlePress } = useArticleNavigation({
    returnTo: 'mission',
    entrySource: 'home',
  });

  const showToastModal = useShowToastModal();

  /**
   * 미션 및 컨텐츠 데이터 조회
   *
   * 응답 데이터:
   *   - missions: 오늘의 미션 목록
   *   - contents: 추천 아티클 목록
   */
  const {
    data: missionData,
    isLoading: missionsLoading,
    refetch: refetchMissions,
  } = useMissions();

  /** 온보딩 상태 관리 */
  const { resetOnboarding, isOnboardingCompleted, interests } =
    useOnboardingStore();

  // ──────────────────────────────────────────────
  // Effect 1: 빈 컨텐츠 감지 및 온보딩 리셋
  // ──────────────────────────────────────────────

  /**
   * 컨텐츠가 비어있고 관심분야가 선택되지 않았을 때 온보딩으로 리셋
   *
   * 리셋 조건:
   *   1. contents 배열이 비어있음
   *   2. 온보딩이 완료된 상태 (isOnboardingCompleted === true)
   *   3. 관심분야가 선택되지 않음 (interests가 null이거나 빈 객체)
   *   4. 아직 체크하지 않음 (hasCheckedEmptyContentsRef === false)
   *
   * 리셋 동작:
   *   - resetOnboarding('interests') 호출
   *   - 관심분야 선택 화면으로 이동
   *
   * 플래그 리셋 조건:
   *   - 컨텐츠가 다시 생기거나 관심분야가 선택되면
   *     hasCheckedEmptyContentsRef를 false로 리셋
   *     (다시 빈 배열이 될 수 있으므로)
   */
  useEffect(() => {
    if (!missionsLoading && missionData) {
      const contents = missionData.contents || [];

      // 관심분야가 선택되었는지 확인
      const hasInterests =
        interests !== null &&
        typeof interests === 'object' &&
        Object.keys(interests).length > 0;

      if (
        contents.length === 0 &&
        isOnboardingCompleted &&
        !hasInterests &&
        !hasCheckedEmptyContentsRef.current
      ) {
        console.log(
          '[MissionScreen] 컨텐츠가 빈 배열이고 관심분야가 선택되지 않았습니다. 온보딩 상태를 리셋합니다.',
        );
        hasCheckedEmptyContentsRef.current = true;
        resetOnboarding('interests');
      } else if (contents.length > 0 || hasInterests) {
        // 컨텐츠가 있거나 관심분야가 있으면 플래그 리셋
        hasCheckedEmptyContentsRef.current = false;
      }
    }
  }, [
    missionData,
    missionsLoading,
    resetOnboarding,
    isOnboardingCompleted,
    interests,
  ]);

  // ──────────────────────────────────────────────
  // Effect 2: 탭 포커스 시 데이터 갱신 및 스크롤 최상단 이동
  // ──────────────────────────────────────────────

  /**
   * 미션 탭으로 전환될 때마다 실행
   *
   * 처리:
   *   1. 최신 미션 및 컨텐츠 데이터 조회 (refetch)
   *   2. 수직 스크롤을 맨 위로 이동
   *
   * useFocusEffect를 사용하는 이유:
   *   - 탭 전환 시마다 실행되어야 하므로
   *   - useEffect는 탭 전환 시 트리거되지 않음
   */
  useFocusEffect(
    useCallback(() => {
      refetchMissions();
      verticalScrollViewRef.current?.scrollTo({ y: 0, animated: false });
    }, [refetchMissions]),
  );

  // ──────────────────────────────────────────────
  // 데이터 변환
  // ──────────────────────────────────────────────

  /**
   * 미션 목록 (서버 응답 순서 그대로)
   *
   * 상태(진행 중/완료/잠김)로 재정렬하지 않는다.
   *   - 미션 순서가 고정되어 있어 상태가 바뀌어도 카드 위치가 바뀌지 않음
   *   - 현재 진행 중인 미션은 정렬 대신 "초기 스크롤 포커스"로 강조한다
   *     (아래 focusIndex, scrollToFocusedMission 참고)
   */
  const missions = useMemo(
    () => missionData?.missions ?? [],
    [missionData?.missions],
  );

  /** 추천 아티클 목록 */
  const contents = useMemo(
    () => missionData?.contents || [],
    [missionData?.contents],
  );

  // ──────────────────────────────────────────────
  // 캐러셀 Snap 위치 계산
  // ──────────────────────────────────────────────

  /**
   * 각 카드가 화면 중앙에 오기 위한 스크롤 위치(Offset) 계산
   *
   * 계산 방식:
   *   1. 첫 카드 위치: 0
   *   2. 각 카드 너비 + 간격을 누적하여 다음 카드 위치 계산
   *   3. 첫/마지막 카드는 WIDTH_EDGE, 중간 카드는 WIDTH_MID 사용
   *
   * 예시 (카드 3개):
   *   - offsets[0] = 0
   *   - offsets[1] = WIDTH_EDGE + GAP
   *   - offsets[2] = WIDTH_EDGE + GAP + WIDTH_MID + GAP
   *
   * 이 오프셋들을 ScrollView의 snapToOffsets에 전달하면
   * 각 카드가 정확히 화면 중앙에 정렬된다.
   */
  const snapOffsets = useMemo(() => {
    const offsets: number[] = [];
    let currentPos = 0;

    missions.forEach((_, index) => {
      const isEdge = index === 0 || index === missions.length - 1;
      const cardWidth = isEdge ? WIDTH_EDGE : WIDTH_MID;

      offsets.push(currentPos);
      currentPos += cardWidth + GAP;
    });

    return offsets;
  }, [missions]);

  // ──────────────────────────────────────────────
  // 진행 중 미션 포커스
  // ──────────────────────────────────────────────

  /**
   * 포커스할 카드 인덱스
   *
   * 진행 중 미션은 항상 1개만 열리지만, 혹시 여러 개면 첫 번째 카드를 사용한다.
   * 진행 중 미션이 없으면(전부 완료/잠김) 맨 앞 카드(0)로 둔다.
   */
  const focusIndex = useMemo(() => {
    const index = missions.findIndex(mission => mission.status === '진행 중');
    return index >= 0 ? index : 0;
  }, [missions]);

  /**
   * 캐러셀을 진행 중 미션 카드 위치로 즉시 이동 (애니메이션 없음)
   *
   * 처음부터 그 위치에 있었던 것처럼 보이도록 animated: false를 사용한다.
   * 인디케이터 점도 같은 카드로 맞춘다.
   */
  const scrollToFocusedMission = useCallback(() => {
    if (snapOffsets.length === 0) {
      return;
    }
    scrollViewRef.current?.scrollTo({
      x: snapOffsets[focusIndex] ?? 0,
      y: 0,
      animated: false,
    });
    setCurrentIndex(focusIndex);
  }, [snapOffsets, focusIndex]);

  /**
   * 탭에 진입할 때, 그리고 포커스 대상이 바뀔 때(미션 진행 상태 갱신) 실행
   *
   * - 탭 진입: 캐러셀을 진행 중 카드 위치로 되돌림
   * - refetch로 진행 중 미션이 바뀌면 callback이 갱신되어 새 위치로 다시 이동
   * - 최초 마운트 시에는 레이아웃 전일 수 있으므로 pendingFocusRef를 켜서
   *   onContentSizeChange에서 한 번 더 이동시킨다
   */
  useFocusEffect(
    useCallback(() => {
      pendingFocusRef.current = true;
      scrollToFocusedMission();
    }, [scrollToFocusedMission]),
  );

  /** 캐러셀 레이아웃 완료 시, 대기 중이면 진행 중 카드로 이동 */
  const handleCarouselContentSizeChange = useCallback(() => {
    if (pendingFocusRef.current) {
      scrollToFocusedMission();
    }
  }, [scrollToFocusedMission]);

  /** 사용자가 직접 스와이프하기 시작하면 자동 이동 대기를 해제 */
  const handleCarouselScrollBeginDrag = useCallback(() => {
    pendingFocusRef.current = false;
  }, []);

  // ──────────────────────────────────────────────
  // 이벤트 핸들러
  // ──────────────────────────────────────────────

  /**
   * 캐러셀 스크롤 핸들러
   *
   * 현재 스크롤 위치에서 가장 가까운 오프셋의 인덱스를 찾아
   * currentIndex를 업데이트한다.
   *
   * 동작 원리:
   *   1. 현재 스크롤 위치 추출 (contentOffset.x)
   *   2. 각 오프셋과 다음 오프셋의 중간 지점을 기준으로 판단
   *   3. 스크롤 위치가 중간 지점을 넘으면 다음 인덱스로 전환
   *
   * 캐러셀 인디케이터 업데이트:
   *   - currentIndex가 변경되면 인디케이터 점이 활성화됨
   */
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const scrollPosition = event.nativeEvent.contentOffset.x;

      const index = snapOffsets.findIndex((offset, i) => {
        const nextOffset = snapOffsets[i + 1] || Infinity;
        return scrollPosition < (offset + nextOffset) / 2;
      });

      if (index !== -1 && index !== currentIndex) {
        setCurrentIndex(index);
      }
    },
    [snapOffsets, currentIndex],
  );

  /**
   * 알림 화면으로 이동
   *
   * 헤더의 알림 아이콘 클릭 시 호출
   */
  const handleNavigateToNotification = useCallback(() => {
    navigation.navigate(RouteNames.FULL_SCREEN_STACK, {
      screen: RouteNames.CHARACTER_NOTIFICATION,
    });
  }, [navigation]);

  // ──────────────────────────────────────────────
  // Effect 3: Android 뒤로가기 종료 처리
  // ──────────────────────────────────────────────

  /**
   * Android에서 뒤로가기 버튼을 두 번 누르면 앱 종료
   *
   * 동작 원리:
   *   1. 뒤로가기할 페이지가 있으면 기본 동작 허용 (뒤로가기)
   *   2. 뒤로가기할 페이지가 없으면:
   *      - 첫 번째 백키: 토스트 표시 + 타이머 시작 (2초)
   *      - 두 번째 백키 (2초 내): 앱 종료
   *      - 2초 경과: 타이머 리셋 (다시 첫 번째 백키로 간주)
   *
   * useFocusEffect를 사용하는 이유:
   *   - 화면이 포커스되어 있을 때만 이벤트 리스너 활성화
   *   - 다른 화면으로 이동하면 자동으로 리스너 제거
   */
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') {
        return;
      }

      const backAction = () => {
        // 뒤로가기할 페이지가 있으면 기본 동작 (뒤로가기)
        if (navigation.canGoBack()) {
          return false;
        }

        // 타이머가 있으면 (2초 내 두 번째 백키) 앱 종료
        if (backPressTimerRef.current) {
          clearTimeout(backPressTimerRef.current);
          backPressTimerRef.current = null;
          BackHandler.exitApp();
          return true;
        }

        // 첫 번째 백키: 토스트 표시
        showToastModal({
          message: "'뒤로' 버튼을 한번 더 누르시면 종료됩니다.",
          position: 'bottom',
          backgroundColor: COLORS.blackOpacity60,
          height: scaleWidth(67),
          width: scaleWidth(353),
          borderRadius: BORDER_RADIUS[16],
        });
        logScreenView('Popup_Out_App', undefined, true);

        // 2초 후 타이머 초기화
        backPressTimerRef.current = setTimeout(() => {
          backPressTimerRef.current = null;
        }, 2000);

        return true; // 기본 동작 차단
      };

      const backHandler = BackHandler.addEventListener(
        'hardwareBackPress',
        backAction,
      );

      // cleanup: 이벤트 리스너 및 타이머 제거
      return () => {
        backHandler.remove();
        if (backPressTimerRef.current) {
          clearTimeout(backPressTimerRef.current);
          backPressTimerRef.current = null;
        }
      };
    }, [navigation, showToastModal]),
  );

  // ──────────────────────────────────────────────
  // UI 렌더링
  // ──────────────────────────────────────────────

  // 로딩 중
  if (missionsLoading) {
    return (
      <SafeAreaView style={missionScreenStyles.container}>
        <View style={missionScreenStyles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.puple.main} />
        </View>
      </SafeAreaView>
    );
  }

  // 데이터 존재 여부 확인
  const hasMissions = missions.length > 0;
  const hasContents = contents.length > 0;

  // 정상 렌더링
  return (
    <SafeAreaView style={missionScreenStyles.container} edges={['top']}>
      <ScrollView
        ref={verticalScrollViewRef}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled={true} // 중첩 스크롤 허용 (캐러셀 + 전체 스크롤)
        contentContainerStyle={missionScreenStyles.scrollContent}
      >
        {/* ────── 헤더 ────── */}
        <View style={missionScreenStyles.notificationButtonContainer}>
          {/* 레이아웃 밸런스를 위한 빈 공간 */}
          <View style={missionScreenStyles.notificationButton} />

          {/* 알림 버튼 */}
          <IconButton onPress={handleNavigateToNotification}>
            <AlarmIcon color={COLORS.gray800} />
          </IconButton>
        </View>

        <View style={missionScreenStyles.header}>
          <View style={missionScreenStyles.headerLeft}>
            <Text style={missionScreenStyles.headerTitle}>오늘의 미션</Text>
          </View>
        </View>

        <Spacer num={24} />

        {/* ────── 미션 캐러셀 ────── */}
        {hasMissions ? (
          <>
            <View>
              <ScrollView
                ref={scrollViewRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                onScroll={handleScroll}
                onScrollBeginDrag={handleCarouselScrollBeginDrag} // 사용자 조작 시 자동 이동 해제
                onContentSizeChange={handleCarouselContentSizeChange} // 레이아웃 후 진행 중 카드로 이동
                scrollEventThrottle={SCROLL_EVENT_THROTTLE}
                decelerationRate="fast" // 빠른 감속 (Snap 효과 향상)
                snapToOffsets={snapOffsets} // 각 카드 위치에 Snap
                snapToAlignment="start" // 왼쪽 정렬 기준 Snap
                disableIntervalMomentum={true} // 스크롤 중 Snap 비활성화
                nestedScrollEnabled={true}
                contentContainerStyle={{
                  paddingHorizontal: SIDE_SPACING, // 첫 카드 중앙 정렬용 패딩
                }}
              >
                {missions.map((mission, index) => {
                  const isEdge = index === 0 || index === missions.length - 1;
                  return (
                    <View
                      key={mission.id}
                      style={{
                        width: isEdge ? WIDTH_EDGE : WIDTH_MID,
                        marginRight: index === missions.length - 1 ? 0 : GAP,
                        // MissionCard 홈 카드 높이(74)에 맞춤
                        height: scaleWidth(74),
                      }}
                    >
                      <MissionCard mission={mission} />
                    </View>
                  );
                })}
              </ScrollView>
            </View>

            <Spacer num={21} />

            {/* 캐러셀 인디케이터 (점) */}
            <View style={missionScreenStyles.carouselIndicators}>
              {missions.map((_, index) => (
                <View
                  key={index}
                  style={[
                    missionScreenStyles.indicatorDot,
                    index === currentIndex &&
                      missionScreenStyles.indicatorDotActive,
                  ]}
                />
              ))}
            </View>
          </>
        ) : (
          // 미션 데이터가 없을 때
          <>
            <View style={missionScreenStyles.emptyMissionContainer}>
              <Text style={missionScreenStyles.emptyText}>
                오늘의 미션이 없습니다
              </Text>
            </View>
            <Spacer num={16} />
          </>
        )}

        <Spacer num={47} />

        {/* ────── 추천 글 섹션 헤더 ────── */}
        <View style={missionScreenStyles.recommendHeader}>
          <Text style={missionScreenStyles.recommendTitle}>추천 글</Text>
          <Text style={missionScreenStyles.recommendDescription}>
            짧은 읽기부터 시작해 하루 한 걸음을 성장해보세요.
          </Text>
        </View>

        <Spacer num={24} />

        {/* ────── 추천 아티클 목록 ────── */}
        <View style={missionScreenStyles.articleList}>
          {hasContents ? (
            contents.map((content, index) => {
              const article = convertMissionContentToArticle(content, index);

              return (
                <ArticleCard
                  key={article.id}
                  article={article}
                  onPress={() => {
                    handleArticlePress(
                      article.contentId,
                      undefined,
                      article.category,
                    );

                    // analytics 이벤트 로그 (처음 9개 카드만)
                    if (index < 9) {
                      logEvent(`Card0${index + 1}_Home`);
                    }
                  }}
                />
              );
            })
          ) : (
            // 아티클 데이터가 없을 때
            <View style={missionScreenStyles.emptyContentContainer}>
              <Text style={missionScreenStyles.emptyText}>
                추천 아티클이 없습니다
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export const missionScreenStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
    paddingTop: scaleWidth(8),
  },
  notificationButtonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleWidth(20),
    height: scaleWidth(52),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: scaleWidth(20),
    paddingTop: scaleWidth(8),
  },
  headerLeft: {
    flex: 1,
    paddingRight: scaleWidth(12),
  },
  /** 레이아웃 밸런스를 위한 빈 공간 (알림 버튼과 대칭) */
  notificationButton: {
    width: scaleWidth(112),
    height: scaleWidth(52),
  },
  headerTitle: {
    ...Heading_24EB_Round,
    color: COLORS.black,
    marginBottom: scaleWidth(4),
  },
  headerDescription: {
    ...Body_16M,
    color: COLORS.gray600,
  },
  /** 캐러셀 인디케이터 컨테이너 */
  carouselIndicators: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: scaleWidth(8),
  },
  /** 인디케이터 점 (비활성) */
  indicatorDot: {
    width: scaleWidth(8),
    height: scaleWidth(8),
    backgroundColor: COLORS.gray300,
    borderRadius: BORDER_RADIUS[99],
  },
  /** 인디케이터 점 (활성) */
  indicatorDotActive: {
    backgroundColor: COLORS.puple.main,
    width: scaleWidth(12),
    height: scaleWidth(12),
  },
  scrollContent: {
    paddingBottom: scaleWidth(50),
  },
  // "추천 글" 섹션 헤더 — "오늘의 미션" 헤더와 동일한 타이포 사용
  recommendHeader: {
    paddingHorizontal: scaleWidth(20),
  },
  recommendTitle: {
    ...Heading_24EB_Round,
    color: COLORS.black,
    marginBottom: scaleWidth(4),
  },
  recommendDescription: {
    ...Body_16M,
    color: COLORS.gray600,
  },
  articleList: {
    gap: scaleWidth(24),
    paddingHorizontal: scaleWidth(20),
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: scaleWidth(20),
  },
  emptyMissionContainer: {
    height: scaleWidth(200),
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: scaleWidth(20),
  },
  emptyContentContainer: {
    minHeight: scaleWidth(100),
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: scaleWidth(40),
  },
  emptyText: {
    ...Body_16M,
    color: COLORS.gray600,
  },
});

export default MissionScreen;
