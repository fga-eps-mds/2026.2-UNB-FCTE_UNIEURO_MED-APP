import { render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import ResultadoRoute from '@/app/resultado/[id]';
import { createModelResultRepository } from '@/db/model-result-repository';
import { SessionProvider, type SessionProfessional } from '@/features/auth/session';
import {
  AGUARDANDO_CALCULO,
  CALCULAR_RESULTADO,
  NAO_E_DIAGNOSTICO,
  ROTULO_PROBABILIDADE,
} from '@/features/resultado/resultado-do-modelo';
import { TITULO_MODELO } from '@/features/resultado/resultado-screen';

import {
  gravarExamePontuado,
  RESULTADO_DE_TESTE,
  type OpcoesDoExamePontuado,
} from '../test-support/exame-pontuado';
import {
  ANA,
  abrirTabletComAnaEBruno,
  BRUNO,
  type TabletComAnaEBruno,
} from '../test-support/tablet';

// Cenário "escore geral" (#13), da tela de resultado até o SQLite de verdade: o resultado do
// modelo é gravado pelo repositório do aplicativo, e só a navegação é simulada.
jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

// A composition do resultado é a de verdade (exame, resultado do modelo e traçado); só o banco
// aberto por ela é o SQLite de teste.
let mockTablet: TabletComAnaEBruno;
jest.mock('@/db/database', () => ({
  ...jest.requireActual('@/db/database'),
  getDatabase: () => Promise.resolve(mockTablet.database),
}));

// A probabilidade 0,67 aparece com duas casas e vírgula, como no protótipo. O aviso é a regra
// "o escore é apoio à decisão e não é diagnóstico".
const ESCORE_NA_TELA = '0,67';

let ana: SessionProfessional;

beforeEach(async () => {
  mockTablet = await abrirTabletComAnaEBruno();
  const salva = (await mockTablet.repository.findByEmail(ANA.email))!;
  ana = { id: salva.id, ...ANA };
});

afterEach(async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  await mockTablet.fechar();
});

const pontuar = (opcoes: Partial<OpcoesDoExamePontuado> = {}) =>
  gravarExamePontuado(mockTablet, { profissionalId: ana.id, ...opcoes });

function abrirResultado(exameId: number, profissional: SessionProfessional = ana) {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: String(exameId) });
  return render(
    <SessionProvider initialProfessional={profissional}>
      <ResultadoRoute />
    </SessionProvider>,
  );
}

describe('Cenário: escore geral', () => {
  it('com o resultado gravado, a tela mostra o escore do exame e o aviso de que não é diagnóstico', async () => {
    const exameId = await pontuar();

    abrirResultado(exameId);

    expect(await screen.findByRole('header', { name: TITULO_MODELO })).toBeOnTheScreen();
    expect(await screen.findByText(ESCORE_NA_TELA)).toBeOnTheScreen();
    expect(screen.getByText(ROTULO_PROBABILIDADE)).toBeOnTheScreen();
    expect(screen.getByText(NAO_E_DIAGNOSTICO)).toBeOnTheScreen();
    expect(screen.queryByText(AGUARDANDO_CALCULO)).not.toBeOnTheScreen();
    // Ata 12: o resultado traz só a probabilidade, sem faixa nem indicação de incerteza.
    expect(screen.queryByText(/faixa|intervalo|incerteza|±/i)).not.toBeOnTheScreen();
  });

  it('o escore sai do que está gravado no banco, e os três desenhos continuam na tela', async () => {
    const exameId = await pontuar({
      resultado: { ...RESULTADO_DE_TESTE, probability: 0.31 },
    });

    abrirResultado(exameId);

    expect(await screen.findByText('0,31')).toBeOnTheScreen();
    expect(screen.queryByText(ESCORE_NA_TELA)).not.toBeOnTheScreen();
    expect(screen.getAllByRole('image')).toHaveLength(3);
  });

  it('o exame que ainda espera o modelo não mostra escore, só o aviso e o botão para calcular', async () => {
    const exameId = await pontuar({ resultado: null });

    abrirResultado(exameId);

    expect(await screen.findByText(AGUARDANDO_CALCULO)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: CALCULAR_RESULTADO })).toBeOnTheScreen();
    expect(screen.queryByText(ESCORE_NA_TELA)).not.toBeOnTheScreen();
    expect(screen.queryByText(NAO_E_DIAGNOSTICO)).not.toBeOnTheScreen();
  });

  it('outro médico não vê o escore do exame que não aplicou', async () => {
    const exameId = await pontuar();
    const bruno = (await mockTablet.repository.findByEmail(BRUNO.email))!;

    abrirResultado(exameId, { id: bruno.id, ...BRUNO });

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText(ESCORE_NA_TELA)).not.toBeOnTheScreen();
  });
});

// O cenário "mesmo exame, mesmo escore" da #12 fala do cálculo repetido do modelo. Aqui só se
// confere o que o aplicativo faz com o escore já gravado; o cálculo de novo não é coberto, porque
// o ONNX não roda no Jest.
describe('Escore gravado não muda', () => {
  it('abrir o exame de novo mostra exatamente o mesmo escore, sem recalcular', async () => {
    const exameId = await pontuar();
    const repository = createModelResultRepository(async () => mockTablet.database);

    const primeira = abrirResultado(exameId);
    const escoreDaPrimeiraVez = (await screen.findByText(ESCORE_NA_TELA)).props.children;
    const gravadoAntes = await repository.findResult(exameId);
    primeira.unmount();

    abrirResultado(exameId);
    const escoreDaSegundaVez = (await screen.findByText(ESCORE_NA_TELA)).props.children;

    expect(escoreDaSegundaVez).toEqual(escoreDaPrimeiraVez);
    await expect(repository.findResult(exameId)).resolves.toEqual(gravadoAntes);
  });

  it('depois de fechar e reabrir o banco, o escore gravado é o mesmo', async () => {
    const exameId = await pontuar();
    const repository = () => createModelResultRepository(async () => mockTablet.database);
    const antes = await repository().findResult(exameId);

    await mockTablet.reabrir();

    await expect(repository().findResult(exameId)).resolves.toEqual(antes);
    abrirResultado(exameId);
    expect(await screen.findByText(ESCORE_NA_TELA)).toBeOnTheScreen();
  });

  it('o banco não deixa alterar nem gravar de novo o escore de um exame já pontuado', async () => {
    const exameId = await pontuar();
    const repository = createModelResultRepository(async () => mockTablet.database);

    await expect(
      repository.saveResult(exameId, { ...RESULTADO_DE_TESTE, probability: 0.9 }),
    ).resolves.toBe(false);
    await expect(
      mockTablet.database.runAsync(
        'UPDATE resultado_modelo SET probabilidade = 0.9 WHERE id_avaliacao = ?',
        [exameId],
      ),
    ).rejects.toThrow(/nao pode ser alterado/);

    const gravado = await repository.findResult(exameId);
    expect(gravado?.probability).toBe(RESULTADO_DE_TESTE.probability);
  });
});
