'use client';

import { type BibleBook, type Testament, TOTAL_BIBLE_BOOKS } from '@bookself/shared';
import { Check, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

export type BibleTestamentFilter = 'ALL' | Testament;

interface DivisionGroup {
  testament: Testament;
  division: string;
  books: BibleBook[];
}

interface BibleBookListProps {
  selectedBook: BibleBook | undefined;
  selectedBookRead: number;
  mobileOpen: boolean;
  onToggleMobileOpen: () => void;
  filter: BibleTestamentFilter;
  onFilterChange: (filter: BibleTestamentFilter) => void;
  search: string;
  onSearchChange: (search: string) => void;
  filteredBooksCount: number;
  divisionGroups: DivisionGroup[];
  completedMap: Record<string, number[]>;
  onSelectBook: (bookCode: string) => void;
}

export function BibleBookList({
  selectedBook,
  selectedBookRead,
  mobileOpen,
  onToggleMobileOpen,
  filter,
  onFilterChange,
  search,
  onSearchChange,
  filteredBooksCount,
  divisionGroups,
  completedMap,
  onSelectBook,
}: BibleBookListProps) {
  return (
    <div className="lg:relative lg:col-span-4 lg:min-h-[680px]">
      <Card className="flex flex-col overflow-hidden lg:absolute lg:inset-0">
        {selectedBook ? (
          <div className="lg:hidden">
            <Button
              type="button"
              variant="ghost"
              size="bare"
              aria-expanded={mobileOpen}
              aria-controls="bible-book-browser-panel"
              onClick={onToggleMobileOpen}
              className={cn(
                'flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle',
                mobileOpen && 'border-b border-border',
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="font-metric inline-flex h-8 w-10 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-xs font-medium text-muted-foreground">
                  {selectedBook.abbrPt}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {selectedBook.namePt}
                  </p>
                  <p className="font-metric truncate text-xs text-muted-foreground">
                    {selectedBook.division} · {selectedBookRead}/{selectedBook.chapters} cap.
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground">
                <span>{mobileOpen ? 'Fechar' : 'Trocar livro'}</span>
                {mobileOpen ? (
                  <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </span>
            </Button>
          </div>
        ) : null}

        <div
          id="bible-book-browser-panel"
          className={cn(
            'flex flex-col lg:flex lg:min-h-0 lg:flex-1',
            mobileOpen ? 'flex' : 'hidden',
          )}
        >
          <div className="space-y-2.5 border-b border-border p-3.5">
            <ToggleGroup
              type="single"
              aria-label="Filtrar livros por testamento"
              value={filter}
              onValueChange={(value) => {
                if (value) onFilterChange(value as BibleTestamentFilter);
              }}
              className="grid w-full grid-cols-3 gap-1 rounded-lg bg-surface-subtle p-1"
            >
              {(
                [
                  { key: 'ALL', label: 'Todos (66)' },
                  { key: 'OT', label: 'AT (39)' },
                  { key: 'NT', label: 'NT (27)' },
                ] as const
              ).map((tab) => (
                <ToggleGroupItem
                  key={tab.key}
                  value={tab.key}
                  className="font-metric h-9 w-full rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-foreground data-[state=on]:ring-0 lg:h-8"
                >
                  {tab.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="bible-book-search"
                type="text"
                aria-label="Buscar livro, sigla ou divisão da Bíblia"
                placeholder="Buscar livro (ex: Sl, Salmos)..."
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                className={cn(
                  'h-10 bg-card pl-9 text-base sm:text-sm lg:h-9',
                  search ? 'pr-9' : '',
                )}
              />
              {search ? (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Limpar busca de livros"
                  className="absolute right-0.5 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => onSearchChange('')}
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>

            {search.trim() || filter !== 'ALL' ? (
              <p className="font-metric text-xs text-muted-foreground">
                {filteredBooksCount} de {TOTAL_BIBLE_BOOKS} livros
              </p>
            ) : null}
          </div>

          {divisionGroups.length === 0 ? (
            <div className="space-y-2 p-6 text-center">
              <p className="text-sm font-medium text-foreground">Nenhum livro encontrado</p>
              <p className="text-xs text-muted-foreground">
                Tente outro nome, sigla ou visualize todos os livros.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onSearchChange('');
                  onFilterChange('ALL');
                }}
              >
                Limpar filtros
              </Button>
            </div>
          ) : (
            <div className="scrollbar-thin max-h-[55vh] flex-1 overflow-y-auto overscroll-contain lg:max-h-none">
              <div>
                {divisionGroups.map((group) => (
                  <div key={`${group.testament}-${group.division}`}>
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface-subtle px-3.5 py-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {group.division}
                      </span>
                      <span className="font-metric text-xs text-muted-foreground">
                        {group.books.length}
                      </span>
                    </div>

                    <div className="space-y-0.5 p-2">
                      {group.books.map((book) => {
                        const readCount = (completedMap[book.code] ?? []).length;
                        const isSelected = selectedBook?.code === book.code;
                        const isDone = readCount === book.chapters;

                        return (
                          <Button
                            variant="ghost"
                            size="bare"
                            key={book.code}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => onSelectBook(book.code)}
                            className={cn(
                              'flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors lg:min-h-9 lg:py-1.5',
                              isSelected
                                ? 'bg-secondary font-medium text-foreground'
                                : 'font-normal text-foreground hover:bg-surface-subtle',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-metric w-8 shrink-0 text-[11px] text-muted-foreground">
                                {book.abbrPt}
                              </span>
                              <span className="truncate text-sm">{book.namePt}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="font-metric text-xs text-muted-foreground">
                                {readCount}/{book.chapters}
                              </span>
                              {isDone ? (
                                <Check
                                  aria-label="Livro concluído"
                                  className="h-3.5 w-3.5 text-success"
                                />
                              ) : null}
                            </div>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
