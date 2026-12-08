import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { FontFamilies } from '@/constants/theme';
import { FeedbackMessage } from '@/features/auth/feedback-message';
import { returnToLogin, useSession } from '@/features/auth/session';
import {
  confirmarProfissional,
  type ProfessionalCpfRepository,
} from '@/features/avaliacao/confirmacao-profissional';
import {
  ampliarTexto,
  useTemaDoPaciente,
  type CoresDoPaciente,
} from '@/features/avaliacao/tema-do-paciente';
import { useSemVoltar } from '@/features/avaliacao/use-sem-voltar';

export const AGRADECIMENTO = 'Muito obrigado pela sua participação!';
export const ORIENTACAO = 'O teste terminou. Por favor, devolva o tablet ao profissional de saúde.';
export const BOTAO_PROFISSIONAL = 'Sou o profissional de saúde';
export const FALHA_NA_CONFERENCIA = 'Não foi possível conferir os dígitos agora. Tente novamente.';

type TelaFinalScreenProps = {
  repository: ProfessionalCpfRepository;
  /** Exame que acabou de terminar. Com ele, a confirmação abre a análise do modelo (#12). */
  exameId?: number | null;
};

/**
 * Tela final do paciente (#11). Mostra só o agradecimento, sem escore, faixa ou
 * resultado. Para sair dela, o profissional confirma os quatro primeiros
 * dígitos do CPF: o paciente não chega à área profissional nem ao resultado.
 * O voltar do Android não sai da tela, como nas tarefas, e a tela é sempre clara,
 * como as outras do paciente, com o alto contraste e as letras maiores da #24.
 */
export default function TelaFinalScreen({
  repository,
  exameId = null,
}: Readonly<TelaFinalScreenProps>) {
  const router = useRouter();
  const { professional } = useSession();
  const [confirmando, setConfirmando] = useState(false);
  const [digitos, setDigitos] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const { cores, escala } = useTemaDoPaciente();
  const styles = useMemo(() => ampliarTexto(createStyles(cores), escala), [cores, escala]);
  useSemVoltar();

  useEffect(() => {
    if (!professional) returnToLogin(router);
  }, [professional, router]);

  if (!professional) return null;

  function cancelar() {
    setConfirmando(false);
    setDigitos('');
    setErro(null);
  }

  async function confirmar() {
    if (!professional || conferindo) return;
    try {
      setConferindo(true);
      const resultado = await confirmarProfissional(digitos, professional.id, repository);
      if (resultado.confirmado) {
        // Volta à tela inicial que já está embaixo na pilha, sem abrir outra. Com o exame,
        // a análise abre por cima dela: o "Voltar" do resultado leva à tela inicial.
        router.dismissTo('/menu');
        if (exameId !== null) router.push(`/analise/${exameId}`);
        return;
      }
      if (resultado.motivo === 'incorreto') setDigitos('');
      setErro(resultado.mensagem);
    } catch {
      // Falha do banco: avisa e libera o botão, para o profissional não ficar preso.
      setErro(FALHA_NA_CONFERENCIA);
    } finally {
      setConferindo(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <AreaDoTeclado>
        {/* Rola para o campo e o "Confirmar" ficarem alcançáveis com o teclado aberto,
            na horizontal e com letras maiores (#177). */}
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          style={styles.rolagem}>
          <Text accessibilityRole="header" style={styles.title}>
            {AGRADECIMENTO}
          </Text>
          <Text style={styles.body}>{ORIENTACAO}</Text>

          {!confirmando ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setConfirmando(true)}
              style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
              <Text style={styles.secondaryText}>{BOTAO_PROFISSIONAL}</Text>
            </Pressable>
          ) : (
            <View style={styles.card}>
              <Text style={styles.label} nativeID="cpf-profissional">
                Quatro primeiros dígitos do CPF
              </Text>
              <TextInput
                accessibilityLabel="Quatro primeiros dígitos do CPF"
                accessibilityLabelledBy="cpf-profissional"
                autoFocus
                inputMode="numeric"
                keyboardType="number-pad"
                maxLength={4}
                onChangeText={(texto) => {
                  setDigitos(texto.replace(/\D/g, '').slice(0, 4));
                  setErro(null);
                }}
                onSubmitEditing={confirmar}
                secureTextEntry
                style={styles.input}
                value={digitos}
              />
              {erro && <FeedbackMessage kind="error" message={erro} />}
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={cancelar}
                  style={({ pressed }) => [
                    styles.secondary,
                    styles.action,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.secondaryText}>Cancelar</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ busy: conferindo, disabled: conferindo }}
                  disabled={conferindo}
                  onPress={confirmar}
                  style={({ pressed }) => [
                    styles.primary,
                    styles.action,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={styles.primaryText}>
                    {conferindo ? 'Conferindo...' : 'Confirmar'}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>
      </AreaDoTeclado>
    </SafeAreaView>
  );
}

function createStyles(colors: CoresDoPaciente) {
  const button = {
    minHeight: 64,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: 32,
    borderRadius: 16,
  };
  const buttonText = { fontFamily: FontFamilies.semibold, fontSize: 20, lineHeight: 26 };

  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.fundoAcolhedor },
    rolagem: { flex: 1 },
    // Cresce até a altura da tela para centralizar; com o teclado aberto, passa dela e rola.
    content: {
      flexGrow: 1,
      alignSelf: 'center',
      paddingVertical: 24,
      justifyContent: 'center',
      width: '100%',
      maxWidth: 720,
      paddingHorizontal: 24,
      gap: 24,
    },
    title: {
      color: colors.text,
      fontFamily: FontFamilies.bold,
      fontSize: 34,
      lineHeight: 42,
      textAlign: 'center',
    },
    body: {
      color: colors.textSecondary,
      fontFamily: FontFamilies.regular,
      fontSize: 22,
      lineHeight: 32,
      textAlign: 'center',
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
      gap: 16,
    },
    label: {
      color: colors.textSecondary,
      fontFamily: FontFamilies.semibold,
      fontSize: 16,
      lineHeight: 22,
    },
    input: {
      minHeight: 60,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.field,
      paddingHorizontal: 14,
      color: colors.text,
      fontFamily: FontFamilies.regular,
      fontSize: 18,
    },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    action: { flexGrow: 1 },
    primary: { ...button, backgroundColor: colors.primary },
    primaryText: { ...buttonText, color: colors.onPrimary },
    secondary: {
      ...button,
      alignSelf: 'center',
      borderWidth: 1.5,
      borderColor: colors.primary,
      backgroundColor: colors.surface,
    },
    secondaryText: { ...buttonText, color: colors.primary },
    pressed: { opacity: 0.85 },
  });
}
