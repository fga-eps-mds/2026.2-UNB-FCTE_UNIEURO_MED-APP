import type { SQLiteDatabase } from 'expo-sqlite';

import { createCpfProtector, type CpfProtector } from '@/db/cpf-protection';
import { createProfessionalRepository } from '@/db/professional-repository';
import type { AccountRepository } from '@/features/auth/account';
import type { ProfessionalRepository } from '@/features/auth/registration';

import { webCryptoAesGcm } from '../../test-support/web-crypto-aes-gcm';

jest.mock('@/db/database', () => ({
  getDatabase: jest.fn(),
}));

const row = {
  id: 7,
  nome: 'Ana Carolina Souza',
  email: 'ana.souza@unieuro.com.br',
  crm_numero: '12345',
  uf_crm: 'DF',
  senha_hash: 'hash-da-senha',
  criacao: '2026-09-26T13:00:00.000Z',
  last_update: '2026-09-26T13:00:00.000Z',
  ativo: 1,
  desativacao: null,
  perfil: 'medico',
  superusuario_por: null,
  senha_provisoria: 0,
};

const CPF = '11144477735';

// Protetor de mentira, sem criptografia: devolve valores que não contêm o CPF,
// para que os testes afirmem que só o valor protegido chega ao banco.
const protector: CpfProtector = {
  blindIndex: jest.fn(async () => 'indice-do-cpf'),
  encrypt: jest.fn(async () => 'cpf-cifrado'),
  decrypt: jest.fn(async () => CPF),
};

function createDatabase(firstRow: object | null = null, allRows: object[] = []) {
  const database = {
    getFirstAsync: jest.fn(async () => firstRow),
    getAllAsync: jest.fn(async () => allRows),
    runAsync: jest.fn(async () => ({ lastInsertRowId: 7, changes: 1 })),
  };
  return database as typeof database & SQLiteDatabase;
}

function createRepository(database: SQLiteDatabase) {
  return createProfessionalRepository(async () => database, protector);
}

it('atende aos contratos usados pelo cadastro e pela manutenção da conta', () => {
  const repository = createRepository(createDatabase()) satisfies ProfessionalRepository &
    AccountRepository;

  expect(repository).toBeDefined();
});

describe('emailExists', () => {
  it.each([
    ['existe', { 1: 1 }, true],
    ['não existe', null, false],
  ])('informa quando o e-mail %s', async (_case, firstRow, expected) => {
    const database = createDatabase(firstRow);

    await expect(
      createRepository(database).emailExists(' ana.souza@unieuro.com.br '),
    ).resolves.toBe(expected);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT 1 FROM profissional WHERE email = ? LIMIT 1',
      ['ana.souza@unieuro.com.br'],
    );
  });
});

describe('crmExists', () => {
  it.each([
    ['existe', { 1: 1 }, true],
    ['não existe', null, false],
  ])('informa quando o CRM %s', async (_case, firstRow, expected) => {
    const database = createDatabase(firstRow);

    await expect(createRepository(database).crmExists('12345', 'DF')).resolves.toBe(expected);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT 1 FROM profissional WHERE crm_numero = ? AND uf_crm = ? LIMIT 1',
      ['12345', 'DF'],
    );
  });
});

describe('cpfExists', () => {
  it.each([
    ['existe', { 1: 1 }, true],
    ['não existe', null, false],
  ])('informa quando o CPF %s', async (_case, firstRow, expected) => {
    const database = createDatabase(firstRow);

    await expect(createRepository(database).cpfExists(CPF)).resolves.toBe(expected);
    expect(protector.blindIndex).toHaveBeenCalledWith(CPF);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT 1 FROM profissional WHERE cpf_indice = ? LIMIT 1',
      ['indice-do-cpf'],
    );
  });

  it('não envia o CPF ao banco na consulta', async () => {
    const database = createDatabase();

    await createRepository(database).cpfExists(CPF);

    expect(JSON.stringify(database.getFirstAsync.mock.calls)).not.toContain(CPF);
  });
});

describe('findByCpfAndCrm', () => {
  it.each([
    ['ativa', 1, { id: 7, active: true }],
    ['desativada', 0, { id: 7, active: false }],
  ])('devolve a conta %s cujo CPF e CRM conferem', async (_case, ativo, expected) => {
    const database = createDatabase({ id: 7, ativo });

    await expect(createRepository(database).findByCpfAndCrm(CPF, '12345', 'DF')).resolves.toEqual(
      expected,
    );
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT id, ativo FROM profissional WHERE cpf_indice = ? AND crm_numero = ? AND uf_crm = ? LIMIT 1',
      ['indice-do-cpf', '12345', 'DF'],
    );
  });

  it('devolve null quando nenhuma conta confere, sem enviar o CPF ao banco', async () => {
    const database = createDatabase();

    await expect(
      createRepository(database).findByCpfAndCrm(CPF, '12345', 'DF'),
    ).resolves.toBeNull();
    expect(JSON.stringify(database.getFirstAsync.mock.calls)).not.toContain(CPF);
  });
});

describe('getCpf', () => {
  it('decifra o CPF do profissional', async () => {
    const database = createDatabase({ cpf_cifrado: 'cpf-cifrado' });

    await expect(createRepository(database).getCpf(7)).resolves.toBe(CPF);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT cpf_cifrado FROM profissional WHERE id = ? LIMIT 1',
      [7],
    );
    expect(protector.decrypt).toHaveBeenCalledWith('cpf-cifrado');
  });

  it('devolve null quando o profissional não existe', async () => {
    await expect(createRepository(createDatabase()).getCpf(99)).resolves.toBeNull();
    expect(protector.decrypt).not.toHaveBeenCalled();
  });
});

describe('insert', () => {
  it('grava o profissional com a data de criação nas duas datas', async () => {
    const database = createDatabase();

    await createRepository(database).insert({
      name: 'Ana Carolina Souza',
      email: 'ana.souza@unieuro.com.br',
      crmNumber: '12345',
      crmState: 'DF',
      cpf: CPF,
      passwordHash: 'hash-da-senha',
      createdAt: '2026-09-26T13:00:00.000Z',
    });

    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringContaining(
        'INSERT INTO profissional (nome, email, crm_numero, uf_crm, cpf_cifrado, cpf_indice, senha_hash, criacao, last_update, perfil)',
      ),
      [
        'Ana Carolina Souza',
        'ana.souza@unieuro.com.br',
        '12345',
        'DF',
        'cpf-cifrado',
        'indice-do-cpf',
        'hash-da-senha',
        '2026-09-26T13:00:00.000Z',
        '2026-09-26T13:00:00.000Z',
      ],
    );
  });

  it('nunca grava o CPF em texto', async () => {
    const database = createDatabase();

    await createRepository(database).insert({
      name: 'Ana Carolina Souza',
      email: 'ana.souza@unieuro.com.br',
      crmNumber: '12345',
      crmState: 'DF',
      cpf: CPF,
      passwordHash: 'hash-da-senha',
      createdAt: '2026-09-26T13:00:00.000Z',
    });

    expect(JSON.stringify(database.runAsync.mock.calls)).not.toContain(CPF);
    expect(protector.encrypt).toHaveBeenCalledWith(CPF);
    expect(protector.blindIndex).toHaveBeenCalledWith(CPF);
  });
});

describe('consultas', () => {
  const professional = {
    id: 7,
    name: 'Ana Carolina Souza',
    email: 'ana.souza@unieuro.com.br',
    crmNumber: '12345',
    crmState: 'DF',
    passwordHash: 'hash-da-senha',
    createdAt: '2026-09-26T13:00:00.000Z',
    updatedAt: '2026-09-26T13:00:00.000Z',
    active: true,
    deactivatedAt: null,
    superuser: false,
    superuserGrantedBy: null,
    provisionalPassword: false,
  };

  it('não traz o CPF nas leituras comuns', async () => {
    const found = await createRepository(createDatabase(row)).findById(7);

    expect(found).not.toHaveProperty('cpf');
  });

  it('busca o profissional pelo e-mail', async () => {
    const database = createDatabase(row);

    await expect(
      createRepository(database).findByEmail(' ana.souza@unieuro.com.br '),
    ).resolves.toEqual(professional);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      expect.stringMatching(/FROM profissional WHERE email = \? LIMIT 1$/),
      ['ana.souza@unieuro.com.br'],
    );
  });

  it('busca o profissional pelo id', async () => {
    const database = createDatabase(row);

    await expect(createRepository(database).findById(7)).resolves.toEqual(professional);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      expect.stringMatching(/FROM profissional WHERE id = \? LIMIT 1$/),
      [7],
    );
  });

  it('marca como inativo o profissional desativado, com a data da desativação', async () => {
    const database = createDatabase({ ...row, ativo: 0, desativacao: '2026-10-07T12:00:00.000Z' });

    await expect(createRepository(database).findById(7)).resolves.toMatchObject({
      active: false,
      deactivatedAt: '2026-10-07T12:00:00.000Z',
    });
  });

  it('devolve null quando não encontra o profissional', async () => {
    await expect(
      createRepository(createDatabase()).findByEmail('outra@unieuro.com.br'),
    ).resolves.toBeNull();
  });
});

describe('listAccounts', () => {
  // Consulta da área do superusuário devolve sem senha e sem CPF,
  // com a contagem de exames.
  const SUPERUSUARIO = 1;
  const accountRow = {
    id: 7,
    nome: 'Ana Carolina Souza',
    email: 'ana.souza@unieuro.com.br',
    crm_numero: '12345',
    uf_crm: 'DF',
    ativo: 1,
    perfil: 'medico',
    exames: 12,
  };

  it('converte cada linha para a conta que a área do superusuário lista', async () => {
    const database = createDatabase(null, [accountRow]);

    await expect(createRepository(database).listAccounts(SUPERUSUARIO)).resolves.toEqual([
      {
        id: 7,
        name: 'Ana Carolina Souza',
        email: 'ana.souza@unieuro.com.br',
        crmNumber: '12345',
        crmState: 'DF',
        active: true,
        superuser: false,
        examCount: 12,
      },
    ]);
    expect(database.getAllAsync).toHaveBeenCalledWith(
      expect.stringMatching(/COUNT\(a\.id\) AS exames[\s\S]+LEFT JOIN avaliacao/),
      [SUPERUSUARIO],
    );
  });

  it('só responde a quem pede sendo superusuário com a conta ativa', async () => {
    const database = createDatabase();

    await createRepository(database).listAccounts(SUPERUSUARIO);

    expect(database.getAllAsync).toHaveBeenCalledWith(
      expect.stringMatching(
        /WHERE EXISTS \(SELECT 1 FROM profissional s\s+WHERE s\.id = \? AND s\.perfil = 'superusuario' AND s\.ativo = 1\)/,
      ),
      [SUPERUSUARIO],
    );
  });

  it.each([
    ['ativa', 1, true],
    ['desativada', 0, false],
  ])('marca a conta %s', async (_case, ativo, expected) => {
    const database = createDatabase(null, [{ ...accountRow, ativo }]);

    const [account] = await createRepository(database).listAccounts(SUPERUSUARIO);

    expect(account.active).toBe(expected);
  });

  it.each([
    ['médico', 'medico', false],
    ['superusuário', 'superusuario', true],
  ])('identifica o perfil de %s', async (_case, perfil, expected) => {
    const database = createDatabase(null, [{ ...accountRow, perfil }]);

    const [account] = await createRepository(database).listAccounts(SUPERUSUARIO);

    expect(account.superuser).toBe(expected);
  });

  it('não traz a senha nem o CPF', async () => {
    jest.mocked(protector.decrypt).mockClear();
    const database = createDatabase(null, [accountRow]);

    const [account] = await createRepository(database).listAccounts(SUPERUSUARIO);

    expect(account).not.toHaveProperty('passwordHash');
    expect(account).not.toHaveProperty('cpf');
    expect(protector.decrypt).not.toHaveBeenCalled();
  });

  it('devolve uma lista vazia quando não tem contas', async () => {
    await expect(createRepository(createDatabase()).listAccounts(SUPERUSUARIO)).resolves.toEqual(
      [],
    );
  });
});

describe('manutenção da conta', () => {
  it('procura o e-mail em outras contas, ignorando a do próprio profissional', async () => {
    const database = createDatabase({ 1: 1 });

    await expect(
      createRepository(database).emailInUseByOther(' outra@unieuro.com.br ', 7),
    ).resolves.toBe(true);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT 1 FROM profissional WHERE email = ? AND id <> ? LIMIT 1',
      ['outra@unieuro.com.br', 7],
    );
  });

  it('procura o CRM em outras contas, ignorando a do próprio profissional', async () => {
    const database = createDatabase();

    await expect(createRepository(database).crmInUseByOther('54321', 'GO', 7)).resolves.toBe(false);
    expect(database.getFirstAsync).toHaveBeenCalledWith(
      'SELECT 1 FROM profissional WHERE crm_numero = ? AND uf_crm = ? AND id <> ? LIMIT 1',
      ['54321', 'GO', 7],
    );
  });

  it('atualiza os dados do cadastro e a data da última alteração', async () => {
    const database = createDatabase();

    await createRepository(database).updateProfile(
      7,
      { name: 'Ana Souza', email: 'ana@unieuro.com.br', crmNumber: '54321', crmState: 'GO' },
      '2026-10-07T12:00:00.000Z',
    );

    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE profissional SET nome = ?, email = ?, crm_numero = ?'),
      ['Ana Souza', 'ana@unieuro.com.br', '54321', 'GO', '2026-10-07T12:00:00.000Z', 7],
    );
  });

  it('troca o hash da senha', async () => {
    const database = createDatabase();

    await createRepository(database).updatePasswordHash(7, 'novo-hash', '2026-10-07T12:00:00.000Z');

    expect(database.runAsync).toHaveBeenCalledWith(
      'UPDATE profissional SET senha_hash = ?, last_update = ?, senha_provisoria = 0 WHERE id = ?',
      ['novo-hash', '2026-10-07T12:00:00.000Z', 7],
    );
  });

  it('desativa só uma conta ativa, gravando a data da desativação', async () => {
    const database = createDatabase();

    await createRepository(database).deactivate(7, '2026-10-07T12:00:00.000Z');

    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringMatching(
        /SET ativo = 0, desativacao = \?, last_update = \?\s+WHERE id = \? AND ativo = 1/,
      ),
      ['2026-10-07T12:00:00.000Z', '2026-10-07T12:00:00.000Z', 7],
    );
  });
});

describe('ações do superusuário sobre a conta de um médico', () => {
  const SUPERUSUARIO = 1;
  const AGORA = '2026-11-26T12:00:00.000Z';
  const SO_MEDICO_ATIVO_A_PEDIDO_DO_SUPERUSUARIO =
    /WHERE id = \? AND ativo = 1 AND perfil = 'medico' AND EXISTS \(SELECT 1 FROM profissional s\s+WHERE s\.id = \? AND s\.perfil = 'superusuario' AND s\.ativo = 1\)/;

  it('desativa só a conta ativa de um médico, a pedido de um superusuário ativo', async () => {
    const database = createDatabase();

    await expect(createRepository(database).deactivateDoctor(7, SUPERUSUARIO, AGORA)).resolves.toBe(
      true,
    );
    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringMatching(SO_MEDICO_ATIVO_A_PEDIDO_DO_SUPERUSUARIO),
      [AGORA, AGORA, 7, SUPERUSUARIO],
    );
    expect(jest.mocked(database.runAsync).mock.calls[0][0]).toMatch(
      /SET ativo = 0, desativacao = \?, last_update = \?/,
    );
  });

  it('avisa quando o banco não desativou nada', async () => {
    const database = createDatabase();
    database.runAsync.mockResolvedValueOnce({ lastInsertRowId: 0, changes: 0 });

    await expect(createRepository(database).deactivateDoctor(7, SUPERUSUARIO, AGORA)).resolves.toBe(
      false,
    );
  });

  it('troca a senha só de um médico com a conta ativa, a pedido de um superusuário ativo', async () => {
    const database = createDatabase();

    await expect(
      createRepository(database).resetDoctorPassword(7, SUPERUSUARIO, 'novo-hash', AGORA),
    ).resolves.toBe(true);
    expect(database.runAsync).toHaveBeenCalledWith(
      expect.stringMatching(SO_MEDICO_ATIVO_A_PEDIDO_DO_SUPERUSUARIO),
      ['novo-hash', AGORA, 7, SUPERUSUARIO],
    );
    expect(jest.mocked(database.runAsync).mock.calls[0][0]).toMatch(
      /SET senha_hash = \?, last_update = \?/,
    );
  });

  it('avisa quando o banco não trocou a senha', async () => {
    const database = createDatabase();
    database.runAsync.mockResolvedValueOnce({ lastInsertRowId: 0, changes: 0 });

    await expect(
      createRepository(database).resetDoctorPassword(7, SUPERUSUARIO, 'novo-hash', AGORA),
    ).resolves.toBe(false);
  });
});

describe('duplicidade de CPF com a proteção real', () => {
  // Banco em memória que só entende o que o repositório pergunta: guarda o
  // índice de cada CPF gravado e responde se um índice já existe.
  function createMemoryDatabase() {
    const indices = new Set<string>();
    const database = {
      getFirstAsync: jest.fn(async (_sql: string, params: string[]) =>
        indices.has(params[0]) ? { 1: 1 } : null,
      ),
      runAsync: jest.fn(async (_sql: string, params: string[]) => {
        indices.add(params[5]);
        return { lastInsertRowId: 1, changes: 1 };
      }),
    };
    return database as typeof database & SQLiteDatabase;
  }

  const realProtector = createCpfProtector(async () => new Uint8Array(32).fill(4), webCryptoAesGcm);

  const newProfessional = (cpf: string) => ({
    name: 'Ana Carolina Souza',
    email: 'ana.souza@unieuro.com.br',
    crmNumber: '12345',
    crmState: 'DF',
    cpf,
    passwordHash: 'hash-da-senha',
    createdAt: '2026-09-26T13:00:00.000Z',
  });

  it('reconhece o CPF já cadastrado e aceita outro CPF', async () => {
    const database = createMemoryDatabase();
    const repository = createProfessionalRepository(async () => database, realProtector);

    await expect(repository.cpfExists(CPF)).resolves.toBe(false);
    await repository.insert(newProfessional(CPF));

    await expect(repository.cpfExists(CPF)).resolves.toBe(true);
    await expect(repository.cpfExists('52998224725')).resolves.toBe(false);
  });

  it('não grava o CPF em texto em nenhuma parte do que vai ao banco', async () => {
    const database = createMemoryDatabase();
    const repository = createProfessionalRepository(async () => database, realProtector);

    await repository.insert(newProfessional(CPF));

    expect(JSON.stringify(database.runAsync.mock.calls)).not.toContain(CPF);
  });
});
