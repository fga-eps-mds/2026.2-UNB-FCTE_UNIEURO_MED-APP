import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FontFamilies } from '@/constants/theme';
import { FeedbackMessage } from '@/features/auth/feedback-message';
import { WIDE_LAYOUT_MIN_WIDTH } from '@/features/home/home.styles';
import { createAccountFormStyles } from '@/features/settings/account-form.styles';
import { FormField } from '@/features/settings/form-field';
import { createSettingsStyles } from '@/features/settings/settings.styles';
import { formatCpfInput } from '@/features/shared/cpf';
import { MAX_NAME_LENGTH } from '@/features/shared/name';
import {
  TABLET_JA_CONFIGURADO,
  configurarAdministrador,
  type AdministradorErros,
  type AdministradorInput,
  type AdministradorRepository,
} from '@/features/superusuario/configurar-administrador';
import { useTheme } from '@/hooks/use-theme';

export const FALHA_AO_CONFIGURAR =
  'Não foi possível criar o administrador. Tente de novo. Se o erro continuar, reinicie o aplicativo.';

const vazio: AdministradorInput = { name: '', email: '', crm: '', cpf: '' };

type Estado = 'verificando' | 'formulario' | 'configurado';

type ConfigurarAdministradorScreenProps = { repository: AdministradorRepository };

/**
 * "Configurar administrador" (#122): a equipe cadastra o coordenador da pesquisa na primeira
 * configuração do tablet. A senha provisória aparece uma única vez, para ser entregue a ele à parte.
 * Num tablet que já tem superusuário, a tela só avisa e volta ao login.
 */
export default function ConfigurarAdministradorScreen({
  repository,
}: ConfigurarAdministradorScreenProps) {
  const router = useRouter();
  const theme = useTheme();
  const styles = useMemo(() => createSettingsStyles(theme), [theme]);
  const form = useMemo(() => createAccountFormStyles(theme), [theme]);
  const isWide = useWindowDimensions().width >= WIDE_LAYOUT_MIN_WIDTH;
  const [estado, setEstado] = useState<Estado>('verificando');
  const [valores, setValores] = useState(vazio);
  const [erros, setErros] = useState<AdministradorErros>({});
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [senhaProvisoria, setSenhaProvisoria] = useState<string | null>(null);

  useEffect(() => {
    let ativa = true;
    repository.hasSuperuser().then(
      (temSuperusuario) => {
        if (ativa) setEstado(temSuperusuario ? 'configurado' : 'formulario');
      },
      () => {
        if (ativa) setEstado('formulario');
      },
    );
    return () => {
      ativa = false;
    };
  }, [repository]);

  // Enquanto a conta é criada, o voltar do Android não tira a pessoa da tela.
  useEffect(() => {
    if (!enviando) return;
    const inscricao = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => inscricao.remove();
  }, [enviando]);

  const editar =
    (campo: keyof AdministradorInput, mascara?: (texto: string) => string) => (texto: string) => {
      setValores((atual) => ({ ...atual, [campo]: mascara ? mascara(texto) : texto }));
      setErros((atual) => ({ ...atual, [campo]: undefined }));
    };

  async function criar() {
    if (enviando) return;
    setEnviando(true);
    setFalha(null);
    try {
      const resultado = await configurarAdministrador(valores, repository);
      if (!resultado.success) {
        const { geral, ...campos } = resultado.errors;
        setErros(campos);
        if (geral) setFalha(geral);
        return;
      }
      setErros({});
      setValores(vazio);
      setSenhaProvisoria(resultado.senhaProvisoria);
    } catch {
      setFalha(FALHA_AO_CONFIGURAR);
    } finally {
      setEnviando(false);
    }
  }

  const irAoLogin = () => router.replace('/');

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.topBar, isWide && styles.topBarWide]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar ao login"
          accessibilityState={{ disabled: enviando }}
          disabled={enviando}
          onPress={irAoLogin}
          style={({ pressed }) => [styles.back, (pressed || enviando) && styles.pressed]}>
          <Text style={styles.backText}>‹ Login</Text>
        </Pressable>
      </View>

      <AreaDoTeclado>
        <ScrollView
          contentContainerStyle={[styles.content, isWide && styles.contentWide]}
          keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>
            Configurar administrador
          </Text>

          {estado === 'verificando' && <ActivityIndicator color={theme.primary} />}

          {estado === 'configurado' && !senhaProvisoria && (
            <View style={styles.card}>
              <FeedbackMessage kind="info" message={TABLET_JA_CONFIGURADO} />
              <Pressable
                accessibilityRole="button"
                onPress={irAoLogin}
                style={({ pressed }) => [
                  form.primaryButton,
                  form.standaloneButton,
                  pressed && styles.pressed,
                ]}>
                <Text style={form.primaryButtonText}>Ir para o login</Text>
              </Pressable>
            </View>
          )}

          {senhaProvisoria && (
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.cardTitle}>
                Administrador criado
              </Text>
              <Text style={styles.description}>Senha provisória:</Text>
              <Text
                selectable
                accessibilityLabel={`Senha provisória: ${senhaProvisoria.split('').join(' ')}`}
                style={[local.senha, { color: theme.text, borderColor: theme.primary }]}>
                {senhaProvisoria}
              </Text>
              <Text style={styles.description}>
                Anote a senha e entregue ao administrador, em particular. Ela não aparece de novo.
                No primeiro acesso, ele entra com o e-mail cadastrado e essa senha e cria a senha
                dele.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={irAoLogin}
                style={({ pressed }) => [
                  form.primaryButton,
                  form.standaloneButton,
                  pressed && styles.pressed,
                ]}>
                <Text style={form.primaryButtonText}>Ir para o login</Text>
              </Pressable>
            </View>
          )}

          {estado === 'formulario' && !senhaProvisoria && (
            <>
              <Text style={form.subtitle}>
                Cadastre o coordenador da pesquisa, que administra as contas deste tablet e vê os
                exames de todos. Isso só é feito na primeira configuração. O aplicativo cria uma
                senha provisória, que ele troca no primeiro acesso.
              </Text>
              <View style={styles.card}>
                <FormField
                  styles={form}
                  label="NOME COMPLETO"
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={MAX_NAME_LENGTH}
                  value={valores.name}
                  onChangeText={editar('name')}
                  error={erros.name}
                />
                <FormField
                  styles={form}
                  label="E-MAIL"
                  autoComplete="email"
                  keyboardType="email-address"
                  value={valores.email}
                  onChangeText={editar('email')}
                  error={erros.email}
                />
                <View style={form.row}>
                  <FormField
                    styles={form}
                    label="CRM"
                    containerStyle={form.rowItem}
                    placeholder="12345/DF"
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={20}
                    value={valores.crm}
                    onChangeText={editar('crm')}
                    error={erros.crm}
                  />
                  <FormField
                    styles={form}
                    label="CPF"
                    containerStyle={form.rowItem}
                    placeholder="000.000.000-00"
                    keyboardType="numeric"
                    autoComplete="off"
                    maxLength={14}
                    value={valores.cpf}
                    onChangeText={editar('cpf', formatCpfInput)}
                    error={erros.cpf}
                  />
                </View>
                <View style={form.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Criar administrador"
                    accessibilityState={{ busy: enviando, disabled: enviando }}
                    disabled={enviando}
                    onPress={criar}
                    style={({ pressed }) => [
                      form.primaryButton,
                      (pressed || enviando) && styles.pressed,
                    ]}>
                    {enviando ? (
                      <ActivityIndicator color={theme.onPrimary} />
                    ) : (
                      <Text style={form.primaryButtonText}>Criar administrador</Text>
                    )}
                  </Pressable>
                </View>
                {falha && <FeedbackMessage kind="error" message={falha} />}
              </View>
            </>
          )}
        </ScrollView>
      </AreaDoTeclado>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  senha: {
    alignSelf: 'flex-start',
    borderWidth: 2,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    fontFamily: FontFamilies.bold,
    fontSize: 32,
    letterSpacing: 4,
  },
});
