import type { components } from '@bookself/api-client';
import type { CreateBookInput } from '@bookself/shared';
import { Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { SyncStatusCard } from '../sync-status-card';
import { AlertBanner, Button, Card, InputField, SettingsRow, SettingsSection } from '../ui';

type AccountExport = components['schemas']['AccountExport'];

export interface ParsedMobileCsvRow {
  lineNumber: number;
  book?: CreateBookInput;
  error?: string;
}

interface MobileAccountDataTabProps {
  exportingJson: boolean;
  exportingCsv: boolean;
  exportError: string | null;
  lastExportSummary: {
    schemaVersion: string;
    counts: AccountExport['counts'];
  } | null;
  lastCsvSummary: {
    filename: string;
    booksCount: number;
    mediaCount: number;
  } | null;
  jsonImportSummary: string | null;
  csvImportOpen: boolean;
  csvImportText: string;
  csvParsedRows: ParsedMobileCsvRow[];
  csvImportError: string | null;
  csvImportReport: string | null;
  csvImporting: boolean;
  onExportJson: () => void;
  onExportCsv: () => void;
  onOpenJsonImport: () => void;
  onToggleCsvImport: () => void;
  onChangeCsvImportText: (text: string) => void;
  onPickCsvFile: () => void;
  onAnalyzeCsv: () => void;
  onConfirmCsvImport: () => void;
}

export function MobileAccountDataTab({
  exportingJson,
  exportingCsv,
  exportError,
  lastExportSummary,
  lastCsvSummary,
  jsonImportSummary,
  csvImportOpen,
  csvImportText,
  csvParsedRows,
  csvImportError,
  csvImportReport,
  csvImporting,
  onExportJson,
  onExportCsv,
  onOpenJsonImport,
  onToggleCsvImport,
  onChangeCsvImportText,
  onPickCsvFile,
  onAnalyzeCsv,
  onConfirmCsvImport,
}: MobileAccountDataTabProps) {
  const { colors } = useMobileTheme();

  return (
    <View style={{ gap: 14 }}>
      <SyncStatusCard />

      <SettingsSection title="Portabilidade de dados">
        <SettingsRow
          icon="download-outline"
          title={exportingJson ? 'Gerando exportação JSON...' : 'Exportar conta completa (JSON)'}
          subtitle="Livros, mídias, estantes, sessões e planos bíblicos"
          disabled={exportingJson}
          onPress={onExportJson}
        />
        <SettingsRow
          icon="document-text-outline"
          iconTone="success"
          title={exportingCsv ? 'Gerando planilha CSV...' : 'Exportar biblioteca (CSV)'}
          subtitle="Planilha compatível com Excel, Sheets e reimportação"
          disabled={exportingCsv}
          onPress={onExportCsv}
        />
        <SettingsRow
          icon="sparkles-outline"
          title="Importar lista em JSON"
          subtitle="Cole livros, filmes ou séries e busque automaticamente no catálogo"
          onPress={onOpenJsonImport}
        />
        <SettingsRow
          icon="cloud-upload-outline"
          title="Importar livros por CSV"
          subtitle="Cole linhas CSV com título, autor, páginas e ISBN"
          isLast
          onPress={onToggleCsvImport}
        />
      </SettingsSection>

      {exportError ? <AlertBanner tone="error" message={exportError} /> : null}
      {lastExportSummary ? (
        <AlertBanner
          tone="success"
          title={`Exportação JSON v${lastExportSummary.schemaVersion}`}
          message={`${lastExportSummary.counts.books} livros, ${lastExportSummary.counts.mediaItems} mídias, ${lastExportSummary.counts.collections} estantes, ${lastExportSummary.counts.readingSessions} sessões e ${lastExportSummary.counts.biblePlans} planos.`}
        />
      ) : null}
      {lastCsvSummary ? (
        <AlertBanner
          tone="success"
          title={lastCsvSummary.filename}
          message={`${lastCsvSummary.booksCount} livros e ${lastCsvSummary.mediaCount} mídias exportados em CSV.`}
        />
      ) : null}

      {jsonImportSummary ? (
        <AlertBanner tone="success" title="Importação JSON concluída" message={jsonImportSummary} />
      ) : null}
      {csvImportOpen ? (
        <Card style={{ gap: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
            Importar livros via CSV
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
            Cole o conteúdo CSV com cabeçalho (colunas titulo, autor, paginas e opcionalmente isbn)
            até 50 livros por vez.
          </Text>

          <InputField
            label="Conteúdo CSV"
            placeholder={'titulo,autor,paginas,isbn\nO Peregrino,John Bunyan,240,9788538300000'}
            value={csvImportText}
            onChangeText={onChangeCsvImportText}
            multiline
          />

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              label="Selecionar arquivo .csv"
              variant="outline"
              icon="document-outline"
              disabled={csvImporting}
              onPress={onPickCsvFile}
            />
            <Button
              label="Analisar CSV"
              variant="outline"
              icon="search-outline"
              disabled={csvImporting || !csvImportText.trim()}
              onPress={onAnalyzeCsv}
            />
            {csvParsedRows.some((r) => r.book) ? (
              <Button
                label={csvImporting ? 'Importando...' : 'Importar livros válidos'}
                icon="cloud-upload-outline"
                disabled={csvImporting}
                onPress={onConfirmCsvImport}
              />
            ) : null}
          </View>

          {csvParsedRows.length > 0 ? (
            <View style={{ gap: 6 }}>
              {csvParsedRows.slice(0, 8).map((row) => (
                <View
                  key={row.lineNumber}
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                    padding: 10,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                    Linha {row.lineNumber}:{' '}
                    {row.book
                      ? `${row.book.title} · ${row.book.author} (${row.book.totalPages}p)`
                      : row.error}
                  </Text>
                </View>
              ))}
              {csvParsedRows.length > 8 ? (
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                  +{csvParsedRows.length - 8} linha(s) prontas para revisão.
                </Text>
              ) : null}
            </View>
          ) : null}

          {csvImportError ? <AlertBanner tone="error" message={csvImportError} /> : null}
          {csvImportReport ? <AlertBanner tone="success" message={csvImportReport} /> : null}
        </Card>
      ) : null}
    </View>
  );
}
