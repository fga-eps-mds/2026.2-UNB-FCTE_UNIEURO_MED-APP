import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { FeedbackMessage } from '@/features/auth/feedback-message';
import { formatCrm, returnToLogin, useSession } from '@/features/auth/session';
import { WIDE_LAYOUT_MIN_WIDTH } from '@/features/home/home.styles';
import {
  syncFailure,
  type SyncErrorCode,
  type SyncFailure,
} from '@/features/sincronizacao/error-codes';
import { FailureMessage } from '@/features/sincronizacao/failure-message';
import { fileTransport, type PackageTransport } from '@/features/sincronizacao/file-transport';
import type { NearbyApi } from '@/features/sincronizacao/nearby-module';
import NearbySyncCard from '@/features/sincronizacao/nearby-sync-card';
import { normalizeTransferCode } from '@/features/sincronizacao/package-crypto';
import {
  CPF_DIGITS,
  type ConfirmProfessional,
} from '@/features/sincronizacao/professional-confirmation';
import { describeSummary, plural } from '@/features/sincronizacao/summary-text';
import { ActionButton, CpfDigitsInput, LabeledInput } from '@/features/sincronizacao/sync-controls';
import { createSyncStyles } from '@/features/sincronizacao/sync.styles';
import type { ImportResult, SyncService } from '@/features/sincronizacao/sync-service';
import { useTheme } from '@/hooks/use-theme';

type SyncScreenProps = {
  service: Pick<
    SyncService,
    | 'exportPackage'
    | 'importPackage'
    | 'lastReceivedAt'
    | 'describeLocal'
    | 'prepareBatchesFor'
    | 'receiveBatches'
  >;
  /** `null` no Expo Go. */
  nearby: NearbyApi | null;
  confirmProfessional: ConfirmProfessional;
  transport?: PackageTransport;
};

type TaskState<T> =
  | { status: 'idle' }
  | { status: 'working' }
  | ({ status: 'done' } & T)
  | { status: 'failed'; failure: SyncFailure };

const failed = (code: SyncErrorCode) => ({ status: 'failed' as const, failure: syncFailure(code) });

const pad = (value: number) => String(value).padStart(2, '0');

function formatDateTime(iso: string) {
  const date = new Date(iso);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

// Só em desenvolvimento.
function logFailure(step: string, error: unknown) {
  if (__DEV__) {
    console.error(`Falha ao ${step}`, error);
  }
}

/**
 * Toda troca pede os quatro primeiros dígitos do CPF do profissional logado, como a tela
 * final do exame (#11).
 */
export default function SyncScreen({
  service,
  nearby,
  confirmProfessional,
  transport = fileTransport,
}: SyncScreenProps) {
  const router = useRouter();
  const { professional, signOut } = useSession();
  const theme = useTheme();
  const styles = useMemo(() => createSyncStyles(theme), [theme]);
  const isWide = useWindowDimensions().width >= WIDE_LAYOUT_MIN_WIDTH;

  const [exportState, setExportState] = useState<TaskState<{ code: string; sent: number }>>({
    status: 'idle',
  });
  const [importState, setImportState] = useState<TaskState<{ lines: string[] }>>({
    status: 'idle',
  });
  const [exportDigits, setExportDigits] = useState('');
  const [importDigits, setImportDigits] = useState('');
  const [code, setCode] = useState('');
  const [lastReceivedAt, setLastReceivedAt] = useState<string | null>(null);

  // Sem sessão, volta ao login.
  useEffect(() => {
    if (!professional) returnToLogin(router);
  }, [professional, router]);

  const refreshLastReceived = useCallback(() => {
    service
      .lastReceivedAt()
      .then(setLastReceivedAt)
      .catch((error: unknown) => logFailure('ler o último recebimento', error));
  }, [service]);

  useEffect(refreshLastReceived, [refreshLastReceived]);

  const professionalId = professional?.id ?? 0;
  const confirmForSession = useCallback(
    (digits: string) => confirmProfessional(professionalId, digits),
    [confirmProfessional, professionalId],
  );

  if (!professional) return null;

  /** Código de erro, ou `null` se os dígitos conferem. */
  async function checkDigits(digits: string): Promise<SyncErrorCode | null> {
    if (digits.length !== CPF_DIGITS) return 401;
    try {
      return (await confirmForSession(digits)) ? null : 402;
    } catch (error) {
      logFailure('conferir os dígitos do CPF', error);
      return 405;
    }
  }

  // Cada etapa com o seu código: os dígitos do CPF, gerar o pacote e enviá-lo.
  async function handleExport() {
    if (exportState.status === 'working') return;
    setExportState({ status: 'working' });
    const digitsError = await checkDigits(exportDigits);
    if (digitsError) {
      setExportState(failed(digitsError));
      return;
    }
    let result;
    try {
      result = await service.exportPackage();
    } catch (error) {
      logFailure('gerar o pacote', error);
      setExportState(failed(403));
      return;
    }
    setExportDigits('');
    setExportState({ status: 'done', code: result.code, sent: result.sent });
    try {
      await transport.send(result.fileName, result.contents);
    } catch (error) {
      logFailure('enviar o pacote', error);
      setExportState(failed(404));
    }
  }

  async function handleImport() {
    if (importState.status === 'working') return;
    if (!normalizeTransferCode(code)) {
      setImportState(failed(410));
      return;
    }
    setImportState({ status: 'working' });

    const digitsError = await checkDigits(importDigits);
    if (digitsError) {
      setImportState(failed(digitsError));
      return;
    }
    let contents: string | null;
    try {
      contents = await transport.receive();
    } catch (error) {
      logFailure('ler o arquivo escolhido', error);
      setImportState(failed(411));
      return;
    }
    if (contents === null) {
      setImportState({ status: 'idle' });
      return;
    }

    let result: ImportResult;
    try {
      result = await service.importPackage(contents, code);
    } catch (error) {
      logFailure('importar o pacote', error);
      setImportState(failed(417));
      return;
    }
    if (!result.ok) {
      setImportState({ status: 'failed', failure: result.failure });
      return;
    }
    setImportState({ status: 'done', lines: describeSummary(result.summary) });
    setCode('');
    setImportDigits('');
    refreshLastReceived();
  }

  const exporting = exportState.status === 'working';
  const importing = importState.status === 'working';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.topBar, isWide && styles.topBarWide]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para o início"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ Início</Text>
        </Pressable>
        <View style={styles.account}>
          <View style={styles.accountText}>
            <Text style={styles.professionalName}>{professional.name}</Text>
            <Text style={styles.professionalCrm}>CRM {formatCrm(professional)}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={signOut}
            style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}>
            <Text style={styles.textButtonText}>Sair</Text>
          </Pressable>
        </View>
      </View>

      <AreaDoTeclado>
        <ScrollView
          contentContainerStyle={[styles.content, isWide && styles.contentWide]}
          keyboardShouldPersistTaps="handled">
          <View style={styles.titleBlock}>
            <Text accessibilityRole="header" style={styles.title}>
              Sincronizar tablets
            </Text>
            <Text style={styles.subtitle}>
              Leve os profissionais, os pacientes e os atendimentos deste tablet para outro, sem
              internet. Depois da troca, os dois tablets ficam com os mesmos dados.
            </Text>
          </View>

          <View style={styles.grid}>
            <View style={styles.mainColumn}>
              <NearbySyncCard
                nearby={nearby}
                service={service}
                confirmProfessional={confirmForSession}
                onReceived={refreshLastReceived}
                styles={styles}
                placeholderColor={theme.placeholder}
              />
            </View>

            <View style={styles.sideColumn}>
              <View style={styles.card}>
                <Text accessibilityRole="header" style={styles.cardTitle}>
                  Enviar por arquivo
                </Text>
                <Text style={styles.text}>
                  Gere o pacote e passe o arquivo para o outro tablet por cabo USB ou pelo
                  gerenciador de arquivos. Depois, digite lá o código que aparecer aqui.
                </Text>
                <Text style={styles.hint}>
                  Evite aplicativos de mensagem e serviços de nuvem. O pacote é cifrado, mas contém
                  dados dos profissionais e dos pacientes.
                </Text>
                <CpfDigitsInput
                  accessibilityLabel="Quatro primeiros dígitos do CPF para gerar o pacote"
                  onChangeText={setExportDigits}
                  placeholderColor={theme.placeholder}
                  styles={styles}
                  value={exportDigits}
                />
                <ActionButton
                  label={exporting ? 'Gerando pacote...' : 'Gerar e enviar pacote'}
                  onPress={handleExport}
                  busy={exporting}
                  styles={styles}
                />
                {exportState.status === 'done' && (
                  <View style={styles.codeBox} accessibilityLiveRegion="polite">
                    <Text style={styles.fieldLabel}>CÓDIGO DO PACOTE</Text>
                    <Text
                      selectable
                      style={styles.code}
                      accessibilityLabel={`Código do pacote: ${exportState.code}`}>
                      {exportState.code}
                    </Text>
                    <Text style={styles.hint}>
                      {plural(exportState.sent, 'registro no pacote', 'registros no pacote')}. O
                      código vale só para este pacote.
                    </Text>
                  </View>
                )}
                {exportState.status === 'failed' && (
                  <FailureMessage failure={exportState.failure} />
                )}
              </View>

              <View style={styles.card}>
                <Text accessibilityRole="header" style={styles.cardTitle}>
                  Receber arquivo
                </Text>
                <LabeledInput
                  label="CÓDIGO DO PACOTE"
                  accessibilityLabel="Código do pacote"
                  autoCapitalize="characters"
                  onChangeText={setCode}
                  placeholder="ABCD-EFGH-JKLM"
                  placeholderColor={theme.placeholder}
                  styles={styles}
                  value={code}
                />
                <CpfDigitsInput
                  accessibilityLabel="Quatro primeiros dígitos do CPF para importar o pacote"
                  onChangeText={setImportDigits}
                  placeholderColor={theme.placeholder}
                  styles={styles}
                  value={importDigits}
                />
                <ActionButton
                  label={importing ? 'Importando...' : 'Escolher pacote e importar'}
                  onPress={handleImport}
                  busy={importing}
                  styles={styles}
                />
                {importState.status === 'done' && (
                  <View style={styles.field} accessibilityLiveRegion="polite">
                    <FeedbackMessage kind="success" message="Pacote importado." />
                    {importState.lines.map((line) => (
                      <Text key={line} style={styles.text}>
                        {line}
                      </Text>
                    ))}
                  </View>
                )}
                {importState.status === 'failed' && (
                  <FailureMessage failure={importState.failure} />
                )}
              </View>
            </View>
          </View>

          <Text style={styles.footer}>
            {lastReceivedAt
              ? `Último recebimento de dados: ${formatDateTime(lastReceivedAt)}.`
              : 'Este tablet ainda não recebeu dados de outro.'}
          </Text>
        </ScrollView>
      </AreaDoTeclado>
    </SafeAreaView>
  );
}
