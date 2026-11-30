import { createCpfProtector } from '@/db/cpf-protection';
import { migrate } from '@/db/database';
import { createProfessionalRepository } from '@/db/professional-repository';
import { MIGRATIONS, SCHEMA_VERSION } from '@/db/schema';
import { SAME_AS_PROVISIONAL_MESSAGE, changeProvisionalPassword } from '@/features/auth/account';
import { authenticate } from '@/features/auth/authentication';
import {
  TABLET_JA_CONFIGURADO,
  configurarAdministrador,
} from '@/features/superusuario/configurar-administrador';
import { criarSuperusuario } from '@/features/superusuario/criar-superusuario';

import {
  abrirTablet,
  abrirTabletComSuperusuario,
  type TabletDeTeste,
} from '../test-support/tablet';
import { createTempDatabase } from '../test-support/real-sqlite';
import { webCryptoAesGcm } from '../test-support/web-crypto-aes-gcm';

// Primeiro superusuário do tablet (APP #122), com o SQLite de verdade: a configuração do
// administrador, o primeiro acesso com a senha provisória e a troca obrigatória (Ata 14, 23/11).

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

const SENHA_PROVISORIA = 'Provisoria7';
const SENHA_NOVA = 'senha-do-coordenador';

// Dados fictícios: os dados reais do coordenador só são digitados no tablet, na configuração.
const COORDENADOR = {
  name: 'Coordenador da Pesquisa',
  email: 'coordenacao@unieuro.com.br',
  crm: '12771/DF',
  cpf: '390.533.447-05',
};

let tablet: TabletDeTeste;

beforeEach(async () => {
  tablet = await abrirTablet();
});

afterEach(async () => {
  await tablet.fechar();
});

const configurar = (dados = COORDENADOR) =>
  configurarAdministrador(dados, tablet.repository, async () => SENHA_PROVISORIA);

const entrar = (password: string) =>
  authenticate({ email: COORDENADOR.email, password }, tablet.repository);

async function idDoCoordenador() {
  const conta = await tablet.repository.findByEmail(COORDENADOR.email);
  if (!conta) throw new Error('administrador não encontrado');
  return conta.id;
}

describe('Cenário: configuração do administrador num tablet novo', () => {
  it('o tablet novo não tem superusuário', async () => {
    await expect(tablet.repository.hasSuperuser()).resolves.toBe(false);
  });

  it('cria o administrador como superusuário, com a senha provisória marcada', async () => {
    await expect(configurar()).resolves.toEqual({
      success: true,
      senhaProvisoria: SENHA_PROVISORIA,
    });

    await expect(tablet.repository.findByEmail(COORDENADOR.email)).resolves.toMatchObject({
      name: COORDENADOR.name,
      superuser: true,
      superuserGrantedBy: null,
      active: true,
      provisionalPassword: true,
    });
    await expect(tablet.repository.hasSuperuser()).resolves.toBe(true);
  });

  it('guarda o CPF cifrado, como o de qualquer conta, e liga a conta ao CPF', async () => {
    await configurar();

    const linha = await tablet.database.getFirstAsync<{ cpf_cifrado: string }>(
      'SELECT cpf_cifrado FROM profissional WHERE email = ?',
      [COORDENADOR.email],
    );
    expect(linha?.cpf_cifrado).not.toContain('39053344705');
    await expect(tablet.repository.getCpf(await idDoCoordenador())).resolves.toBe('39053344705');
    await expect(
      tablet.repository.findByCpfAndCrm('39053344705', '12771', 'DF'),
    ).resolves.toMatchObject({ active: true });
  });

  it('não configura um segundo administrador', async () => {
    await configurar();

    await expect(
      configurar({
        ...COORDENADOR,
        email: 'outro@unieuro.com.br',
        crm: '12772/DF',
        cpf: '529.982.247-25',
      }),
    ).resolves.toEqual({ success: false, errors: { geral: TABLET_JA_CONFIGURADO } });
  });

  it('não configura administrador num tablet que já tem superusuário', async () => {
    const comSuperusuario = await abrirTabletComSuperusuario();
    try {
      await expect(
        configurarAdministrador(
          COORDENADOR,
          comSuperusuario.repository,
          async () => SENHA_PROVISORIA,
        ),
      ).resolves.toEqual({ success: false, errors: { geral: TABLET_JA_CONFIGURADO } });
      await expect(comSuperusuario.repository.findByEmail(COORDENADOR.email)).resolves.toBeNull();
    } finally {
      await comSuperusuario.fechar();
    }
  });

  it('o banco recusa o administrador da configuração se o tablet já teve superusuário', async () => {
    await configurar();

    await expect(
      tablet.repository.insertAdministrator({
        name: 'Outra Pessoa',
        email: 'outra@unieuro.com.br',
        crmNumber: '55555',
        crmState: 'DF',
        cpf: '52998224725',
        passwordHash: 'hash',
        createdAt: '2026-11-29T12:00:00.000Z',
      }),
    ).resolves.toBe(false);
  });
});

describe('Cenário: primeiro acesso com a senha provisória', () => {
  it('o login com a senha provisória pede a troca da senha', async () => {
    await configurar();

    await expect(entrar(SENHA_PROVISORIA)).resolves.toMatchObject({
      success: true,
      mustChangePassword: true,
      professional: { email: COORDENADOR.email, superuser: true },
    });
  });

  it('depois da troca, entra com a senha nova e sem pedir a troca de novo', async () => {
    await configurar();
    const id = await idDoCoordenador();

    await expect(
      changeProvisionalPassword(
        id,
        { currentPassword: SENHA_PROVISORIA, newPassword: SENHA_NOVA, confirmation: SENHA_NOVA },
        tablet.repository,
      ),
    ).resolves.toEqual({ success: true });

    await expect(entrar(SENHA_NOVA)).resolves.toMatchObject({
      success: true,
      mustChangePassword: false,
    });
    await expect(entrar(SENHA_PROVISORIA)).resolves.toMatchObject({ success: false });
  });

  it('não aceita repetir a senha provisória como senha nova', async () => {
    await configurar();

    await expect(
      changeProvisionalPassword(
        await idDoCoordenador(),
        {
          currentPassword: SENHA_PROVISORIA,
          newPassword: SENHA_PROVISORIA,
          confirmation: SENHA_PROVISORIA,
        },
        tablet.repository,
      ),
    ).resolves.toEqual({ success: false, errors: { newPassword: SAME_AS_PROVISIONAL_MESSAGE } });
    await expect(entrar(SENHA_PROVISORIA)).resolves.toMatchObject({ mustChangePassword: true });
  });

  it('o administrador cria outro superusuário, que nasce sem senha provisória', async () => {
    await configurar();

    await expect(
      criarSuperusuario(
        await idDoCoordenador(),
        {
          name: 'Juliana Mendes Costa',
          email: 'juliana.costa@unieuro.com.br',
          crm: '34567/GO',
          cpf: '153.509.460-56',
          password: 'senha-da-juliana',
          passwordConfirmation: 'senha-da-juliana',
        },
        tablet.repository,
      ),
    ).resolves.toEqual({ success: true });
    await expect(
      tablet.repository.findByEmail('juliana.costa@unieuro.com.br'),
    ).resolves.toMatchObject({ superuser: true, provisionalPassword: false });
  });
});

describe('banco da versão 13, de antes da senha provisória', () => {
  it('chega à versão atual com as contas que já existem sem senha provisória', async () => {
    const protector = createCpfProtector(async () => new Uint8Array(32).fill(4), webCryptoAesGcm);
    const legacyTemp = createTempDatabase();
    const legacy = legacyTemp.open();
    await legacy.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    for (const step of MIGRATIONS.slice(0, 13)) {
      if (typeof step === 'string') await legacy.execAsync(step);
      else await step(legacy, protector);
    }
    await legacy.execAsync('PRAGMA user_version = 13');
    await legacy.runAsync(
      `INSERT INTO profissional (nome, email, crm_numero, uf_crm, cpf_cifrado, cpf_indice, senha_hash, criacao, last_update)
       VALUES ('Ana Carolina Souza', 'ana@unieuro.com.br', '12345', 'DF', ?, ?, 'hash', ?, ?)`,
      [
        await protector.encrypt('52998224725'),
        await protector.blindIndex('52998224725'),
        '2026-09-26T13:00:00.000Z',
        '2026-09-26T13:00:00.000Z',
      ],
    );

    await migrate(legacy, protector);

    await expect(legacy.getFirstAsync('PRAGMA user_version')).resolves.toEqual({
      user_version: SCHEMA_VERSION,
    });
    await expect(
      legacy.getAllAsync('SELECT email, senha_provisoria FROM profissional'),
    ).resolves.toEqual([{ email: 'ana@unieuro.com.br', senha_provisoria: 0 }]);
    await expect(legacy.runAsync('UPDATE profissional SET senha_provisoria = 2')).rejects.toThrow();
    await legacy.closeAsync();
    legacyTemp.cleanup();
  });
});
