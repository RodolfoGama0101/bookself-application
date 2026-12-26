import type { components } from '@bookself/api-client';
import type { CreateBookInput } from '@bookself/shared';
import { StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { SyncStatusCard } from '../sync-status-card';
import { AlertBanner, Button, InputField, SettingsRow } from '../ui';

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

      <View
        style={{
          borderRadius: 16,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          backgroundColor: colors.surfaceSubtle,
          overflow: 'hidden',
        }}
      >
        <SettingsRow
          icon="download-outline"
          title={exportingJson ? 'Gerando JSON...' : 'Exportar conta (JSON)'}
          subtitle="Livros, mídias, estantes, sessões e Bíblia"
          disabled={exportingJson}
          onPress={onExportJson}
        />
        <SettingsRow
          icon="document-text-outline"
          iconTone="success"
          title={exportingCsv ? 'Gerando CSV...' : 'Exportar biblioteca (CSV)'}
          subtitle="Compatível com Excel e Sheets"
          disabled={exportingCsv}
          onPress={onExportCsv}
        />
        <SettingsRow
          icon="sparkles-outline"
          title="Importar lista em JSON"
          subtitle="Cole livros, filmes ou séries"
          onPress={onOpenJsonImport}
        />
        <SettingsRow
          icon="cloud-upload-outline"
          title="Importar livros por CSV"
          subtitle="Colunas titulo, autor, paginas e isbn"
          isLast
          onPress={onToggleCsvImport}
        />
      </View>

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
        <View
          style={{
            gap: 12,
            borderRadius: 16,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            backgroundColor: colors.surfaceSubtle,
            padding: 14,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}>
            Importar livros via CSV
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
            Cole o CSV com cabeçalho (titulo, autor, paginas e opcionalmente isbn), até 50 livros.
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
              label="Arquivo .csv"
              variant="outline"
              icon="document-outline"
              disabled={csvImporting}
              onPress={onPickCsvFile}
            />
            <Button
              label="Analisar"
              variant="outline"
              icon="search-outline"
              disabled={csvImporting || !csvImportText.trim()}
              onPress={onAnalyzeCsv}
            />
            {csvParsedRows.some((r) => r.book) ? (
              <Button
                label={csvImporting ? 'Importando...' : 'Importar válidos'}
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
                    backgroundColor: colors.card,
                    padding: 10,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '500', color: colors.foreground }}>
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
        </View>
      ) : null}
    </View>
  );
}
