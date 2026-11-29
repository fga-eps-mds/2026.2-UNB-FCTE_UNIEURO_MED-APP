import type { PatientRecord } from '@/db/attendance-repository';
import { createInterruptionRepository } from '@/db/interruption-repository';
import { createMarkingRepository } from '@/db/marking-repository';
import { createModelResultRepository } from '@/db/model-result-repository';
import { verifyPassword } from '@/features/auth/password';

import {
  abrirTabletSincronizavel,
  alterar,
  aplicarDireto,
  ASSINATURA,
  atender,
  cadastrar,
  CPF_DO_RESPONSAVEL,
  DESISTIU_EM,
  enviarDireto,
  enviarPorArquivo,
  estado,
  finalizar,
  pacoteDireto,
  RESULTADO,
  type TabletSincronizavel,
} from '../test-support/sincronizacao';
import {
  ANA,
  BRUNO,
  CPF_DA_ANA,
  CPF_DO_BRUNO,
  hashDaSenhaDeTeste,
  SENHA_DE_TESTE,
} from '../test-support/tablet';

// Um banco e uma chave de CPF por tablet. Só o arquivo e o Nearby ficam de fora.

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('node:crypto');
  return {
    getRandomBytesAsync: async (size: number) => new Uint8Array(crypto.randomBytes(size)),
  };
});

const CARLA = {
  name: 'Carla Dias',
  email: 'carla.dias@unieuro.com.br',
  crmNumber: '33333',
  crmState: 'DF',
};
const CPF_DA_CARLA = '33344455506';

const JOSE: PatientRecord = {
  name: 'José Alves Martins',
  cpf: '52998224725',
  birthDate: '1948-03-14',
  schoolingYears: 5,
  sex: 'masculino',
};
const MARIA: PatientRecord = {
  name: 'Maria das Graças Lima',
  cpf: '39053344705',
  birthDate: '1950-07-02',
  schoolingYears: 8,
  sex: 'feminino',
};

const MENOR_UUID = '00000000-0000-4000-8000-000000000001';
const MAIOR_UUID = 'ffffffff-ffff-4fff-bfff-ffffffffffff';

const abertos: TabletSincronizavel[] = [];

async function tablets(quantidade: number, tamanhoDoLote?: number) {
  const novos = [];
  for (let i = 0; i < quantidade; i += 1) {
    novos.push(await abrirTabletSincronizavel({ tamanhoDoLote }));
  }
  abertos.push(...novos);
  return novos;
}

afterEach(async () => {
  for (const tablet of abertos.splice(0)) await tablet.fechar();
});

const professionals = async (tablet: TabletSincronizavel) => (await estado(tablet)).profissionais;

const conflitos = (tablet: TabletSincronizavel) =>
  tablet.database.getAllAsync<{ tipo: string; tabela: string; motivo: string; dados: string }>(
    'SELECT tipo, tabela, motivo, dados FROM sync_conflito ORDER BY id',
  );

describe('profissionais', () => {
  it('profissional cadastrado em um tablet entra no outro com a mesma senha', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);

    const result = await enviarPorArquivo(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: { professionals: { inserted: 1, updated: 0, unified: 0 }, quarantined: 0 },
    });
    const copied = await tabletB.repository.findByEmail(ANA.email);
    expect(copied).toMatchObject({ name: ANA.name, active: true });
    await expect(verifyPassword(SENHA_DE_TESTE, copied!.passwordHash)).resolves.toBe(true);
  });

  it('o CPF chega protegido com a chave do tablet que recebe, nunca em texto', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);

    await enviarPorArquivo(tabletA, tabletB);

    const copied = await tabletB.repository.findByEmail(ANA.email);
    await expect(tabletB.repository.getCpf(copied!.id)).resolves.toBe(CPF_DA_ANA);
    await expect(tabletB.repository.cpfExists(CPF_DA_ANA)).resolves.toBe(true);
    const [fromA, fromB] = await Promise.all(
      [tabletA, tabletB].map((tablet) =>
        tablet.database.getFirstAsync<{ cpf_cifrado: string; cpf_indice: string }>(
          'SELECT cpf_cifrado, cpf_indice FROM profissional',
        ),
      ),
    );
    expect(fromB!.cpf_indice).not.toBe(fromA!.cpf_indice);
    expect(fromB!.cpf_cifrado).not.toBe(fromA!.cpf_cifrado);
    expect(tabletB.temp.rawContains(CPF_DA_ANA)).toBe(false);
  });

  it('dois tablets ficam iguais depois de trocar pacotes nos dois sentidos', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO);

    await enviarPorArquivo(tabletA, tabletB);
    await enviarPorArquivo(tabletB, tabletA);

    const stateA = await estado(tabletA);
    expect(stateA.profissionais).toHaveLength(2);
    expect(await estado(tabletB)).toEqual(stateA);
  });

  it('importar o mesmo pacote duas vezes não muda nada na segunda vez', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const pacote = await tabletA.sync.exportPackage();

    await tabletB.sync.importPackage(pacote.contents, pacote.code);
    const before = await estado(tabletB);
    const second = await tabletB.sync.importPackage(pacote.contents, pacote.code);

    expect(second).toMatchObject({
      ok: true,
      summary: { professionals: { inserted: 0, updated: 0 }, skipped: 1 },
    });
    expect(await estado(tabletB)).toEqual(before);
  });

  it('três tablets convergem mesmo sem o primeiro e o último se encontrarem', async () => {
    const [a, b, c] = await tablets(3);
    await cadastrar(a, ANA, CPF_DA_ANA);
    await cadastrar(b, BRUNO, CPF_DO_BRUNO);
    await cadastrar(c, CARLA, CPF_DA_CARLA);

    await enviarDireto(a, b);
    await enviarDireto(b, c);
    await enviarDireto(c, b);
    await enviarDireto(b, a);

    const stateA = await estado(a);
    expect(stateA.profissionais).toHaveLength(3);
    expect(await estado(b)).toEqual(stateA);
    expect(await estado(c)).toEqual(stateA);
  });

  it('uma edição posterior chega ao outro tablet sem virar conflito', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    await alterar(tabletA, 'profissional', { nome: 'Ana Souza Lima' }, 'email = ?', [ANA.email]);
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: { professionals: { updated: 1 }, conflicts: 0 },
    });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('edição concorrente termina na mesma versão, e a perdedora fica no tablet que viu as duas', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    // Horas separadas, para não depender do desempate.
    const where = ['email = ?', [ANA.email]] as const;
    await alterar(tabletA, 'profissional', { nome: 'Ana no A' }, ...where, Date.now() + 1_000);
    await alterar(tabletB, 'profissional', { nome: 'Ana no B' }, ...where, Date.now() + 2_000);
    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    const stateA = await professionals(tabletA);
    expect(stateA).toEqual([expect.objectContaining({ nome: 'Ana no B' })]);
    expect(await professionals(tabletB)).toEqual(stateA);
    expect(await conflitos(tabletB)).toEqual([
      expect.objectContaining({
        tipo: 'versao_perdedora',
        dados: expect.stringContaining('Ana no A'),
      }),
    ]);
    expect(await conflitos(tabletA)).toEqual([]);
  });

  it('tablet com relógio atrasado não perde a edição que fez depois de receber os dados', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const where = ['email = ?', [ANA.email]] as const;
    await alterar(
      tabletA,
      'profissional',
      { nome: 'Adiantado' },
      ...where,
      Date.now() + 86_400_000,
    );
    await enviarDireto(tabletA, tabletB);

    // Relógio do B em 1970, mas a edição dele é posterior.
    await alterar(tabletB, 'profissional', { nome: 'Corrigido no B' }, ...where, 0);
    await enviarDireto(tabletB, tabletA);

    expect(await professionals(tabletA)).toEqual([
      expect.objectContaining({ nome: 'Corrigido no B' }),
    ]);
  });

  it('mesmo médico cadastrado nos dois tablets vira um registro só, com a criação mais antiga', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletB, ANA, CPF_DA_ANA, {
      uuid: MAIOR_UUID,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await cadastrar(tabletA, { ...ANA, name: 'Ana S.' }, CPF_DA_ANA, {
      uuid: MENOR_UUID,
      createdAt: '2026-06-01T00:00:00.000Z',
    });

    const first = await enviarPorArquivo(tabletA, tabletB);
    await enviarPorArquivo(tabletB, tabletA);

    expect(first).toMatchObject({
      ok: true,
      summary: { professionals: { unified: 1, inserted: 0 } },
    });
    const stateA = await professionals(tabletA);
    expect(stateA).toEqual([
      expect.objectContaining({ uuid: MENOR_UUID, criacao: '2026-01-01T00:00:00.000Z' }),
    ]);
    expect(await professionals(tabletB)).toEqual(stateA);
  });

  it('cadastro unificado continua reconhecido pelo uuid antigo', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA, { uuid: MENOR_UUID });
    await cadastrar(tabletB, ANA, CPF_DA_ANA, { uuid: MAIOR_UUID });
    await enviarDireto(tabletB, tabletA);

    // O B ainda usa o uuid antigo. A hora explícita evita empatar com a
    // unificação gravada no A.
    await alterar(
      tabletB,
      'profissional',
      { nome: 'Ana editada no B' },
      'email = ?',
      [ANA.email],
      Date.now() + 1_000,
    );
    const result = await enviarDireto(tabletB, tabletA);

    expect(result).toMatchObject({
      ok: true,
      summary: { professionals: { updated: 1, unified: 0, inserted: 0 }, quarantined: 0 },
    });
    expect(await professionals(tabletA)).toEqual([
      expect.objectContaining({ uuid: MENOR_UUID, nome: 'Ana editada no B' }),
    ]);
  });

  it('CRM de um médico e e-mail de outro no mesmo registro vai para a quarentena, sem o CPF', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, { ...ANA, email: BRUNO.email }, CPF_DA_ANA);
    await cadastrar(tabletB, ANA, CPF_DA_ANA);
    await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO);

    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ ok: true, summary: { quarantined: 1 } });
    expect(await professionals(tabletB)).toHaveLength(2);
    const [entry] = await conflitos(tabletB);
    expect(entry).toMatchObject({ tipo: 'quarentena', motivo: 'identidade_ambigua' });
    expect(entry.dados).not.toContain(CPF_DA_ANA);
  });

  it('edição que tomaria o e-mail de outro profissional vai para a quarentena', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);
    await cadastrar(tabletB, { ...BRUNO, email: 'novo@unieuro.com.br' }, CPF_DO_BRUNO);
    await alterar(tabletA, 'profissional', { email: 'novo@unieuro.com.br' }, 'email = ?', [
      ANA.email,
    ]);

    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: { quarantined: 1, professionals: { updated: 0 } },
    });
    expect(await conflitos(tabletB)).toEqual([expect.objectContaining({ motivo: 'email_em_uso' })]);
  });

  it('registro inválido vai para a quarentena e o resto do pacote entra', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await cadastrar(tabletA, BRUNO, CPF_DO_BRUNO);
    // O banco não valida o e-mail; o pacote valida.
    await alterar(tabletA, 'profissional', { email: 'sem-arroba' }, 'email = ?', [BRUNO.email]);

    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: { professionals: { inserted: 1 }, quarantined: 1 },
    });
  });
});

describe('desativação', () => {
  const desativar = (tablet: TabletSincronizavel, email: string, agora?: number) =>
    alterar(tablet, 'profissional', { ativo: 0 }, 'email = ?', [email], agora);

  it('a conta desativada pelas configurações chega ao outro tablet com a data', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const id = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    await tabletA.repository.deactivate(id, '2026-11-10T15:00:00.000Z');
    await enviarDireto(tabletA, tabletB);

    await expect(tabletB.repository.findByEmail(ANA.email)).resolves.toMatchObject({
      active: false,
      deactivatedAt: '2026-11-10T15:00:00.000Z',
    });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('profissional desativado em um tablet fica desativado no outro', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    await desativar(tabletA, ANA.email);
    await enviarDireto(tabletA, tabletB);

    await expect(tabletB.repository.findByEmail(ANA.email)).resolves.toMatchObject({
      active: false,
    });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it.each([
    ['do tablet que desativou para o outro primeiro', 'A'],
    ['do tablet que editou para o outro primeiro', 'B'],
  ])(
    'vence uma edição feita depois em outro tablet que ainda não sabia, mandando %s',
    async (_caso, primeiro) => {
      const [tabletA, tabletB] = await tablets(2);
      await cadastrar(tabletA, ANA, CPF_DA_ANA);
      await enviarDireto(tabletA, tabletB);

      // O B troca a senha sem saber da desativação.
      await desativar(tabletA, ANA.email, Date.now() + 1_000);
      await alterar(
        tabletB,
        'profissional',
        { senha_hash: 'hash-novo' },
        'email = ?',
        [ANA.email],
        Date.now() + 2_000,
      );
      const [first, second] = primeiro === 'A' ? [tabletA, tabletB] : [tabletB, tabletA];
      await enviarDireto(first, second);
      await enviarDireto(second, first);

      const stateA = await professionals(tabletA);
      expect(stateA).toEqual([expect.objectContaining({ ativo: 0, senha_hash: 'hash-novo' })]);
      expect(await professionals(tabletB)).toEqual(stateA);
    },
  );

  it('a desativação chega a um terceiro tablet que já tinha a edição posterior', async () => {
    const [a, b, c] = await tablets(3);
    await cadastrar(a, ANA, CPF_DA_ANA);
    await enviarDireto(a, b);
    await desativar(a, ANA.email, Date.now() + 1_000);
    await alterar(
      b,
      'profissional',
      { nome: 'Ana editada' },
      'email = ?',
      [ANA.email],
      Date.now() + 2_000,
    );
    // O C recebe a edição antes de saber da desativação.
    await enviarDireto(b, c);

    await enviarDireto(a, b);
    await enviarDireto(b, c);

    await expect(c.repository.findByEmail(ANA.email)).resolves.toMatchObject({
      name: 'Ana editada',
      active: false,
    });
  });

  it('nenhum registro sincronizado pode ser apagado', async () => {
    const [tablet] = await tablets(1);
    const id = await cadastrar(tablet, ANA, CPF_DA_ANA);
    await atender(tablet, id, JOSE);

    for (const tabela of ['avaliacao', 'paciente', 'profissional']) {
      await expect(tablet.database.execAsync(`DELETE FROM ${tabela}`)).rejects.toThrow(
        /nao pode ser apagado/,
      );
    }
  });
});

describe('pacientes e atendimentos', () => {
  it('paciente e atendimento chegam ao outro tablet ligados ao mesmo profissional', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await atender(tabletA, ana, JOSE);

    const result = await enviarPorArquivo(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: {
        professionals: { inserted: 1 },
        patients: { inserted: 1 },
        attendances: { inserted: 1 },
      },
    });
    const stateA = await estado(tabletA);
    expect(stateA.atendimentos).toHaveLength(1);
    expect(await estado(tabletB)).toEqual(stateA);
    await expect(tabletB.atendimentos.findPatientByCpf(JOSE.cpf)).resolves.not.toBeNull();
    const [ficha] = await tabletB.database.getAllAsync<{ numero_ficha: string }>(
      'SELECT numero_ficha FROM paciente',
    );
    expect(ficha.numero_ficha).toBe('2026-0001');
    expect(tabletB.temp.rawContains(JOSE.cpf)).toBe(false);
  });

  it('mesmo paciente atendido nos dois tablets vira um só, e cada tablet mantém a sua ficha', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const anaA = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const brunoB = await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO);
    await atender(tabletB, brunoB, MARIA);
    await atender(tabletB, brunoB, JOSE);
    await atender(tabletA, anaA, JOSE);

    const first = await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    expect(first).toMatchObject({ summary: { patients: { unified: 1, inserted: 0 } } });
    const stateA = await estado(tabletA);
    expect(stateA.pacientes).toHaveLength(2);
    expect(stateA.atendimentos).toHaveLength(3);
    expect(await estado(tabletB)).toEqual(stateA);
    const fichaDoJose = (tablet: TabletSincronizavel) =>
      tablet.database.getFirstAsync<{ numero_ficha: string }>(
        'SELECT numero_ficha FROM paciente WHERE nome = ?',
        [JOSE.name],
      );
    await expect(fichaDoJose(tabletA)).resolves.toEqual({ numero_ficha: '2026-0001' });
    await expect(fichaDoJose(tabletB)).resolves.toEqual({ numero_ficha: '2026-0002' });
  });

  it('paciente novo cuja ficha já está em uso no outro tablet ganha a próxima ficha de lá', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await atender(tabletB, await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO), MARIA);

    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    const fichas = (tablet: TabletSincronizavel) =>
      tablet.database.getAllAsync('SELECT nome, numero_ficha FROM paciente ORDER BY nome');
    await expect(fichas(tabletB)).resolves.toEqual([
      { nome: JOSE.name, numero_ficha: '2026-0002' },
      { nome: MARIA.name, numero_ficha: '2026-0001' },
    ]);
    await expect(fichas(tabletA)).resolves.toEqual([
      { nome: JOSE.name, numero_ficha: '2026-0001' },
      { nome: MARIA.name, numero_ficha: '2026-0002' },
    ]);
    // Renumerar a ficha não gera versão nova.
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('edição concorrente do paciente guarda a versão perdedora sem dado que identifique o paciente', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await enviarDireto(tabletA, tabletB);

    const where = ['nome = ?', [JOSE.name]] as const;
    await alterar(tabletA, 'paciente', { escolaridade_anos: 6 }, ...where, Date.now() + 1_000);
    await alterar(tabletB, 'paciente', { escolaridade_anos: 7 }, ...where, Date.now() + 2_000);
    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    expect((await estado(tabletA)).pacientes).toEqual([
      expect.objectContaining({ escolaridade_anos: 7 }),
    ]);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    const [entry] = await conflitos(tabletB);
    expect(entry).toMatchObject({ tipo: 'versao_perdedora', tabela: 'paciente' });
    expect(entry.dados).not.toContain(JOSE.name);
    expect(entry.dados).not.toContain(JOSE.cpf);
  });

  it('atendimento sem o profissional ou o paciente neste tablet vai para a quarentena', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    const destino = await tabletB.sync.describeLocal();
    const pacote = await pacoteDireto(tabletA, destino.vector, destino.deviceId);

    const result = await aplicarDireto(
      tabletB,
      JSON.stringify({ ...pacote, profissionais: [], pacientes: [] }),
    );

    expect(result).toMatchObject({
      ok: true,
      summary: { quarantined: 1, attendances: { inserted: 0 } },
    });
    expect(await conflitos(tabletB)).toEqual([
      expect.objectContaining({ tabela: 'avaliacao', motivo: 'referencia_desconhecida' }),
    ]);
  });
});

describe('avaliação só vai inteira', () => {
  const total = (tablet: TabletSincronizavel, tabela: string) =>
    tablet.database
      .getFirstAsync<{ total: number }>(`SELECT count(*) AS total FROM ${tabela}`)
      .then((row) => row!.total);

  it('a avaliação concluída chega com o consentimento, as tarefas, os desenhos e o traçado', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);

    const result = await enviarPorArquivo(tabletA, tabletB);

    expect(result).toMatchObject({ ok: true, summary: { attendances: { inserted: 1 } } });
    const stateB = await estado(tabletB);
    expect(stateB).toEqual(await estado(tabletA));
    expect(stateB.consentimentos).toEqual([
      expect.objectContaining({ aceito: 1, assinatura_png: ASSINATURA }),
    ]);
    expect(stateB.tarefas.map((tarefa) => (tarefa as { tipo: string }).tipo)).toEqual([
      'relogio',
      'cubo',
      'trilhas',
    ]);
    expect(stateB.eventos).toHaveLength(9);
  });

  it.each(['em_andamento', 'aberta'] as const)(
    'a avaliação %s não sai do tablet, porque ainda pode mudar',
    async (desfecho) => {
      const [tabletA, tabletB] = await tablets(2);
      await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, { desfecho });

      const result = await enviarDireto(tabletA, tabletB);

      expect(result).toMatchObject({ ok: true, summary: { patients: { inserted: 1 } } });
      for (const tabela of ['avaliacao', 'consentimento', 'tarefa', 'evento_tracado']) {
        await expect(total(tabletB, tabela)).resolves.toBe(0);
      }
    },
  );

  it('a avaliação que termina depois vai inteira na troca seguinte', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE, { desfecho: 'em_andamento' });
    await enviarDireto(tabletA, tabletB);

    await finalizar(tabletA, id);
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ summary: { attendances: { inserted: 1 } } });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    await expect(total(tabletB, 'desenho')).resolves.toBe(3);
  });

  it('a avaliação interrompida e a cancelada também viajam, com o que tiverem', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await atender(tabletA, ana, JOSE, { desfecho: 'interrompida' });
    await atender(tabletA, ana, MARIA, { desfecho: 'cancelada' });

    await enviarDireto(tabletA, tabletB);

    const stateB = await estado(tabletB);
    expect(stateB).toEqual(await estado(tabletA));
    expect(stateB.atendimentos.map((row) => (row as { estado: string }).estado).sort()).toEqual([
      'cancelada',
      'interrompida',
    ]);
    expect(stateB.atendimentos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          estado: 'interrompida',
          tarefa_interrupcao: 2,
          motivo_interrupcao: 'cansaco',
          data_hora_interrupcao: DESISTIU_EM,
        }),
      ]),
    );
    expect(stateB.consentimentos).toEqual(
      expect.arrayContaining([expect.objectContaining({ aceito: 0, assinatura_png: null })]),
    );
    expect(stateB.tarefas).toHaveLength(1);
    await expect(total(tabletB, 'desenho')).resolves.toBe(1);
  });

  it('a interrompida recebida não é retomada no outro tablet', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, {
      desfecho: 'interrompida',
    });
    await enviarDireto(tabletA, tabletB);
    const recebida = (await tabletB.database.getFirstAsync<{ id: number; id_profissional: number }>(
      'SELECT id, id_profissional FROM avaliacao',
    ))!;

    await expect(
      createInterruptionRepository(async () => tabletB.database).retomar(
        recebida.id,
        recebida.id_profissional,
        '2026-10-09T15:00:00.000Z',
      ),
    ).rejects.toThrow(/avaliacao finalizada nao pode mudar/);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('a avaliação retomada e concluída viaja concluída, com a última desistência', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE, { desfecho: 'interrompida' });
    await expect(
      createInterruptionRepository(async () => tabletA.database).retomar(
        id,
        ana,
        '2026-10-09T14:55:00.000Z',
      ),
    ).resolves.toBe(true);
    await tabletA.database.runAsync("UPDATE avaliacao SET estado = 'concluida' WHERE id = ?", [id]);

    await enviarDireto(tabletA, tabletB);

    const stateB = await estado(tabletB);
    expect(stateB).toEqual(await estado(tabletA));
    expect(stateB.atendimentos).toEqual([
      expect.objectContaining({
        estado: 'concluida',
        tarefa_interrupcao: 2,
        data_hora_interrupcao: DESISTIU_EM,
      }),
    ]);
  });

  it('o CPF do responsável legal chega cifrado com a chave do tablet que recebe', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, {
      peloResponsavel: true,
    });

    await enviarPorArquivo(tabletA, tabletB);

    const cifra = (tablet: TabletSincronizavel) =>
      tablet.database
        .getFirstAsync<{ cpf: string }>('SELECT cpf_responsavel_cifrado AS cpf FROM consentimento')
        .then((row) => row!.cpf);
    const [cifraA, cifraB] = [await cifra(tabletA), await cifra(tabletB)];
    expect(cifraB).not.toBe(cifraA);
    await expect(tabletB.protector.decrypt(cifraB)).resolves.toBe(CPF_DO_RESPONSAVEL);
    await tabletB.encerrar();
    const visivel = tabletB.temp.rawContains(CPF_DO_RESPONSAVEL);
    await tabletB.reabrir();
    expect(visivel).toBe(false);
  });

  it('a avaliação recebida não muda mais, nem por um pacote com outra versão dela', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await enviarDireto(tabletA, tabletB);
    const before = await estado(tabletB);

    await expect(
      tabletB.database.runAsync("UPDATE avaliacao SET estado = 'interrompida'"),
    ).rejects.toThrow(/avaliacao finalizada nao pode mudar/);
    await expect(tabletB.database.runAsync('UPDATE tarefa SET largura = 1')).rejects.toThrow(
      /nao pode mudar/,
    );

    const pacote = await pacoteDireto(tabletA);
    const [avaliacao] = pacote.avaliacoes;
    const result = await aplicarDireto(
      tabletB,
      JSON.stringify({
        ...pacote,
        profissionais: [],
        pacientes: [],
        avaliacoes: [{ ...avaliacao, estado: 'cancelada', origem_seq: 999 }],
      }),
    );

    expect(result).toMatchObject({ ok: true, summary: { quarantined: 1 } });
    expect(await conflitos(tabletB)).toEqual([
      expect.objectContaining({ tabela: 'avaliacao', motivo: 'avaliacao_finalizada' }),
    ]);
    expect(await estado(tabletB)).toEqual(before);
  });

  it('a avaliação com uma parte inválida não entra, e o resto do pacote entra', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    const pacote = await pacoteDireto(tabletA);
    pacote.avaliacoes[0].tarefas[2].eventos[0][1] = 'rabisco';

    const result = await aplicarDireto(tabletB, JSON.stringify(pacote));

    expect(result).toMatchObject({
      ok: true,
      summary: { professionals: { inserted: 1 }, patients: { inserted: 1 }, quarantined: 1 },
    });
    for (const tabela of ['avaliacao', 'consentimento', 'tarefa', 'desenho', 'evento_tracado']) {
      await expect(total(tabletB, tabela)).resolves.toBe(0);
    }
  });
});

describe('exclusão lógica', () => {
  const EXCLUIDO_EM = '2026-11-11T09:00:00.000Z';

  it('o paciente excluído em um tablet fica excluído no outro, com a data', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await enviarDireto(tabletA, tabletB);

    await alterar(tabletA, 'paciente', { ativo: 0, exclusao: EXCLUIDO_EM }, 'nome = ?', [
      JOSE.name,
    ]);
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ summary: { patients: { updated: 1 } } });
    expect((await estado(tabletB)).pacientes).toEqual([
      expect.objectContaining({ ativo: 0, exclusao: EXCLUIDO_EM }),
    ]);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('uma edição feita depois em outro tablet não traz de volta o paciente excluído', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await enviarDireto(tabletA, tabletB);

    const where = ['nome = ?', [JOSE.name]] as const;
    await alterar(tabletA, 'paciente', { ativo: 0, exclusao: EXCLUIDO_EM }, ...where, Date.now());
    await alterar(tabletB, 'paciente', { escolaridade_anos: 11 }, ...where, Date.now() + 5_000);
    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    const stateA = await estado(tabletA);
    expect(stateA.pacientes).toEqual([
      expect.objectContaining({ ativo: 0, exclusao: EXCLUIDO_EM, escolaridade_anos: 11 }),
    ]);
    expect(await estado(tabletB)).toEqual(stateA);
  });

  it('a avaliação excluída chega excluída ao outro tablet, sem perder o que ela tinha', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const id = await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await enviarDireto(tabletA, tabletB);

    await alterar(tabletA, 'avaliacao', { ativo: 0, exclusao: EXCLUIDO_EM }, 'id = ?', [id]);
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ summary: { attendances: { updated: 1 } } });
    const stateB = await estado(tabletB);
    expect(stateB.atendimentos).toEqual([
      expect.objectContaining({ ativo: 0, exclusao: EXCLUIDO_EM }),
    ]);
    expect(stateB.tarefas).toHaveLength(3);
    expect(stateB).toEqual(await estado(tabletA));
  });
});

describe('correção do CRM', () => {
  it('o CRM corrigido chega ao outro tablet, e as trocas seguintes continuam', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const id = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    await tabletA.repository.updateProfile(
      id,
      { name: ANA.name, email: ANA.email, crmNumber: '67890', crmState: 'GO' },
      '2026-11-11T10:00:00.000Z',
    );
    const corrigido = await enviarDireto(tabletA, tabletB);
    await alterar(tabletA, 'profissional', { nome: 'Ana Souza' }, 'id = ?', [id]);
    const seguinte = await enviarDireto(tabletA, tabletB);

    expect(corrigido).toMatchObject({
      summary: { professionals: { updated: 1 }, quarantined: 0 },
    });
    expect(seguinte).toMatchObject({ summary: { professionals: { updated: 1 }, quarantined: 0 } });
    await expect(tabletB.repository.findByEmail(ANA.email)).resolves.toMatchObject({
      name: 'Ana Souza',
      crmNumber: '67890',
      crmState: 'GO',
    });
    expect(await conflitos(tabletB)).toEqual([]);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('o CRM corrigido que já é de outro médico no outro tablet fica para análise', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const id = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);
    await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO);

    await tabletA.repository.updateProfile(
      id,
      { name: ANA.name, email: ANA.email, crmNumber: BRUNO.crmNumber, crmState: BRUNO.crmState },
      '2026-11-11T10:00:00.000Z',
    );
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({
      ok: true,
      summary: { quarantined: 1, professionals: { updated: 0 } },
    });
    expect(await conflitos(tabletB)).toEqual([expect.objectContaining({ motivo: 'crm_em_uso' })]);
    await expect(tabletB.repository.findByEmail(ANA.email)).resolves.toMatchObject({
      crmNumber: ANA.crmNumber,
    });
  });

  it('o mesmo uuid com outro CPF continua indo para a análise', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);
    const pacote = await pacoteDireto(tabletA);
    const [ana] = pacote.profissionais;

    const result = await aplicarDireto(
      tabletB,
      JSON.stringify({
        ...pacote,
        profissionais: [{ ...ana, cpf: CPF_DO_BRUNO, origem_seq: 999 }],
      }),
    );

    expect(result).toMatchObject({ summary: { quarantined: 1 } });
    expect(await conflitos(tabletB)).toEqual([
      expect.objectContaining({ motivo: 'identidade_divergente' }),
    ]);
  });
});

describe('convergência com ordens sorteadas', () => {
  const pick = <T>(options: T[]) => options[Math.floor(Math.random() * options.length)];
  const randomDate = () =>
    new Date(Date.UTC(2026, 0, 1 + Math.floor(Math.random() * 200))).toISOString();
  const later = () => Date.now() + Math.floor(Math.random() * 120_000);

  // Sorteia edições, desativações e a ordem. Os tablets precisam terminar iguais.
  it.each(Array.from({ length: 12 }, (_, round) => round + 1))('rodada %i', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const anaA = await cadastrar(tabletA, ANA, CPF_DA_ANA, { createdAt: randomDate() });
    const anaB = await cadastrar(tabletB, ANA, CPF_DA_ANA, { createdAt: randomDate() });
    const quemAtendeBruno = pick([tabletA, tabletB]);
    await cadastrar(quemAtendeBruno, BRUNO, CPF_DO_BRUNO);
    await atender(tabletA, anaA, JOSE);
    await atender(tabletB, anaB, pick([JOSE, MARIA]));

    for (const tablet of [tabletA, tabletB]) {
      const where = ['email = ?', [ANA.email]] as const;
      if (Math.random() < 0.5) {
        await alterar(tablet, 'profissional', { nome: `Ana ${Math.random()}` }, ...where, later());
      }
      if (Math.random() < 0.3)
        await alterar(tablet, 'profissional', { ativo: 0 }, ...where, later());
      if (Math.random() < 0.5) {
        await alterar(
          tablet,
          'paciente',
          { escolaridade_anos: 9 },
          'nome = ?',
          [JOSE.name],
          later(),
        );
      }
    }

    const [first, second] = pick([
      [tabletA, tabletB],
      [tabletB, tabletA],
    ]);
    await pick([enviarDireto, enviarPorArquivo])(first, second);
    await pick([enviarDireto, enviarPorArquivo])(second, first);

    const state = await estado(first);
    expect(state.profissionais).toHaveLength(2);
    expect(await estado(second)).toEqual(state);
  });
});

describe('envio em lotes', () => {
  // Limite de 1 caractere: cada registro vai num lote próprio.
  const UM_POR_LOTE = 1;

  it('avaliações completas divididas em lotes chegam iguais, pelo Nearby e pelo arquivo', async () => {
    const [tabletA, tabletB, tabletC] = await tablets(3, UM_POR_LOTE);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await atender(tabletA, ana, JOSE);
    await atender(tabletA, ana, MARIA);
    await atender(tabletA, ana, JOSE, { startedAt: '2026-10-10T09:00:00.000Z' });

    const direto = await enviarDireto(tabletA, tabletB);
    const arquivo = await enviarPorArquivo(tabletA, tabletC);

    // 1 profissional, 2 pacientes e 3 avaliações.
    expect(direto).toMatchObject({ ok: true, lotes: 6, gravados: 6 });
    expect(direto).toMatchObject({ summary: { attendances: { inserted: 3 } } });
    expect(arquivo).toMatchObject({ ok: true, summary: { attendances: { inserted: 3 } } });
    const stateA = await estado(tabletA);
    expect(stateA.tarefas).toHaveLength(9);
    expect(stateA.eventos).toHaveLength(27);
    expect(await estado(tabletB)).toEqual(stateA);
    expect(await estado(tabletC)).toEqual(stateA);
  });

  it('a queda entre lotes não perde a avaliação com contador menor que um cadastro já gravado', async () => {
    const [tabletA, tabletB] = await tablets(2, UM_POR_LOTE);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await atender(tabletA, ana, JOSE);
    // O paciente muda depois: o contador dele passa o da avaliação, mas ele vai antes.
    await alterar(tabletA, 'paciente', { nome: 'José Alves Martins Filho' }, 'id = 1');

    const primeira = await enviarDireto(tabletA, tabletB, { pararDepoisDe: 2 });

    expect(primeira).toMatchObject({ ok: true, lotes: 3, gravados: 2 });
    expect(await estado(tabletB)).toMatchObject({ atendimentos: [] });
    expect(
      await tabletB.database.getAllAsync<{ nome: string }>('SELECT nome FROM paciente'),
    ).toEqual([{ nome: 'José Alves Martins Filho' }]);

    const segunda = await enviarDireto(tabletA, tabletB);

    expect(segunda).toMatchObject({ ok: true, summary: { attendances: { inserted: 1 } } });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    expect(
      await tabletB.database.getAllAsync('SELECT resultado FROM sync_log ORDER BY id'),
    ).toEqual([{ resultado: 'parcial' }, { resultado: 'sucesso' }]);
  });

  it('três tablets em cadeia convergem com lotes', async () => {
    const [tabletA, tabletB, tabletC] = await tablets(3, UM_POR_LOTE);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);
    await atender(tabletB, await cadastrar(tabletB, BRUNO, CPF_DO_BRUNO), MARIA);

    await enviarDireto(tabletA, tabletB, { pararDepoisDe: 1 });
    await enviarDireto(tabletB, tabletC);
    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletC);
    await enviarDireto(tabletC, tabletA);

    const stateA = await estado(tabletA);
    expect(stateA.atendimentos).toHaveLength(2);
    expect(await estado(tabletB)).toEqual(stateA);
    expect(await estado(tabletC)).toEqual(stateA);
  });
});

describe('pacotes recusados', () => {
  it('código errado não grava nada', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const pacote = await tabletA.sync.exportPackage();

    const result = await tabletB.sync.importPackage(pacote.contents, 'ZZZZ-ZZZZ-ZZZZ');

    expect(result).toEqual({
      ok: false,
      reason: 'codigo_incorreto',
      failure: { code: 413, nearby: null, kept: false },
    });
    expect(await professionals(tabletB)).toEqual([]);
  });

  it('pacote gerado no próprio tablet é recusado', async () => {
    const [tablet] = await tablets(1);
    const pacote = await tablet.sync.exportPackage();

    await expect(tablet.sync.importPackage(pacote.contents, pacote.code)).resolves.toMatchObject({
      ok: false,
      reason: 'mesmo_tablet',
    });
  });

  it('pacote de um tablet bloqueado é recusado', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);
    await tabletB.database.runAsync(
      "UPDATE dispositivo SET revogado_em = '2026-10-10T00:00:00.000Z' WHERE local = 0",
    );
    await alterar(tabletA, 'profissional', { nome: 'Ana nova' }, 'email = ?', [ANA.email]);

    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ ok: false, reason: 'tablet_revogado' });
    expect(await professionals(tabletB)).toEqual([expect.objectContaining({ nome: ANA.name })]);
  });

  it('pacote de outra versão do banco é recusado sem gravar nada', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const pacote = await pacoteDireto(tabletA);

    const result = await aplicarDireto(tabletB, JSON.stringify({ ...pacote, versao_esquema: 99 }));

    expect(result).toMatchObject({ ok: false, reason: 'versao_incompativel' });
    expect(await professionals(tabletB)).toEqual([]);
  });

  it('o histórico registra envios e recebimentos sem nenhum dado pessoal', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);

    await enviarPorArquivo(tabletA, tabletB);
    await tabletB.sync.importPackage('não é pacote', 'ABCD-EFGH-JKLM');

    const logA = await tabletA.database.getAllAsync('SELECT * FROM sync_log');
    const logB = await tabletB.database.getAllAsync<{ resultado: string }>(
      'SELECT * FROM sync_log',
    );
    expect(logA).toEqual([expect.objectContaining({ direcao: 'envio', enviados: 3 })]);
    expect(logB.map((row) => row.resultado)).toEqual(['sucesso', 'recusado']);
    const text = JSON.stringify([logA, logB]);
    for (const dado of [ANA.name, ANA.email, CPF_DA_ANA, JOSE.name, JOSE.cpf]) {
      expect(text).not.toContain(dado);
    }
    await expect(tabletB.sync.lastReceivedAt()).resolves.toEqual(expect.any(String));
  });
});

// Resultado do modelo (#12) e marcação (#58): o exame fica igual nos dois tablets.

/** `id` local da avaliação e da Ana em cada tablet. */
async function idsLocais(tablet: TabletSincronizavel) {
  const row = await tablet.database.getFirstAsync<{ avaliacao: number; ana: number }>(
    `SELECT a.id AS avaliacao, p.id AS ana FROM avaliacao a
     JOIN profissional p ON p.id = a.id_profissional`,
  );
  return row!;
}

const marcacoes = (tablet: TabletSincronizavel) =>
  createMarkingRepository(async () => tablet.database);

describe('resultado do modelo', () => {
  it('o exame concluído com resultado chega igual, com o mesmo escore e os mesmos mapas', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, {
      comResultado: true,
    });

    await enviarDireto(tabletA, tabletB);

    const stateB = await estado(tabletB);
    expect(stateB).toEqual(await estado(tabletA));
    expect(stateB.resultados).toHaveLength(1);
    const { avaliacao } = await idsLocais(tabletB);
    await expect(
      createModelResultRepository(async () => tabletB.database).findResult(avaliacao),
    ).resolves.toEqual(RESULTADO);
  });

  it('o resultado também vai pelo arquivo', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, {
      comResultado: true,
    });

    await enviarPorArquivo(tabletA, tabletB);

    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    expect((await estado(tabletB)).resultados).toHaveLength(1);
  });

  it('o resultado recebido não muda e o tablet que recebe não grava outro', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE, {
      comResultado: true,
    });
    await enviarDireto(tabletA, tabletB);
    const { avaliacao } = await idsLocais(tabletB);

    await expect(
      createModelResultRepository(async () => tabletB.database).saveResult(avaliacao, {
        ...RESULTADO,
        probability: 0.1,
      }),
    ).resolves.toBe(false);
    await expect(
      tabletB.database.runAsync('UPDATE resultado_modelo SET probabilidade = 0.1'),
    ).rejects.toThrow(/resultado do modelo nao pode ser alterado/);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });

  it('o exame concluído sem resultado chega sem resultado', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await atender(tabletA, await cadastrar(tabletA, ANA, CPF_DA_ANA), JOSE);

    await enviarDireto(tabletA, tabletB);

    expect((await estado(tabletB)).resultados).toEqual([]);
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
  });
});

describe('marcação do exame', () => {
  it('o exame marcado chega marcado, com o histórico da marcação', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE, { comResultado: true });
    await marcacoes(tabletA).marcarExame(id, ana, 'ensino', '2026-11-11T09:00:00.000Z');
    await marcacoes(tabletA).desmarcarExame(id, ana, '2026-11-11T09:10:00.000Z');
    await marcacoes(tabletA).marcarExame(id, ana, 'teste', '2026-11-11T09:20:00.000Z');

    await enviarDireto(tabletA, tabletB);

    const stateB = await estado(tabletB);
    expect(stateB).toEqual(await estado(tabletA));
    expect(stateB.atendimentos).toEqual([
      expect.objectContaining({ marcacao: 'teste', marcado_em: '2026-11-11T09:20:00.000Z' }),
    ]);
    expect(stateB.marcacoes.map((row) => (row as { acao: string }).acao)).toEqual([
      'marcar',
      'desmarcar',
      'marcar',
    ]);
  });

  it('a marcação feita depois da troca chega ao outro tablet na troca seguinte', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE);
    await enviarDireto(tabletA, tabletB);

    await marcacoes(tabletA).marcarExame(id, ana, 'teste', '2026-11-11T09:00:00.000Z');
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ ok: true, summary: { attendances: { updated: 1 } } });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    expect((await estado(tabletB)).atendimentos).toEqual([
      expect.objectContaining({ marcacao: 'teste' }),
    ]);
  });

  it('desmarcar no outro tablet volta para o tablet de origem', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE);
    await marcacoes(tabletA).marcarExame(id, ana, 'ensino', '2026-11-11T09:00:00.000Z');
    await enviarDireto(tabletA, tabletB);

    const noB = await idsLocais(tabletB);
    await expect(
      marcacoes(tabletB).desmarcarExame(noB.avaliacao, noB.ana, '2026-11-11T10:00:00.000Z'),
    ).resolves.toBe(true);
    await enviarDireto(tabletB, tabletA);

    const stateA = await estado(tabletA);
    expect(stateA).toEqual(await estado(tabletB));
    expect(stateA.atendimentos).toEqual([
      expect.objectContaining({ marcacao: null, marcado_em: null, marcado_por_uuid: null }),
    ]);
    expect(stateA.marcacoes.map((row) => (row as { acao: string }).acao)).toEqual([
      'marcar',
      'desmarcar',
    ]);
  });

  it('a marcação mais nova não traz de volta o exame excluído no outro tablet', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE);
    await enviarDireto(tabletA, tabletB);
    await alterar(
      tabletB,
      'avaliacao',
      { ativo: 0, exclusao: '2026-11-11T08:00:00.000Z' },
      '1 = 1',
      [],
      Date.parse('2026-11-11T08:00:00.000Z'),
    );

    await marcacoes(tabletA).marcarExame(id, ana, 'teste', '2026-11-11T09:00:00.000Z');
    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    const stateA = await estado(tabletA);
    expect(stateA).toEqual(await estado(tabletB));
    expect(stateA.atendimentos).toEqual([
      expect.objectContaining({
        ativo: 0,
        exclusao: '2026-11-11T08:00:00.000Z',
        marcacao: 'teste',
      }),
    ]);
  });

  it('duas marcações ao mesmo tempo ficam para análise, e nada muda no tablet que recebe', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    const id = await atender(tabletA, ana, JOSE);
    await marcacoes(tabletA).marcarExame(id, ana, 'ensino', '2026-11-11T09:00:00.000Z');
    await enviarDireto(tabletA, tabletB);
    const noB = await idsLocais(tabletB);
    // B desmarca, mas A não fica sabendo; A recebe de novo a versão de antes, com marca nova.
    await marcacoes(tabletB).desmarcarExame(noB.avaliacao, noB.ana, '2026-11-11T09:30:00.000Z');
    const pacote = await pacoteDireto(tabletA);
    const [avaliacao] = pacote.avaliacoes;
    const before = await estado(tabletB);

    const result = await aplicarDireto(
      tabletB,
      JSON.stringify({
        ...pacote,
        profissionais: [],
        pacientes: [],
        avaliacoes: [
          {
            ...avaliacao,
            versao_hlc: `${'9'.repeat(15)}-000000-${avaliacao.origem_id}`,
            origem_seq: 999,
          },
        ],
      }),
    );

    expect(result).toMatchObject({ ok: true, summary: { quarantined: 1 } });
    expect(await conflitos(tabletB)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tabela: 'avaliacao', motivo: 'marcacao_divergente' }),
      ]),
    );
    expect(await estado(tabletB)).toEqual(before);
  });
});

// Superusuário (#49): replicado como qualquer cadastro (Ata 12), e os tablets terminam
// com os mesmos superusuários.

const DORA = {
  name: 'Dora Ribeiro',
  email: 'dora.ribeiro@unieuro.com.br',
  crmNumber: '44444',
  crmState: 'DF',
};
const CPF_DA_DORA = '15350946056';

/** Conta do administrador inicial do tablet, como a #49 cria. Devolve o `id` local. */
async function administrador(tablet: TabletSincronizavel, perfil = CARLA, cpf = CPF_DA_CARLA) {
  const criado = await tablet.repository.insertSuperuser(
    {
      ...perfil,
      cpf,
      passwordHash: await hashDaSenhaDeTeste(),
      createdAt: '2026-10-01T12:00:00.000Z',
    },
    null,
  );
  if (!criado) throw new Error('O tablet de teste já tinha superusuário.');
  return (await tablet.repository.findByEmail(perfil.email))!.id;
}

type ProfissionalNoEstado = { email: string; perfil: string; superusuario_por: string | null };

async function perfilDe(tablet: TabletSincronizavel, email: string) {
  const row = (await professionals(tablet)).find(
    (professional) => (professional as ProfissionalNoEstado).email === email,
  ) as ProfissionalNoEstado & { uuid: string; senha_hash: string };
  return row;
}

describe('superusuário', () => {
  it('Cenário: superusuário replicado', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await administrador(tabletA);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await atender(tabletA, ana, JOSE);

    await enviarDireto(tabletA, tabletB);

    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    const carlaB = (await tabletB.repository.findByEmail(CARLA.email))!;
    expect(carlaB).toMatchObject({ superuser: true, superuserGrantedBy: null });
    // No outro tablet ele vê os exames de todos, e o tablet já não cria outro administrador.
    await expect(tabletB.atendimentos.listAllAttendedPatients(carlaB.id)).resolves.toHaveLength(1);
    await expect(tabletB.repository.hasSuperuser()).resolves.toBe(true);
    await expect(
      tabletB.repository.insertSuperuser(
        { ...DORA, cpf: CPF_DA_DORA, passwordHash: 'hash', createdAt: '2026-10-02T12:00:00.000Z' },
        null,
      ),
    ).resolves.toBe(false);
  });

  it('a promoção feita depois da troca chega ao outro tablet, com quem a concedeu', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const carla = await administrador(tabletA);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await enviarDireto(tabletA, tabletB);

    await tabletA.repository.promoteToSuperuser(ana, carla, '2026-11-20T10:05:00.000Z');
    const result = await enviarDireto(tabletA, tabletB);

    expect(result).toMatchObject({ ok: true, summary: { professionals: { updated: 1 } } });
    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    expect(await perfilDe(tabletB, ANA.email)).toMatchObject({
      perfil: 'superusuario',
      superusuario_por: (await perfilDe(tabletA, CARLA.email)).uuid,
    });
  });

  it.each([
    ['primeiro do tablet que promoveu', 'AB'],
    ['primeiro do tablet que trocou a senha', 'BA'],
  ])(
    'a troca de senha feita no outro tablet não desfaz a promoção, mandando %s',
    async (_caso, ordem) => {
      const [tabletA, tabletB] = await tablets(2);
      const carla = await administrador(tabletA);
      const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
      await enviarDireto(tabletA, tabletB);

      // No tablet A a Ana vira superusuária; no B, que ainda não sabe, ela troca a senha
      // depois disso.
      await tabletA.repository.promoteToSuperuser(ana, carla, '2026-11-20T10:05:00.000Z');
      await alterar(
        tabletB,
        'profissional',
        { senha_hash: 'hash-da-senha-nova', last_update: '2026-11-20T10:10:00.000Z' },
        'email = ?',
        [ANA.email],
        Date.now() + 60_000,
      );
      const [primeiro, segundo] = ordem === 'AB' ? [tabletA, tabletB] : [tabletB, tabletA];
      await enviarDireto(primeiro, segundo);
      await enviarDireto(segundo, primeiro);

      expect(await estado(tabletA)).toEqual(await estado(tabletB));
      for (const tablet of [tabletA, tabletB]) {
        expect(await perfilDe(tablet, ANA.email)).toMatchObject({
          perfil: 'superusuario',
          superusuario_por: (await perfilDe(tablet, CARLA.email)).uuid,
          senha_hash: 'hash-da-senha-nova',
        });
      }
    },
  );

  it('os administradores criados em cada tablet continuam superusuários nos dois', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await administrador(tabletA, CARLA, CPF_DA_CARLA);
    await administrador(tabletB, DORA, CPF_DA_DORA);

    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    expect(await estado(tabletA)).toEqual(await estado(tabletB));
    for (const tablet of [tabletA, tabletB]) {
      for (const email of [CARLA.email, DORA.email]) {
        expect(await perfilDe(tablet, email)).toMatchObject({
          perfil: 'superusuario',
          superusuario_por: null,
        });
      }
    }
  });

  it('o mesmo administrador criado nos dois tablets vira um cadastro só, superusuário', async () => {
    const [tabletA, tabletB] = await tablets(2);
    await administrador(tabletA);
    await administrador(tabletB);

    await enviarDireto(tabletA, tabletB);
    await enviarDireto(tabletB, tabletA);

    expect(await estado(tabletA)).toEqual(await estado(tabletB));
    expect(await professionals(tabletA)).toEqual([
      expect.objectContaining({ email: CARLA.email, perfil: 'superusuario' }),
    ]);
  });

  it('quem concedeu o perfil é ligado mesmo chegando depois de quem o recebeu', async () => {
    const [tabletA, tabletB] = await tablets(2);
    const carla = await administrador(tabletA);
    const ana = await cadastrar(tabletA, ANA, CPF_DA_ANA);
    await tabletA.repository.promoteToSuperuser(ana, carla, '2026-11-20T10:05:00.000Z');
    // A edição deixa a Carla depois da Ana no pacote.
    await alterar(tabletA, 'profissional', { nome: 'Carla Dias Moura' }, 'email = ?', [
      CARLA.email,
    ]);

    await enviarDireto(tabletA, tabletB);

    expect(await estado(tabletB)).toEqual(await estado(tabletA));
    expect((await perfilDe(tabletB, ANA.email)).superusuario_por).toBe(
      (await perfilDe(tabletB, CARLA.email)).uuid,
    );
  });
});
