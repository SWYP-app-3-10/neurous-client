/**
 * 설정 화면 (SettingScreen.tsx)
 *
 * 앱의 각종 설정 및 정보를 관리하는 화면이다.
 *
 * 주요 기능:
 *   1. 회원정보 관리 (로그인 정보)
 *   2. 알림 설정 (OS 권한 연동)
 *   3. 약관 및 정책 확인
 *   4. 도움말 (문의하기)
 *   5. DEV — 개발·QA 확인용 미리보기 (온보딩 다시 보기, 레벨업 모달 다시 보기,
 *      레벨 2~5 레벨업 모달 보기, 경험치 모달 다시 보기, 다음 글 유무별 완독 모달 보기)
 *      ※ 미리보기는 실제 보상 지급·서버 저장 없이 UI만 띄운다.
 *
 * 알림 설정 동작:
 *   - 토글 ON: OS 권한이 허용된 경우 앱 내부 알림만 활성화
 *   - 토글 OFF → ON: OS 권한 요청 또는 설정 화면으로 이동
 *   - 포커스 시 권한 상태 자동 동기화
 *
 * 화면이 길어질 수 있어 메뉴 영역 전체를 ScrollView로 감싼다.
 */

import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import Header from '../../components/Header';
import RightArrow from '../../assets/svg/RightArrow.svg';
import Toast from '../../components/Toast';
import Toggle from '../../components/Toggle';
import Spacer from '../../components/Spacer';

import { COLORS, scaleWidth, BORDER_RADIUS } from '../../styles/global';
import {
  Heading_16B,
  Caption_14R,
  Body_16SB,
  Body_16M,
  Heading_26EB_Round,
  Heading_24EB_Round,
  Heading_22EB_Round,
  Heading_20EB_Round,
} from '../../styles/typography';
import { RouteNames } from '../../../routes';

import { useNotificationPermission } from '../../hooks/useNotificationPermission';
import { useToastMessage, useClearToast } from '../../store/toastStore';
import { updateNotificationStatus } from '../../api/notificationApi';
import { getUserInfo } from '../../services/authService';
import { useShowRewardModal, useHideModal } from '../../store/modalStore';
import { fetchCharacterData } from '../../api/characterApi';
// 레벨업 모달 미리보기용 — 실제 레벨별 캐릭터 이미지/타이틀 소스
import { levelList } from '../character/criteria/level/levelData';
// 경험치(완독 보상) 모달 미리보기용 폭죽 이미지 — 글 상세 "다 읽었어요" 모달과 동일
import { Modal_IMG } from '../../icons';
import type { RewardDetail } from '../../api/missionApi';
import { toRewardChips } from '../../utils/rewardDetails';
import {
  ARTICLE_READ_EXPERIENCE,
  DAILY_ATTENDANCE_EXPERIENCE,
  DAILY_ATTENDANCE_POINT,
  MISSION_EXPERIENCE,
  MISSION_POINT,
  QUIZ_CORRECT_EXPERIENCE,
  QUIZ_CORRECT_POINT,
} from '../../config/rewards';

// ──────────────────────────────────────────────
// DEV 모달 미리보기용 예시 보상 내역
// ──────────────────────────────────────────────

/**
 * 레벨업 모달 미리보기용 예시 보상 내역 (퀴즈 제출 응답 형식)
 * 퀴즈 정답 + 데일리 출석 + 미션 달성이 함께 지급된 상황을 가정한다.
 */
const PREVIEW_QUIZ_REWARD_DETAILS: RewardDetail[] = [
  {
    type: 'QUIZ_ANSWERS',
    message: '퀴즈를 맞혔어요',
    point: QUIZ_CORRECT_POINT,
    exp: QUIZ_CORRECT_EXPERIENCE,
  },
  {
    type: 'ATTENDANCE_COMPLETED_TODAY',
    message: '오늘 출석을 완료했어요',
    point: DAILY_ATTENDANCE_POINT,
    exp: DAILY_ATTENDANCE_EXPERIENCE,
  },
  {
    type: 'MISSION_ACCOMPLISHED_TODAY',
    message: '오늘의 미션을 달성했어요',
    point: MISSION_POINT,
    exp: MISSION_EXPERIENCE,
  },
];

/**
 * 경험치(완독 보상) 모달 미리보기용 예시 보상 내역 (글 읽기 응답 형식)
 * 글 읽기 + 미션 달성이 함께 지급된 상황을 가정한다.
 */
const PREVIEW_READ_REWARD_DETAILS: RewardDetail[] = [
  {
    type: 'READ_THE_CONTENT',
    message: '글을 읽었어요',
    point: 0,
    exp: ARTICLE_READ_EXPERIENCE,
  },
  {
    type: 'MISSION_ACCOMPLISHED_TODAY',
    message: '오늘의 미션을 달성했어요',
    point: MISSION_POINT,
    exp: MISSION_EXPERIENCE,
  },
];

/** 예시 보상 내역의 경험치 합계 (모달의 "획득한 총 경험치" = 서버 earnedExp에 해당) */
const sumExp = (details: RewardDetail[]) =>
  details.reduce((total, detail) => total + detail.exp, 0);
import { logEvent } from '../../services/analyticsService';
import { trackEvent } from '../../services/mixpanelService';

const ALARM_ENABLED_KEY = '@alarm_enabled';

const SettingScreen = () => {
  const navigation = useNavigation<any>();

  // ──────────────────────────────────────────────
  // State
  // ──────────────────────────────────────────────

  /** 알림 토글 상태 (OS 권한 상태와 동기화) */
  const [isAlarmOn, setIsAlarmOn] = useState(false);

  /** 토스트 표시 여부 */
  const [toastVisible, setToastVisible] = useState(false);

  /** 토스트 메시지 내용 */
  const [toastMessage, setToastMessage] = useState('');

  // ──────────────────────────────────────────────
  // Hooks
  // ──────────────────────────────────────────────

  const storedToastMessage = useToastMessage();
  const clearToast = useClearToast();
  const showRewardModal = useShowRewardModal();
  const hideModal = useHideModal();

  /**
   * 설정 화면 이동 추적 ref
   * OS 설정 화면으로 이동 후 복귀 시 권한 상태 재확인을 위해 사용
   */
  const waitingForSettingsRef = useRef(false);

  /**
   * 알림 권한 관리 훅
   * - checkPermission: 현재 권한 상태 확인
   * - requestPermission: 권한 요청 또는 설정 화면 이동
   */
  const { checkPermission, requestPermission } = useNotificationPermission({
    onSettingsOpened: () => {
      waitingForSettingsRef.current = true;
    },
  });

  // ──────────────────────────────────────────────
  // Effects
  // ──────────────────────────────────────────────

  /**
   * 화면 포커스 시 실행
   *
   * 1. 토스트 메시지 표시
   *    - 다른 화면에서 설정한 메시지를 store에서 읽어와 표시
   *    - 표시 후 store에서 제거
   *
   * 2. 알림 권한 상태 동기화
   *    - OS 권한 + 앱 내부 저장값 모두 확인하여 토글 동기화
   *    - OS 권한이 없으면 무조건 OFF
   *    - OS 권한이 있으면 AsyncStorage 저장값으로 결정 (없으면 기본 ON)
   */
  useFocusEffect(
    useCallback(() => {
      // 토스트 메시지 처리
      if (storedToastMessage) {
        setToastMessage(storedToastMessage);
        setToastVisible(true);
        clearToast();
      }

      // OS 권한 + 앱 내부 저장값 모두 확인하여 토글 동기화
      const syncAlarmToggle = async () => {
        try {
          const shouldShowModal = await checkPermission();
          const hasOsPermission = !shouldShowModal;

          if (!hasOsPermission) {
            // OS 권한 자체가 없으면 무조건 OFF
            setIsAlarmOn(false);
            await AsyncStorage.setItem(ALARM_ENABLED_KEY, 'false');
          } else {
            // OS 권한은 있음 → 앱 내부 저장값으로 결정
            const stored = await AsyncStorage.getItem(ALARM_ENABLED_KEY);
            // 저장값이 없으면 기본 ON
            setIsAlarmOn(stored !== 'false');
          }
        } catch (error) {
          console.error(error);
        } finally {
          if (waitingForSettingsRef.current) {
            waitingForSettingsRef.current = false;
          }
        }
      };

      syncAlarmToggle();
    }, [storedToastMessage, clearToast, checkPermission]),
  );

  // ──────────────────────────────────────────────
  // Handlers
  // ──────────────────────────────────────────────

  /**
   * 토스트 종료 핸들러
   */
  const handleHideToast = useCallback(() => {
    setToastVisible(false);
  }, []);

  /**
   * 미리보기 모달의 버튼 구성
   *
   * 글 상세 "다 읽었어요" 모달과 같은 규칙으로 버튼을 조립한다.
   * 미리보기라 어떤 버튼을 눌러도 모달만 닫힌다.
   *
   * @param hasNextArticle    다음 추천 글 유무
   * @param includeQuizButton 다음 글이 있을 때 "퀴즈 풀고 더 얻기" 보조 버튼 표시 여부
   *                          (기존 레벨업 미리보기는 보조 버튼 없이 유지)
   */
  const getPreviewActions = (
    hasNextArticle: boolean,
    includeQuizButton: boolean,
  ) => {
    const closeAction = (title: string) => ({ title, onPress: hideModal });

    if (!hasNextArticle) {
      return {
        actionsTopContent: (
          <Text style={styles.noNextArticleText}>추천 글을 다 읽었어요!</Text>
        ),
        primaryAction: closeAction('퀴즈 풀고 더 얻기'),
        dismissAction: closeAction('지금은 괜찮아요'),
      };
    }

    return {
      primaryAction: closeAction('다음 글 보기'),
      secondaryAction: includeQuizButton
        ? closeAction('퀴즈 풀고 더 얻기')
        : undefined,
      dismissAction: closeAction('지금은 괜찮아요'),
    };
  };

  /**
   * 레벨업 모달 미리보기 공통 함수
   *
   * QuizScreen/MissionScreen에서 실제 레벨업 시 보여주는 것과 동일한
   * RewardModal 레벨업 UI를 지정한 레벨 기준으로 띄운다. 실제 보상 지급은
   * 전혀 발생하지 않으며, 화면에 뭐가 뜨는지 확인하려는 용도다.
   * 포인트/경험치 수치는 실제 지급값이 아니라 레이아웃 확인용 예시 값이다.
   *
   * @param previewLevelData 미리 볼 레벨의 표시 정보
   * @param hasNextArticle   false면 "더 읽을 추천 글이 없을 때"의 버튼 구성으로 보여준다
   */
  const showLevelUpPreview = (
    previewLevelData: (typeof levelList)[number],
    hasNextArticle: boolean = true,
  ) => {
    const properties = {
      preview_level: previewLevelData.id,
      has_next_article: hasNextArticle,
    };
    logEvent('level_up_preview_view', properties);
    trackEvent('level_up_preview_view', properties);
    showRewardModal({
      layout: 'split',
      imagePlacement: 'levelUp',
      // 실제 레벨업과 동일하게 레벨별 전용 이미지를 사용하고, 없으면 기존 캐릭터로 대체
      image: (previewLevelData.levelUpImage ?? previewLevelData.character)(
        styles.levelUpCharacterImage,
      ),
      imageSize: styles.levelUpCharacterImage,
      closeOnBackdropPress: false,
      topContent: (
        <>
          <Text style={styles.levelUpCaptionText}>축하해요! 레벨 업!</Text>
          <Spacer num={6} />
          <Text style={styles.levelUpTitleText}>{previewLevelData.title}</Text>
        </>
      ),
      bottomTopContent: (
        <Text style={styles.levelUpXpText}>
          + {sumExp(PREVIEW_QUIZ_REWARD_DETAILS)} XP
        </Text>
      ),
      // 실제 모달과 같은 규칙(details → 경험치 배지)으로 예시 배지를 그린다
      rewards: toRewardChips(PREVIEW_QUIZ_REWARD_DETAILS),
      // 다음 글이 없으면 글 상세와 동일하게 안내 문구 + 퀴즈 버튼으로 바꿔 보여준다
      ...getPreviewActions(hasNextArticle, false),
    });
  };

  /**
   * 경험치(완독 보상) 모달 미리보기
   *
   * 글 상세에서 "다 읽었어요"를 눌렀을 때 뜨는 경험치 획득 모달과 같은 UI를 띄운다.
   * 실제 보상 지급은 없으며, 경험치 수치는 레이아웃 확인용 예시 값이다.
   *
   * @param hasNextArticle false면 "더 읽을 추천 글이 없을 때"의 버튼 구성으로 보여준다
   */
  const showExperiencePreview = (hasNextArticle: boolean) => {
    const properties = { has_next_article: hasNextArticle };
    logEvent('experience_modal_preview_view', properties);
    trackEvent('experience_modal_preview_view', properties);

    /** 미리보기용 예시 총 경험치 (글 읽기 + 미션 달성) */
    const previewExp = sumExp(PREVIEW_READ_REWARD_DETAILS);

    showRewardModal({
      layout: 'split',
      imagePlacement: 'reward',
      image: <Modal_IMG />,
      closeOnBackdropPress: false,
      topContent: (
        <>
          <Text style={styles.rewardModalXpText}>+ {previewExp} XP</Text>
          <Spacer num={8} />
          <Text style={styles.rewardModalDescriptionText}>
            경험치를 획득했어요!
          </Text>
        </>
      ),
      rewards: toRewardChips(PREVIEW_READ_REWARD_DETAILS),
      ...getPreviewActions(hasNextArticle, true),
    });
  };

  /**
   * "레벨업 모달 다시 보기" 핸들러
   *
   * 미리보기 레벨: 서버에서 현재 레벨을 조회해 "현재 레벨 + 1"을 보여준다
   * (조회 실패 시 levelList의 두 번째 항목으로 대체).
   *
   * @param hasNextArticle false면 "더 읽을 추천 글이 없을 때"의 버튼 구성으로 보여준다
   */
  const handlePressLevelUpPreview = async (hasNextArticle: boolean = true) => {
    let previewLevelId = levelList[1]?.id ?? levelList[0]?.id;
    try {
      const { currentLevel } = await fetchCharacterData();
      const maxLevelId = levelList[levelList.length - 1]?.id ?? currentLevel;
      previewLevelId = Math.min(currentLevel + 1, maxLevelId);
    } catch (error) {
      console.error('레벨업 모달 미리보기 - 현재 레벨 조회 실패:', error);
    }

    const previewLevelData =
      levelList.find(level => level.id === previewLevelId) ?? levelList[0];
    if (!previewLevelData) {
      return;
    }

    showLevelUpPreview(previewLevelData, hasNextArticle);
  };

  /**
   * "온보딩 다시 보기" 핸들러
   *
   * 신규 가입 때와 같은 온보딩 흐름(인트로 슬라이드 3장 → 관심분야 → 난이도)을
   * 처음부터 다시 보여준다. 마이페이지 관심분야 편집(editMode)과 같은 방식으로
   * 루트 스택의 ONBOARDING 화면을 재사용하되, previewMode를 넘겨
   * 온보딩 상태 변경·서버 저장·analytics 전송이 일어나지 않게 한다.
   * 난이도 화면에서 "완료"를 누르거나 첫 화면에서 뒤로가기하면 설정 화면으로 돌아온다.
   */
  const handlePressOnboardingPreview = () => {
    const properties = { entry_source: 'settings' };
    logEvent('onboarding_replay_start', properties);
    trackEvent('onboarding_replay_start', properties);
    navigation.navigate(RouteNames.ONBOARDING, {
      screen: RouteNames.INTRO_CARDLIST,
      params: { previewMode: true },
    });
  };

  /**
   * 알림 설정 토글 핸들러
   *
   * 동작 흐름:
   *   1. 현재 ON 상태인 경우
   *      → 앱 내부 알림 비활성화 (OS 권한은 유지) + 서버 패치
   *
   *   2. 현재 OFF 상태인 경우
   *      2-1. 이미 OS 권한이 허용되어 있음
   *           → 앱 내부 알림만 활성화 + 서버 패치
   *      2-2. OS 권한이 없음
   *           → requestPermission() 호출
   *           → iOS: 시스템 권한 팝업 또는 설정 화면 이동
   *           → Android: 권한 요청
   */
  const handlePressAlarmRow = async () => {
    if (isAlarmOn) {
      // ON → OFF
      setIsAlarmOn(false);
      await AsyncStorage.setItem(ALARM_ENABLED_KEY, 'false');
      try {
        const userInfo = await getUserInfo();
        if (userInfo?.userId) {
          await updateNotificationStatus(userInfo.userId, false);
          const properties = { enabled: false };
          logEvent('notification_setting_changed', properties);
          trackEvent('notification_setting_changed', properties);
        }
      } catch {
        console.warn('[SettingScreen] 알림 수신 설정 false 업데이트 실패');
      }
      return;
    }

    try {
      const shouldShowModal = await checkPermission();

      if (!shouldShowModal) {
        // 이미 OS 권한 허용됨 → 앱 내부 알림 활성화 + 서버 패치
        setIsAlarmOn(true);
        await AsyncStorage.setItem(ALARM_ENABLED_KEY, 'true');
        try {
          const userInfo = await getUserInfo();
          if (userInfo?.userId) {
            await updateNotificationStatus(userInfo.userId, true);
            const properties = { enabled: true, permission_status: 'granted' };
            logEvent('notification_setting_changed', properties);
            trackEvent('notification_setting_changed', properties);
          }
        } catch {
          console.warn('[SettingScreen] 알림 수신 설정 true 업데이트 실패');
        }
        return;
      }

      // OS 권한 없음 → 권한 요청
      const granted = await requestPermission();
      if (granted) {
        setIsAlarmOn(true);
        await AsyncStorage.setItem(ALARM_ENABLED_KEY, 'true');
      } else {
        setIsAlarmOn(false);
        await AsyncStorage.setItem(ALARM_ENABLED_KEY, 'false');
      }
      try {
        const userInfo = await getUserInfo();
        if (userInfo?.userId) {
          await updateNotificationStatus(userInfo.userId, !!granted);
          const properties = {
            enabled: !!granted,
            permission_status: granted ? 'granted' : 'denied',
          };
          logEvent('notification_setting_changed', properties);
          trackEvent('notification_setting_changed', properties);
        }
      } catch {
        console.warn('[SettingScreen] 알림 수신 설정 업데이트 실패');
      }
    } catch (error: any) {
      Alert.alert(
        '오류',
        error?.message || '알림 설정 중 오류가 발생했습니다.',
      );
    }
  };

  // ──────────────────────────────────────────────
  // UI 렌더링
  // ──────────────────────────────────────────────

  return (
    // 하단(홈 인디케이터/내비게이션 바) 영역도 safe area로 확보 — 스크롤 끝 여백이 겹치지 않도록
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* 토스트 (화면 상단에 오버레이) */}
      <Toast
        visible={toastVisible}
        message={toastMessage}
        duration={1500}
        onHide={handleHideToast}
      />

      {/* 헤더 */}
      <View style={styles.headerWrap}>
        <Header title="" />
        <View pointerEvents="none" style={styles.headerCenterTitleWrap}>
          <Text style={styles.headerCenterTitle}>설정</Text>
        </View>
      </View>

      {/* 메뉴 리스트 — 항목이 늘어나도 잘리지 않도록 스크롤 */}
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* 회원정보 섹션 */}
        <Text style={[styles.sectionLabel, styles.firstSectionLabel]}>
          회원정보
        </Text>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate(RouteNames.LOGIN_INFO)}
        >
          <Text style={styles.rowTitle}>로그인 정보</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <View style={styles.divider} />

        {/* 알림 섹션 */}
        <Text style={styles.sectionLabel}>알림</Text>
        <Pressable
          style={[styles.row, styles.alarmRow]}
          onPress={handlePressAlarmRow}
        >
          <View style={styles.alarmTextContainer}>
            <Text style={styles.rowTitle}>알림 설정</Text>
            <Text style={styles.rowDesc}>
              아침 8시, 저녁 6시에 알림을 드려요.
            </Text>
          </View>
          <Toggle value={isAlarmOn} onChange={handlePressAlarmRow} />
        </Pressable>
        <View style={styles.divider} />

        {/* 약관 및 정책 섹션 */}
        <Text style={styles.sectionLabel}>약관 및 정책</Text>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate(RouteNames.TERMS_OF_SERVICE)}
        >
          <Text style={styles.rowTitle}>서비스 이용 약관</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate(RouteNames.PRIVACY_POLICY)}
        >
          <Text style={styles.rowTitle}>개인정보 처리 방침</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <View style={styles.divider} />

        {/* 도움말 섹션 */}
        <Text style={styles.sectionLabel}>도움말</Text>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate(RouteNames.INQUIRY)}
        >
          <Text style={styles.rowTitle}>문의하기</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <View style={styles.divider} />

        {/* DEV 섹션 — 개발·QA 확인용 미리보기 (실제 보상 지급·서버 저장 없음) */}
        <Text style={styles.sectionLabel}>DEV</Text>
        <Pressable style={styles.row} onPress={handlePressOnboardingPreview}>
          <Text style={styles.rowTitle}>온보딩 다시 보기</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <Pressable
          style={styles.row}
          onPress={() => handlePressLevelUpPreview()}
        >
          <Text style={styles.rowTitle}>레벨업 모달 다시 보기</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        {/* 레벨별 레벨업 모달 미리보기 배지 — 레벨업 전용 이미지가 있는 레벨(2~5)만 노출 */}
        <View style={styles.levelBadgeRow}>
          {levelList
            .filter(level => level.levelUpImage)
            .map(level => (
              <Pressable
                key={level.id}
                style={styles.levelBadge}
                onPress={() => showLevelUpPreview(level)}
              >
                <Text style={styles.levelBadgeText}>Lv.{level.id}</Text>
              </Pressable>
            ))}
          {/* 다음 추천 글이 없을 때의 레벨업 모달 (레벨은 "현재 레벨 + 1" 기준) */}
          <Pressable
            style={styles.levelBadge}
            onPress={() => handlePressLevelUpPreview(false)}
          >
            <Text style={styles.levelBadgeText}>다음글x</Text>
          </Pressable>
        </View>

        {/* 경험치(완독 보상) 모달 미리보기 — 행을 누르면 "다음글o"와 동일 */}
        <Pressable
          style={styles.row}
          onPress={() => showExperiencePreview(true)}
        >
          <Text style={styles.rowTitle}>경험치 모달 다시 보기</Text>
          <RightArrow color={COLORS.gray700} />
        </Pressable>
        <View style={styles.levelBadgeRow}>
          <Pressable
            style={styles.levelBadge}
            onPress={() => showExperiencePreview(true)}
          >
            <Text style={styles.levelBadgeText}>다음글o</Text>
          </Pressable>
          <Pressable
            style={styles.levelBadge}
            onPress={() => showExperiencePreview(false)}
          >
            <Text style={styles.levelBadgeText}>다음글x</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default SettingScreen;

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  headerWrap: {
    position: 'relative',
  },
  headerCenterTitleWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: scaleWidth(8),
    height: scaleWidth(52),
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenterTitle: {
    ...Heading_16B,
    color: COLORS.black,
  },
  container: {
    paddingHorizontal: scaleWidth(20),
    paddingTop: scaleWidth(20),
    // 스크롤 끝 여백 — 섹션 사이 간격(sectionLabel marginTop 24)과 동일하게 맞춤
    paddingBottom: scaleWidth(24),
  },
  firstSectionLabel: {
    marginTop: 0,
  },
  sectionLabel: {
    ...Caption_14R,
    color: COLORS.gray700,
    marginTop: scaleWidth(24),
    marginBottom: scaleWidth(12),
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: scaleWidth(12),
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.gray200,
    marginHorizontal: -scaleWidth(20),
    marginTop: scaleWidth(12),
  },
  alarmRow: {
    alignItems: 'flex-start',
    paddingVertical: scaleWidth(16),
  },
  alarmTextContainer: {
    flex: 1,
    marginRight: scaleWidth(12),
  },
  rowTitle: {
    ...Body_16SB,
    color: COLORS.black,
  },
  // 레벨별 레벨업 모달 미리보기 배지 (가로 정렬)
  levelBadgeRow: {
    flexDirection: 'row',
    gap: scaleWidth(8),
    paddingBottom: scaleWidth(12),
  },
  levelBadge: {
    paddingHorizontal: scaleWidth(10),
    paddingVertical: scaleWidth(6),
    borderRadius: BORDER_RADIUS[30],
    backgroundColor: COLORS.puple[3],
  },
  levelBadgeText: {
    ...Caption_14R,
    color: COLORS.puple.main,
  },
  rowDesc: {
    ...Caption_14R,
    color: COLORS.gray700,
    marginTop: scaleWidth(8),
  },
  // 레벨업 모달 미리보기 전용 스타일 — QuizScreen의 레벨업 RewardModal과 동일한 값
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
  // 경험치(완독 보상) 모달 미리보기 전용 스타일 — ArticleDetailScreen과 동일한 값
  rewardModalXpText: {
    ...Heading_26EB_Round,
    color: COLORS.puple.main,
    textAlign: 'center',
  },
  rewardModalDescriptionText: {
    ...Heading_20EB_Round,
    color: COLORS.black,
    textAlign: 'center',
  },
  // 다음 추천 글이 없을 때 버튼 위 안내 문구 (ArticleDetailScreen과 동일한 값)
  noNextArticleText: {
    ...Body_16M,
    color: COLORS.gray700,
    textAlign: 'center',
  },
  // 레벨업 모달 이미지 사이즈 260x164 (RewardModal.imageSize와 동일 값)
  levelUpCharacterImage: {
    width: scaleWidth(260),
    height: scaleWidth(164),
  },
});
