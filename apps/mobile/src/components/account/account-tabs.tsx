import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type MobileAccountTabId = 'perfil' | 'aparencia' | 'lembretes' | 'dados' | 'seguranca';

const MOBILE_ACCOUNT_TABS: ReadonlyArray<{
  id: MobileAccountTabId;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
}> = [
  { id: 'perfil', label: 'Perfil', icon: 'person-outline' },
  { id: 'aparencia', label: 'Aparência', icon: 'color-palette-outline' },
  { id: 'lembretes', label: 'Lembretes', icon: 'notifications-outline' },
  { id: 'dados', label: 'Dados', icon: 'server-outline' },
  { id: 'seguranca', label: 'Segurança', icon: 'shield-checkmark-outline' },
];

export function AccountTabs({
  value,
  onChange,
  pendingCount = 0,
}: {
  value: MobileAccountTabId;
  onChange: (next: MobileAccountTabId) => void;
  pendingCount?: number;
}) {
  const { colors, scaleFont } = useMobileTheme();

  return (
    <View
      style={{
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel="Seções de conta e preferências"
        contentContainerStyle={{ gap: 4 }}
      >
        {MOBILE_ACCOUNT_TABS.map((tab) => {
          const active = value === tab.id;
          return (
            <Pressable
              key={tab.id}
              testID={`account-tab-${tab.id}`}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active }}
              onPress={() => onChange(tab.id)}
              style={{
                minHeight: 44,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderBottomWidth: 2,
                borderBottomColor: active ? colors.primary : 'transparent',
              }}
            >
              <Ionicons
                accessible={false}
                name={tab.icon}
                size={16}
                color={active ? colors.foreground : colors.mutedForeground}
              />
              <Text
                style={{
                  fontSize: scaleFont(13),
                  fontWeight: active ? '600' : '500',
                  color: active ? colors.foreground : colors.mutedForeground,
                }}
              >
                {tab.label}
              </Text>
              {tab.id === 'dados' && pendingCount > 0 ? (
                <View
                  style={{
                    minWidth: 18,
                    height: 18,
                    borderRadius: 9,
                    paddingHorizontal: 5,
                    backgroundColor: colors.warningSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '700',
                      color: colors.warningForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {pendingCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
