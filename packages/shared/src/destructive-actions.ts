import { TOTAL_BIBLE_CHAPTERS } from './bible-books.ts';
import { calculateBookProgress } from './progress.ts';
import type { CatalogMediaType } from './schemas.ts';

export const BIBLE_CLEAR_CONFIRM_THRESHOLD = 2;

export interface ActionImpactCopy {
  title: string;
  targetName: string;
  description: string;
  details: string[];
  confirmLabel: string;
  pendingLabel: string;
  cancelLabel: string;
  tone: 'destructive' | 'warning';
}

const CATALOG_MEDIA_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function shouldConfirmClearBibleBook(readChaptersCount: number): boolean {
  return Math.max(0, Math.trunc(readChaptersCount)) >= BIBLE_CLEAR_CONFIRM_THRESHOLD;
}

export function computeUnreadChapters(
  totalChapters: number,
  completedChapters: readonly number[],
): number[] {
  const safeTotal = Math.max(0, Math.trunc(totalChapters));
  if (safeTotal === 0) return [];

  const completedSet = new Set(completedChapters);
  const unread: number[] = [];
  for (let chapter = 1; chapter <= safeTotal; chapter += 1) {
    if (!completedSet.has(chapter)) {
      unread.push(chapter);
    }
  }
  return unread;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function extractApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (isRecord(error)) {
    const nested = error.error;
    if (isRecord(nested) && typeof nested.message === 'string') {
      const trimmed = nested.message.trim();
      if (trimmed.length > 0) return trimmed;
    }
    if (typeof error.message === 'string') {
      const trimmed = error.message.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }

  return fallback;
}

export function buildDeleteBiblePlanCopy(input: {
  name: string;
  completedCount: number;
  completedBooks: number;
  totalChapters?: number;
  isActive?: boolean;
  remainingActiveFallbackName?: string | null;
}): ActionImpactCopy {
  const totalChapters = input.totalChapters ?? TOTAL_BIBLE_CHAPTERS;
  const completedCount = Math.max(0, Math.trunc(input.completedCount));
  const completedBooks = Math.max(0, Math.trunc(input.completedBooks));
  const details: string[] = [];

  if (completedCount === 0) {
    details.push('Nenhum capítulo foi marcado neste plano até o momento.');
  } else {
    details.push(
      `Serão perdidos ${pluralize(completedCount, 'capítulo lido', 'capítulos lidos')} de ${totalChapters} (${pluralize(completedBooks, 'livro concluído', 'livros concluídos')}).`,
    );
  }

  details.push('O histórico diário de leitura deste plano também será removido.');

  if (input.isActive) {
    if (input.remainingActiveFallbackName) {
      details.push(
        `Este é o plano ativo no momento; "${input.remainingActiveFallbackName}" assumirá como plano ativo.`,
      );
    } else {
      details.push(
        'Este é o plano ativo no momento; sua conta ficará sem plano ativo até você criar ou restaurar outro.',
      );
    }
  }

  return {
    title: `Excluir plano "${input.name}"?`,
    targetName: input.name,
    description:
      completedCount > 0
        ? 'Esta ação é permanente e apaga todo o progresso e o histórico diário registrados neste plano.'
        : 'Esta ação é permanente e remove o plano e seu histórico da sua conta.',
    details,
    confirmLabel: 'Excluir plano',
    pendingLabel: 'Excluindo plano...',
    cancelLabel: 'Manter plano',
    tone: 'destructive',
  };
}

export function buildArchiveBiblePlanCopy(input: {
  name: string;
  completedCount: number;
  totalChapters?: number;
  isActive?: boolean;
  remainingActiveFallbackName?: string | null;
}): ActionImpactCopy {
  const totalChapters = input.totalChapters ?? TOTAL_BIBLE_CHAPTERS;
  const completedCount = Math.max(0, Math.trunc(input.completedCount));
  const details: string[] = [
    `Seu progresso (${completedCount} de ${totalChapters} capítulos) e o histórico diário serão preservados para consulta ou restauração.`,
  ];

  if (input.isActive) {
    if (input.remainingActiveFallbackName) {
      details.push(
        `Este é o plano ativo no momento; "${input.remainingActiveFallbackName}" passará a ser o plano ativo no painel.`,
      );
    } else {
      details.push(
        'Este é o plano ativo no momento; o painel ficará sem plano ativo até você restaurar ou criar outro.',
      );
    }
  }

  return {
    title: `Arquivar plano "${input.name}"?`,
    targetName: input.name,
    description:
      'O plano sairá da rotação ativa e ficará salvo como histórico, podendo ser restaurado a qualquer momento.',
    details,
    confirmLabel: 'Arquivar plano',
    pendingLabel: 'Arquivando...',
    cancelLabel: 'Manter ativo',
    tone: 'warning',
  };
}

export function buildClearBibleBookCopy(input: {
  bookName: string;
  readCount: number;
  totalChapters: number;
  planName?: string | null;
}): ActionImpactCopy {
  const readCount = Math.max(0, Math.trunc(input.readCount));
  const totalChapters = Math.max(0, Math.trunc(input.totalChapters));
  const details = [
    `Serão desmarcados ${pluralize(readCount, 'capítulo lido', 'capítulos lidos')} de ${totalChapters} em ${input.bookName}.`,
  ];

  if (input.planName && input.planName.trim().length > 0) {
    details.push(`Plano afetado: ${input.planName.trim()}.`);
  }

  details.push('Você poderá desfazer esta limpeza logo em seguida.');

  return {
    title: `Limpar leitura de ${input.bookName}?`,
    targetName: input.bookName,
    description: `Todos os ${pluralize(readCount, 'capítulo marcado', 'capítulos marcados')} neste livro voltarão ao estado não lido.`,
    details,
    confirmLabel: 'Limpar capítulos',
    pendingLabel: 'Limpando...',
    cancelLabel: 'Manter capítulos',
    tone: 'warning',
  };
}

export function buildDeleteBookCopy(input: {
  title: string;
  author: string;
  currentPage: number;
  totalPages: number;
  rating: number | null;
  hasNotes: boolean;
}): ActionImpactCopy {
  const progress = calculateBookProgress(input.currentPage, input.totalPages);
  const details = [
    `Autor: ${input.author}`,
    `Progresso salvo: Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%).`,
  ];

  if (input.rating !== null) {
    details.push(`Avaliação registrada: ${pluralize(input.rating, 'estrela', 'estrelas')}.`);
  }

  if (input.hasNotes) {
    details.push('Suas anotações deste livro também serão removidas.');
  }

  return {
    title: `Excluir "${input.title}"?`,
    targetName: input.title,
    description:
      'Esta ação é permanente e remove o livro e todo o histórico de leitura da sua estante.',
    details,
    confirmLabel: 'Excluir livro',
    pendingLabel: 'Excluindo livro...',
    cancelLabel: 'Manter livro',
    tone: 'destructive',
  };
}

export function buildDeleteMediaCopy(input: {
  title: string;
  type: CatalogMediaType;
  statusLabel: string;
  currentEpisode?: number | null;
  totalEpisodes?: number | null;
  rating: number | null;
  hasNotes: boolean;
}): ActionImpactCopy {
  const typeLabel = CATALOG_MEDIA_LABELS[input.type];
  const details = [`Tipo: ${typeLabel} · Status: ${input.statusLabel}.`];

  if (input.type === 'series' && input.totalEpisodes != null && input.totalEpisodes > 0) {
    const current = Math.max(0, Math.trunc(input.currentEpisode ?? 0));
    details.push(`Progresso salvo: Episódio ${current} de ${input.totalEpisodes}.`);
  }

  if (input.rating !== null) {
    details.push(`Avaliação registrada: ${pluralize(input.rating, 'estrela', 'estrelas')}.`);
  }

  if (input.hasNotes) {
    details.push('Suas anotações desta mídia também serão removidas.');
  }

  return {
    title: `Remover "${input.title}"?`,
    targetName: input.title,
    description: `Esta ação é permanente e remove este item (${typeLabel.toLowerCase()}) da sua lista pessoal.`,
    details,
    confirmLabel: 'Remover mídia',
    pendingLabel: 'Removendo...',
    cancelLabel: 'Manter mídia',
    tone: 'destructive',
  };
}

export function buildArchiveCollectionCopy(input: {
  name: string;
  itemCount: number;
}): ActionImpactCopy {
  const count = Math.max(0, Math.trunc(input.itemCount));
  const details = [
    count === 0
      ? 'Esta estante está vazia no momento.'
      : `Os ${pluralize(count, 'item associado permanecerá', 'itens associados permanecerão')} salvos e visíveis para consulta.`,
    'Estantes arquivadas não aceitam novos itens até serem restauradas.',
  ];

  return {
    title: `Arquivar estante "${input.name}"?`,
    targetName: input.name,
    description:
      'A estante sairá da lista ativa e ficará preservada em Arquivadas, podendo ser restaurada quando quiser.',
    details,
    confirmLabel: 'Arquivar estante',
    pendingLabel: 'Arquivando...',
    cancelLabel: 'Manter ativa',
    tone: 'warning',
  };
}

export function buildDeleteCollectionCopy(input: {
  name: string;
  itemCount: number;
  status?: 'active' | 'archived';
}): ActionImpactCopy {
  const count = Math.max(0, Math.trunc(input.itemCount));
  const details = [
    count === 0
      ? 'Nenhum item está associado a esta estante.'
      : `${pluralize(count, 'item associado será mantido', 'itens associados serão mantidos')} normalmente nas suas estantes de Livros e Mídias.`,
    'Apenas o agrupamento desta estante personalizada será removido.',
  ];

  if (input.status === 'archived') {
    details.push('Esta estante está arquivada no momento.');
  }

  return {
    title: `Excluir estante "${input.name}"?`,
    targetName: input.name,
    description:
      'Esta ação apaga a estante personalizada e desvincula seus membros, mas preserva todos os livros, filmes, séries e músicas na sua biblioteca.',
    details,
    confirmLabel: 'Excluir estante',
    pendingLabel: 'Excluindo estante...',
    cancelLabel: 'Manter estante',
    tone: 'destructive',
  };
}

export function buildDeleteReadingSessionCopy(input: {
  bookTitle: string;
  kindLabel: string;
  amount: number;
  loggedDate: string;
  fromPage: number;
  toPage: number;
  revertProgress: boolean;
}): ActionImpactCopy {
  const deltaLabel =
    input.amount === 0
      ? '0 pág. (troca de edição)'
      : `${input.amount > 0 ? `+${input.amount}` : input.amount} pág.`;

  const details = [
    `Livro: ${input.bookTitle}`,
    `Tipo: ${input.kindLabel} · Data: ${input.loggedDate} · Registro: pág. ${input.fromPage} → ${input.toPage} (${deltaLabel}).`,
    input.revertProgress
      ? `Se o livro ainda estiver na página ${input.toPage}, ele voltará para a página ${input.fromPage}.`
      : 'O histórico será removido mantendo a página atual do livro intacta.',
  ];

  return {
    title: `Remover registro de "${input.bookTitle}"?`,
    targetName: input.bookTitle,
    description:
      'Esta ação remove o registro da linha do tempo e atualiza os totais e gráficos do período.',
    details,
    confirmLabel: 'Remover registro',
    pendingLabel: 'Removendo...',
    cancelLabel: 'Manter registro',
    tone: 'destructive',
  };
}

export function buildDeleteAccountCopy(input: {
  email: string;
  booksCount: number;
  mediaCount: number;
  collectionsCount: number;
  readingSessionsCount: number;
  biblePlansCount: number;
}): ActionImpactCopy {
  const details = [
    `Conta: ${input.email || 'usuário autenticado'}`,
    `Serão apagados permanentemente ${pluralize(Math.max(0, Math.trunc(input.booksCount)), 'livro', 'livros')}, ${pluralize(Math.max(0, Math.trunc(input.mediaCount)), 'mídia', 'mídias')}, ${pluralize(Math.max(0, Math.trunc(input.collectionsCount)), 'estante', 'estantes')}, ${pluralize(Math.max(0, Math.trunc(input.readingSessionsCount)), 'sessão de leitura', 'sessões de leitura')} e ${pluralize(Math.max(0, Math.trunc(input.biblePlansCount)), 'plano bíblico', 'planos bíblicos')}.`,
    'O perfil, preferências, histórico de atividades e acesso Firebase serão removidos sem possibilidade de recuperação.',
  ];

  return {
    title: 'Excluir conta permanentemente?',
    targetName: input.email || 'sua conta',
    description:
      'Esta ação apaga todos os seus dados no servidor e encerra sua conta Bookself. Recomendamos exportar uma cópia em JSON antes de continuar.',
    details,
    confirmLabel: 'Excluir conta definitivamente',
    pendingLabel: 'Excluindo conta...',
    cancelLabel: 'Manter conta',
    tone: 'destructive',
  };
}
