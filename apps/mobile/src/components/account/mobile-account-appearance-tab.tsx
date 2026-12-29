import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  type ColorThemeId,
  DESIGN_TOKENS,
  type ThemeMode,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { AlertBanner, Badge, ProgressBar, SwitchField } from '../ui';

export const THEME_CARDS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  subtitle: string;
  icon: 'sunny-outline' | 'moon-outline' | 'phone-portrait-outline';
}> = [
  { value: 'light', label: 'Claro', subtitle: 'Luminoso', icon: 'sunny-outline' },
  { value: 'dark', label: 'Escuro', subtitle: 'Noturno', icon: 'moon-outline' },
  {
    value: 'system',
    label: 'Sistema',
    subtitle: 'Automático',
    icon: 'phone-portrait-outline',
  },
];

export function ThemeMiniPreview({
  mode,
  colorTheme = 'papel',
}: {
  mode: ThemeMode;
  colorTheme?: ColorThemeId;
}) {
  const light = COLOR_THEMES[colorTheme].colors.light;
  const dark = COLOR_THEMES[colorTheme].colors.dark;

  if (mode === 'light') {
    return (
      <View
        style={{
          height: 44,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: light.border,
          backgroundColor: light.background,
          padding: 6,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 10, borderRadius: 4, backgroundColor: light.success }} />
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: light.card }} />
          <View style={{ width: 12, height: 6, borderRadius: 3, backgroundColor: light.primary }} />
        </View>
      </View>
    );
  }
  if (mode === 'dark') {
    return (
      <View
        style={{
          height: 44,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: dark.border,
          backgroundColor: dark.background,
          padding: 6,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 10, borderRadius: 4, backgroundColor: dark.success }} />
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: dark.card }} />
          <View style={{ width: 12, height: 6, borderRadius: 3, backgroundColor: dark.primary }} />
        </View>
      </View>
    );
  }
  return (
    <View
      style={{
        height: 44,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: light.border,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: light.background,
          padding: 5,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 9, borderRadius: 3, backgroundColor: light.success }} />
        <View style={{ height: 5, width: 14, borderRadius: 2, backgroundColor: light.primary }} />
      </View>
      <View
        style={{
          flex: 1,
          backgroundColor: dark.background,
          padding: 5,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 9, borderRadius: 3, backgroundColor: dark.success }} />
        <View style={{ height: 5, width: 14, borderRadius: 2, backgroundColor: dark.primary }} />
      </View>
    </View>
  );
}

interface MobileAccountAppearanceTabProps {
  saving: boolean;
  notice: { tone: 'success' | 'warning'; message: string } | null;
  onSelectTheme: (nextMode: ThemeMode) => void;
  onToggleComfortableReading: (next: boolean) => void;
  onToggleShowHomeStreak: (next: boolean) => void;
}

export function MobileAccountAppearanceTab({
  saving,
  notice,
  onSelectTheme,
  onToggleComfortableReading,
  onToggleShowHomeStreak,
}: MobileAccountAppearanceTabProps) {
  const {
    mode,
    resolvedTheme,
    colorTheme,
    setColorTheme,
    colors,
    comfortableReading,
    showHomeStreak,
    scaleFont,
    scaleLineHeight,
  } = useMobileTheme();

  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 10 }}>
        <Text style={{ fontSize: scaleFont(13), fontWeight: '600', color: colors.foreground }}>
          Paleta de cores
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {COLOR_THEME_IDS.map((id) => {
            const meta = COLOR_THEMES[id];
            const active = colorTheme === id;
            const [bgSwatch, primarySwatch, highlightSwatch] = meta.swatches[resolvedTheme];
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`Paleta ${meta.label}: ${meta.description}`}
                accessibilityState={{ selected: active }}
                onPress={() => setColorTheme(id)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 40,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? colors.accent : colors.surfaceSubtle,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 9999,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: bgSwatch,
                    }}
                  />
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 9999,
                      backgroundColor: primarySwatch,
                    }}
                  />
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 9999,
                      backgroundColor: highlightSwatch,
                    }}
                  />
                </View>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: active ? '600' : '500',
                    color: active ? colors.accentForeground : colors.foreground,
                  }}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <Text style={{ fontSize: scaleFont(13), fontWeight: '600', color: colors.foreground }}>
          Modo de exibição
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {THEME_CARDS.map((opt) => {
            const active = mode === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityLabel={`Tema ${opt.label}: ${opt.subtitle}`}
                accessibilityState={{ selected: active }}
                disabled={saving}
                onPress={() => onSelectTheme(opt.value)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 92,
                  borderRadius: 14,
                  borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? colors.secondary : colors.surfaceSubtle,
                  padding: 10,
                  gap: 8,
                  opacity: saving ? 0.5 : pressed ? 0.78 : 1,
                })}
              >
                <View style={{ position: 'relative' }}>
                  <ThemeMiniPreview mode={opt.value} colorTheme={colorTheme} />
                  {active ? (
                    <View
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        backgroundColor: colors.card,
                        borderRadius: 9999,
                      }}
                    >
                      <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                    </View>
                  ) : null}
                </View>
                <View style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons
                      name={opt.icon}
                      size={12}
                      color={active ? colors.secondaryForeground : colors.mutedForeground}
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: active ? colors.secondaryForeground : colors.foreground,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 10, color: colors.mutedForeground }}>
                    {opt.subtitle}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View
        style={{
          gap: 10,
          borderRadius: 16,
          backgroundColor: colors.surfaceSubtle,
          padding: DESIGN_TOKENS.spacing.md,
        }}
      >
        <SwitchField
          label="Modo de leitura confortável (+15%)"
          checked={comfortableReading}
          disabled={saving}
          onCheckedChange={onToggleComfortableReading}
        />
        <View
          style={{
            borderRadius: 12,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            backgroundColor: colors.card,
            padding: 12,
            gap: 8,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text
              style={{
                fontSize: scaleFont(13),
                lineHeight: scaleLineHeight(19),
                fontWeight: '600',
                color: colors.foreground,
              }}
            >
              {comfortableReading ? 'Escala ampliada' : 'Escala padrão'}
            </Text>
            <Badge label={COLOR_THEMES[colorTheme].label} tone="secondary" />
          </View>
          <Text
            style={{
              fontSize: scaleFont(12),
              lineHeight: scaleLineHeight(18),
              color: colors.mutedForeground,
            }}
          >
            “Lâmpada para os meus pés é a tua palavra e luz para o meu caminho.” — Salmos 119:105
          </Text>
          <ProgressBar
            value={68}
            label="Prévia da barra de progresso"
            valueText="68%"
            tone="success"
            height={5}
          />
        </View>

        <View
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: colors.border,
            marginVertical: 2,
          }}
        />

        <SwitchField
          label="Exibir sequência no Início"
          checked={showHomeStreak}
          disabled={saving}
          onCheckedChange={onToggleShowHomeStreak}
        />
      </View>

      {notice ? <AlertBanner tone={notice.tone} message={notice.message} /> : null}
    </View>
  );
}
