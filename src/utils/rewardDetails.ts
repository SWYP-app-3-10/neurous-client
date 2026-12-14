/**
 * 학습 보상 내역 변환 유틸 (rewardDetails.ts)
 *
 * 서버가 내려주는 학습 보상의 항목별 내역(reward.details)을
 * 보상 모달(RewardModal)의 배지(RewardChip) 목록으로 바꿔준다.
 * 글 상세 / 퀴즈 / 설정(DEV 미리보기) 화면이 같은 규칙으로 배지를 그리도록 한곳에 모아뒀다.
 *
 * 배지 규칙:
 *   - details 항목 하나 = 배지 하나 (서버가 내려준 순서 그대로)
 *   - 라벨은 시안의 짧은 문구를 type별로 매핑하고, 매핑에 없는 type은 서버 message로 대체
 *   - 값은 경험치(exp)만 표시하고, 경험치가 0인 항목은 배지를 만들지 않음
 */
import type { RewardChip } from '../components/RewardModal';
import type { RewardDetail, RewardDetailType } from '../api/missionApi';

/**
 * 보상 항목 type → 배지 라벨 매핑 (시안 기준 짧은 문구)
 *
 * 퀴즈 정답/오답은 배지에서 구분하지 않고 둘 다 "퀴즈"로 표시한다.
 */
export const REWARD_DETAIL_LABELS: Partial<Record<RewardDetailType, string>> = {
  READ_THE_CONTENT: '글 읽기',
  QUIZ_ANSWERS: '퀴즈',
  QUIZ_CHALLENGE: '퀴즈',
  ATTENDANCE_COMPLETED_TODAY: '데일리 출석',
  ATTENDANCE_COMPLETED_THIS_WEEK: '위클리 출석',
  MISSION_ACCOMPLISHED_TODAY: '미션 완료',
  MISSION_ALL_ACCOMPLISHED_TODAY: '미션 모두 완료',
};

/**
 * 보상 항목 하나의 배지 라벨을 구한다.
 *
 * @param detail 보상 항목
 * @returns      매핑된 짧은 라벨 (없으면 서버 message)
 */
export const getRewardDetailLabel = (detail: RewardDetail): string =>
  REWARD_DETAIL_LABELS[detail.type] ?? detail.message;

/**
 * 보상 항목별 내역을 보상 모달 배지 목록으로 변환한다.
 *
 * @param details 서버 reward.details (보상이 없으면 null/undefined 가능)
 * @returns       경험치 배지 목록 (예: [{ label: '글 읽기', value: 15, unit: 'XP' }])
 *
 * @example
 * toRewardChips([
 *   { type: 'QUIZ_ANSWERS', message: '퀴즈를 맞혔어요', point: 30, exp: 10 },
 *   { type: 'ATTENDANCE_COMPLETED_TODAY', message: '오늘 출석을 완료했어요', point: 10, exp: 5 },
 * ]);
 * // → [{ label: '퀴즈', value: 10, unit: 'XP' }, { label: '데일리 출석', value: 5, unit: 'XP' }]
 */
export const toRewardChips = (
  details: RewardDetail[] | null | undefined,
): RewardChip[] =>
  (details ?? [])
    .filter(detail => detail.exp > 0)
    .map(detail => ({
      label: getRewardDetailLabel(detail),
      value: detail.exp,
      unit: 'XP' as const,
    }));

/**
 * 보상 항목 type → 분석 이벤트 reward_source 매핑 (출석·미션 보상만)
 *
 * 보상 모달은 하나로 보여주지만, 분석 이벤트(reward_popup_view)는 보상 출처별로 따로 남기기 위해 사용한다.
 * 글 읽기/퀴즈 보상은 각 화면이 기본 이벤트의 reward_source(article_read, quiz_correct 등)로 기록하므로 제외한다.
 */
const EXTRA_REWARD_SOURCES: Partial<Record<RewardDetailType, string>> = {
  ATTENDANCE_COMPLETED_TODAY: 'daily_attendance',
  ATTENDANCE_COMPLETED_THIS_WEEK: 'weekly_attendance',
  MISSION_ACCOMPLISHED_TODAY: 'mission_complete',
  MISSION_ALL_ACCOMPLISHED_TODAY: 'all_mission_complete',
};

/**
 * 출석·미션 보상 항목을 분석 이벤트용 속성 목록으로 변환한다.
 *
 * @param details 서버 reward.details
 * @returns       [{ reward_source, xp_amount, point_amount }] (출석·미션 항목이 없으면 빈 배열)
 *
 * @example
 * getExtraRewardEventProperties(reward.details).forEach(properties => {
 *   logEvent('reward_popup_view', { ...baseProperties, ...properties });
 * });
 */
export const getExtraRewardEventProperties = (
  details: RewardDetail[] | null | undefined,
): { reward_source: string; xp_amount: number; point_amount: number }[] =>
  (details ?? []).flatMap(detail => {
    const rewardSource = EXTRA_REWARD_SOURCES[detail.type];
    return rewardSource
      ? [
          {
            reward_source: rewardSource,
            xp_amount: detail.exp,
            point_amount: detail.point,
          },
        ]
      : [];
  });
