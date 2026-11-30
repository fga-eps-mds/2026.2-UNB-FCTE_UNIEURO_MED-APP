import * as ExpoCrypto from 'expo-crypto';

import { verifyPassword } from '@/features/auth/password';
import {
  ALFABETO_DA_SENHA_PROVISORIA,
  TABLET_JA_CONFIGURADO,
  TAMANHO_DA_SENHA_PROVISORIA,
  configurarAdministrador,
  gerarSenhaProvisoria,
  type AdministradorInput,
  type AdministradorRepository,
} from '@/features/superusuario/configurar-administrador';

// Regra da configuração do administrador do tablet (#122), com um repositório em memória. O
// caminho com o SQLite de verdade está em tests/integration/primeiro-superusuario.

const SENHA = 'Provisoria7';

const ADMINISTRADOR: AdministradorInput = {
  name: '  Coordenador da Pesquisa ',
  email: 'Coordenacao@Unieuro.com.br',
  crm: '12771/df',
  cpf: '390.533.447-05',
};

function repositorio(
  opcoes: { temSuperusuario?: boolean; cria?: boolean; emailUsado?: boolean } = {},
) {
  return {
    hasSuperuser: jest.fn(async () => opcoes.temSuperusuario ?? false),
    emailExists: jest.fn(async () => opcoes.emailUsado ?? false),
    crmExists: jest.fn(async () => false),
    cpfExists: jest.fn(async () => false),
    insertAdministrator: jest.fn(async () => opcoes.cria ?? true),
  } satisfies AdministradorRepository;
}

const configurar = (repository: AdministradorRepository, dados = ADMINISTRADOR) =>
  configurarAdministrador(dados, repository, async () => SENHA);

describe('senha provisória', () => {
  it(`tem ${TAMANHO_DA_SENHA_PROVISORIA} caracteres do alfabeto sem os que se confundem`, async () => {
    const senha = await gerarSenhaProvisoria();

    expect(senha).toHaveLength(TAMANHO_DA_SENHA_PROVISORIA);
    expect([...senha].every((c) => ALFABETO_DA_SENHA_PROVISORIA.includes(c))).toBe(true);
    expect(ALFABETO_DA_SENHA_PROVISORIA).not.toMatch(/[0O1lI]/);
  });

  it('converte cada byte num caractere do alfabeto', async () => {
    const bytes = jest.fn(async (n: number) => Uint8Array.from({ length: n }, (_, i) => i));

    await expect(gerarSenhaProvisoria(bytes)).resolves.toBe(
      ALFABETO_DA_SENHA_PROVISORIA.slice(0, TAMANHO_DA_SENHA_PROVISORIA),
    );
  });

  it('descarta os bytes que dariam mais chance a alguns caracteres e pede outros', async () => {
    // 224 é o maior múltiplo de 56 (o tamanho do alfabeto) até 256: daí para cima, o byte é descartado.
    const bytes = jest
      .fn<Promise<Uint8Array>, [number]>()
      .mockResolvedValueOnce(new Uint8Array(20).fill(250))
      .mockResolvedValueOnce(new Uint8Array(20).fill(57));

    const senha = await gerarSenhaProvisoria(bytes);

    expect(bytes).toHaveBeenCalledTimes(2);
    expect(senha).toBe(ALFABETO_DA_SENHA_PROVISORIA[1].repeat(TAMANHO_DA_SENHA_PROVISORIA));
  });

  it('sorteia com os bytes aleatórios do expo-crypto', async () => {
    const sorteio = jest
      .spyOn(ExpoCrypto, 'getRandomBytesAsync')
      .mockResolvedValue(Uint8Array.from({ length: 20 }, (_, i) => i + 2));

    try {
      await expect(gerarSenhaProvisoria()).resolves.toBe(
        ALFABETO_DA_SENHA_PROVISORIA.slice(2, 2 + TAMANHO_DA_SENHA_PROVISORIA),
      );
      expect(sorteio).toHaveBeenCalledWith(TAMANHO_DA_SENHA_PROVISORIA * 2);
    } finally {
      sorteio.mockRestore();
    }
  });
});

describe('configuração do administrador', () => {
  it('cria o administrador com os dados do cadastro e devolve a senha provisória', async () => {
    const repository = repositorio();

    await expect(configurar(repository)).resolves.toEqual({
      success: true,
      senhaProvisoria: SENHA,
    });

    const [conta] = repository.insertAdministrator.mock.calls[0];
    expect(conta).toMatchObject({
      name: 'Coordenador da Pesquisa',
      email: 'coordenacao@unieuro.com.br',
      crmNumber: '12771',
      crmState: 'DF',
      cpf: '39053344705',
    });
  });

  it('guarda só o hash da senha provisória', async () => {
    const repository = repositorio();

    await configurar(repository);

    const [conta] = repository.insertAdministrator.mock.calls[0];
    expect(conta.passwordHash).not.toContain(SENHA);
    await expect(verifyPassword(SENHA, conta.passwordHash)).resolves.toBe(true);
  });

  it('não oferece a configuração num tablet que já tem superusuário', async () => {
    const repository = repositorio({ temSuperusuario: true });

    await expect(configurar(repository)).resolves.toEqual({
      success: false,
      errors: { geral: TABLET_JA_CONFIGURADO },
    });
    expect(repository.insertAdministrator).not.toHaveBeenCalled();
  });

  it('avisa se outro pedido criou o administrador antes da gravação', async () => {
    await expect(configurar(repositorio({ cria: false }))).resolves.toEqual({
      success: false,
      errors: { geral: TABLET_JA_CONFIGURADO },
    });
  });

  it('aponta os campos inválidos com as regras do cadastro, sem criar nada', async () => {
    const repository = repositorio();

    const resultado = await configurar(repository, {
      name: ' ',
      email: 'sem-arroba',
      crm: '12771',
      cpf: '111.111.111-11',
    });

    expect(resultado).toEqual({
      success: false,
      errors: {
        name: 'Preencha o nome.',
        email: 'Informe um e-mail válido.',
        crm: 'Informe o CRM no formato 12345/DF.',
        cpf: 'Informe um CPF válido.',
      },
    });
    expect(repository.insertAdministrator).not.toHaveBeenCalled();
  });

  it('recusa um e-mail que já tem conta no tablet', async () => {
    const repository = repositorio({ emailUsado: true });

    await expect(configurar(repository)).resolves.toEqual({
      success: false,
      errors: { email: 'Já existe um profissional cadastrado com este e-mail.' },
    });
    expect(repository.insertAdministrator).not.toHaveBeenCalled();
  });
});
