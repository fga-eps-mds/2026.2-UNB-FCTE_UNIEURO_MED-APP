import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  changeProvisionalPassword,
  type AccountRepository,
  type PasswordChangeInput,
  type PasswordErrors,
} from '@/features/auth/account';
import { FeedbackMessage } from '@/features/auth/feedback-message';
import { useSession } from '@/features/auth/session';
import { WIDE_LAYOUT_MIN_WIDTH } from '@/features/home/home.styles';
import { createAccountFormStyles } from '@/features/settings/account-form.styles';
import { FormField } from '@/features/settings/form-field';
import { createSettingsStyles } from '@/features/settings/settings.styles';
import { useTheme } from '@/hooks/use-theme';

export const FALHA_AO_TROCAR =
  'Não foi possível salvar a nova senha. Tente de novo. Se o erro continuar, reinicie o aplicativo.';

const vazio: PasswordChangeInput = { currentPassword: '', newPassword: '', confirmation: '' };

type TrocarSenhaProvisoriaScreenProps = { repository: AccountRepository };

/**
 * Primeiro acesso do administrador (#122): ele entrou com a senha provisória da configuração do
 * tablet e precisa criar a senha dele antes de chegar à tela inicial. Até lá, a sessão só vale
 * aqui: para as outras telas, ninguém entrou. Sem a troca pendente, volta ao login.
 */
export default function TrocarSenhaProvisoriaScreen({
  repository,
}: TrocarSenhaProvisoriaScreenProps) {
  const router = useRouter();
  const { pendingPasswordChange: professional, completePasswordChange, signOut } = useSession();
  const theme = useTheme();
  const styles = useMemo(() => createSettingsStyles(theme), [theme]);
  const form = useMemo(() => createAccountFormStyles(theme), [theme]);
  const isWide = useWindowDimensions().width >= WIDE_LAYOUT_MIN_WIDTH;
  const [valores, setValores] = useState(vazio);
  const [erros, setErros] = useState<PasswordErrors>({});
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    if (!professional) router.replace('/');
  }, [professional, router]);

  if (!professional) return null;

  const editar = (campo: keyof PasswordChangeInput) => (texto: string) => {
    setValores((atual) => ({ ...atual, [campo]: texto }));
    setErros((atual) => ({ ...atual, [campo]: undefined }));
  };

  async function salvar() {
    if (enviando || !professional) return;
    setEnviando(true);
    setFalha(null);
    try {
      const resultado = await changeProvisionalPassword(professional.id, valores, repository);
      if (!resultado.success) {
        setErros(resultado.errors);
        return;
      }
      // Só agora a sessão vale para o resto do aplicativo.
      completePasswordChange();
      router.replace('/menu');
    } catch {
      setFalha(FALHA_AO_TROCAR);
    } finally {
      setEnviando(false);
    }
  }

  function sair() {
    signOut();
    router.replace('/');
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.topBar, isWide && styles.topBarWide]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sair"
          accessibilityState={{ disabled: enviando }}
          disabled={enviando}
          onPress={sair}
          style={({ pressed }) => [styles.back, (pressed || enviando) && styles.pressed]}>
          <Text style={styles.backText}>Sair</Text>
        </Pressable>
        <View style={styles.accountText}>
          <Text style={styles.professionalName} numberOfLines={1}>
            {professional.name}
          </Text>
          <Text style={styles.label}>Administrador</Text>
        </View>
      </View>

      <AreaDoTeclado>
        <ScrollView
          contentContainerStyle={[styles.content, isWide && styles.contentWide]}
          keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>
            Crie a sua senha
          </Text>
          <Text style={form.subtitle}>
            Você entrou com a senha provisória da configuração do tablet. Para continuar, crie a sua
            senha. Daqui em diante, entre sempre com ela.
          </Text>

          <View style={styles.card}>
            <FormField
              styles={form}
              label="SENHA PROVISÓRIA"
              secureTextEntry
              autoComplete="current-password"
              value={valores.currentPassword}
              onChangeText={editar('currentPassword')}
              error={erros.currentPassword}
            />
            <View style={form.row}>
              <FormField
                styles={form}
                label="NOVA SENHA"
                containerStyle={form.rowItem}
                secureTextEntry
                autoComplete="new-password"
                value={valores.newPassword}
                onChangeText={editar('newPassword')}
                error={erros.newPassword}
              />
              <FormField
                styles={form}
                label="CONFIRMAR NOVA SENHA"
                containerStyle={form.rowItem}
                secureTextEntry
                autoComplete="new-password"
                value={valores.confirmation}
                onChangeText={editar('confirmation')}
                error={erros.confirmation}
              />
            </View>
            <View style={form.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Salvar e continuar"
                accessibilityState={{ busy: enviando, disabled: enviando }}
                disabled={enviando}
                onPress={salvar}
                style={({ pressed }) => [
                  form.primaryButton,
                  (pressed || enviando) && styles.pressed,
                ]}>
                {enviando ? (
                  <ActivityIndicator color={theme.onPrimary} />
                ) : (
                  <Text style={form.primaryButtonText}>Salvar e continuar</Text>
                )}
              </Pressable>
            </View>
            {falha && <FeedbackMessage kind="error" message={falha} />}
          </View>
        </ScrollView>
      </AreaDoTeclado>
    </SafeAreaView>
  );
}
