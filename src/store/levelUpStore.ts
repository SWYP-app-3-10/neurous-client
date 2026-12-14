/**
 * 레벨업 감지 전역 Store (levelUpStore.ts)
 *
 * 보상을 지급하는 화면(퀴즈 제출 등)이 API 응답에서 레벨업 정보를 받으면 이 store에 기록해둔다.
 * 각 화면은 자신의 경험치 획득 모달(RewardModal)을 띄우기 직전에 이 store를 확인해서,
 * 레벨업이면 폭죽 UI 대신 레벨업 UI (캐릭터 이미지 + "축하해요! 레벨 업!")로 바꿔서 보여준다.
 * 리워드 칩/버튼 구성과 동작은 레벨업 여부와 무관하게 그대로 유지된다.
 *
 * 퀴즈 제출(submitQuiz) 응답의 reward.levelUp을 기록하는 데 사용한다.
 * (글 읽기 레벨업은 글 상세 화면이 응답을 받아 같은 화면 모달에서 바로 보여주므로 이 store를 거치지 않는다)
 */
import { create } from 'zustand';

/** 레벨업 발생 시 모달에 필요한 최소 정보 */
export interface PendingLevelUpInfo {
  /** 새 레벨 코드 (예: "LEVEL_3") — 숫자만 추출해 로컬 levelList 조회에 사용 */
  levelCode: string;
  /** 이전 레벨 코드 (예: "LEVEL_2") — 분석 이벤트의 level_before에 사용 (두 단계 이상 오를 수 있음) */
  previousLevelCode?: string;
  /** 새 레벨 캐릭터 이름 (서버 표기 — 로컬 levelList 조회 실패 시 폴백용) */
  characterName: string;
}

interface LevelUpStore {
  /** 아직 화면에 보여주지 않은 레벨업 정보. 없으면 null. */
  pendingLevelUp: PendingLevelUpInfo | null;

  /** 보상 API 응답에 레벨업 정보가 있을 때 기록한다. */
  setPendingLevelUp: (info: PendingLevelUpInfo) => void;

  /** 레벨업 모달에 반영한 뒤 소비 처리(초기화)한다. */
  clearPendingLevelUp: () => void;
}

export const useLevelUpStore = create<LevelUpStore>(set => ({
  pendingLevelUp: null,

  setPendingLevelUp: info => {
    try {
      set({ pendingLevelUp: info });
    } catch (error) {
      console.error('레벨업 정보 저장 실패:', error);
    }
  },

  clearPendingLevelUp: () => {
    try {
      set({ pendingLevelUp: null });
    } catch (error) {
      console.error('레벨업 정보 초기화 실패:', error);
    }
  },
}));
