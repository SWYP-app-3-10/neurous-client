// PointCriteriaScreen.tsx
/**
 * 경험치/포인트 기준 확인 화면
 *
 * 상단 "포인트 & 경험치란?" 설명과, 행동별 경험치/포인트 획득 기준 목록을 보여준다.
 *
 * 데이터 출처:
 *   - 수치(XP/P)와 설명 문구는 서버 보상 기준표(GET /api/characters/standards/reward)를 사용한다.
 *   - 줄 라벨은 이 화면 전용의 짧은 문구("데일리 출석 시" 등)를 클라이언트에서 type별로 매핑한다.
 *     (서버 item 문구 "오늘 출석을 완료했어요" 등은 받은 내역 화면용이라 여기서는 쓰지 않음)
 *   - 서버 값을 받지 못하면(로딩/에러/누락) config/rewards.ts 기본값과 기존 설명 문구로 대체한다.
 */
import React, { memo, useEffect, useMemo } from 'react';
import { ScrollView, View, Text, StyleSheet, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// 공통 디자인 시스템 (색/스케일/라운드/타이포)
import { COLORS, BORDER_RADIUS, scaleWidth } from '../../../../styles/global';
import {
  Body_16SB,
  Heading_24EB_Round,
  Heading_18EB_Round,
  Heading_18B,
  Caption_14R,
} from '../../../../styles/typography';

import XpIcon from '../../../../assets/png/coin_xp.png';
import PtIcon from '../../../../assets/png/coin_p.png';
import { logScreenView } from '../../../../services/analyticsService';
import { useCharacterReward } from '../../../../hooks/useCharacter';
import type {
  RewardDescription,
  RewardStandard,
  RewardStandardType,
} from '../../../../api/characterApi';
import { DEFAULT_REWARDS_CONFIG } from '../../../../config/rewards';

// ──────────────────────────────────────────────
// 기준 목록 구성
// ──────────────────────────────────────────────

/**
 * 기준 목록 한 줄 데이터
 * - label: 조건 설명 (이 화면 전용 짧은 문구)
 * - xp: 지급 경험치 (표시용 문자열, 없으면 빈 문자열)
 * - p: 지급 포인트 (표시용 문자열, 없으면 빈 문자열)
 */
type CriteriaRow = { label: string; xp: string; p: string };

/**
 * 기준 목록 줄 정의 (배열 순서 = 화면 표시 순서)
 *
 * - types: 이 줄에 해당하는 서버 type 목록. 첫 번째가 학습 보상 기준 이름이고,
 *          기준표 API가 아직 이전 이름으로 내려줄 수 있어 이전 이름도 함께 둔다.
 * - label: 이 화면 전용 짧은 라벨
 */
const CRITERIA_ROW_LABELS: { types: RewardStandardType[]; label: string }[] = [
  { types: ['MISSION_ACCOMPLISHED_TODAY'], label: '미션 달성 시' },
  { types: ['MISSION_ALL_ACCOMPLISHED_TODAY'], label: '미션 모두 달성 시' },
  { types: ['READ_THE_CONTENT', 'READ_CONTENT'], label: '글 읽기 시' },
  { types: ['QUIZ_ANSWERS', 'QUIZ_CORRECT'], label: '퀴즈 정답 시' },
  { types: ['QUIZ_CHALLENGE', 'QUIZ_WRONG'], label: '퀴즈 오답 시' },
  {
    types: ['ATTENDANCE_COMPLETED_TODAY', 'ATTENDANCE_TODAY'],
    label: '데일리 출석 시',
  },
  {
    types: ['ATTENDANCE_COMPLETED_THIS_WEEK', 'ATTENDANCE_WEEK'],
    label: '위클리 출석 시',
  },
  { types: ['WATCH_AD'], label: '광고 시청 시' },
];

/**
 * 서버 기준표를 받지 못했을 때 사용할 기본 기준 (config/rewards.ts 기본값 기반)
 */
const DEFAULT_REWARD_STANDARDS: RewardStandard[] = [
  {
    type: 'MISSION_ACCOMPLISHED_TODAY',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.missionPoint,
    exp: DEFAULT_REWARDS_CONFIG.missionExperience,
  },
  {
    type: 'MISSION_ALL_ACCOMPLISHED_TODAY',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.allMissionPoint,
    exp: DEFAULT_REWARDS_CONFIG.allMissionExperience,
  },
  {
    type: 'ATTENDANCE_COMPLETED_TODAY',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.dailyAttendancePoint,
    exp: DEFAULT_REWARDS_CONFIG.dailyAttendanceExperience,
  },
  {
    type: 'ATTENDANCE_COMPLETED_THIS_WEEK',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.weeklyAttendancePoint,
    exp: DEFAULT_REWARDS_CONFIG.weeklyAttendanceExperience,
  },
  {
    type: 'READ_THE_CONTENT',
    item: '',
    point: 0,
    exp: DEFAULT_REWARDS_CONFIG.articleReadExperience,
  },
  {
    type: 'QUIZ_ANSWERS',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.quizCorrectPoint,
    exp: DEFAULT_REWARDS_CONFIG.quizCorrectExperience,
  },
  {
    type: 'QUIZ_CHALLENGE',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.quizIncorrectPoint,
    exp: DEFAULT_REWARDS_CONFIG.quizIncorrectExperience,
  },
  {
    type: 'WATCH_AD',
    item: '',
    point: DEFAULT_REWARDS_CONFIG.adRewardPoints,
    exp: 0,
  },
];

/** 상단 설명 기본 문구 (서버 descriptions를 받지 못했을 때 사용) */
const DEFAULT_XP_DESCRIPTION = '경험치를 모아 캐릭터 레벨을 올릴 수 있어요';
const DEFAULT_POINT_DESCRIPTION =
  '포인트를 사용해 더 많은 글을 읽을 수 있어요\n' +
  `글 한 편당 ${DEFAULT_REWARDS_CONFIG.articleReadPointCost}포인트가 필요해요`;

/** 0보다 큰 값만 "N XP" / "N P" 배지 문자열로 변환 (0이면 배지 숨김) */
const formatXp = (exp: number) => (exp > 0 ? `${exp} XP` : '');
const formatPoint = (point: number) => (point > 0 ? `${point} P` : '');

/**
 * 서버 기준표를 화면 표시용 줄 목록으로 변환한다.
 *
 * - 순서: CRITERIA_ROW_LABELS 순서
 * - 서버 배열에 특정 type이 빠져 있으면 기본값으로 채워 줄이 사라지지 않게 한다.
 * - 매핑에 없는 새 type이 오면 서버 item 문구를 라벨로 써서 맨 뒤에 붙인다.
 */
const buildCriteriaRows = (standards: RewardStandard[]): CriteriaRow[] => {
  const serverByType = new Map(standards.map(s => [s.type, s]));
  const defaultByType = new Map(DEFAULT_REWARD_STANDARDS.map(s => [s.type, s]));
  // 매핑된 모든 type (이전 이름 포함) — 새 type 판별용
  const knownTypes = new Set(CRITERIA_ROW_LABELS.flatMap(row => row.types));

  const rows: CriteriaRow[] = [];

  CRITERIA_ROW_LABELS.forEach(({ types, label }) => {
    // 서버 값 중 이 줄의 type(이전 이름 포함)과 맞는 첫 항목 → 없으면 기본값
    const standard =
      types.map(type => serverByType.get(type)).find(Boolean) ??
      defaultByType.get(types[0]);
    if (standard) {
      rows.push({
        label,
        xp: formatXp(standard.exp),
        p: formatPoint(standard.point),
      });
    }
  });

  standards
    .filter(s => !knownTypes.has(s.type))
    .forEach(s => {
      rows.push({
        label: s.item,
        xp: formatXp(s.exp),
        p: formatPoint(s.point),
      });
    });

  return rows;
};

/**
 * 서버 descriptions에서 보상 종류("경험치"/"포인트")에 해당하는 설명 문구를 찾는다.
 *
 * TODO(API): 서버 응답 확인 필요 — rewardType 실제 값이 "경험치"/"포인트"인지 확인할 것.
 */
const findDescription = (
  descriptions: RewardDescription[] | undefined,
  rewardType: string,
  fallback: string,
) =>
  descriptions?.find(d => d.rewardType === rewardType)?.description || fallback;

type RowItemProps = {
  label: string;
  xp?: string;
  p?: string;
};

/**
 * RowItem (각 줄이 개별 카드)
 * - 리스트를 row마다 카드(라운드/보더/배경)로 분리해서 렌더링
 * - 오른쪽에 XP/P pill 배지(값이 있을 때만) 표시
 */
const RowItem = memo(({ label, xp, p }: RowItemProps) => {
  return (
    <View style={styles.rowCard}>
      {/* 좌측: 조건 라벨 */}
      <Text style={styles.rowLabel}>{label}</Text>

      {/* 우측: 보상 배지 */}
      <View style={styles.badges}>
        {!!xp && (
          <View style={styles.xpPill}>
            <Text style={styles.pillTextXp}>{xp}</Text>
          </View>
        )}
        {!!p && (
          <View style={styles.ptPill}>
            <Text style={styles.pillTextPt}>{p}</Text>
          </View>
        )}
      </View>
    </View>
  );
});
RowItem.displayName = 'RowItem';

type InfoItemProps = {
  title: string;
  titleStyle: object;
  description: string;
  iconType?: 'XP' | 'PT';
};

const InfoItem = memo(
  ({ title, titleStyle, description, iconType }: InfoItemProps) => {
    return (
      <View style={styles.infoBlock}>
        {/* 아이콘 + 타이틀(한 줄 세트) */}
        <View style={styles.infoHead}>
          {iconType === 'XP' ? (
            <Image
              source={XpIcon}
              resizeMode="contain"
              style={styles.coinIcon}
            />
          ) : (
            <Image
              source={PtIcon}
              resizeMode="contain"
              style={styles.coinIcon}
            />
          )}

          <Text style={[styles.infoTitleBase, titleStyle]}>{title}</Text>
        </View>

        {/* 설명 */}
        <Text style={styles.infoDescSeparated}>{description}</Text>
      </View>
    );
  },
);
InfoItem.displayName = 'InfoItem';

const PointCriteriaScreen = () => {
  const { bottom: bottomInset } = useSafeAreaInsets();
  useEffect(() => {
    logScreenView('ConfirmStandard_Xp_P', undefined, true);
  }, []);

  // 서버 보상 기준표 조회 (로딩/실패 시에는 기본값으로 화면을 그림)
  const { data: rewardData } = useCharacterReward();

  /** 기준 목록 (서버 값이 비어 있으면 기본 기준 사용) */
  const rows = useMemo(
    () =>
      buildCriteriaRows(
        rewardData?.rewards?.length
          ? rewardData.rewards
          : DEFAULT_REWARD_STANDARDS,
      ),
    [rewardData?.rewards],
  );

  /** 상단 설명 문구 (서버 descriptions 우선, 없으면 기본 문구) */
  const xpDescription = findDescription(
    rewardData?.descriptions,
    '경험치',
    DEFAULT_XP_DESCRIPTION,
  );
  const pointDescription = findDescription(
    rewardData?.descriptions,
    '포인트',
    DEFAULT_POINT_DESCRIPTION,
  );
  return (
    <ScrollView
      style={styles.scroll} // 스크롤 컨테이너
      contentContainerStyle={[
        styles.content,
        { paddingBottom: scaleWidth(48) + bottomInset },
      ]} // 세로 여백
      showsVerticalScrollIndicator={false} // 스크롤바 숨김
    >
      {/* 섹션 1: 제목 */}
      <Text style={styles.title}>포인트 & 경험치란?</Text>

      {/* 섹션 1: 개념 설명 카드 */}
      <View style={styles.infoCard}>
        {/* 경험치 블록 (아이콘+타이틀 세트 / 설명 분리) */}
        <InfoItem
          title="경험치"
          titleStyle={styles.infoTitleXp}
          description={xpDescription}
          iconType="XP"
        />

        <View style={styles.infoDivider} />

        {/* 포인트 블록 (아이콘+타이틀 세트 / 설명 분리) */}
        <InfoItem
          title="포인트"
          titleStyle={styles.infoTitlePt}
          description={pointDescription}
          iconType="PT"
        />
      </View>

      {/* 섹션 2: 제목 */}
      <Text style={styles.subTitle}>
        경험치와 포인트는 이렇게 모을 수 있어요!
      </Text>

      {/* 섹션 2: 기준 리스트 (각 row 개별 카드 + gap) */}
      <View style={styles.list}>
        {rows.map(item => (
          <RowItem
            key={item.label}
            label={item.label}
            xp={item.xp}
            p={item.p}
          />
        ))}
      </View>
    </ScrollView>
  );
};

export default PointCriteriaScreen;

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: scaleWidth(24), // 하단 스크롤 여백(부모 paddingHorizontal 사용 중)
  },
  h1: {
    ...Heading_24EB_Round, // 섹션 타이틀 타이포
    color: COLORS.black, // 타이틀 색상
    marginBottom: scaleWidth(10), // 타이틀 아래 간격
  },
  // 스크롤 컨테이너
  scroll: {
    flex: 1,
    marginHorizontal: scaleWidth(20),
  },
  content: {
    // 탭바 <-> "포인트 경험치란?" 간격
    paddingTop: scaleWidth(40),
  },
  // 화면 메인 타이틀
  title: {
    ...Heading_18EB_Round,
    color: COLORS.black,
    marginBottom: scaleWidth(24),
  },

  // 섹션 서브 타이틀
  subTitle: {
    ...Heading_18EB_Round,
    color: COLORS.black,
    marginBottom: scaleWidth(24),
  },
  // 상단 개념 설명 카드
  infoCard: {
    borderRadius: BORDER_RADIUS[16],
    borderWidth: scaleWidth(1),
    borderColor: COLORS.gray300,
    padding: scaleWidth(20),
    backgroundColor: COLORS.white,
    marginBottom: scaleWidth(40),
  },

  // 경험치/포인트 블록
  infoBlock: {},

  // 아이콘 + 타이틀 행
  infoHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleWidth(12),
  },

  // 개념 타이틀 공통
  infoTitleBase: {
    ...Heading_18B,
  },

  // 경험치 타이틀
  infoTitleXp: {
    color: COLORS.blue[6],
  },

  // 포인트 타이틀
  infoTitlePt: {
    color: COLORS.yellow.medium,
  },

  // 개념 설명 텍스트
  infoDescSeparated: {
    ...Caption_14R,
    color: COLORS.gray800,
    lineHeight: scaleWidth(23),
    marginTop: scaleWidth(16),
  },

  // 카드 내부 구분선
  infoDivider: {
    height: scaleWidth(1),
    backgroundColor: COLORS.gray300,
    marginVertical: scaleWidth(24),
  },

  // 기준 리스트 컨테이너
  list: {
    gap: scaleWidth(16),
  },

  // 기준 리스트 카드
  rowCard: {
    height: scaleWidth(72),
    borderRadius: BORDER_RADIUS[16],
    borderWidth: scaleWidth(1),
    borderColor: COLORS.gray300,
    backgroundColor: COLORS.white,
    paddingHorizontal: scaleWidth(20),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  // 기준 라벨 텍스트
  rowLabel: {
    ...Body_16SB,
    color: COLORS.black,
  },

  // 보상 배지 영역
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleWidth(6),
  },

  // XP 배지
  xpPill: {
    paddingHorizontal: scaleWidth(8),
    paddingVertical: scaleWidth(4),
    borderRadius: BORDER_RADIUS[30],
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.blue[5],
  },

  // 포인트 배지
  ptPill: {
    paddingHorizontal: scaleWidth(8),
    paddingVertical: scaleWidth(4),
    borderRadius: BORDER_RADIUS[30],
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.yellow[1],
  },

  // XP 배지 텍스트
  pillTextXp: {
    ...Body_16SB,
    color: COLORS.blue[6],
  },

  // 포인트 배지 텍스트
  pillTextPt: {
    ...Body_16SB,
    color: COLORS.yellow.medium,
  },
  coinIcon: {
    width: scaleWidth(44),
    height: scaleWidth(44),
  },
});
