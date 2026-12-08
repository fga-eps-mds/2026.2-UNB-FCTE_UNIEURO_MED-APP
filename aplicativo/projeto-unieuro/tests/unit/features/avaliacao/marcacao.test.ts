import type { SessionProfessional } from '@/features/auth/session';
import { DIGITOS_INCOMPLETOS, DIGITOS_VAZIOS } from '@/features/avaliacao/confirmacao-profissional';
import {
  CPF_NAO_CONFERE_DESMARCAR,
  CPF_NAO_CONFERE_MARCAR,
  CPF_NAO_CONFERE_PACIENTE_DESMARCAR,
  CPF_NAO_CONFERE_PACIENTE_MARCAR,
  ESCOLHA_O_TIPO,
  EXAME_JA_MARCADO,
  EXAME_NAO_ENCONTRADO,
  EXAME_SEM_MARCACAO,
  PACIENTE_JA_MARCADO,
  PACIENTE_NAO_ENCONTRADO,
  PACIENTE_SEM_MARCACAO,
  ROTULO_MARCACAO,
  SUPERUSUARIO_NAO_MARCA_PACIENTE,
  TIPOS_MARCACAO,
  desmarcarExame,
  desmarcarPaciente,
  lerMarcacao,
  marcarExame,
  marcarPaciente,
  type MarcacaoRepository,
  type PacienteParaMarcar,
  type TipoMarcacao,
} from '@/features/avaliacao/marcacao';

const ana: SessionProfessional = {
  id: 7,
  name: 'Ana Carolina Souza',
  email: 'ana@unieuro.com.br',
  crmNumber: '12345',
  crmState: 'DF',
};

const CPF_DA_ANA = '11144477735';
const DIGITOS_DA_ANA = CPF_DA_ANA.slice(0, 4);
const profissionais = {
  findById: jest.fn(async () => ({ active: true })),
  getCpf: jest.fn(async () => CPF_DA_ANA),
};

const AGORA = new Date('2026-11-21T18:00:00.000Z');

function repositorio(
  marcacao: TipoMarcacao | null = null,
  extra: Partial<MarcacaoRepository> = {},
) {
  return {
    buscarExame: jest.fn(async () => ({ marcacao })),
    marcarExame: jest.fn(async () => true),
    desmarcarExame: jest.fn(async () => true),
    buscarPaciente: jest.fn(async () => ({ marcacoes: [marcacao, marcacao] })),
    marcarPaciente: jest.fn(async () => true),
    desmarcarPaciente: jest.fn(async () => true),
    ...extra,
  } satisfies MarcacaoRepository;
}

const marcar = (digitosCpf: string, tipo: TipoMarcacao | null = 'teste') => ({
  atendimentoId: 12,
  profissional: ana,
  digitosCpf,
  tipo,
  agora: AGORA,
});

const desmarcar = (digitosCpf: string) => ({
  atendimentoId: 12,
  profissional: ana,
  digitosCpf,
  agora: AGORA,
});

const marcarDadosPaciente = (
  digitosCpf: string,
  tipo: TipoMarcacao | null = 'teste',
  profissional: SessionProfessional = ana,
) => ({
  pacienteId: 5,
  profissional,
  digitosCpf,
  tipo,
  agora: AGORA,
});

const desmarcarDadosPaciente = (digitosCpf: string, profissional: SessionProfessional = ana) => ({
  pacienteId: 5,
  profissional,
  digitosCpf,
  agora: AGORA,
});

const contaDesativada = () => ({
  findById: jest.fn(async () => ({ active: false })),
  getCpf: jest.fn(async () => CPF_DA_ANA),
});

describe('tipos da marcação (#58)', () => {
  it('oferece "Teste" e "Material de ensino", com o mesmo texto do selo', () => {
    expect(TIPOS_MARCACAO.map(({ rotulo }) => rotulo)).toEqual(['Teste', 'Material de ensino']);
    for (const { id, rotulo } of TIPOS_MARCACAO) expect(ROTULO_MARCACAO[id]).toBe(rotulo);
  });

  it.each([
    ['teste', 'teste'],
    ['ensino', 'ensino'],
    [null, null],
    [undefined, null],
    ['outra', null],
  ])('lê %p do banco como %p', (valor, esperado) => {
    expect(lerMarcacao(valor)).toBe(esperado);
  });
});

describe('marcarExame (#58)', () => {
  it('Cenário: marcar um exame: grava o tipo, o profissional e a hora após confirmar o CPF', async () => {
    const repository = repositorio();

    await expect(
      marcarExame(marcar(DIGITOS_DA_ANA, 'ensino'), repository, profissionais),
    ).resolves.toEqual({ feito: true });

    expect(repository.buscarExame).toHaveBeenCalledWith(12, 7);
    expect(profissionais.findById).toHaveBeenCalledWith(ana.id);
    expect(profissionais.getCpf).toHaveBeenCalledWith(ana.id);
    expect(repository.marcarExame).toHaveBeenCalledWith(
      12,
      7,
      'ensino',
      '2026-11-21T18:00:00.000Z',
    );
  });

  it('pede o tipo antes de qualquer outra conferência', async () => {
    const repository = repositorio();

    await expect(
      marcarExame(marcar(DIGITOS_DA_ANA, null), repository, profissionais),
    ).resolves.toEqual({ feito: false, mensagem: ESCOLHA_O_TIPO });
    expect(repository.buscarExame).not.toHaveBeenCalled();
  });

  it('Cenário: dígitos incorretos: avisa e o exame continua sem marcação', async () => {
    const repository = repositorio();

    await expect(marcarExame(marcar('9999'), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_MARCAR,
    });
    expect(repository.marcarExame).not.toHaveBeenCalled();
  });

  it.each([
    ['', DIGITOS_VAZIOS],
    ['111', DIGITOS_INCOMPLETOS],
    ['11144', DIGITOS_INCOMPLETOS],
  ])('recusa a entrada %p e mantém o exame sem marcação', async (digitos, mensagem) => {
    const repository = repositorio();
    await expect(marcarExame(marcar(digitos), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem,
    });
    expect(repository.marcarExame).not.toHaveBeenCalled();
  });

  it('Cenário: exame de outro médico: não encontra o exame e não marca', async () => {
    const repository = repositorio(null, { buscarExame: jest.fn(async () => null) });

    await expect(marcarExame(marcar(DIGITOS_DA_ANA), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem: EXAME_NAO_ENCONTRADO,
    });
    expect(repository.marcarExame).not.toHaveBeenCalled();
  });

  it('não marca de novo um exame que já está marcado', async () => {
    const repository = repositorio('teste');

    await expect(marcarExame(marcar(DIGITOS_DA_ANA), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem: EXAME_JA_MARCADO,
      desatualizado: true,
    });
    expect(repository.marcarExame).not.toHaveBeenCalled();
  });

  it('avisa quando o banco recusa, porque outro pedido marcou antes', async () => {
    const repository = repositorio(null, { marcarExame: jest.fn(async () => false) });

    await expect(marcarExame(marcar(DIGITOS_DA_ANA), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem: EXAME_JA_MARCADO,
      desatualizado: true,
    });
  });

  it('uma conta desativada não marca mesmo com os dígitos certos', async () => {
    const repository = repositorio();
    const contaDesativada = {
      findById: jest.fn(async () => ({ active: false })),
      getCpf: jest.fn(async () => CPF_DA_ANA),
    };

    await expect(marcarExame(marcar(DIGITOS_DA_ANA), repository, contaDesativada)).resolves.toEqual(
      {
        feito: false,
        mensagem: CPF_NAO_CONFERE_MARCAR,
      },
    );
    expect(contaDesativada.getCpf).not.toHaveBeenCalled();
    expect(repository.marcarExame).not.toHaveBeenCalled();
  });

  it('usa a hora do tablet quando não recebe outra', async () => {
    const repository = repositorio();

    await marcarExame(
      { atendimentoId: 12, profissional: ana, digitosCpf: DIGITOS_DA_ANA, tipo: 'teste' },
      repository,
      profissionais,
    );

    expect(repository.marcarExame).toHaveBeenCalledWith(12, 7, 'teste', expect.any(String));
  });
});

describe('desmarcarExame (#58)', () => {
  it('desfaz a marcação após confirmar o CPF, registrando a hora', async () => {
    const repository = repositorio('teste');

    await expect(
      desmarcarExame(desmarcar(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({ feito: true });
    expect(repository.desmarcarExame).toHaveBeenCalledWith(12, 7, '2026-11-21T18:00:00.000Z');
  });

  it('com os dígitos errados, a marcação continua', async () => {
    const repository = repositorio('ensino');

    await expect(desmarcarExame(desmarcar('9999'), repository, profissionais)).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_DESMARCAR,
    });
    expect(repository.desmarcarExame).not.toHaveBeenCalled();
  });

  it('pede os dígitos quando o campo está vazio', async () => {
    await expect(
      desmarcarExame(desmarcar(''), repositorio('teste'), profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: DIGITOS_VAZIOS,
    });
  });

  it('não desmarca o exame de outro médico', async () => {
    const repository = repositorio(null, { buscarExame: jest.fn(async () => null) });

    await expect(
      desmarcarExame(desmarcar(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({ feito: false, mensagem: EXAME_NAO_ENCONTRADO });
  });

  it('avisa quando o exame já está sem marcação', async () => {
    const repository = repositorio(null);

    await expect(
      desmarcarExame(desmarcar(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({ feito: false, mensagem: EXAME_SEM_MARCACAO, desatualizado: true });
    expect(repository.desmarcarExame).not.toHaveBeenCalled();
  });

  it('avisa quando o banco recusa, porque outro pedido desmarcou antes', async () => {
    const repository = repositorio('teste', { desmarcarExame: jest.fn(async () => false) });

    await expect(
      desmarcarExame(desmarcar(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({ feito: false, mensagem: EXAME_SEM_MARCACAO, desatualizado: true });
  });

  it('usa a hora do tablet quando não recebe outra', async () => {
    const repository = repositorio('teste');

    await desmarcarExame(
      { atendimentoId: 12, profissional: ana, digitosCpf: DIGITOS_DA_ANA },
      repository,
      profissionais,
    );

    expect(repository.desmarcarExame).toHaveBeenCalledWith(12, 7, expect.any(String));
  });
});

describe('marcarPaciente (#47)', () => {
  it('Cenário: marcar um paciente: grava o tipo, o profissional e a hora após confirmar o CPF', async () => {
    const repository = repositorio();

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA, 'ensino'), repository, profissionais),
    ).resolves.toEqual({ feito: true });

    expect(repository.buscarPaciente).toHaveBeenCalledWith(5, 7);
    expect(profissionais.findById).toHaveBeenCalledWith(ana.id);
    expect(profissionais.getCpf).toHaveBeenCalledWith(ana.id);
    expect(repository.marcarPaciente).toHaveBeenCalledWith(
      5,
      7,
      'ensino',
      '2026-11-21T18:00:00.000Z',
    );
  });

  it('Cenário: superusuário: não permite marcar o paciente', async () => {
    const repository = repositorio();

    await expect(
      marcarPaciente(
        marcarDadosPaciente(DIGITOS_DA_ANA, 'teste', { ...ana, superuser: true }),
        repository,
        profissionais,
      ),
    ).resolves.toEqual({ feito: false, mensagem: SUPERUSUARIO_NAO_MARCA_PACIENTE });
    expect(repository.buscarPaciente).not.toHaveBeenCalled();
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('pede o tipo antes de consultar o banco', async () => {
    const repository = repositorio();

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA, null), repository, profissionais),
    ).resolves.toEqual({ feito: false, mensagem: ESCOLHA_O_TIPO });
    expect(repository.buscarPaciente).not.toHaveBeenCalled();
  });

  it('Cenário: dígitos incorretos: avisa e o paciente continua sem marcação', async () => {
    const repository = repositorio();

    await expect(
      marcarPaciente(marcarDadosPaciente('9999'), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_PACIENTE_MARCAR,
    });
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it.each([
    ['', DIGITOS_VAZIOS],
    ['111', DIGITOS_INCOMPLETOS],
    ['11144', DIGITOS_INCOMPLETOS],
  ])('recusa a entrada %p e mantém o paciente sem marcação', async (digitos, mensagem) => {
    const repository = repositorio();

    await expect(
      marcarPaciente(marcarDadosPaciente(digitos), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem,
    });
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('uma conta desativada não marca o paciente mesmo com os dígitos certos', async () => {
    const repository = repositorio();
    const desativada = contaDesativada();

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA), repository, desativada),
    ).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_PACIENTE_MARCAR,
    });
    expect(desativada.getCpf).not.toHaveBeenCalled();
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('Cenário: paciente de outro médico: não encontra nem marca', async () => {
    const repository = repositorio(null, { buscarPaciente: jest.fn(async () => null) });

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: PACIENTE_NAO_ENCONTRADO,
    });
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('marca o restante se parte dos exames do médico já tinha outra marcação ou estava sem', async () => {
    const repository = repositorio(null, {
      buscarPaciente: jest.fn(
        async (): Promise<PacienteParaMarcar> => ({
          marcacoes: ['teste', null],
        }),
      ),
    });

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA, 'teste'), repository, profissionais),
    ).resolves.toEqual({ feito: true });
    expect(repository.marcarPaciente).toHaveBeenCalledTimes(1);
  });

  it('avisa quando todos os exames do médico já estavam marcados, mesmo com outro tipo', async () => {
    const repository = repositorio('ensino');

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA, 'teste'), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: PACIENTE_JA_MARCADO,
      desatualizado: true,
    });
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('avisa quando todos os exames do médico já estavam marcados com o mesmo tipo', async () => {
    const repository = repositorio('teste');

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA, 'teste'), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: PACIENTE_JA_MARCADO,
      desatualizado: true,
    });
    expect(repository.marcarPaciente).not.toHaveBeenCalled();
  });

  it('avisa quando o banco recusa por já estar marcado', async () => {
    const repository = repositorio(null, { marcarPaciente: jest.fn(async () => false) });

    await expect(
      marcarPaciente(marcarDadosPaciente(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: PACIENTE_JA_MARCADO,
      desatualizado: true,
    });
  });
});

describe('desmarcarPaciente (#47)', () => {
  it('desfaz a marcação de todos os exames do médico no paciente após confirmar o CPF', async () => {
    const repository = repositorio('teste');

    await expect(
      desmarcarPaciente(desmarcarDadosPaciente(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({ feito: true });
    expect(repository.desmarcarPaciente).toHaveBeenCalledWith(5, 7, '2026-11-21T18:00:00.000Z');
  });

  it('Cenário: superusuário: não permite desmarcar o paciente', async () => {
    const repository = repositorio('teste');

    await expect(
      desmarcarPaciente(
        desmarcarDadosPaciente(DIGITOS_DA_ANA, { ...ana, superuser: true }),
        repository,
        profissionais,
      ),
    ).resolves.toEqual({ feito: false, mensagem: SUPERUSUARIO_NAO_MARCA_PACIENTE });
    expect(repository.desmarcarPaciente).not.toHaveBeenCalled();
  });

  it('com os dígitos errados, mantém a marcação do paciente', async () => {
    const repository = repositorio('ensino');

    await expect(
      desmarcarPaciente(desmarcarDadosPaciente('9999'), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_PACIENTE_DESMARCAR,
    });
    expect(repository.desmarcarPaciente).not.toHaveBeenCalled();
  });

  it('pede os dígitos quando o campo está vazio', async () => {
    const repository = repositorio('teste');

    await expect(
      desmarcarPaciente(desmarcarDadosPaciente(''), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: DIGITOS_VAZIOS,
    });
    expect(repository.desmarcarPaciente).not.toHaveBeenCalled();
  });

  it('uma conta desativada não desmarca o paciente mesmo com os dígitos certos', async () => {
    const repository = repositorio('teste');
    const desativada = contaDesativada();

    await expect(
      desmarcarPaciente(desmarcarDadosPaciente(DIGITOS_DA_ANA), repository, desativada),
    ).resolves.toEqual({
      feito: false,
      mensagem: CPF_NAO_CONFERE_PACIENTE_DESMARCAR,
    });
    expect(desativada.getCpf).not.toHaveBeenCalled();
    expect(repository.desmarcarPaciente).not.toHaveBeenCalled();
  });

  it('avisa quando nenhum exame do médico está marcado', async () => {
    const repository = repositorio(null);

    await expect(
      desmarcarPaciente(desmarcarDadosPaciente(DIGITOS_DA_ANA), repository, profissionais),
    ).resolves.toEqual({
      feito: false,
      mensagem: PACIENTE_SEM_MARCACAO,
      desatualizado: true,
    });
    expect(repository.desmarcarPaciente).not.toHaveBeenCalled();
  });
});
