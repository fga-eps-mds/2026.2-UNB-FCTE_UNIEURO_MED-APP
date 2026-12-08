import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';

import { deactivateAccount, type AccountRepository } from '@/features/auth/account';
import { createAccountFormStyles } from '@/features/settings/account-form.styles';
import { FormField } from '@/features/settings/form-field';
import { useTheme } from '@/hooks/use-theme';

type DeactivateAccountDialogProps = {
  visible: boolean;
  professionalId: number;
  repository: AccountRepository;
  onCancel: () => void;
  onDeactivated: () => void;
};

/**
 * Confirmação da desativação da conta (#5). A conta não é apagada: os exames
 * aplicados continuam no tablet para a pesquisa.
 */
export function DeactivateAccountDialog({
  visible,
  professionalId,
  repository,
  onCancel,
  onDeactivated,
}: DeactivateAccountDialogProps) {
  const theme = useTheme();
  const form = useMemo(() => createAccountFormStyles(theme), [theme]);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  // Durante a desativação, cancelar não desfaz nada: o "Cancelar" e o voltar ficam
  // travados até o banco responder (#166).
  function cancel() {
    if (submitting) return;
    setPassword('');
    setError(undefined);
    onCancel();
  }

  async function confirm() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await deactivateAccount(professionalId, password, repository);
      if (!result.success) {
        setError(result.message);
        return;
      }
      setPassword('');
      onDeactivated();
    } catch {
      setError('Não foi possível desativar a conta. Tente de novo.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={cancel}>
      <AreaDoTeclado>
        <View style={form.backdrop}>
          <View style={[form.dialog, form.dialogRolavel]} accessibilityViewIsModal>
            <ScrollView
              contentContainerStyle={form.dialogConteudo}
              keyboardShouldPersistTaps="handled">
              <Text accessibilityRole="header" style={form.dialogTitle}>
                Desativar a sua conta?
              </Text>
              <Text style={form.dialogText}>
                Você não vai mais conseguir entrar com esta conta neste tablet. Os exames que você
                aplicou continuam salvos para a pesquisa.
              </Text>
              <FormField
                styles={form}
                label="CONFIRME COM A SUA SENHA"
                secureTextEntry
                autoComplete="current-password"
                value={password}
                onChangeText={setPassword}
                error={error}
              />
              <Text style={form.hint}>
                A desativação fica registrada com data e horário. Para voltar a usar a conta, fale
                com o responsável pela pesquisa.
              </Text>
              <View style={form.actions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: submitting }}
                  disabled={submitting}
                  onPress={cancel}
                  style={({ pressed }) => [
                    form.secondaryButton,
                    (pressed || submitting) && form.disabled,
                  ]}>
                  <Text style={form.secondaryButtonText}>Cancelar</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Desativar conta"
                  accessibilityState={{ busy: submitting, disabled: submitting }}
                  disabled={submitting}
                  onPress={confirm}
                  style={({ pressed }) => [
                    form.dangerButton,
                    (pressed || submitting) && form.disabled,
                  ]}>
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={form.dangerButtonText}>Desativar conta</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </AreaDoTeclado>
    </Modal>
  );
}
