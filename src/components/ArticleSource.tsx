/**
 * 기사 출처 표기 컴포넌트 (ArticleSource.tsx)
 *
 * 글 본문 하단에 원문 기사의 출처(언론사명)를 표시한다.
 * 글 상세(ArticleDetailScreen)와 다시 읽기(ReadArticleDetailScreen) 화면에서 함께 사용한다.
 *
 * 레이아웃 (Figma 기준):
 *   출처              ← 라벨
 *   연합뉴스          ← 언론사명 (길면 여러 줄로 줄바꿈)
 *   - 라벨과 언론사명 사이 간격 2, 좌우 여백 20
 *   - 두 텍스트 모두 Caption_14R, gray600
 *
 * 서버가 출처를 내려주지 않으면(null/빈 문자열) 아무것도 그리지 않는다.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { COLORS, scaleWidth } from '../styles/global';
import { Caption_14R } from '../styles/typography';

interface ArticleSourceProps {
  /** 출처 언론사명 (예: "연합뉴스"). 없으면 컴포넌트를 렌더링하지 않음 */
  source?: string | null;
}

const ArticleSource: React.FC<ArticleSourceProps> = ({ source }) => {
  // 앞뒤 공백만 있는 값도 출처가 없는 것으로 처리
  const trimmedSource = source?.trim();
  if (!trimmedSource) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.text}>출처</Text>
      <Text style={styles.text}>{trimmedSource}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: scaleWidth(20),
    gap: scaleWidth(2),
  },
  text: {
    ...Caption_14R,
    color: COLORS.gray600,
  },
});

export default ArticleSource;
