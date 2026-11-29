import type { EventoTracado } from '@/features/captura/eventos-tracado';
import {
  LADO_DA_GRADE,
  montarMapaDoDesenho,
  type TracadoDoDesenho,
} from '@/features/resultado/mapa-do-desenho';

const QUADRO = { largura: 960, altura: 600 };

// Quadrado de 100 a 323 px: a caixa tem 223 px nos dois eixos, então cada pixel da entrada do
// modelo vale um pixel do quadro, deslocado em 84 (100 menos a borda de 16 px da entrada).
const QUADRADO: EventoTracado[] = [
  { tipo: 'inicio', ordem: 1, instante: 0, x: 100, y: 100, ponteiro: 'caneta' },
  { tipo: 'ponto', ordem: 2, instante: 16, x: 323, y: 100, ponteiro: 'caneta' },
  { tipo: 'ponto', ordem: 3, instante: 32, x: 323, y: 323, ponteiro: 'caneta' },
  { tipo: 'ponto', ordem: 4, instante: 48, x: 100, y: 323, ponteiro: 'caneta' },
];
const DESLOCAMENTO = 84;
const CELULA = 32;

const tracado = (eventos: EventoTracado[] = QUADRADO): TracadoDoDesenho => ({
  ...QUADRO,
  eventos,
});

function mapaCom(valores: Record<number, number>): Float32Array {
  const mapa = new Float32Array(LADO_DA_GRADE * LADO_DA_GRADE);
  for (const [indice, valor] of Object.entries(valores)) mapa[Number(indice)] = valor;
  return mapa;
}

describe('mapa sobre o desenho (#14)', () => {
  it('leva cada região do quadro do modelo para a imagem do desenho, com o lado que ela puxou', () => {
    const mapa = montarMapaDoDesenho(mapaCom({ 9: 2, 54: -1, 0: 0.1 }), tracado(), 'cubo');

    expect(mapa?.proporcao).toBeCloseTo(960 / 600);
    expect(mapa?.regioes).toHaveLength(2);
    const [paraCcl, paraSemCcl] = mapa!.regioes;
    expect(paraCcl.esquerda).toBeCloseTo((CELULA + DESLOCAMENTO) / QUADRO.largura);
    expect(paraCcl.topo).toBeCloseTo((CELULA + DESLOCAMENTO) / QUADRO.altura);
    expect(paraCcl.largura).toBeCloseTo(CELULA / QUADRO.largura);
    expect(paraCcl.altura).toBeCloseTo(CELULA / QUADRO.altura);
    expect(paraCcl).toMatchObject({ intensidade: 1, puxaPara: 'ccl' });
    expect(paraSemCcl.esquerda).toBeCloseTo((6 * CELULA + DESLOCAMENTO) / QUADRO.largura);
    expect(paraSemCcl).toMatchObject({ intensidade: 0.5, puxaPara: 'sem-ccl' });
  });

  it('a região de efeito pequeno fica sem destaque', () => {
    const mapa = montarMapaDoDesenho(mapaCom({ 9: 4, 10: 0.9 }), tracado(), 'cubo');

    expect(mapa?.regioes).toHaveLength(1);
  });

  it.each([
    [{ 9: 2 }, 'A região que mais pesou para CCL fica na parte de cima, à esquerda do cubo.'],
    [{ 27: -3, 9: 1 }, 'A região que mais pesou para sem indício de CCL fica no centro do cubo.'],
    [{ 62: 1 }, 'A região que mais pesou para CCL fica na parte de baixo, à direita do cubo.'],
    [{ 4: 1 }, 'A região que mais pesou para CCL fica na parte de cima do cubo.'],
    [{ 31: 1 }, 'A região que mais pesou para CCL fica no meio do cubo, à direita.'],
  ])('no cubo, descreve a posição da região de maior efeito (%j)', (valores, destaque) => {
    expect(montarMapaDoDesenho(mapaCom(valores), tracado(), 'cubo')?.destaque).toBe(destaque);
  });

  it('a região que passa da borda da imagem fica cortada na borda', () => {
    const naBorda: EventoTracado[] = [
      { tipo: 'inicio', ordem: 1, instante: 0, x: 0, y: 0, ponteiro: 'caneta' },
      { tipo: 'ponto', ordem: 2, instante: 16, x: 223, y: 223, ponteiro: 'caneta' },
    ];

    const [regiao] = montarMapaDoDesenho(mapaCom({ 0: 1 }), tracado(naBorda), 'cubo')!.regioes;

    expect(regiao.esquerda).toBe(0);
    expect(regiao.topo).toBe(0);
    expect(regiao.largura).toBeGreaterThan(0);
  });

  it('o traço desfeito não conta para a posição da grade', () => {
    const comDesfeito: EventoTracado[] = [
      ...QUADRADO,
      { tipo: 'inicio', ordem: 5, instante: 60, x: 900, y: 580, ponteiro: 'caneta' },
      { tipo: 'desfazer', ordem: 6, instante: 70 },
    ];

    expect(montarMapaDoDesenho(mapaCom({ 9: 2 }), tracado(comDesfeito), 'cubo')).toEqual(
      montarMapaDoDesenho(mapaCom({ 9: 2 }), tracado(), 'cubo'),
    );
  });

  it.each([
    ['sem traço', mapaCom({ 9: 1 }), [{ tipo: 'limpar', ordem: 5, instante: 60 }]],
    ['com o mapa todo zero', mapaCom({}), []],
    ['com o mapa fora da grade', new Float32Array(10).fill(1), []],
  ] as const)('não mostra mapa %s', (_caso, mapa, eventosExtras) => {
    expect(montarMapaDoDesenho(mapa, tracado([...QUADRADO, ...eventosExtras]), 'cubo')).toBeNull();
  });

  // Cenário "linguagem clínica" (#14): a posição em termos de cada desenho, e não da grade.
  describe('no relógio, diz a posição da hora mais próxima no mostrador', () => {
    it.each([
      [4, 'na posição das 12 horas do relógio'],
      [5, 'na posição de 1 hora do relógio'],
      [7, 'na posição das 2 horas do relógio'],
      [31, 'na posição das 3 horas do relógio'],
      [59, 'na posição das 6 horas do relógio'],
      [32, 'na posição das 9 horas do relógio'],
      [2, 'na posição das 11 horas do relógio'],
      [27, 'no centro do relógio, onde ficam os ponteiros'],
      [36, 'no centro do relógio, onde ficam os ponteiros'],
    ])('a célula %i fica %s', (celula, onde) => {
      expect(montarMapaDoDesenho(mapaCom({ [celula]: 1 }), tracado(), 'relogio')?.destaque).toBe(
        `A região que mais pesou para CCL fica ${onde}.`,
      );
    });
  });

  describe('nas trilhas, diz o círculo mais próximo', () => {
    // O traço ocupa o quadro inteiro: cada célula da grade cai sobre um trecho conhecido dele.
    const QUADRO_INTEIRO: EventoTracado[] = [
      { tipo: 'inicio', ordem: 1, instante: 0, x: 0, y: 0, ponteiro: 'dedo' },
      { tipo: 'ponto', ordem: 2, instante: 16, x: 960, y: 600, ponteiro: 'dedo' },
    ];

    it.each([
      [51, 'C'],
      [12, 'A'],
      [27, '1'],
    ])('a célula %i fica perto do círculo %s', (celula, rotulo) => {
      const mapa = montarMapaDoDesenho(
        mapaCom({ [celula]: -1 }),
        tracado(QUADRO_INTEIRO),
        'trilhas',
      );

      expect(mapa?.destaque).toBe(
        `A região que mais pesou para sem indício de CCL fica perto do círculo ${rotulo} das trilhas.`,
      );
    });
  });
});
