export type AccountTabId = 'perfil' | 'aparencia' | 'lembretes' | 'dados' | 'seguranca';

export interface AccountTabItem {
  id: AccountTabId;
  label: string;
}

export const ACCOUNT_TAB_ITEMS: ReadonlyArray<AccountTabItem> = [
  { id: 'perfil', label: 'Perfil' },
  { id: 'aparencia', label: 'Aparência' },
  { id: 'lembretes', label: 'Lembretes' },
  { id: 'dados', label: 'Dados' },
  { id: 'seguranca', label: 'Segurança' },
];

const VALID_ACCOUNT_TABS = new Set<AccountTabId>(ACCOUNT_TAB_ITEMS.map((item) => item.id));

export function parseAccountTab(raw: string | null | undefined): AccountTabId {
  if (!raw) return 'perfil';
  const normalized = raw.trim().toLowerCase() as AccountTabId;
  return VALID_ACCOUNT_TABS.has(normalized) ? normalized : 'perfil';
}
