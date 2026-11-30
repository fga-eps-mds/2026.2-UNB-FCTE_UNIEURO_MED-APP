import { getRandomBytesAsync } from 'expo-crypto';

import {
  collectRegistrationFieldErrors,
  registerProfessional,
  validateRegistration,
  type NewProfessional,
  type ProfessionalRepository,
} from '@/features/auth/registration';

/**
 * Configuração do administrador do tablet (APP #122).
 *
 * O primeiro superusuário é o coordenador da pesquisa, que autoriza os outros perfis (Ata 14,
 * 23/11). Ele nasce quando a equipe configura o tablet, com uma senha provisória aleatória que é
 * entregue a ele à parte; no primeiro acesso, o login pede a troca. Os dados dele são digitados no
 * próprio tablet: o CPF não fica no código nem no APK, que é publicado no GitHub.
 *
 * A configuração só existe enquanto o tablet nunca teve superusuário. Depois disso, um
 * superusuário só nasce de outro, pela área do superusuário.
 */

export const TAMANHO_DA_SENHA_PROVISORIA = 10;

// Sem os caracteres que se confundem ao copiar a senha à mão: 0 e O, 1, l e I.
export const ALFABETO_DA_SENHA_PROVISORIA =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

// Bytes a partir deste valor são descartados, para cada caractere ter a mesma chance.
const LIMITE_SEM_VIES = 256 - (256 % ALFABETO_DA_SENHA_PROVISORIA.length);

export type BytesAleatorios = (quantidade: number) => Promise<Uint8Array>;

/** Senha provisória com caracteres sorteados de forma uniforme a partir de bytes aleatórios. */
export async function gerarSenhaProvisoria(
  bytesAleatorios: BytesAleatorios = getRandomBytesAsync,
): Promise<string> {
  let senha = '';
  while (senha.length < TAMANHO_DA_SENHA_PROVISORIA) {
    for (const byte of await bytesAleatorios(TAMANHO_DA_SENHA_PROVISORIA * 2)) {
      if (byte >= LIMITE_SEM_VIES) continue;
      senha += ALFABETO_DA_SENHA_PROVISORIA[byte % ALFABETO_DA_SENHA_PROVISORIA.length];
      if (senha.length === TAMANHO_DA_SENHA_PROVISORIA) break;
    }
  }
  return senha;
}

export type AdministradorRepository = Omit<ProfessionalRepository, 'insert'> & {
  hasSuperuser(): Promise<boolean>;
  /** Só cria a conta se o tablet nunca teve superusuário. Devolve se criou. */
  insertAdministrator(professional: NewProfessional): Promise<boolean>;
};

export type AdministradorInput = {
  name: string;
  email: string;
  crm: string;
  cpf: string;
};

export type AdministradorErros = Partial<Record<keyof AdministradorInput, string>> & {
  geral?: string;
};

export type AdministradorResultado =
  | { success: true; senhaProvisoria: string }
  | { success: false; errors: AdministradorErros };

export const TABLET_JA_CONFIGURADO =
  'Este tablet já tem um administrador. Entre com a sua conta ou peça acesso a ele.';

const CAMPOS: readonly (keyof AdministradorInput)[] = ['name', 'email', 'crm', 'cpf'];

/**
 * Cria o administrador com os dados do cadastro comum e uma senha provisória. Devolve a senha para
 * a tela mostrar uma única vez; o banco guarda só o hash.
 */
export async function configurarAdministrador(
  dados: AdministradorInput,
  repository: AdministradorRepository,
  gerarSenha: () => Promise<string> = gerarSenhaProvisoria,
): Promise<AdministradorResultado> {
  if (await repository.hasSuperuser()) {
    return { success: false, errors: { geral: TABLET_JA_CONFIGURADO } };
  }

  const senhaProvisoria = await gerarSenha();
  const entrada = { ...dados, password: senhaProvisoria, passwordConfirmation: senhaProvisoria };

  const doCadastro = collectRegistrationFieldErrors(entrada);
  const errors: AdministradorErros = {};
  for (const campo of CAMPOS) {
    if (doCadastro[campo]) errors[campo] = doCadastro[campo];
  }
  if (Object.keys(errors).length > 0) return { success: false, errors };

  const validacao = validateRegistration(entrada);
  if (!validacao.valid) return { success: false, errors: { geral: validacao.message } };

  let criado = false;
  const resultado = await registerProfessional(validacao.registration, {
    emailExists: (email) => repository.emailExists(email),
    crmExists: (numero, uf) => repository.crmExists(numero, uf),
    cpfExists: (cpf) => repository.cpfExists(cpf),
    insert: async (profissional) => {
      criado = await repository.insertAdministrator(profissional);
    },
  });
  if (!resultado.success) {
    return { success: false, errors: { [resultado.field ?? 'geral']: resultado.message } };
  }
  // Outro pedido pode ter criado o administrador entre a checagem e a gravação.
  if (!criado) return { success: false, errors: { geral: TABLET_JA_CONFIGURADO } };
  return { success: true, senhaProvisoria };
}
