/**
 * 출석 보상 안내 훅 (useAttendanceReward.tsx)
 *
 * 서버가 지급한 일일 출석 보상(탐색 API 응답의 attendanceReward)을 받아
 * 로컬 포인트/경험치를 서버 기준으로 맞추고 출석 보상 모달을 띄운다.
 *
 * 배경:
 *   - 예전에는 홈(MissionScreen) 진입 시 클라이언트가 AsyncStorage로 "오늘 첫 진입"을 판단하고
 *     출석 보상을 직접 지급했다. 이 방식은 서버 출석 기록과 따로 놀아 잔액이 어긋날 수 있었다.
 *   - 이제 출석 처리와 보상 지급은 서버가 탐색(GET /api/content/explore) 호출 시점에 처리하고,
 *     그날 첫 호출 응답에만 attendanceReward를 담아준다. 클라이언트는 안내만 담당한다.
 *
 * 처리 흐름 (handleAttendanceReward):
 *   1. 이미 처리한 보상이면 무시 (중복 표시 방지)
 *   2. 서버 최종 잔액으로 로컬 포인트 동기화, 획득 경험치만큼 로컬 경험치 반영
 *   3. 위클리 출석 완료 여부 판정 (분석 이벤트용, 나의 레벨 화면의 주간 출석표 기준)
 *   4. 레벨업 여부 임시 추정 (서버가 레벨업 정보를 주기 전까지의 임시 조치)
 *   5. 레벨업이면 레벨업 모달, 아니면 일반 출석 보상 모달 표시
 *
 * 중복 표시 방지:
 *   - React Query는 같은 응답 객체를 캐시에서 계속 재사용하므로, 이미 처리한 reward 객체를
 *     모듈 스코프 WeakSet에 기록해 같은 보상으로 모달이 두 번 뜨지 않게 한다.
 *   - 모듈 스코프라 화면이 언마운트/재마운트되어도 기록이 유지되고,
 *     WeakSet이라 캐시에서 사라진 객체는 자동으로 정리된다.
 */
import React, { useCallback } from 'react';
import { Text, StyleSheet } from 'react-native';
import type { EarnedReward } from '../api/missionApi';
import { fetchCharacterData, fetchCharacterMe } from '../api/characterApi';
import { useShowRewardModal, useHideModal } from '../store/modalStore';
import { usePointStore } from '../store/pointStore';
import { useExperienceStore } from '../store/experienceStore';
import { prefetchCharacterAfterReward } from './useCharacter';
import { prefetchPointHistoryAfterReward } from './usePointHistory';
import {
  DAILY_ATTENDANCE_EXPERIENCE,
  DAILY_ATTENDANCE_POINT,
  WEEKLY_ATTENDANCE_EXPERIENCE,
  WEEKLY_ATTENDANCE_POINT,
} from '../config/rewards';
import Spacer from '../components/Spacer';
import { Modal_IMG } from '../icons';
import { levelList } from '../screens/character/criteria/level/levelData';
import { logEvent } from '../services/analyticsService';
import { trackEvent } from '../services/mixpanelService';
import { COLORS, scaleWidth } from '../styles/global';
import {
  Caption_14R,
  Heading_20EB_Round,
  Heading_22EB_Round,
  Heading_24EB_Round,
} from '../styles/typography';

// ──────────────────────────────────────────────
// 모듈 상태
// ──────────────────────────────────────────────

/** 이미 안내한 출석 보상 객체 기록 (같은 보상으로 모달이 두 번 뜨지 않도록) */
const handledAttendanceRewards = new WeakSet<EarnedReward>();

// ──────────────────────────────────────────────
// 헬퍼
// ──────────────────────────────────────────────

/**
 * 이번 출석으로 위클리 출석이 완료됐는지 판정한다. (분석 이벤트 구분용)
 *
 * 판정 기준 (나의 레벨 화면의 주간 출석표와 동일한 서버 출석 기록 사용):
 *   - 오늘이 일요일이고
 *   - 서버 출석 기록(GET /api/characters/me의 attendance)상 월~토가 전부 출석
 *
 * 보상 지급·잔액에는 영향을 주지 않는다 (지급은 서버가 이미 처리함).
 * 출석 기록 조회에 실패하면 위클리가 아닌 것(false)으로 처리한다.
 *
 * @param now 판정 기준 시각 (로컬 기기 시간)
 * @returns   위클리 출석 완료 여부
 */
const checkWeeklyAttendanceComplete = async (now: Date): Promise<boolean> => {
  const isSundayToday = now.getDay() === 0; // 0 = 일요일
  if (!isSundayToday) {
    return false;
  }

  try {
    const { data } = await fetchCharacterMe();
    const { monday, tuesday, wednesday, thursday, friday, saturday } =
      data.attendance;
    return monday && tuesday && wednesday && thursday && friday && saturday;
  } catch (error) {
    console.error('위클리 출석 기록 조회 실패:', error);
    return false;
  }
};

// ──────────────────────────────────────────────
// 훅
// ──────────────────────────────────────────────

/**
 * 출석 보상 안내 훅
 *
 * @returns handleAttendanceReward — 탐색 응답의 attendanceReward를 넘기면
 *          값이 있을 때만 로컬 상태를 맞추고 보상 모달을 띄운다.
 *
 * @example
 * const { handleAttendanceReward } = useAttendanceReward();
 * useEffect(() => {
 *   handleAttendanceReward(exploreResponse.attendanceReward);
 * }, [exploreResponse]);
 */
export const useAttendanceReward = () => {
  const showRewardModal = useShowRewardModal();
  const hideModal = useHideModal();
  const { addPoints, setPoints } = usePointStore();
  const { addExperience } = useExperienceStore();

  const handleAttendanceReward = useCallback(
    async (reward: EarnedReward | null | undefined) => {
      // 1. 보상이 없거나(이미 출석/서버 처리 실패) 이미 안내한 보상이면 무시
      if (!reward || handledAttendanceRewards.has(reward)) {
        return;
      }
      handledAttendanceRewards.add(reward);

      // TODO(API): 서버 응답 확인 필요 — attendanceReward의 필드 구성(earnedExp 포함 여부)과
      //            위클리 출석 보상이 합산돼서 오는지 확인할 것.
      //            필드가 없으면 데일리 출석 기준값으로 대체한다.
      const earnedPoint = reward.earnedPoint ?? DAILY_ATTENDANCE_POINT;
      const earnedExp = reward.earnedExp ?? DAILY_ATTENDANCE_EXPERIENCE;

      // 2. 로컬 상태 동기화 (지급 자체는 서버가 이미 처리함)
      //    서버 최종 잔액이 있으면 그 값으로 맞추고, 없으면 획득량만큼 더한다
      if (typeof reward.totalPoint === 'number') {
        setPoints(reward.totalPoint);
      } else {
        addPoints(earnedPoint);
      }
      addExperience(earnedExp);

      // 캐릭터 탭 / "받은 내역 확인하기" 화면 진입 전 최신 정보를 미리 받아둠
      prefetchCharacterAfterReward();
      prefetchPointHistoryAfterReward();

      // 3. 위클리 출석 완료 여부 판정 (분석 이벤트를 데일리/위클리로 나눠 남기기 위함)
      const isWeeklyAttendanceComplete = await checkWeeklyAttendanceComplete(
        new Date(),
      );

      // 4. 레벨업 여부 임시 추정
      //    서버는 이미 경험치를 지급했으므로, 서버의 현재 경험치에서 이번 보상을 뺀
      //    "지급 전 경험치" 기준 레벨과 현재 레벨을 비교한다.
      // TODO(API): 서버 응답 확인 필요 — 출석 보상 응답에 레벨업 정보가 함께 오면
      //            이 클라이언트 추정을 제거하고 서버값을 사용할 것 (docs/LEVEL_UP_FLOW.md 참고).
      let isLevelUp = false;
      let newLevelData: (typeof levelList)[number] | undefined;
      let levelBefore: number | null = null;
      let levelAfter: number | null = null;
      if (earnedExp > 0) {
        try {
          const { currentLevel, currentExp, levelStandard } =
            await fetchCharacterData();
          levelBefore = currentLevel;
          if (levelStandard && levelStandard.length > 0) {
            const expBeforeReward = Math.max(0, currentExp - earnedExp);
            let standardBefore: (typeof levelStandard)[number] | null = null;
            // levelStandard는 오름차순 배열 → 역순 순회해 처음으로 >= exp를 만족하는 항목이 해당 레벨
            for (let i = levelStandard.length - 1; i >= 0; i--) {
              if (expBeforeReward >= levelStandard[i].exp) {
                standardBefore = levelStandard[i];
                break;
              }
            }
            const match = standardBefore?.characterLevel.match(/LEVEL_(\d+)/);
            const levelBeforeReward = match ? parseInt(match[1], 10) : null;
            if (levelBeforeReward && currentLevel > levelBeforeReward) {
              isLevelUp = true;
              levelBefore = levelBeforeReward;
              levelAfter = currentLevel;
              newLevelData = levelList.find(level => level.id === currentLevel);
            }
          }
        } catch (error) {
          // 추정 실패 시에는 레벨업이 아닌 것으로 간주하고 일반 출석 모달을 띄운다
          console.error('출석 레벨업 추정 실패:', error);
        }
      }

      // Mixpanel/Analytics: 출석 보상 팝업 노출
      const rewardProperties = {
        reward_type: 'xp_point',
        reward_source: 'daily_attendance',
        xp_amount: earnedExp,
        point_amount: earnedPoint,
        is_level_up: isLevelUp,
        modal_variant: isLevelUp ? 'split' : 'compact',
      };
      logEvent('reward_popup_view', rewardProperties);
      trackEvent('reward_popup_view', rewardProperties);

      // 위클리 출석도 같은 시점에 완료됐으면 별도 이벤트로 함께 기록
      // (팝업은 하나로 보여주지만, 분석 이벤트는 reward_source별로 남긴다)
      if (isWeeklyAttendanceComplete) {
        // TODO(API): 서버 응답 확인 필요 — attendanceReward가 데일리/위클리를 나눠서 주면
        //            아래 기준값 대신 서버 위클리 지급값을 사용할 것.
        const weeklyRewardProperties = {
          reward_type: 'xp_point',
          reward_source: 'weekly_attendance',
          xp_amount: WEEKLY_ATTENDANCE_EXPERIENCE,
          point_amount: WEEKLY_ATTENDANCE_POINT,
          is_level_up: isLevelUp,
          modal_variant: isLevelUp ? 'split' : 'compact',
        };
        logEvent('reward_popup_view', weeklyRewardProperties);
        trackEvent('reward_popup_view', weeklyRewardProperties);
      }

      /** 모달 "확인" 버튼 공통 분석 이벤트 */
      const trackConfirm = () => {
        const actionProperties = {
          reward_source: 'daily_attendance',
          action: 'confirm',
          is_level_up: isLevelUp,
          includes_weekly_reward: isWeeklyAttendanceComplete,
        };
        logEvent('reward_popup_action', actionProperties);
        trackEvent('reward_popup_action', actionProperties);
      };

      // 5-A. 레벨업 모달 (퀴즈 레벨업 RewardModal과 동일한 UI, 버튼은 "확인" 1개)
      if (isLevelUp && newLevelData) {
        const levelProperties = {
          level_before: levelBefore,
          level_after: levelAfter,
          reward_source: 'daily_attendance',
          level_result_source: 'client_estimate',
        };
        logEvent('level_up_popup_view', levelProperties);
        trackEvent('level_up_popup_view', levelProperties);

        showRewardModal({
          layout: 'split',
          imagePlacement: 'levelUp',
          // 레벨별 전용 레벨업 이미지 사용 (없으면 기존 캐릭터로 대체)
          image: (newLevelData.levelUpImage ?? newLevelData.character)(
            styles.levelUpCharacterImage,
          ),
          imageSize: styles.levelUpCharacterImage,
          closeOnBackdropPress: false,
          topContent: (
            <>
              <Text style={styles.levelUpCaptionText}>축하해요! 레벨 업!</Text>
              <Spacer num={6} />
              <Text style={styles.levelUpTitleText}>{newLevelData.title}</Text>
            </>
          ),
          bottomTopContent: (
            <Text style={styles.levelUpXpText}>+ {earnedExp} XP</Text>
          ),
          rewards: [
            { label: '출석', value: earnedExp, unit: 'XP' },
            { label: '포인트', value: earnedPoint, unit: 'P', tone: 'point' },
          ],
          primaryAction: {
            title: '확인',
            onPress: () => {
              trackConfirm();
              logEvent('level_up_popup_confirm', levelProperties);
              trackEvent('level_up_popup_confirm', levelProperties);
              hideModal();
            },
          },
        });
        return;
      }

      // 5-B. 일반 출석 보상 모달 (포인트·경험치 시안, 단일 흰 카드)
      showRewardModal({
        layout: 'compact',
        image: <Modal_IMG />,
        closeOnBackdropPress: false,
        topContent: (
          <Text style={styles.rewardModalTitleText}>
            포인트 &amp; 경험치 획득!
          </Text>
        ),
        rewards: [
          {
            label: '경험치',
            value: earnedExp,
            unit: 'XP',
            tone: 'experience',
          },
          { label: '포인트', value: earnedPoint, unit: 'P', tone: 'point' },
        ],
        primaryAction: {
          title: '확인',
          onPress: () => {
            trackConfirm();
            hideModal();
          },
        },
      });
    },
    [addExperience, addPoints, setPoints, showRewardModal, hideModal],
  );

  return { handleAttendanceReward };
};

// ──────────────────────────────────────────────
// 스타일
// ──────────────────────────────────────────────

// 출석 보상 모달 전용 스타일 — QuizScreen의 레벨업 RewardModal과 동일한 값
// (MissionScreen에서 출석 로직과 함께 이동)
const styles = StyleSheet.create({
  levelUpCaptionText: {
    ...Caption_14R,
    color: COLORS.gray800,
    textAlign: 'center',
  },
  rewardModalTitleText: {
    ...Heading_20EB_Round,
    color: COLORS.black,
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
