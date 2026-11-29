import {
  gerarXmlDeExportacao,
  idadeNoExame,
  paraBase64,
  type CabecalhoExportacao,
  type ExameExportado,
  type PacienteExportado,
  type ResultadoExportado,
} from '@/features/exportacao/xml-exportacao';

import { validarNoEsquema } from '../../../test-support/esquema-exportacao';

const CABECALHO: CabecalhoExportacao = {
  geradaEm: '2026-11-12T17:30:00.000Z',
  versaoAplicativo: '1.4.0',
  escopo: 'todos',
  profissional: { crmNumero: '12345', crmUf: 'DF' },
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const exameConcluido = (extra: Partial<ExameExportado> = {}): ExameExportado => ({
  id: 12,
  inicio: '2026-10-06T12:00:00.000Z',
  estado: 'concluida',
  termo: {
    versao: 'TCLE v1.0',
    aceito: true,
    assinadoPor: 'paciente',
    dataHora: '2026-10-06T12:02:00.000Z',
    autorizaImagens: true,
    autorizaPesquisaFutura: false,
  },
  marcacao: null,
  tarefas: [
    {
      ordem: 1,
      tipo: 'relogio',
      largura: 800,
      altura: 600,
      inicio: '2026-10-06T12:03:00.000Z',
      termino: '2026-10-06T12:05:00.000Z',
      desenho: { confirmadoEm: '2026-10-06T12:05:00.000Z', png: PNG },
      eventos: [
        {
          ordem: 1,
          tipo: 'inicio',
          ponteiro: 'caneta',
          x: 10.5,
          y: 20,
          instante: 0,
          pressao: 0.6,
          inclinacaoX: 12,
          inclinacaoY: -3,
        },
        {
          ordem: 2,
          tipo: 'desfazer',
          ponteiro: null,
          x: null,
          y: null,
          instante: 900,
          pressao: null,
          inclinacaoX: null,
          inclinacaoY: null,
        },
      ],
    },
  ],
  ...extra,
});

const paciente = (exames: ExameExportado[]): PacienteExportado => ({
  id: 3,
  dataNascimento: '1948-10-07',
  escolaridadeAnos: 5,
  sexo: 'masculino',
  exames,
});

describe('XML da exportação (#22)', () => {
  it('arquivo válido: o XML gerado passa no exportacao-v1.xsd', async () => {
    const recusado: ExameExportado = {
      id: 13,
      inicio: '2026-10-13T12:00:00.000Z',
      estado: 'cancelada',
      termo: {
        versao: 'TCLE v1.0',
        aceito: false,
        assinadoPor: 'responsavel_legal',
        dataHora: '2026-10-13T12:01:00.000Z',
        autorizaImagens: null,
        autorizaPesquisaFutura: null,
      },
      marcacao: null,
      tarefas: [],
    };
    const xml = gerarXmlDeExportacao([paciente([exameConcluido(), recusado])], CABECALHO);

    await expect(validarNoEsquema(xml)).resolves.toEqual([]);
  });

  it('o esquema recusa um arquivo sem o id do exame', async () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO).replace(
      / id="12"/,
      '',
    );

    const erros = await validarNoEsquema(xml);

    expect(erros.join('\n')).toMatch(/attribute 'id' is required/);
  });

  it('registra a versão do esquema, do aplicativo, o escopo e o CRM de quem exportou', () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO);

    expect(xml).toContain(
      '<exportacao xmlns="urn:mnema:exportacao:v1" versaoEsquema="1" geradaEm="2026-11-12T17:30:00.000Z" versaoAplicativo="1.4.0" escopo="todos">',
    );
    expect(xml).toContain('<profissional crm="12345" uf="DF"/>');
  });

  it.each(['todos', 'paciente', 'exame', 'coleta'] as const)(
    'o escopo %s é aceito pelo esquema',
    async (escopo) => {
      const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], { ...CABECALHO, escopo });

      expect(xml).toContain(`escopo="${escopo}"`);
      await expect(validarNoEsquema(xml)).resolves.toEqual([]);
    },
  );

  it('um escopo fora da lista é recusado pelo esquema', async () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO).replace(
      'escopo="todos"',
      'escopo="outro"',
    );

    expect((await validarNoEsquema(xml)).join('\n')).toMatch(/escopo/);
  });

  it('identifica o paciente só pelo número interno, com a idade no dia do exame', () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO);

    expect(xml).toContain('<paciente id="3" escolaridadeAnos="5" sexo="masculino">');
    expect(xml).toContain('idadeAnos="77"');
    expect(xml).not.toContain('1948');
  });

  it('leva o termo, o traçado com os traços desfeitos e o desenho em base64', () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO);

    expect(xml).toContain(
      '<termo versao="TCLE v1.0" aceito="sim" assinadoPor="paciente" dataHora="2026-10-06T12:02:00.000Z" autorizaImagens="sim" autorizaPesquisaFutura="nao"/>',
    );
    expect(xml).toContain(
      '<evento ordem="1" tipo="inicio" ponteiro="caneta" x="10.5" y="20" instante="0" pressao="0.6" inclinacaoX="12" inclinacaoY="-3"/>',
    );
    expect(xml).toContain('<evento ordem="2" tipo="desfazer" instante="900"/>');
    expect(xml).toContain(
      '<desenho confirmadoEm="2026-10-06T12:05:00.000Z" tipoMidia="image/png">iVBORw0KGgo=</desenho>',
    );
    expect(xml).toContain('<resultado disponivel="nao"/>');
  });

  it('sem TCLE aceito, o exame leva só a data, o estado e a decisão, e o paciente vai sem dados', () => {
    const recusa = exameConcluido({
      estado: 'cancelada',
      termo: { ...exameConcluido().termo!, aceito: false },
    });
    const xml = gerarXmlDeExportacao([paciente([recusa])], CABECALHO);

    expect(xml).toContain('<paciente id="3">');
    expect(xml).not.toContain('idadeAnos');
    expect(xml).not.toContain('<tarefa');
    expect(xml).not.toContain('<resultado');
    expect(xml).toContain('aceito="nao"');
  });

  it('exame que ainda espera o termo vai sem o elemento do termo', () => {
    const xml = gerarXmlDeExportacao(
      [paciente([exameConcluido({ estado: 'aguardando_consentimento', termo: null })])],
      CABECALHO,
    );

    expect(xml).toContain('estado="aguardando_consentimento">\n    </exame>');
  });

  describe('marcação como teste ou material de ensino (#58)', () => {
    const MARCACAO = {
      tipo: 'teste',
      marcadaEm: '2026-10-20T09:15:00.000Z',
      crmNumero: '12345',
      crmUf: 'DF',
    } as const;

    it('o exame marcado sai com o tipo, a data e a hora e o médico que marcou', () => {
      const xml = gerarXmlDeExportacao(
        [paciente([exameConcluido({ marcacao: MARCACAO })])],
        CABECALHO,
      );

      expect(xml).toContain(
        '<marcacao tipo="teste" marcadaEm="2026-10-20T09:15:00.000Z" crm="12345" uf="DF"/>',
      );
    });

    it('o material de ensino sai com o seu tipo', () => {
      const xml = gerarXmlDeExportacao(
        [paciente([exameConcluido({ marcacao: { ...MARCACAO, tipo: 'ensino' } })])],
        CABECALHO,
      );

      expect(xml).toContain('<marcacao tipo="ensino"');
    });

    it('o exame sem marcação vai sem o elemento', () => {
      const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], CABECALHO);

      expect(xml).not.toContain('<marcacao');
    });

    it('a marcação vem depois do termo e antes das tarefas, e o arquivo passa no esquema', async () => {
      const xml = gerarXmlDeExportacao(
        [paciente([exameConcluido({ marcacao: MARCACAO })])],
        CABECALHO,
      );

      expect(xml.indexOf('<termo')).toBeLessThan(xml.indexOf('<marcacao'));
      expect(xml.indexOf('<marcacao')).toBeLessThan(xml.indexOf('<tarefa'));
      await expect(validarNoEsquema(xml)).resolves.toEqual([]);
    });

    it('o exame sem TCLE aceito leva a marcação, que descreve o exame e não a pessoa', async () => {
      const recusado = exameConcluido({
        estado: 'cancelada',
        termo: {
          versao: 'TCLE v1.0',
          aceito: false,
          assinadoPor: 'responsavel_legal',
          dataHora: '2026-10-13T12:01:00.000Z',
          autorizaImagens: null,
          autorizaPesquisaFutura: null,
        },
        marcacao: MARCACAO,
      });
      const xml = gerarXmlDeExportacao([paciente([recusado])], CABECALHO);

      expect(xml).toContain('<marcacao tipo="teste"');
      expect(xml).not.toContain('<tarefa');
      await expect(validarNoEsquema(xml)).resolves.toEqual([]);
    });

    it('o esquema recusa um tipo de marcação desconhecido', async () => {
      const xml = gerarXmlDeExportacao(
        [paciente([exameConcluido({ marcacao: MARCACAO })])],
        CABECALHO,
      ).replace('tipo="teste"', 'tipo="outro"');

      await expect(validarNoEsquema(xml)).resolves.not.toEqual([]);
    });
  });

  it('escapa os caracteres especiais do XML', () => {
    const xml = gerarXmlDeExportacao([paciente([exameConcluido()])], {
      ...CABECALHO,
      versaoAplicativo: `1.0 <beta> & "rc" 'x'`,
    });

    expect(xml).toContain('versaoAplicativo="1.0 &lt;beta&gt; &amp; &quot;rc&quot; &apos;x&apos;"');
  });
});

describe('resultado do modelo no XML (#12)', () => {
  const RESULTADO: ResultadoExportado = {
    probabilidade: 0.67,
    contribuicoes: { relogio: 0.8, cubo: -0.1, trilhas: 0.4 },
    versaoModelo: 'vgg16-semente1-v1.7',
  };
  const comResultado = (resultado: ResultadoExportado | null = RESULTADO) =>
    gerarXmlDeExportacao([paciente([exameConcluido({ resultado })])], CABECALHO);

  it('leva o escore, a versão do modelo e a contribuição de cada desenho, na ordem das tarefas', () => {
    const xml = comResultado();

    expect(xml).toContain(
      '<resultado disponivel="sim" probabilidade="0.67" versaoModelo="vgg16-semente1-v1.7">',
    );
    expect(xml).toContain('<contribuicao tarefa="relogio" valor="0.8"/>');
    expect(xml).toContain('<contribuicao tarefa="cubo" valor="-0.1"/>');
    expect(xml).toContain('<contribuicao tarefa="trilhas" valor="0.4"/>');
    expect(xml.indexOf('tarefa="relogio" valor')).toBeLessThan(xml.indexOf('tarefa="cubo" valor'));
    expect(xml.indexOf('tarefa="cubo" valor')).toBeLessThan(xml.indexOf('tarefa="trilhas" valor'));
    expect(xml).not.toContain('disponivel="nao"');
  });

  it('o XML com resultado passa no exportacao-v1.xsd', async () => {
    await expect(validarNoEsquema(comResultado())).resolves.toEqual([]);
  });

  it('exame sem pontuação continua com disponivel="nao", sem número nenhum', async () => {
    for (const exame of [exameConcluido(), exameConcluido({ resultado: null })]) {
      const xml = gerarXmlDeExportacao([paciente([exame])], CABECALHO);

      expect(xml).toContain('<resultado disponivel="nao"/>');
      expect(xml).not.toContain('probabilidade');
      expect(xml).not.toContain('<contribuicao');
      await expect(validarNoEsquema(xml)).resolves.toEqual([]);
    }
  });

  it('mesmo resultado, mesmo XML', () => {
    expect(comResultado()).toBe(comResultado({ ...RESULTADO }));
  });

  it('escore nos extremos do intervalo é aceito pelo esquema', async () => {
    for (const probabilidade of [0, 1]) {
      await expect(
        validarNoEsquema(comResultado({ ...RESULTADO, probabilidade })),
      ).resolves.toEqual([]);
    }
  });

  it('o esquema recusa escore fora de 0 a 1 e contribuição de tarefa desconhecida', async () => {
    const foraDoIntervalo = comResultado().replace('probabilidade="0.67"', 'probabilidade="1.4"');
    const tarefaDesconhecida = comResultado().replace('tarefa="cubo"', 'tarefa="memoria"');

    expect((await validarNoEsquema(foraDoIntervalo)).join('\n')).toMatch(/probabilidade/);
    expect((await validarNoEsquema(tarefaDesconhecida)).join('\n')).toMatch(/tarefa/);
  });

  it('sem TCLE aceito, o escore não sai, mesmo gravado no tablet', () => {
    const recusa = exameConcluido({
      termo: { ...exameConcluido().termo!, aceito: false },
      resultado: RESULTADO,
    });
    const xml = gerarXmlDeExportacao([paciente([recusa])], CABECALHO);

    expect(xml).not.toContain('<resultado');
    expect(xml).not.toContain('0.67');
  });

  it('escapa a versão do modelo', () => {
    const xml = comResultado({ ...RESULTADO, versaoModelo: 'v1 <teste> & "x"' });

    expect(xml).toContain('versaoModelo="v1 &lt;teste&gt; &amp; &quot;x&quot;"');
  });
});

describe('paraBase64', () => {
  it('codifica imagens maiores que um bloco sem perder bytes', () => {
    const bytes = Uint8Array.from({ length: 20000 }, (_, i) => i % 256);

    const decodificado = Uint8Array.from(atob(paraBase64(bytes)), (c) => c.charCodeAt(0));

    expect(decodificado).toEqual(bytes);
  });
});

describe('idadeNoExame', () => {
  it('conta o aniversário só a partir do dia', () => {
    expect(idadeNoExame('1948-10-07', '2026-10-06T15:00:00')).toBe(77);
    expect(idadeNoExame('1948-10-07', '2026-10-07T15:00:00')).toBe(78);
    expect(idadeNoExame('1948-10-07', '2026-11-01T15:00:00')).toBe(78);
    expect(idadeNoExame('1948-10-07', '2026-09-30T15:00:00')).toBe(77);
  });
});
