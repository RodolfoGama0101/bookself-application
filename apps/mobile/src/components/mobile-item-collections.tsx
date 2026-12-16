import { extractApiErrorMessage, isPendingEntityId, type MediaType } from '@bookself/shared';
import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Badge, Button, FilterChip } from './ui';
import { useBookselfMobile } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';

export function MobileItemCollections({
  itemId,
  itemTitle,
  itemType,
  collectionIds,
  closedLabel = 'Estantes',
  openLabel = 'Fechar estantes',
  onBanner,
}: {
  itemId: string;
  itemTitle: string;
  itemType: MediaType;
  collectionIds: readonly string[];
  closedLabel?: string;
  openLabel?: string;
  onBanner?: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}) {
  const router = useRouter();
  const { collections, addItemToCollection, removeItemFromCollection } = useBookselfMobile();
  const { colors } = useMobileTheme();
  const [open, setOpen] = useState(false);
  const [busyColId, setBusyColId] = useState<string | null>(null);

  const pendingItem = isPendingEntityId(itemId);
  const colMap = new Map(collections.map((c) => [c.id, c]));
  const assigned = collectionIds
    .map((id) => colMap.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const eligible = collections.filter(
    (c) =>
      c.status === 'active' && (c.allowedTypes.length === 0 || c.allowedTypes.includes(itemType)),
  );

  async function handleToggle(colId: string, colName: string, isMember: boolean) {
    if (busyColId || pendingItem) return;
    setBusyColId(colId);
    try {
      if (isMember) {
        await removeItemFromCollection(colId, itemId);
        onBanner?.({
          tone: 'success',
          message: `"${itemTitle}" removido da estante "${colName}".`,
        });
      } else {
        await addItemToCollection(colId, itemId);
        onBanner?.({
          tone: 'success',
          message: `"${itemTitle}" adicionado à estante "${colName}".`,
        });
      }
    } catch (err) {
      onBanner?.({
        tone: 'destructive',
        message: extractApiErrorMessage(err, 'Não foi possível atualizar a estante.'),
      });
    } finally {
      setBusyColId(null);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {assigned.map((col) => (
          <Badge key={col.id} label={col.name} tone="info" />
        ))}
        <Button
          label={open ? openLabel : closedLabel}
          variant="outline"
          icon="layers-outline"
          disabled={pendingItem}
          onPress={() => setOpen((prev) => !prev)}
        />
      </View>

      {pendingItem ? (
        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
          Aguardando sincronização para associar a estantes.
        </Text>
      ) : null}

      {open && !pendingItem ? (
        <View
          style={{
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceSubtle,
            padding: 10,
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
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
              Estantes deste item
            </Text>
            <Button
              label="Gerenciar"
              variant="ghost"
              onPress={() => router.push('/collections' as unknown as Href)}
            />
          </View>
          {eligible.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Nenhuma estante ativa compatível. Crie uma em Gerenciar estantes.
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {eligible.map((col) => {
                const isMember = collectionIds.includes(col.id);
                const busy = busyColId === col.id;
                return (
                  <FilterChip
                    key={col.id}
                    label={busy ? 'Salvando...' : col.name}
                    icon={isMember ? 'checkmark' : 'add'}
                    active={isMember}
                    onPress={() => void handleToggle(col.id, col.name, isMember)}
                  />
                );
              })}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}
