import { createAttendanceRepository } from '@/db/attendance-repository';
import { createConsentRepository } from '@/db/consent-repository';
import { createDrawingRepository, type TaskType } from '@/db/drawing-repository';
import { createModelResultRepository, type ModelResultRecord } from '@/db/model-result-repository';

import { cpfProtector, type TabletDeTeste } from './tablet';

/**
 * Exame pontuado no tablet de teste (#12 e #13): o paciente aceitou o TCLE, desenhou as três
 * tarefas e o resultado do modelo foi gravado pelo mesmo repositório do aplicativo. O exame
 * passa pelos estados reais: `processando_resultado` depois das trilhas e `concluida` quando o
 * resultado é gravado.
 */

export const INICIO_DO_EXAME = '2026-11-03T14:00:00.000Z';
export const CALCULADO_EM = '2026-11-03T14:06:00.000Z';
export const PNG_DE_TESTE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);

const TAREFAS: readonly { ordem: number; tipo: TaskType }[] = [
  { ordem: 1, tipo: 'relogio' },
  { ordem: 2, tipo: 'cubo' },
  { ordem: 3, tipo: 'trilhas' },
];

// Grade de 8 × 8 em float32: 256 bytes, como o schema exige. Sem importar `escore.ts`, que puxa o
// Skia, só existente dentro do aplicativo.
const CELULAS_DO_MAPA = 8 * 8;
const mapa = (valor: number) => new Float32Array(CELULAS_DO_MAPA).fill(valor);

export const RESULTADO_DE_TESTE: ModelResultRecord = {
  probability: 0.67,
  contributions: { relogio: 0.8, cubo: -0.1, trilhas: 0.4 },
  maps: { relogio: mapa(0.25), cubo: mapa(-0.5), trilhas: mapa(0) },
  modelVersion: 'vgg16-semente1-v1.7',
  durationMs: 1500,
  calculatedAt: CALCULADO_EM,
};

export const PACIENTE_DE_TESTE = {
  name: 'José Alves Martins',
  cpf: '52998224725',
  birthDate: '1948-03-14',
  schoolingYears: 5,
  sex: 'masculino',
} as const;

export type OpcoesDoExamePontuado = {
  profissionalId: number;
  /** `null` deixa o exame esperando o modelo, em `processando_resultado`. */
  resultado?: ModelResultRecord | null;
  paciente?: { name: string; cpf: string; birthDate: string };
  inicio?: string;
};

export async function gravarExamePontuado(
  tablet: TabletDeTeste,
  {
    profissionalId,
    resultado = RESULTADO_DE_TESTE,
    paciente = PACIENTE_DE_TESTE,
    inicio = INICIO_DO_EXAME,
  }: OpcoesDoExamePontuado,
): Promise<number> {
  const open = async () => tablet.database;
  const { attendanceId: exameId } = await createAttendanceRepository(
    open,
    cpfProtector,
  ).createAttendance({
    patient: { ...PACIENTE_DE_TESTE, ...paciente },
    professionalId: profissionalId,
    startedAt: inicio,
  });
  await createConsentRepository(open, cpfProtector).salvarDecisao({
    atendimentoId: exameId,
    versaoTermo: 'TCLE v1.0',
    quemAssina: 'paciente',
    aceito: true,
    assinaturaPng: new Uint8Array([1]),
    autorizaImagensPesquisa: true,
    autorizaDadosPesquisaFutura: false,
    decididoEm: inicio,
  });

  const desenhos = createDrawingRepository(open);
  for (const { ordem, tipo } of TAREFAS) {
    await desenhos.salvarDesenho({
      atendimentoId: exameId,
      ordem,
      tipo,
      largura: 960,
      altura: 600,
      iniciadoEm: inicio,
      confirmadoEm: inicio,
      eventos: [
        { tipo: 'inicio', ordem: 1, instante: 0, x: ordem * 10, y: 1, ponteiro: 'caneta' },
        { tipo: 'ponto', ordem: 2, instante: 16, x: ordem * 10 + 1, y: 2, ponteiro: 'caneta' },
      ],
      imagemPng: PNG_DE_TESTE,
      encerraExame: ordem === TAREFAS.length,
    });
  }

  if (resultado) {
    const gravou = await createModelResultRepository(open).saveResult(exameId, resultado);
    if (!gravou) throw new Error('O exame de teste não estava esperando o modelo.');
  }
  return exameId;
}
