import type { SQLiteDatabase } from 'expo-sqlite';

import { createAttendanceRepository, type PatientRecord } from '@/db/attendance-repository';
import { createCpfProtector } from '@/db/cpf-protection';
import { migrate } from '@/db/database';
import { createProfessionalRepository } from '@/db/professional-repository';
import { MIGRATIONS, SCHEMA_VERSION } from '@/db/schema';
import {
  findPatientWithExamsFor,
  type PatientDetailRepository,
} from '@/features/home/patient-detail';
import {
  filterPatients,
  listPatientCpfsFor,
  listPatientsFor,
  toPatientSummary,
  type PatientListRepository,
} from '@/features/home/patients';

import { createTempDatabase, type TempDatabase } from '../test-support/real-sqlite';
import { webCryptoAesGcm } from '../test-support/web-crypto-aes-gcm';

// Testes de integração da #49 com SQLite de verdade: rodam as migrations reais,
// gravam pelos repositórios e passam pela regra da lista de pacientes, que decide
// o que cada profissional pode ver.

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

const protector = createCpfProtector(async () => new Uint8Array(32).fill(9), webCryptoAesGcm);

const CRIADO_EM = '2026-09-26T13:00:00.000Z';
const AGORA = '2026-11-13T10:00:00.000Z';

const TAUIL = {
  name: 'Carlos Bernardo Tauil',
  email: 'tauil@unieuro.com.br',
  crmNumber: '12771',
  crmState: 'DF',
  cpf: '11144477735',
};
const ANA = {
  name: 'Ana Carolina Souza',
  email: 'ana.souza@unieuro.com.br',
  crmNumber: '12345',
  crmState: 'DF',
  cpf: '52998224725',
};
const PAULO = {
  name: 'Paulo Henrique Rocha',
  email: 'paulo.rocha@unieuro.com.br',
  crmNumber: '23456',
  crmState: 'DF',
  cpf: '39053344705',
};

const paciente = (name: string, cpf: string): PatientRecord => ({
  name,
  cpf,
  birthDate: '1948-03-14',
  schoolingYears: 5,
  sex: 'masculino',
});
const JOSE = paciente('José Alves Martins', '86288366757');
const MARIA = paciente('Maria das Graças Lima', '15350946056');

let temp: TempDatabase;
let database: SQLiteDatabase;
let professionals: ReturnType<typeof createProfessionalRepository>;
let attendances: ReturnType<typeof createAttendanceRepository>;

const conta = (dados: typeof TAUIL) => ({
  ...dados,
  passwordHash: 'hash-da-senha',
  createdAt: CRIADO_EM,
});

async function cadastrar(dados: typeof TAUIL) {
  await professionals.insert(conta(dados));
  return (await professionals.findByEmail(dados.email))!;
}

/** Cria a conta do administrador, o primeiro superusuário do tablet. */
async function criarAdministrador(dados: typeof TAUIL = TAUIL) {
  await professionals.insertSuperuser(conta(dados), null);
  return (await professionals.findByEmail(dados.email))!;
}

const perfilDe = async (id: number) => (await professionals.findById(id))!.superuser;

beforeEach(async () => {
  temp = createTempDatabase();
  database = temp.open();
  await migrate(database, protector);
  professionals = createProfessionalRepository(async () => database, protector);
  attendances = createAttendanceRepository(async () => database, protector);
});

afterEach(async () => {
  await database.closeAsync();
  temp.cleanup();
});

describe('conta do administrador', () => {
  it('o tablet começa sem superusuário', async () => {
    await expect(professionals.hasSuperuser()).resolves.toBe(false);
  });

  it('o cadastro comum cria médico, mesmo sendo a primeira conta do tablet', async () => {
    const ana = await cadastrar(ANA);

    expect(ana.superuser).toBe(false);
    await expect(professionals.hasSuperuser()).resolves.toBe(false);
  });

  it('cria a conta do administrador quando o tablet não tem superusuário', async () => {
    await cadastrar(ANA);

    await expect(professionals.insertSuperuser(conta(TAUIL), null)).resolves.toBe(true);

    expect(await professionals.findByEmail(TAUIL.email)).toMatchObject({
      superuser: true,
      superuserGrantedBy: null,
    });
    await expect(professionals.hasSuperuser()).resolves.toBe(true);
  });

  it('não cria um segundo administrador sem um superusuário pedir', async () => {
    await criarAdministrador();

    await expect(professionals.insertSuperuser(conta(ANA), null)).resolves.toBe(false);
    await expect(professionals.findByEmail(ANA.email)).resolves.toBeNull();
  });

  it('não cria administrador de novo se o único superusuário foi desativado', async () => {
    const tauil = await criarAdministrador();
    await professionals.deactivate(tauil.id, AGORA);

    await expect(professionals.insertSuperuser(conta(ANA), null)).resolves.toBe(false);
  });

  it('guarda o CPF do administrador cifrado, como o de qualquer conta', async () => {
    const tauil = await criarAdministrador();
    await database.closeAsync();

    expect(temp.rawContains(TAUIL.cpf)).toBe(false);
    database = temp.open();
    await expect(professionals.getCpf(tauil.id)).resolves.toBe(TAUIL.cpf);
  });
});

describe('superusuário só nasce de superusuário', () => {
  it('o superusuário cria outra conta de superusuário', async () => {
    const tauil = await criarAdministrador();

    await expect(professionals.insertSuperuser(conta(ANA), tauil.id)).resolves.toBe(true);
    expect(await professionals.findByEmail(ANA.email)).toMatchObject({
      superuser: true,
      superuserGrantedBy: tauil.id,
    });
  });

  it('um médico comum não cria superusuário', async () => {
    await criarAdministrador();
    const paulo = await cadastrar(PAULO);

    await expect(professionals.insertSuperuser(conta(ANA), paulo.id)).resolves.toBe(false);
    await expect(professionals.findByEmail(ANA.email)).resolves.toBeNull();
  });

  it('um superusuário com a conta desativada não cria superusuário', async () => {
    const tauil = await criarAdministrador();
    await professionals.deactivate(tauil.id, AGORA);

    await expect(professionals.insertSuperuser(conta(ANA), tauil.id)).resolves.toBe(false);
  });

  it('o superusuário torna outro médico superusuário', async () => {
    const tauil = await criarAdministrador();
    const ana = await cadastrar(ANA);

    await expect(professionals.promoteToSuperuser(ana.id, tauil.id, AGORA)).resolves.toBe(true);

    expect(await professionals.findById(ana.id)).toMatchObject({
      superuser: true,
      superuserGrantedBy: tauil.id,
      updatedAt: AGORA,
    });
  });

  it('o médico comum não guarda quem concedeu perfil nenhum', async () => {
    await criarAdministrador();
    const ana = await cadastrar(ANA);

    expect(ana.superuserGrantedBy).toBeNull();
  });

  it('o banco recusa registrar quem concedeu o perfil a um médico comum', async () => {
    const tauil = await criarAdministrador();
    const ana = await cadastrar(ANA);

    await expect(
      database.runAsync('UPDATE profissional SET superusuario_por = ? WHERE id = ?', [
        tauil.id,
        ana.id,
      ]),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it('um médico comum não promove ninguém, nem a si mesmo', async () => {
    await criarAdministrador();
    const ana = await cadastrar(ANA);
    const paulo = await cadastrar(PAULO);

    await expect(professionals.promoteToSuperuser(paulo.id, ana.id, AGORA)).resolves.toBe(false);
    await expect(professionals.promoteToSuperuser(ana.id, ana.id, AGORA)).resolves.toBe(false);

    expect(await perfilDe(ana.id)).toBe(false);
    expect(await perfilDe(paulo.id)).toBe(false);
  });

  it('um superusuário com a conta desativada não promove ninguém', async () => {
    const tauil = await criarAdministrador();
    const ana = await cadastrar(ANA);
    await professionals.deactivate(tauil.id, AGORA);

    await expect(professionals.promoteToSuperuser(ana.id, tauil.id, AGORA)).resolves.toBe(false);
    expect(await perfilDe(ana.id)).toBe(false);
  });

  it('não promove uma conta desativada', async () => {
    const tauil = await criarAdministrador();
    const ana = await cadastrar(ANA);
    await professionals.deactivate(ana.id, AGORA);

    await expect(professionals.promoteToSuperuser(ana.id, tauil.id, AGORA)).resolves.toBe(false);
    expect(await perfilDe(ana.id)).toBe(false);
  });

  it('o banco recusa um perfil que não existe', async () => {
    const tauil = await criarAdministrador();

    await expect(
      database.runAsync("UPDATE profissional SET perfil = 'administrador' WHERE id = ?", [
        tauil.id,
      ]),
    ).rejects.toThrow(/CHECK constraint failed/);
  });
});

describe('banco da versão 8, de antes do perfil', () => {
  it('chega à versão atual com todas as contas como médico', async () => {
    const legacyTemp = createTempDatabase();
    const legacy = legacyTemp.open();
    await legacy.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    for (const step of MIGRATIONS.slice(0, 8)) {
      if (typeof step === 'string') await legacy.execAsync(step);
      else await step(legacy, protector);
    }
    await legacy.execAsync('PRAGMA user_version = 8');
    for (const dados of [TAUIL, ANA]) {
      await legacy.runAsync(
        `INSERT INTO profissional (nome, email, crm_numero, uf_crm, cpf_cifrado, cpf_indice, senha_hash, criacao, last_update)
         VALUES (?, ?, ?, ?, ?, ?, 'hash-da-senha', ?, ?)`,
        [
          dados.name,
          dados.email,
          dados.crmNumber,
          dados.crmState,
          await protector.encrypt(dados.cpf),
          await protector.blindIndex(dados.cpf),
          CRIADO_EM,
          CRIADO_EM,
        ],
      );
    }

    await migrate(legacy, protector);

    await expect(legacy.getFirstAsync('PRAGMA user_version')).resolves.toEqual({
      user_version: SCHEMA_VERSION,
    });
    await expect(
      legacy.getAllAsync('SELECT nome, perfil FROM profissional ORDER BY id'),
    ).resolves.toEqual([
      { nome: TAUIL.name, perfil: 'medico' },
      { nome: ANA.name, perfil: 'medico' },
    ]);
    // Sem superusuário, o tablet atualizado pode criar a conta do administrador.
    const contas = createProfessionalRepository(async () => legacy, protector);
    await expect(
      contas.insertSuperuser({ ...conta(PAULO), email: 'admin@unieuro.com.br' }, null),
    ).resolves.toBe(true);
    await legacy.closeAsync();
    legacyTemp.cleanup();
  });
});

describe('contas listadas na área do superusuário (#119)', () => {
  // Quem pede a lista em quase todos os casos
  let tauil: Awaited<ReturnType<typeof criarAdministrador>>;

  beforeEach(async () => {
    tauil = await criarAdministrador();
  });

  const contaDe = async (email: string) =>
    (await professionals.listAccounts(tauil.id)).find((account) => account.email === email);

  it('conta os exames que cada profissional aplicou', async () => {
    const ana = await cadastrar(ANA);
    const paulo = await cadastrar(PAULO);
    await attendances.createAttendance({
      patient: JOSE,
      professionalId: ana.id,
      startedAt: '2026-10-02T12:00:00.000Z',
    });
    const jose = (await attendances.findPatientByCpf(JOSE.cpf))!;
    await attendances.createAttendance({
      patient: { id: jose.id },
      professionalId: ana.id,
      startedAt: '2026-10-05T17:32:00.000Z',
    });
    await attendances.createAttendance({
      patient: MARIA,
      professionalId: paulo.id,
      startedAt: '2026-10-03T13:00:00.000Z',
    });

    expect((await contaDe(ANA.email))?.examCount).toBe(2);
    expect((await contaDe(PAULO.email))?.examCount).toBe(1);
  });

  it('lista com 0 exames quem ainda não aplicou nenhum', async () => {
    await cadastrar(ANA);

    expect((await contaDe(ANA.email))?.examCount).toBe(0);
  });

  it('lista em ordem alfabética, com o superusuário e as contas desativadas', async () => {
    const paulo = await cadastrar(PAULO);
    await cadastrar(ANA);
    await professionals.deactivate(paulo.id, AGORA);

    const contas = await professionals.listAccounts(tauil.id);

    expect(contas.map(({ name, active, superuser }) => [name, active, superuser])).toEqual([
      [ANA.name, true, false],
      [TAUIL.name, true, true],
      [PAULO.name, false, false],
    ]);
  });

  it('não traz a senha nem o CPF de ninguém', async () => {
    await cadastrar(ANA);

    const contas = await professionals.listAccounts(tauil.id);

    expect(JSON.stringify(contas)).not.toContain('hash-da-senha');
    expect(JSON.stringify(contas)).not.toContain(ANA.cpf);
  });

  it('não responde a um médico comum, nem chamada direto', async () => {
    const ana = await cadastrar(ANA);

    await expect(professionals.listAccounts(ana.id)).resolves.toEqual([]);
  });

  it('não responde a um superusuário com a conta desativada', async () => {
    await cadastrar(ANA);
    await professionals.deactivate(tauil.id, AGORA);

    await expect(professionals.listAccounts(tauil.id)).resolves.toEqual([]);
  });

  it('não responde a quem não existe', async () => {
    await cadastrar(ANA);

    await expect(professionals.listAccounts(9999)).resolves.toEqual([]);
  });
});

describe('superusuário desativa a conta de um médico', () => {
  let tauil: Awaited<ReturnType<typeof criarAdministrador>>;
  let ana: Awaited<ReturnType<typeof cadastrar>>;

  beforeEach(async () => {
    tauil = await criarAdministrador();
    ana = await cadastrar(ANA);
  });

  it('desativa a conta do médico, com a data, sem apagar o registro', async () => {
    await expect(professionals.deactivateDoctor(ana.id, tauil.id, AGORA)).resolves.toBe(true);

    expect(await professionals.findById(ana.id)).toMatchObject({
      active: false,
      deactivatedAt: AGORA,
      updatedAt: AGORA,
    });
  });

  it('um médico comum não desativa ninguém, nem chamada direto', async () => {
    const paulo = await cadastrar(PAULO);

    await expect(professionals.deactivateDoctor(ana.id, paulo.id, AGORA)).resolves.toBe(false);
    expect((await professionals.findById(ana.id))!.active).toBe(true);
  });

  it('um superusuário com a conta desativada não desativa ninguém', async () => {
    await professionals.deactivate(tauil.id, AGORA);

    await expect(professionals.deactivateDoctor(ana.id, tauil.id, AGORA)).resolves.toBe(false);
    expect((await professionals.findById(ana.id))!.active).toBe(true);
  });

  it('um superusuário não desativa outro superusuário', async () => {
    await professionals.insertSuperuser(conta(PAULO), tauil.id);
    const paulo = (await professionals.findByEmail(PAULO.email))!;

    await expect(professionals.deactivateDoctor(paulo.id, tauil.id, AGORA)).resolves.toBe(false);
    await expect(professionals.deactivateDoctor(tauil.id, tauil.id, AGORA)).resolves.toBe(false);
    expect((await professionals.findById(paulo.id))!.active).toBe(true);
  });

  it('não mexe numa conta já desativada, e a data da primeira desativação fica', async () => {
    await professionals.deactivate(ana.id, '2026-11-01T12:00:00.000Z');

    await expect(professionals.deactivateDoctor(ana.id, tauil.id, AGORA)).resolves.toBe(false);
    expect((await professionals.findById(ana.id))!.deactivatedAt).toBe('2026-11-01T12:00:00.000Z');
  });
});

describe('superusuário redefine a senha de um médico', () => {
  let tauil: Awaited<ReturnType<typeof criarAdministrador>>;
  let ana: Awaited<ReturnType<typeof cadastrar>>;

  beforeEach(async () => {
    tauil = await criarAdministrador();
    ana = await cadastrar(ANA);
  });

  const senhaDe = async (id: number) => (await professionals.findById(id))!.passwordHash;

  it('troca a senha do médico e a data da última alteração', async () => {
    await expect(
      professionals.resetDoctorPassword(ana.id, tauil.id, 'novo-hash', AGORA),
    ).resolves.toBe(true);

    expect(await professionals.findById(ana.id)).toMatchObject({
      passwordHash: 'novo-hash',
      updatedAt: AGORA,
    });
  });

  it('um médico comum não troca a senha de ninguém, nem chamada direto', async () => {
    const paulo = await cadastrar(PAULO);

    await expect(
      professionals.resetDoctorPassword(ana.id, paulo.id, 'novo-hash', AGORA),
    ).resolves.toBe(false);
    await expect(senhaDe(ana.id)).resolves.toBe('hash-da-senha');
  });

  it('um superusuário com a conta desativada não troca a senha de ninguém', async () => {
    await professionals.deactivate(tauil.id, AGORA);

    await expect(
      professionals.resetDoctorPassword(ana.id, tauil.id, 'novo-hash', AGORA),
    ).resolves.toBe(false);
    await expect(senhaDe(ana.id)).resolves.toBe('hash-da-senha');
  });

  it('não troca a senha de um superusuário, nem a do próprio', async () => {
    await professionals.insertSuperuser(conta(PAULO), tauil.id);
    const paulo = (await professionals.findByEmail(PAULO.email))!;

    await expect(
      professionals.resetDoctorPassword(paulo.id, tauil.id, 'novo-hash', AGORA),
    ).resolves.toBe(false);
    await expect(
      professionals.resetDoctorPassword(tauil.id, tauil.id, 'novo-hash', AGORA),
    ).resolves.toBe(false);
    await expect(senhaDe(paulo.id)).resolves.toBe('hash-da-senha');
  });

  it('não troca a senha de uma conta desativada', async () => {
    await professionals.deactivate(ana.id, AGORA);

    await expect(
      professionals.resetDoctorPassword(ana.id, tauil.id, 'novo-hash', AGORA),
    ).resolves.toBe(false);
    await expect(senhaDe(ana.id)).resolves.toBe('hash-da-senha');
  });
});

describe('atendimentos de todos os profissionais', () => {
  let tauil: { id: number; superuser: boolean };
  let ana: { id: number; superuser: boolean };
  let paulo: { id: number; superuser: boolean };
  // O repositório do atendimento atende ao contrato da lista de pacientes.
  let lista: PatientListRepository;

  async function estado(attendanceId: number, novo: string) {
    await database.runAsync('UPDATE avaliacao SET estado = ? WHERE id = ?', [novo, attendanceId]);
  }

  beforeEach(async () => {
    tauil = await criarAdministrador();
    ana = await cadastrar(ANA);
    paulo = await cadastrar(PAULO);
    lista = attendances;

    // José: atendido pela Ana e, depois, pelo Paulo. Maria: só pelo Paulo.
    await attendances.createAttendance({
      patient: JOSE,
      professionalId: ana.id,
      startedAt: '2026-10-02T12:00:00.000Z',
    });
    const jose = (await attendances.findPatientByCpf(JOSE.cpf))!;
    const { attendanceId: doPaulo } = await attendances.createAttendance({
      patient: { id: jose.id },
      professionalId: paulo.id,
      startedAt: '2026-10-05T17:32:00.000Z',
    });
    await estado(doPaulo, 'concluida');
    await attendances.createAttendance({
      patient: MARIA,
      professionalId: paulo.id,
      startedAt: '2026-10-03T13:00:00.000Z',
    });
  });

  it('Cenário: responsável vê todos os atendimentos', async () => {
    const pacientes = await listPatientsFor(tauil, lista);

    expect(pacientes.map((p) => [p.name, p.attendedBy])).toEqual(
      expect.arrayContaining([
        [JOSE.name, PAULO.name],
        [MARIA.name, PAULO.name],
      ]),
    );
    expect(pacientes).toHaveLength(2);
  });

  it('resume os atendimentos de todos e mostra quem fez o mais recente', async () => {
    const pacientes = await listPatientsFor(tauil, lista);
    const jose = pacientes.find((p) => p.name === JOSE.name);

    expect(jose).toEqual({
      id: expect.any(Number),
      name: JOSE.name,
      recordNumber: '2026-0001',
      attendanceCount: 2,
      lastStartedAt: '2026-10-05T17:32:00.000Z',
      lastState: 'concluida',
      attendedBy: PAULO.name,
      professionalIds: expect.any(Array),
      professionalNames: expect.any(Array),
    });
    expect([...jose!.professionalIds!].sort()).toEqual([ana.id, paulo.id].sort());
    expect([...jose!.professionalNames!].sort()).toEqual([ANA.name, PAULO.name].sort());
  });

  it('Cenário: médico comum não vê o que outro coletou', async () => {
    const daAna = await listPatientsFor(ana, lista);
    const doPaulo = await listPatientsFor(paulo, lista);

    expect(daAna.map((p) => p.name)).toEqual([JOSE.name]);
    expect(daAna[0]).toMatchObject({ attendanceCount: 1 });
    expect(daAna[0]).not.toHaveProperty('attendedBy');
    expect(doPaulo.map((p) => p.name).sort()).toEqual([JOSE.name, MARIA.name].sort());
  });

  it('a consulta de todos não responde a um médico comum, nem chamada direto', async () => {
    await expect(attendances.listAllAttendedPatients(ana.id)).resolves.toEqual([]);
    await expect(attendances.listAllAttendedPatientCpfs(ana.id)).resolves.toEqual([]);
  });

  it('a consulta de todos não responde a quem não existe', async () => {
    await expect(attendances.listAllAttendedPatients(9999)).resolves.toEqual([]);
  });

  it('a consulta de todos não responde a um superusuário com a conta desativada', async () => {
    await professionals.deactivate(tauil.id, AGORA);

    await expect(attendances.listAllAttendedPatients(tauil.id)).resolves.toEqual([]);
    await expect(attendances.listAllAttendedPatientCpfs(tauil.id)).resolves.toEqual([]);
  });

  it('quem foi promovido passa a ver os atendimentos de todos', async () => {
    await professionals.promoteToSuperuser(ana.id, tauil.id, AGORA);
    const promovida = (await professionals.findById(ana.id))!;

    const pacientes = await listPatientsFor(promovida, lista);

    expect(pacientes.map((p) => p.name).sort()).toEqual([JOSE.name, MARIA.name].sort());
  });

  it('o superusuário busca pelo CPF os pacientes de todos; o médico, só os dele', async () => {
    const doTauil = await listPatientCpfsFor(tauil, lista);
    const daAna = await listPatientCpfsFor(ana, lista);

    expect(doTauil.map((p) => p.cpf).sort()).toEqual([JOSE.cpf, MARIA.cpf].sort());
    expect(daAna.map((p) => p.cpf)).toEqual([JOSE.cpf]);
  });

  it('o aviso de CPF pode identificar o paciente para o superusuário ativo', async () => {
    await expect(
      attendances.findPatientByCpfForProfessional(MARIA.cpf, tauil.id),
    ).resolves.toMatchObject({
      name: MARIA.name,
      recordNumber: '2026-0002',
    });
  });

  it('não deixa o CPF dos pacientes legível no arquivo do banco', async () => {
    await listPatientCpfsFor(tauil, lista);
    await database.closeAsync();

    expect(temp.rawContains(JOSE.cpf)).toBe(false);
    expect(temp.rawContains(MARIA.cpf)).toBe(false);
    database = temp.open();
  });

  describe('tela do paciente', () => {
    // O repositório do atendimento atende ao contrato da tela do paciente.
    let detalhe: PatientDetailRepository;
    const idDe = async (cpf: string) => (await attendances.findPatientByCpf(cpf))!.id;

    beforeEach(() => {
      detalhe = attendances;
    });

    it('o superusuário abre o paciente de outro médico, com os exames de todos e quem aplicou', async () => {
      const jose = await findPatientWithExamsFor(tauil, detalhe, await idDe(JOSE.cpf));

      expect(jose).toMatchObject({ name: JOSE.name, recordNumber: '2026-0001' });
      expect(jose!.exams).toEqual([
        {
          id: expect.any(Number),
          startedAt: '2026-10-05T17:32:00.000Z',
          state: 'concluida',
          appliedBy: PAULO.name,
          professionalId: expect.any(Number),
          marking: null,
        },
        {
          id: expect.any(Number),
          startedAt: '2026-10-02T12:00:00.000Z',
          state: 'aguardando_consentimento',
          appliedBy: ANA.name,
          professionalId: expect.any(Number),
          marking: null,
        },
      ]);
    });

    it('o detalhe do superusuário tem os mesmos exames que a lista conta', async () => {
      const pacientes = await listPatientsFor(tauil, lista);

      for (const paciente of pacientes) {
        const aberto = await findPatientWithExamsFor(tauil, detalhe, paciente.id);
        expect(aberto!.exams).toHaveLength(paciente.attendanceCount);
      }
    });

    it('o médico comum abre só os pacientes dele, com os exames que ele aplicou', async () => {
      const joseDaAna = await findPatientWithExamsFor(ana, detalhe, await idDe(JOSE.cpf));
      const mariaParaAna = await findPatientWithExamsFor(ana, detalhe, await idDe(MARIA.cpf));

      expect(joseDaAna!.exams).toHaveLength(1);
      expect(joseDaAna!.exams[0]).not.toHaveProperty('appliedBy');
      expect(mariaParaAna).toBeNull();
    });

    it('a consulta de todos não abre paciente para um médico comum, nem chamada direto', async () => {
      await expect(
        attendances.findAnyPatientWithExams(ana.id, await idDe(MARIA.cpf)),
      ).resolves.toBeNull();
    });

    it('a consulta de todos não abre paciente para um superusuário desativado nem para quem não existe', async () => {
      const maria = await idDe(MARIA.cpf);
      await professionals.deactivate(tauil.id, AGORA);

      await expect(attendances.findAnyPatientWithExams(tauil.id, maria)).resolves.toBeNull();
      await expect(attendances.findAnyPatientWithExams(9999, maria)).resolves.toBeNull();
    });

    it('o superusuário recebe "não encontrado" para um paciente que não existe', async () => {
      await expect(findPatientWithExamsFor(tauil, detalhe, 9999)).resolves.toBeNull();
    });

    it('quem foi promovido passa a abrir os pacientes de outros médicos', async () => {
      await professionals.promoteToSuperuser(ana.id, tauil.id, AGORA);
      const promovida = (await professionals.findById(ana.id))!;

      const maria = await findPatientWithExamsFor(promovida, detalhe, await idDe(MARIA.cpf));

      expect(maria!.exams.map((exame) => exame.appliedBy)).toEqual([PAULO.name]);
    });
  });
});
