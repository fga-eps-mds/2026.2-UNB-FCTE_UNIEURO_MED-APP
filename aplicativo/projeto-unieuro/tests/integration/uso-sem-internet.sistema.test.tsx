import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import AnaliseRoute from '@/app/analise/[id]';
import DrawingRoute from '@/app/desenho';
import FimDoTesteRoute from '@/app/fim-do-teste';
import IndexRoute from '@/app/index';
import InstructionRoute from '@/app/instrucao';
import HomeRoute from '@/app/menu';
import NewAttendanceRoute from '@/app/novo-exame';
import ResultadoRoute from '@/app/resultado/[id]';
import ConsentRoute from '@/app/tcle';
import { SessionProvider } from '@/features/auth/session';
import { BOTAO_PROFISSIONAL } from '@/features/avaliacao/tela-final-screen';
import { gerarImagemDesenho } from '@/features/captura/imagem-desenho';
import { LADO_DO_MAPA, type SaidasDoModelo } from '@/features/inferencia/escore';
import { NAO_E_DIAGNOSTICO, ROTULO_PROBABILIDADE } from '@/features/resultado/resultado-do-modelo';
import { TITULO_MODELO } from '@/features/resultado/resultado-screen';

import { desenharNoQuadro, medirQuadro } from '../test-support/desenho';
import { chamadasDeRede } from '../test-support/sem-rede';
import {
  ANA,
  CPF_DA_ANA,
  SENHA_DE_TESTE,
  abrirTabletComAnaEBruno,
  type TabletComAnaEBruno,
} from '../test-support/tablet';

// Cenário "fluxo completo em modo avião" (#15): o médico faz o fluxo inteiro, do login ao
// resultado, e nenhuma etapa usa a rede. A guarda de rede do `jest.setup.ts` (#16) recusa
// `fetch`, `XMLHttpRequest` e `WebSocket` em todos os testes e reprova o teste que tentar
// usá-los, como o tablet em modo avião.
//
// As rotas e as composições são as do aplicativo. Só ficam simulados o banco aberto por elas,
// que é o SQLite de teste, a chave do CPF, a navegação e o que só existe no aparelho: o Skia,
// que gera as imagens, e o ONNX Runtime, que roda o modelo.

let mockTablet: TabletComAnaEBruno;
jest.mock('@/db/database', () => ({
  ...jest.requireActual('@/db/database'),
  getDatabase: () => Promise.resolve(mockTablet.database),
}));

// A chave do Android Keystore não existe no Jest. É a mesma chave do tablet de teste
// (`tests/test-support/tablet.ts`), para o aplicativo ler o CPF da Ana gravado por ele.
jest.mock('@/db/cpf-runtime', () => {
  const { createCpfProtector } = jest.requireActual('@/db/cpf-protection');
  const { webCryptoAesGcm } = jest.requireActual('../test-support/web-crypto-aes-gcm');
  return {
    cpfProtector: createCpfProtector(async () => new Uint8Array(32).fill(6), webCryptoAesGcm),
  };
});

// Só a geração da PNG depende do Skia. O resto do módulo é o de verdade: a tela de resultado
// usa a área da imagem para pôr o mapa do modelo sobre o desenho.
jest.mock('@/features/captura/imagem-desenho', () => ({
  ...jest.requireActual('@/features/captura/imagem-desenho'),
  gerarImagemDesenho: jest.fn(),
}));

// O preparo pelo Skia tem teste próprio, com o Skia de verdade.
jest.mock('@/features/inferencia/preparo-desenho', () => ({
  prepararDesenho: jest.fn((tracos: unknown[]) => Float32Array.of(tracos.length)),
}));

// O modelo do tablet, no lugar do ONNX Runtime. Ele recebe os três desenhos do exame e
// devolve sempre o mesmo resultado.
const mapa = () => new Float32Array(LADO_DO_MAPA * LADO_DO_MAPA).fill(0.25);
const SAIDAS: SaidasDoModelo = {
  probabilidade: 0.67,
  contribuicoes: { relogio: 0.8, cubo: -0.1, trilhas: 0.4 },
  mapas: { relogio: mapa(), cubo: mapa(), trilhas: mapa() },
};
const mockAvaliar = jest.fn();
jest.mock('@/features/inferencia/runtime-do-modelo', () => ({
  carregarModeloDoTablet: () =>
    Promise.resolve({ versao: 'vgg16-teste', modelo: { avaliar: mockAvaliar } }),
}));

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ROTAS = {
  '/': IndexRoute,
  '/menu': HomeRoute,
  '/novo-exame': NewAttendanceRoute,
  '/tcle': ConsentRoute,
  '/instrucao': InstructionRoute,
  '/desenho': DrawingRoute,
  '/fim-do-teste': FimDoTesteRoute,
  '/analise/[id]': AnaliseRoute,
  '/resultado/[id]': ResultadoRoute,
};

type Destino = { pathname: keyof typeof ROTAS; params: Record<string, string> };

/** `/analise/7` vira a rota `/analise/[id]` com `id` 7, como o Expo Router faz. */
function destinoDe(href: unknown): Destino {
  if (typeof href !== 'string') return href as Destino;
  const comId = /^(\/analise|\/resultado)\/(\d+)$/.exec(href);
  if (comId) {
    return { pathname: `${comId[1]}/[id]` as Destino['pathname'], params: { id: comId[2] } };
  }
  return { pathname: href as Destino['pathname'], params: {} };
}

let navegacoes: Destino[] = [];
let vistas = 0;
let montada = false;

// Só uma rota na tela por vez, como no aparelho. A sessão é a mesma do começo ao fim: o
// `SessionProvider` continua montado, e o médico que entra no login é quem chega ao resultado.
function abrir({ pathname, params }: Destino) {
  jest.mocked(useLocalSearchParams).mockReturnValue(params);
  const Rota = ROTAS[pathname];
  const arvore = (
    <SessionProvider>
      <Rota key={JSON.stringify({ pathname, params })} />
    </SessionProvider>
  );
  if (montada) screen.rerender(arvore);
  else render(arvore);
  montada = true;
}

/** Espera a tela atual mandar o médico para outra rota e abre essa rota. */
async function seguir(): Promise<Destino> {
  await waitFor(() => expect(navegacoes.length).toBeGreaterThan(vistas));
  vistas = navegacoes.length;
  const destino = navegacoes[navegacoes.length - 1];
  abrir(destino);
  await act(async () => {});
  return destino;
}

const contar = async (tabela: string) =>
  (await mockTablet.database.getFirstAsync<{ total: number }>(
    `SELECT count(*) AS total FROM ${tabela}`,
  ))!.total;

beforeEach(async () => {
  mockTablet = await abrirTabletComAnaEBruno();
  jest.mocked(gerarImagemDesenho).mockReturnValue(PNG);
  mockAvaliar.mockReset().mockResolvedValue(SAIDAS);
  navegacoes = [];
  vistas = 0;
  montada = false;
  // `dismissTo` volta à tela inicial que fica embaixo da análise, sem abrir outra tela.
  for (const metodo of ['push', 'replace'] as const) {
    jest
      .mocked(useRouter()[metodo])
      .mockReset()
      .mockImplementation((href: unknown) => {
        navegacoes.push(destinoDe(href));
      });
  }
});

afterEach(async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  for (const metodo of ['push', 'replace'] as const) jest.mocked(useRouter()[metodo]).mockReset();
  await mockTablet.fechar();
});

const TAREFAS = [
  { numero: '1', rotulo: 'Área de desenho: desenhe um relógio' },
  { numero: '2', rotulo: 'Área de desenho: copie o cubo' },
  { numero: '3', rotulo: 'Área de desenho: ligue números e letras' },
] as const;

describe('Cenário: fluxo completo em modo avião', () => {
  it('do login ao resultado, todas as etapas funcionam sem nenhuma chamada de rede', async () => {
    const user = userEvent.setup();

    // Login da Ana.
    abrir({ pathname: '/', params: {} });
    await user.type(screen.getByLabelText('E-MAIL'), ANA.email);
    await user.type(screen.getByLabelText('SENHA'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'ENTRAR' }));
    expect(await seguir()).toEqual({ pathname: '/menu', params: {} });

    // Tela inicial: novo exame.
    await user.press(await screen.findByRole('button', { name: 'Novo exame' }));
    expect(await seguir()).toEqual({ pathname: '/novo-exame', params: {} });

    // Registro do paciente.
    await user.type(screen.getByLabelText('Nome completo'), 'José Alves Martins');
    await user.type(screen.getByLabelText('CPF'), '12345678909');
    await user.type(screen.getByLabelText('Data de nascimento'), '14031948');
    await user.type(screen.getByLabelText('Escolaridade (anos)'), '5');
    await user.press(screen.getByRole('button', { name: 'Ir para o termo de consentimento' }));
    const termo = await seguir();
    expect(termo.pathname).toBe('/tcle');
    const atendimento = termo.params.atendimento;
    expect(atendimento).toMatch(/^\d+$/);

    // TCLE assinado pelo paciente.
    medirQuadro(520, 160, 'Área de assinatura');
    await desenharNoQuadro([
      [20, 80],
      [160, 100],
    ]);
    await user.press(screen.getByRole('radio', { name: 'Uso das imagens: Sim' }));
    await user.press(screen.getByRole('radio', { name: 'Uso futuro: Sim' }));
    await user.press(screen.getByRole('button', { name: 'Assinar e iniciar' }));
    expect(await seguir()).toEqual({
      pathname: '/instrucao',
      params: { atendimento, tarefa: '1' },
    });

    // Instrução e desenho de cada uma das três tarefas.
    for (const { numero, rotulo } of TAREFAS) {
      await user.press(await screen.findByRole('button', { name: 'Começar' }));
      expect(await seguir()).toEqual({
        pathname: '/desenho',
        params: { atendimento, tarefa: numero },
      });
      await screen.findByLabelText(rotulo);
      medirQuadro(800, 600, rotulo);
      await desenharNoQuadro([
        [100, 100],
        [200, 150],
        [300, 100],
      ]);
      await user.press(screen.getByRole('button', { name: 'Confirmar' }));
      const proxima = await seguir();
      if (numero !== '3') {
        expect(proxima).toEqual({
          pathname: '/instrucao',
          params: { atendimento, tarefa: String(Number(numero) + 1) },
        });
      } else {
        expect(proxima).toEqual({ pathname: '/fim-do-teste', params: { atendimento } });
      }
    }

    // Tela final: a Ana retoma o tablet com os quatro primeiros dígitos do CPF.
    await user.press(screen.getByRole('button', { name: BOTAO_PROFISSIONAL }));
    await user.type(
      screen.getByLabelText('Quatro primeiros dígitos do CPF'),
      CPF_DA_ANA.slice(0, 4),
    );
    await user.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await seguir()).toEqual({ pathname: '/analise/[id]', params: { id: atendimento } });

    // Análise no próprio tablet, e o resultado.
    expect(await seguir()).toEqual({ pathname: '/resultado/[id]', params: { id: atendimento } });
    expect(await screen.findByRole('header', { name: TITULO_MODELO })).toBeOnTheScreen();
    expect(await screen.findByText('0,67')).toBeOnTheScreen();
    expect(screen.getByText(ROTULO_PROBABILIDADE)).toBeOnTheScreen();
    expect(screen.getByText(NAO_E_DIAGNOSTICO)).toBeOnTheScreen();
    expect(screen.getAllByRole('image')).toHaveLength(3);

    // O modelo rodou uma vez, com os três desenhos do exame.
    expect(mockAvaliar).toHaveBeenCalledTimes(1);

    // Tudo ficou gravado no tablet: o exame concluído, os três desenhos e o resultado.
    const exame = await mockTablet.database.getFirstAsync<{ estado: string }>(
      'SELECT estado FROM avaliacao WHERE id = ?',
      [Number(atendimento)],
    );
    expect(exame?.estado).toBe('concluida');
    expect(await contar('tarefa')).toBe(3);
    expect(await contar('desenho')).toBe(3);
    expect(await contar('consentimento')).toBe(1);

    // E nenhuma etapa tentou usar a rede.
    expect(chamadasDeRede()).toEqual([]);
  }, 60000);
});
