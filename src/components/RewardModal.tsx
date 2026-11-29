/**
 * 보상 모달 (RewardModal.tsx)
 *
 * 글 읽기 경험치 획득, 퀴즈 완료/레벨업 등 보상 지급 시 공통으로 쓰는 2단 카드형 모달.
 * 카드 상단(연보라 배경)엔 상황별 안내 문구, 하단(흰 배경)엔 리워드 칩과 액션 버튼이 들어간다.
 * 모달 종류별로 내용이 달라서 topContent/bottomTopContent를 외부에서 조립해 넘기는 방식으로 만들었다.
 */
import React, { ReactNode } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  TouchableWithoutFeedback,
} from 'react-native';
import { COLORS, scaleWidth, BORDER_RADIUS } from '../styles/global';
import { Heading_16B, Caption_14R } from '../styles/typography';
import Button from './Button';
import Spacer from './Spacer';

export interface RewardChip {
  /** 칩에 표시할 라벨 (예: "글 읽기") */
  label: string;
  /** 실제로 지급된 값만 넘긴다 — 지급되지 않은 항목은 배열에 아예 포함하지 않는다 */
  value: number;
  /** XP/P처럼 값 뒤에 붙는 단위. 없으면 기존 출처형 칩으로 표시한다. */
  unit?: 'XP' | 'P';
  /** 일반 보상 모달에서 경험치/포인트를 색으로 구분한다. */
  tone?: 'neutral' | 'experience' | 'point';
}

export interface RewardModalAction {
  title: string;
  onPress: () => void;
}

export interface RewardModalProps {
  visible: boolean;
  onClose?: () => void;
  closeOnBackdropPress?: boolean;
  /** compact: 사진 3의 단일 흰 카드, split: 사진 2·4의 2단 카드 */
  layout?: 'compact' | 'split';
  /** 폭죽과 레벨업 캐릭터는 카드에 걸치는 높이가 달라 별도 기준을 사용한다. */
  imagePlacement?: 'reward' | 'levelUp';

  /** 카드 위로 떠 있는 캐릭터/트로피 이미지 */
  image: ReactNode;
  imageSize?: { width: number; height: number };
  imageTopOffset?: number;

  /** 상단 연보라 블록 안에 들어갈 콘텐츠 (모달 종류별로 다르게 조립해서 전달) */
  topContent: ReactNode;
  /** 하단 흰 블록에서 리워드 칩 "위"에 들어가는 선택적 콘텐츠 (레벨업 모달의 "+25 XP" 등) */
  bottomTopContent?: ReactNode;
  /** 실제 지급된 보상만 담은 리워드 칩 목록 */
  rewards: RewardChip[];
  /** 버튼 영역 맨 위(주 버튼 바로 위)에 들어가는 선택적 안내 콘텐츠 (예: "추천 글을 다 읽었어요!") */
  actionsTopContent?: ReactNode;

  primaryAction: RewardModalAction;
  secondaryAction?: RewardModalAction;
  dismissAction?: RewardModalAction;
}

const RewardModal: React.FC<RewardModalProps> = ({
  visible,
  onClose,
  closeOnBackdropPress = false,
  layout = 'split',
  imagePlacement = 'reward',
  image,
  // 기본값은 경험치 폭죽 이미지 크기 (Figma 기준 259.46x152.62)
  imageSize = { width: scaleWidth(259.46), height: scaleWidth(152.62) },
  imageTopOffset,
  topContent,
  bottomTopContent,
  rewards,
  actionsTopContent,
  primaryAction,
  secondaryAction,
  dismissAction,
}) => {
  // 이미지 top 위치 기본값 (카드 상단 기준, 음수 = 카드 위로 올라옴)
  // - 레벨업: Figma -68은 카드 안쪽 겹침이라 68 - 이미지 높이(164) = -96
  // - 폭죽 + 단일 흰 카드(compact): Figma 기준 카드 위로 81 → -81
  // - 폭죽 + 2단 카드(split): Figma -80은 카드 안쪽 겹침이라 80 - 152.62 = -72.62
  const defaultImageTopOffset =
    imagePlacement === 'levelUp'
      ? scaleWidth(-96)
      : layout === 'compact'
        ? scaleWidth(-81)
        : scaleWidth(-72.62);
  const resolvedImageTopOffset = imageTopOffset ?? defaultImageTopOffset;

  const handleOverlayPress = () => {
    // closeOnBackdropPress가 false면 배경 클릭해도 닫지 않음
    if (closeOnBackdropPress) {
      onClose?.();
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={closeOnBackdropPress ? onClose : undefined}
    >
      <Pressable style={styles.overlay} onPress={handleOverlayPress}>
        <TouchableWithoutFeedback onPress={() => {}}>
          <View style={styles.wrapper}>
            {/* 카드 위로 떠 있는 캐릭터/트로피 이미지 */}
            <View
              style={[
                styles.imageContainer,
                imageSize,
                { top: resolvedImageTopOffset },
              ]}
            >
              {image}
            </View>

            <View
              style={[styles.card, layout === 'compact' && styles.compactCard]}
            >
              {/* 상단 연보라 블록 */}
              <View
                style={[
                  styles.topBlock,
                  layout === 'compact' && styles.compactTopBlock,
                ]}
              >
                {topContent}
              </View>

              {/* 하단 흰 블록: (선택) 상단 텍스트 + 리워드 칩 + 액션 버튼 */}
              <View
                style={[
                  styles.bottomBlock,
                  layout === 'compact' && styles.compactBottomBlock,
                ]}
              >
                {bottomTopContent && (
                  <>
                    {bottomTopContent}
                    <Spacer num={4} />
                  </>
                )}

                <View style={styles.chipRow}>
                  {rewards.map(reward => (
                    <View
                      key={`${reward.label}-${reward.unit ?? 'source'}`}
                      style={[
                        styles.chip,
                        reward.tone === 'experience' && styles.experienceChip,
                        reward.tone === 'point' && styles.pointChip,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          reward.tone === 'experience' &&
                            styles.experienceChipText,
                          reward.tone === 'point' && styles.pointChipText,
                        ]}
                      >
                        {reward.label} {reward.tone ? '' : '+'}
                        {reward.value}
                        {reward.unit ? ` ${reward.unit}` : ''}
                      </Text>
                    </View>
                  ))}
                </View>

                <Spacer num={20} />

                <View style={styles.buttonGroup}>
                  {/* (선택) 버튼 위 안내 콘텐츠 — 버튼 사이와 같은 간격(14)으로 배치 */}
                  {actionsTopContent && (
                    <>
                      {actionsTopContent}
                      <Spacer num={14} />
                    </>
                  )}

                  <Button
                    variant="primary"
                    title={primaryAction.title}
                    onPress={primaryAction.onPress}
                    style={styles.actionButton}
                    textStyle={styles.actionButtonText}
                  />

                  {secondaryAction && (
                    <>
                      <Spacer num={14} />
                      <Button
                        variant="outline"
                        title={secondaryAction.title}
                        onPress={secondaryAction.onPress}
                        style={[styles.actionButton, styles.moreQuizButton]}
                        textStyle={styles.moreQuizButtonText}
                      />
                    </>
                  )}

                  {dismissAction && (
                    <>
                      <Spacer num={14} />
                      <Button
                        variant="ghost"
                        title={dismissAction.title}
                        onPress={dismissAction.onPress}
                        style={styles.dismissButton}
                        textStyle={styles.dismissButtonText}
                      />
                    </>
                  )}
                </View>
              </View>
            </View>
          </View>
        </TouchableWithoutFeedback>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageContainer: {
    position: 'absolute',
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: scaleWidth(312),
    borderRadius: BORDER_RADIUS[20],
    // 위/아래 블록의 배경색이 카드 모서리 둥글기를 벗어나 삐져나오지 않도록 클리핑
    overflow: 'hidden',
  },
  compactCard: {
    backgroundColor: COLORS.white,
  },
  topBlock: {
    width: '100%',
    backgroundColor: COLORS.puple[3],
    paddingTop: scaleWidth(76),
    paddingBottom: scaleWidth(16),
    alignItems: 'center',
  },
  compactTopBlock: {
    backgroundColor: COLORS.white,
    paddingTop: scaleWidth(84),
    paddingBottom: scaleWidth(16),
  },
  bottomBlock: {
    width: '100%',
    backgroundColor: COLORS.white,
    paddingHorizontal: scaleWidth(20),
    paddingTop: scaleWidth(16),
    paddingBottom: scaleWidth(28),
    alignItems: 'center',
  },
  compactBottomBlock: {
    paddingTop: 0,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: scaleWidth(8),
  },
  chip: {
    paddingVertical: scaleWidth(4),
    paddingHorizontal: scaleWidth(10),
    borderRadius: BORDER_RADIUS[99],
    backgroundColor: COLORS.gray100,
  },
  chipText: {
    ...Caption_14R,
    color: COLORS.gray700,
  },
  experienceChip: {
    backgroundColor: COLORS.blue[3],
  },
  experienceChipText: {
    color: COLORS.blue[6],
  },
  pointChip: {
    backgroundColor: COLORS.yellow[1],
  },
  pointChipText: {
    color: COLORS.yellow.medium,
  },
  buttonGroup: {
    width: '100%',
  },
  // Button 기본 height(scaleWidth(63))가 고정돼 있으면 paddingVertical이 시각적으로 반영되지 않아
  // height를 'auto'로 풀어준다 (원문 기사 확인하기 버튼과 동일한 이유)
  actionButton: {
    width: '100%',
    height: 'auto',
    paddingVertical: scaleWidth(12),
  },
  /** "퀴즈 풀고 더 얻기" — Button의 outline 기본값(보라 보더+굵은 보라 텍스트)은
      "다음 글 보기"와 비슷하게 튀어 보여서, 시안처럼 톤을 낮춘 회색 보조 버튼으로 오버라이드 */
  actionButtonText: {
    ...Heading_16B,
  },
  moreQuizButton: {
    borderColor: COLORS.gray300,
  },
  moreQuizButtonText: {
    ...Heading_16B,
    color: COLORS.gray700,
  },
  dismissButton: {
    width: '100%',
    height: scaleWidth(24),
  },
  dismissButtonText: {
    ...Caption_14R,
    color: COLORS.gray700,
  },
});

export default RewardModal;
