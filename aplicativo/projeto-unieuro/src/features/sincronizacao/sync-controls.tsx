import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import { CPF_DIGITS, onlyCpfDigits } from '@/features/sincronizacao/professional-confirmation';
import type { SyncStyles } from '@/features/sincronizacao/sync.styles';

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  styles: SyncStyles;
  /** `outline` para ações secundárias. */
  variant?: 'primary' | 'outline';
  busy?: boolean;
};

export function ActionButton({
  label,
  onPress,
  styles,
  variant = 'primary',
  busy = false,
}: ActionButtonProps) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        primary ? styles.primaryButton : styles.outlineButton,
        busy && styles.disabledButton,
        pressed && styles.pressed,
      ]}>
      <Text style={primary ? styles.primaryButtonText : styles.outlineButtonText}>{label}</Text>
    </Pressable>
  );
}

type LabeledInputProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'placeholder'
  | 'secureTextEntry'
  | 'autoCapitalize'
  | 'inputMode'
  | 'keyboardType'
  | 'maxLength'
> & {
  label: string;
  /** Precisa ser único: a tela tem mais de um campo de confirmação. */
  accessibilityLabel: string;
  placeholderColor: string;
  styles: SyncStyles;
};

export const CPF_DIGITS_LABEL = 'QUATRO PRIMEIROS DÍGITOS DO SEU CPF';

type CpfDigitsInputProps = {
  /** Precisa ser único: a tela tem mais de um campo de confirmação. */
  accessibilityLabel: string;
  value: string;
  onChangeText: (digits: string) => void;
  placeholderColor: string;
  styles: SyncStyles;
};

/**
 * Os quatro primeiros dígitos do CPF de quem está logado, como na tela final do exame
 * (#11): teclado numérico, só dígitos e escondidos enquanto se digita.
 */
export function CpfDigitsInput({ onChangeText, ...props }: CpfDigitsInputProps) {
  return (
    <LabeledInput
      {...props}
      label={CPF_DIGITS_LABEL}
      inputMode="numeric"
      keyboardType="number-pad"
      maxLength={CPF_DIGITS}
      onChangeText={(text) => onChangeText(onlyCpfDigits(text))}
      placeholder="0000"
      secureTextEntry
    />
  );
}

export function LabeledInput({
  label,
  accessibilityLabel,
  placeholderColor,
  styles,
  ...input
}: LabeledInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={accessibilityLabel}
        autoCorrect={false}
        placeholderTextColor={placeholderColor}
        style={styles.input}
      />
    </View>
  );
}
