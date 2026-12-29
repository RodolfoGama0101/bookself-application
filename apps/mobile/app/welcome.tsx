import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useRef, useState } from 'react';
import {
  Image,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BOOKSELF_ICON from '../assets/icon.png';
import { Button } from '../src/components/ui';
import { useMobileAuth } from '../src/lib/auth-context';
import { markOnboardingSeen } from '../src/lib/onboarding';
import { resolveSafeTopInset } from '../src/lib/safe-area-helpers';
import { useMobileTheme } from '../src/lib/theme-provider';

interface OnboardingSlide {
  key: string;
  title: string;
  subtitle: string;
  renderPreview: () => ReactNode;
}

const MINI_HEATMAP_COLS = [
  [0, 1, 2, 0, 1, 3, 2],
  [1, 0, 3, 4, 2, 1, 0],
  [0, 2, 4, 3, 2, 4, 1],
  [2, 3, 1, 4, 4, 3, 2],
  [1, 2, 3, 4, 3, 4, 4],
  [3, 4, 4, 2, 4, 3, 4],
] as const;

export default function WelcomeScreen() {
  const router = useRouter();
  const { user } = useMobileAuth();
  const { colors, resolvedTheme, scaleFont, scaleLineHeight } = useMobileTheme();
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topInset = resolveSafeTopInset({
    insetsTop: insets.top,
    platformOs: Platform.OS,
    statusBarHeight: RNStatusBar.currentHeight,
  });
  const scrollRef = useRef<ScrollView | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pagerWidth, setPagerWidth] = useState(0);
  const isDark = resolvedTheme === 'dark';

  const slideWidth = pagerWidth > 0 ? pagerWidth : Math.min(windowWidth, 480);

  const heatmapStops = isDark
    ? [colors.muted, '#0e4429', '#006d32', '#26a641', '#39d353']
    : ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'];

  const slides: OnboardingSlide[] = [
    {
      key: 'library',
      title: 'Sua biblioteca, sem distrações',
      subtitle:
        'Livros, leitura da Bíblia, filmes e séries reunidos em um espaço sereno e feito para o seu bolso.',
      renderPreview: () => (
        <View style={styles.previewStage}>
          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: colors.feature,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Image
                source={BOOKSELF_ICON}
                style={{ width: 34, height: 34, borderRadius: 9 }}
                accessibilityIgnoresInvertColors
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 11, color: colors.featureMuted, fontWeight: '500' }}>
                  Lendo agora
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 15, color: colors.featureForeground, fontWeight: '700' }}
                >
                  O Peregrino
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '700',
                  color: colors.featureAccent,
                  fontVariant: ['tabular-nums'],
                }}
              >
                72%
              </Text>
            </View>

            <View
              style={{
                height: 6,
                borderRadius: 3,
                backgroundColor: 'rgba(255,255,255,0.14)',
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  height: '100%',
                  width: '72%',
                  borderRadius: 3,
                  backgroundColor: colors.featureAccent,
                }}
              />
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text
                style={{
                  fontSize: 11,
                  color: colors.featureMuted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                173 / 240 páginas
              </Text>
              <Text style={{ fontSize: 11, color: colors.featureAccent, fontWeight: '600' }}>
                +10 págs
              </Text>
            </View>
          </View>

          <View style={styles.chipPair}>
            <View
              style={[
                styles.miniStat,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Ionicons name="library-outline" size={16} color={colors.foreground} />
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: '700',
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                12 livros
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Na sua estante</Text>
            </View>

            <View
              style={[
                styles.miniStat,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Ionicons name="book-outline" size={16} color={colors.success} />
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: '700',
                  color: colors.success,
                  fontVariant: ['tabular-nums'],
                }}
              >
                42% Bíblia
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Em andamento</Text>
            </View>
          </View>
        </View>
      ),
    },
    {
      key: 'bible',
      title: 'Acompanhe a Bíblia no seu ritmo',
      subtitle:
        'Planos sequenciais, cronológicos ou livres com marcação rápida de capítulos e anotações de estudo.',
      renderPreview: () => (
        <View style={styles.previewStage}>
          <View
            style={[
              styles.surfaceCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
                  Salmos
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  3 cap./dia · Plano anual
                </Text>
              </View>
              <View
                style={{
                  borderRadius: 9999,
                  backgroundColor: colors.successSubtle,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: colors.successForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  70%
                </Text>
              </View>
            </View>

            <View
              style={{
                height: 6,
                borderRadius: 3,
                backgroundColor: colors.muted,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  height: '100%',
                  width: '70%',
                  borderRadius: 3,
                  backgroundColor: colors.success,
                }}
              />
            </View>

            <View style={{ gap: 8 }}>
              {(
                [
                  [1, 2, 3, 4, 5],
                  [6, 7, 8, 9, 10],
                ] as const
              ).map((row, rowIndex) => (
                <View key={rowIndex} style={{ flexDirection: 'row', gap: 8 }}>
                  {row.map((ch) => {
                    const isDone = ch <= 7;
                    const isToday = ch === 8;
                    return (
                      <View
                        key={ch}
                        style={{
                          flex: 1,
                          aspectRatio: 1,
                          borderRadius: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isDone ? colors.successSubtle : colors.surfaceSubtle,
                          borderWidth: isToday ? 2 : StyleSheet.hairlineWidth,
                          borderColor: isToday
                            ? colors.foreground
                            : isDone
                              ? colors.success
                              : colors.border,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '700',
                            color: isDone ? colors.successForeground : colors.foreground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {ch}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: colors.success,
                  }}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Lido</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    borderWidth: 1.5,
                    borderColor: colors.foreground,
                  }}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Hoje</Text>
              </View>
            </View>
          </View>
        </View>
      ),
    },
    {
      key: 'focus',
      title: 'Transforme leitura em hábito',
      subtitle:
        'Use o cronômetro de foco, defina metas pessoais e acompanhe sua constância ao longo do ano.',
      renderPreview: () => (
        <View style={styles.previewStage}>
          <View
            style={[
              styles.surfaceCard,
              { backgroundColor: colors.card, borderColor: colors.border, alignItems: 'center' },
            ]}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                borderRadius: 9999,
                backgroundColor: colors.surfaceSubtle,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Ionicons name="timer-outline" size={14} color={colors.foreground} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: colors.mutedForeground }}>
                Pomodoro 25m
              </Text>
            </View>

            <Text
              style={{
                fontSize: 44,
                lineHeight: 50,
                fontWeight: '700',
                letterSpacing: -1,
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              25:00
            </Text>

            <View
              style={{
                width: '100%',
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
                paddingTop: 12,
                gap: 10,
                alignItems: 'center',
              }}
            >
              <View style={{ flexDirection: 'row', gap: 5 }}>
                {MINI_HEATMAP_COLS.map((col, ci) => (
                  <View key={ci} style={{ gap: 5 }}>
                    {col.slice(0, 4).map((lvl, ri) => (
                      <View
                        key={ri}
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 3,
                          backgroundColor: heatmapStops[lvl] ?? colors.muted,
                        }}
                      />
                    ))}
                  </View>
                ))}
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  borderRadius: 9999,
                  backgroundColor: colors.successSubtle,
                  paddingHorizontal: 12,
                  paddingVertical: 5,
                }}
              >
                <Ionicons name="flame" size={14} color={colors.success} />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: colors.successForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  14 dias seguidos
                </Text>
              </View>
            </View>
          </View>
        </View>
      ),
    },
    {
      key: 'collections',
      title: 'Organize e compartilhe com privacidade',
      subtitle:
        'Monte coleções temáticas, rankings anuais e conecte familiares apenas por convite.',
      renderPreview: () => (
        <View style={styles.previewStage}>
          <View
            style={[
              styles.surfaceCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View
                style={{
                  width: 78,
                  height: 78,
                  borderRadius: 14,
                  backgroundColor: colors.surfaceSubtle,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  padding: 4,
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 4,
                }}
              >
                <View
                  style={{
                    width: '47%',
                    height: '47%',
                    borderRadius: 6,
                    backgroundColor: colors.feature,
                  }}
                />
                <View
                  style={{
                    width: '47%',
                    height: '47%',
                    borderRadius: 6,
                    backgroundColor: colors.success,
                    opacity: 0.85,
                  }}
                />
                <View
                  style={{
                    width: '47%',
                    height: '47%',
                    borderRadius: 6,
                    backgroundColor: colors.info,
                    opacity: 0.8,
                  }}
                />
                <View
                  style={{
                    width: '47%',
                    height: '47%',
                    borderRadius: 6,
                    backgroundColor: colors.warning,
                    opacity: 0.8,
                  }}
                />
              </View>

              <View style={{ flex: 1, gap: 6 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
                  Favoritos 2026
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Livros, filmes e séries
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    alignSelf: 'flex-start',
                    borderRadius: 9999,
                    backgroundColor: colors.secondary,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                  }}
                >
                  <Ionicons name="trophy" size={12} color={colors.warning} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.foreground }}>
                    Top #1 do ano
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                borderRadius: 12,
                backgroundColor: colors.surfaceSubtle,
                paddingHorizontal: 12,
                paddingVertical: 10,
              }}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: colors.infoSubtle,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="people-outline" size={16} color={colors.info} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Família por convite
                </Text>
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                  Sem perfis públicos nem feed
                </Text>
              </View>
              <Ionicons name="lock-closed-outline" size={15} color={colors.mutedForeground} />
            </View>
          </View>
        </View>
      ),
    },
  ];

  const isLastSlide = activeIndex === slides.length - 1;

  async function finishOnboarding() {
    await markOnboardingSeen();
    if (user) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)' as unknown as Href);
      }
    } else {
      router.replace('/auth' as unknown as Href);
    }
  }

  function goToSlide(index: number) {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    setActiveIndex(clamped);
    scrollRef.current?.scrollTo({ x: clamped * slideWidth, animated: true });
  }

  function handleMomentumEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const offsetX = event.nativeEvent.contentOffset.x;
    const nextIndex = Math.round(offsetX / slideWidth);
    if (nextIndex >= 0 && nextIndex < slides.length) {
      setActiveIndex(nextIndex);
    }
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: topInset,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 480,
          alignSelf: 'center',
        }}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image
              source={BOOKSELF_ICON}
              style={{ width: 28, height: 28, borderRadius: 7 }}
              accessibilityIgnoresInvertColors
            />
            <Text
              style={{
                fontSize: 16,
                fontWeight: '700',
                letterSpacing: -0.3,
                color: colors.foreground,
              }}
            >
              Bookself
            </Text>
          </View>

          {!isLastSlide ? (
            <Button
              testID="onboarding-skip"
              label="Pular"
              variant="ghost"
              size="sm"
              onPress={() => void finishOnboarding()}
            />
          ) : (
            <View style={{ width: 60 }} />
          )}
        </View>

        {/* Pager */}
        <View
          style={{ flex: 1, width: '100%' }}
          onLayout={(event) => {
            const nextWidth = Math.round(event.nativeEvent.layout.width);
            if (nextWidth > 0 && nextWidth !== pagerWidth) {
              setPagerWidth(nextWidth);
            }
          }}
        >
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            snapToInterval={slideWidth}
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handleMomentumEnd}
            onScrollEndDrag={handleMomentumEnd}
            scrollEventThrottle={16}
            style={{ flex: 1 }}
            contentContainerStyle={{ alignItems: 'center' }}
          >
            {slides.map((slide) => (
              <View
                key={slide.key}
                style={{
                  width: slideWidth,
                  flexShrink: 0,
                  flexGrow: 0,
                  justifyContent: 'center',
                  paddingHorizontal: 24,
                  paddingVertical: 12,
                  gap: 28,
                }}
              >
                {slide.renderPreview()}

                <View style={{ gap: 10, alignItems: 'center' }}>
                  <Text
                    accessibilityRole="header"
                    style={{
                      fontSize: scaleFont(25),
                      lineHeight: scaleLineHeight(31),
                      fontWeight: '700',
                      letterSpacing: -0.5,
                      color: colors.foreground,
                      textAlign: 'center',
                    }}
                  >
                    {slide.title}
                  </Text>
                  <Text
                    style={{
                      fontSize: scaleFont(15),
                      lineHeight: scaleLineHeight(22),
                      color: colors.mutedForeground,
                      textAlign: 'center',
                      maxWidth: 320,
                    }}
                  >
                    {slide.subtitle}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* Footer controls */}
        <View style={styles.footer}>
          {/* Page indicators */}
          <View style={styles.dotsRow} accessibilityRole="tablist" accessibilityLabel="Etapas">
            {slides.map((slide, idx) => {
              const active = idx === activeIndex;
              return (
                <Pressable
                  key={slide.key}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Ir para apresentação ${idx + 1} de ${slides.length}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => goToSlide(idx)}
                  style={{
                    width: active ? 24 : 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: active ? colors.primary : colors.border,
                  }}
                />
              );
            })}
          </View>

          <Button
            testID={isLastSlide ? 'onboarding-finish' : 'onboarding-next'}
            label={isLastSlide ? 'Começar agora' : 'Continuar'}
            icon={isLastSlide ? undefined : 'arrow-forward'}
            size="md"
            fullWidth
            onPress={() => {
              if (isLastSlide) {
                void finishOnboarding();
              } else {
                goToSlide(activeIndex + 1);
              }
            }}
          />

          <Text
            style={{
              fontSize: 12,
              color: colors.mutedForeground,
              textAlign: 'center',
              minHeight: 16,
            }}
          >
            {isLastSlide ? 'Sincronizado na nuvem · funciona offline' : ''}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 8,
    minHeight: 52,
  },
  previewStage: {
    width: '100%',
    maxWidth: 320,
    alignSelf: 'center',
    gap: 12,
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 14,
  },
  surfaceCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 14,
  },
  chipPair: {
    flexDirection: 'row',
    gap: 10,
  },
  miniStat: {
    flex: 1,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 4,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 16,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 16,
  },
});
