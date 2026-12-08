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
import { useRouter } from 'expo-router';

import {
  changePassword,
  updateProfile,
  type AccountProfile,
  type AccountRepository,
  type PasswordChangeInput,
  type PasswordErrors,
  type ProfileErrors,
} from '@/features/auth/account';
import { FeedbackMessage } from '@/features/auth/feedback-message';
import { formatCrm, useSession } from '@/features/auth/session';
import { WIDE_LAYOUT_MIN_WIDTH } from '@/features/home/home.styles';
import { createAccountFormStyles } from '@/features/settings/account-form.styles';
import { FormField } from '@/features/settings/form-field';
import { createSettingsStyles } from '@/features/settings/settings.styles';
import { MAX_NAME_LENGTH } from '@/features/shared/name';
import { useVoltarBloqueado } from '@/features/shared/use-voltar-bloqueado';
import { useTheme } from '@/hooks/use-theme';

const emptyPasswordChange: PasswordChangeInput = {
  currentPassword: '',
  newPassword: '',
  confirmation: '',
};

type Feedback = { kind: 'error' | 'success'; message: string };

export const PROFILE_SAVED = 'Dados atualizados. Eles já valem para os próximos exames.';
export const PASSWORD_CHANGED = 'Senha alterada. Use a nova senha na próxima vez que entrar.';
export const SAVE_FAILED =
  'Não foi possível salvar. Tente de novo. Se o erro continuar, reinicie o aplicativo.';

type EditAccountScreenProps = { repository: AccountRepository };

/**
 * "Editar meus dados" (#5): corrige o nome, o e-mail e o CRM e troca a senha.
 * As duas ações pedem a senha atual. O CPF não muda e não aparece na tela.
 */
export default function EditAccountScreen({ repository }: EditAccountScreenProps) {
  const router = useRouter();
  const { professional, signIn } = useSession();
  const theme = useTheme();
  const styles = useMemo(() => createSettingsStyles(theme), [theme]);
  const form = useMemo(() => createAccountFormStyles(theme), [theme]);
  const isWide = useWindowDimensions().width >= WIDE_LAYOUT_MIN_WIDTH;

  const [profile, setProfile] = useState<AccountProfile>(() => ({
    name: professional?.name ?? '',
    email: professional?.email ?? '',
    crmNumber: professional?.crmNumber ?? '',
    crmState: professional?.crmState ?? '',
  }));
  const [profilePassword, setProfilePassword] = useState('');
  const [profileErrors, setProfileErrors] = useState<ProfileErrors>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<Feedback | null>(null);

  const [passwordChange, setPasswordChange] = useState(emptyPasswordChange);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<Feedback | null>(null);

  // Sair da tela não cancela o salvamento, que termina do mesmo jeito. Enquanto ele roda,
  // o voltar, o "Cancelar" e o voltar do Android ficam travados (#166).
  const saving = savingProfile || savingPassword;
  useVoltarBloqueado(saving);

  useEffect(() => {
    if (!professional) router.replace('/');
  }, [professional, router]);

  if (!professional) return null;

  const leave = () => router.back();

  const editProfile = (field: keyof AccountProfile) => (value: string) =>
    setProfile((current) => ({ ...current, [field]: value }));

  const editPassword = (field: keyof PasswordChangeInput) => (value: string) =>
    setPasswordChange((current) => ({ ...current, [field]: value }));

  async function saveProfile() {
    if (savingProfile || !professional) return;
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const result = await updateProfile(professional.id, profile, profilePassword, repository);
      if (!result.success) {
        setProfileErrors(result.errors);
        return;
      }
      setProfileErrors({});
      setProfilePassword('');
      // Editar os dados não muda o perfil: a sessão mantém o que o login leu.
      signIn({ ...result.profile, superuser: professional.superuser });
      setProfileFeedback({ kind: 'success', message: PROFILE_SAVED });
    } catch {
      setProfileFeedback({ kind: 'error', message: SAVE_FAILED });
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword() {
    if (savingPassword || !professional) return;
    setSavingPassword(true);
    setPasswordFeedback(null);
    try {
      const result = await changePassword(professional.id, passwordChange, repository);
      if (!result.success) {
        setPasswordErrors(result.errors);
        return;
      }
      setPasswordErrors({});
      setPasswordChange(emptyPasswordChange);
      setPasswordFeedback({ kind: 'success', message: PASSWORD_CHANGED });
    } catch {
      setPasswordFeedback({ kind: 'error', message: SAVE_FAILED });
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.topBar, isWide && styles.topBarWide]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para as configurações"
          accessibilityState={{ disabled: saving }}
          disabled={saving}
          onPress={leave}
          style={({ pressed }) => [styles.back, (pressed || saving) && styles.pressed]}>
          <Text style={styles.backText}>‹ Configurações</Text>
        </Pressable>
        <View style={styles.accountText}>
          <Text style={styles.professionalName} numberOfLines={1}>
            {professional.name}
          </Text>
          <Text style={styles.label}>CRM {formatCrm(professional)}</Text>
        </View>
      </View>

      <AreaDoTeclado>
        <ScrollView
          contentContainerStyle={[styles.content, isWide && styles.contentWide]}
          keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>
            Editar meus dados
          </Text>
          <Text style={form.subtitle}>
            As mudanças valem para os próximos exames. Os exames já aplicados continuam com o seu
            registro.
          </Text>

          <View style={styles.grid}>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.cardTitle}>
                Dados do cadastro
              </Text>
              <FormField
                styles={form}
                label="NOME COMPLETO"
                autoCapitalize="words"
                autoComplete="name"
                maxLength={MAX_NAME_LENGTH}
                value={profile.name}
                onChangeText={editProfile('name')}
                error={profileErrors.name}
              />
              <FormField
                styles={form}
                label="E-MAIL"
                autoComplete="email"
                keyboardType="email-address"
                value={profile.email}
                onChangeText={editProfile('email')}
                error={profileErrors.email}
              />
              <View style={form.row}>
                <FormField
                  styles={form}
                  label="CRM"
                  containerStyle={form.rowItem}
                  keyboardType="numeric"
                  maxLength={10}
                  value={profile.crmNumber}
                  onChangeText={editProfile('crmNumber')}
                  error={profileErrors.crmNumber}
                />
                <FormField
                  styles={form}
                  label="UF DO CRM"
                  containerStyle={form.rowItem}
                  autoCapitalize="characters"
                  maxLength={2}
                  value={profile.crmState}
                  onChangeText={editProfile('crmState')}
                  error={profileErrors.crmState}
                />
              </View>
              <View style={form.field}>
                <Text style={form.label}>CPF</Text>
                <View
                  style={form.lockedInput}
                  accessible
                  accessibilityLabel="CPF não pode ser alterado">
                  <Text style={form.lockedText}>000.000.000-00</Text>
                  <Text style={form.lockedHint}>Não pode ser alterado</Text>
                </View>
              </View>
              <View style={form.actions}>
                <FormField
                  styles={form}
                  label="CONFIRME COM A SUA SENHA ATUAL"
                  containerStyle={form.rowItem}
                  secureTextEntry
                  autoComplete="current-password"
                  value={profilePassword}
                  onChangeText={setProfilePassword}
                  error={profileErrors.currentPassword}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  onPress={leave}
                  style={({ pressed }) => [
                    form.secondaryButton,
                    (pressed || saving) && styles.pressed,
                  ]}>
                  <Text style={form.secondaryButtonText}>Cancelar</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Salvar"
                  accessibilityState={{ busy: savingProfile, disabled: savingProfile }}
                  disabled={savingProfile}
                  onPress={saveProfile}
                  style={({ pressed }) => [
                    form.primaryButton,
                    (pressed || savingProfile) && styles.pressed,
                  ]}>
                  {savingProfile ? (
                    <ActivityIndicator color={theme.onPrimary} />
                  ) : (
                    <Text style={form.primaryButtonText}>Salvar</Text>
                  )}
                </Pressable>
              </View>
              <Text style={form.hint}>
                Se o e-mail ou o CRM já forem de outra conta do tablet, nada é alterado.
              </Text>
              {profileFeedback && <FeedbackMessage {...profileFeedback} />}
            </View>

            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.cardTitle}>
                Trocar a senha
              </Text>
              <FormField
                styles={form}
                label="SENHA ATUAL"
                secureTextEntry
                autoComplete="current-password"
                value={passwordChange.currentPassword}
                onChangeText={editPassword('currentPassword')}
                error={passwordErrors.currentPassword}
              />
              <FormField
                styles={form}
                label="NOVA SENHA"
                secureTextEntry
                autoComplete="new-password"
                value={passwordChange.newPassword}
                onChangeText={editPassword('newPassword')}
                error={passwordErrors.newPassword}
              />
              <FormField
                styles={form}
                label="CONFIRMAR NOVA SENHA"
                secureTextEntry
                autoComplete="new-password"
                value={passwordChange.confirmation}
                onChangeText={editPassword('confirmation')}
                error={passwordErrors.confirmation}
              />
              <Text style={form.hint}>A nova senha segue as mesmas regras do cadastro.</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Trocar senha"
                accessibilityState={{ busy: savingPassword, disabled: savingPassword }}
                disabled={savingPassword}
                onPress={savePassword}
                style={({ pressed }) => [
                  form.primaryButton,
                  form.standaloneButton,
                  (pressed || savingPassword) && styles.pressed,
                ]}>
                {savingPassword ? (
                  <ActivityIndicator color={theme.onPrimary} />
                ) : (
                  <Text style={form.primaryButtonText}>Trocar senha</Text>
                )}
              </Pressable>
              {passwordFeedback && <FeedbackMessage {...passwordFeedback} />}
            </View>
          </View>
        </ScrollView>
      </AreaDoTeclado>
    </SafeAreaView>
  );
}
