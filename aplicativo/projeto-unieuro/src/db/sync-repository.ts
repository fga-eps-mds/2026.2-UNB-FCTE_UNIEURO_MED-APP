import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { formatRecordNumber } from '@/db/attendance-repository';
import { base64ToBytes, bytesToBase64 } from '@/db/base64';
import { getLocalDeviceId, observeRemoteHlc } from '@/db/change-tracking';
import type { CpfProtector } from '@/db/cpf-protection';
import { cpfProtector } from '@/db/cpf-runtime';
import { getDatabase, withEncryptedExclusiveTransaction } from '@/db/database';
import { FINAL_ATTENDANCE_STATES } from '@/db/sync-migration';

/** Último contador recebido de cada tablet. */
export type VersionVector = Record<string, number>;

/** Quem gravou a versão atual, com que contador e quando (HLC). */
type ChangeStamp = { versao_hlc: string; origem_id: string; origem_seq: number };

/**
 * Registros como viajam no pacote, sem o `id` local. O CPF vai em texto dentro do
 * pacote cifrado, porque a cifra do banco só vale no tablet que a gerou.
 */
export type SyncProfessional = ChangeStamp & {
  uuid: string;
  nome: string;
  email: string;
  crm_numero: string;
  uf_crm: string;
  cpf: string;
  senha_hash: string;
  criacao: string;
  last_update: string;
  ativo: number;
  /** Data e hora da desativação da conta (#5). Nula enquanto a conta está ativa. */
  desativacao: string | null;
  /** Perfil (#49). O superusuário é replicado como qualquer cadastro (Ata 12). */
  perfil: 'medico' | 'superusuario';
  /**
   * `uuid` de quem concedeu o perfil, porque o `id` só vale neste tablet. Nulo no médico
   * e no administrador inicial do tablet.
   */
  superusuario_por: string | null;
};

export type SyncPatient = ChangeStamp & {
  uuid: string;
  nome: string;
  cpf: string;
  /** Ficha no tablet de origem. Quem recebe pode trocar, se já estiver em uso. */
  numero_ficha: string;
  data_nascimento: string;
  escolaridade_anos: number;
  sexo: 'feminino' | 'masculino' | null;
  criacao: string;
  last_update: string;
  /** Exclusão lógica: 0 com a data em `exclusao`. */
  ativo: number;
  exclusao: string | null;
};

export type FinalAttendanceState = (typeof FINAL_ATTENDANCE_STATES)[number];

/** Linha da tabela `avaliacao`, com profissional e paciente pelo `uuid`. */
export type SyncAttendanceHeader = ChangeStamp & {
  uuid: string;
  profissional_uuid: string;
  paciente_uuid: string;
  data_hora_inicio: string;
  estado: string;
  /**
   * Desistência (#25): tarefa em que parou, motivo e data e hora. Ficam preenchidos
   * na interrompida e também na que foi retomada e concluída depois.
   */
  tarefa_interrupcao: number | null;
  motivo_interrupcao: string | null;
  data_hora_interrupcao: string | null;
  /**
   * Marcação de agora (#58): teste ou ensino, e quando. Quem marcou é sempre quem
   * aplicou, então não viaja: quem recebe usa o profissional da avaliação.
   */
  marcacao: 'teste' | 'ensino' | null;
  marcado_em: string | null;
  ativo: number;
  exclusao: string | null;
  last_update: string;
};

/** Uma vez em que o exame foi marcado ou desmarcado, na ordem em que aconteceu (#58). */
export type SyncMarking = {
  acao: 'marcar' | 'desmarcar';
  tipo: 'teste' | 'ensino' | null;
  data_hora: string;
};

/** Resultado do modelo (#12), como o tablet que aplicou calculou. Mapas em base64. */
export type SyncModelResult = {
  probabilidade: number;
  contribuicao_relogio: number;
  contribuicao_cubo: number;
  contribuicao_trilhas: number;
  mapa_relogio: string;
  mapa_cubo: string;
  mapa_trilhas: string;
  versao_modelo: string;
  duracao_ms: number;
  data_hora: string;
};

/**
 * Consentimento da avaliação. A assinatura vai em base64. O CPF do responsável
 * vai em texto, como os outros CPFs do pacote, e é cifrado de novo por quem recebe.
 */
export type SyncConsent = {
  versao_tcle: string;
  aceito: number;
  assinado_por: string;
  assinatura_png: string | null;
  data_hora: string;
  autoriza_imagens_pesquisa: number | null;
  autoriza_dados_pesquisa_futura: number | null;
  cpf_responsavel: string | null;
};

/**
 * Evento do traçado em lista, para o pacote ficar menor: ordem, tipo, ponteiro,
 * x, y, instante, pressão, inclinação x e inclinação y.
 */
export type SyncTraceEvent = [
  ordem: number,
  tipo: string,
  ponteiro: string | null,
  coord_x: number | null,
  coord_y: number | null,
  instante: number,
  pressao: number | null,
  inclinacao_x: number | null,
  inclinacao_y: number | null,
];

export type SyncTask = {
  tipo: string;
  ordem: number;
  largura: number;
  altura: number;
  data_hora_inicio: string;
  data_hora_termino: string | null;
  /** Imagem final em base64. */
  desenho: { imagem_final: string; data_hora_confirmacao: string } | null;
  eventos: SyncTraceEvent[];
};

/**
 * Avaliação finalizada, inteira: as tabelas ligadas a ela vão dentro e se ligam
 * pela avaliação e pela ordem da tarefa, sem `uuid` próprio.
 */
export type SyncAttendance = Omit<SyncAttendanceHeader, 'estado'> & {
  estado: FinalAttendanceState;
  consentimento: SyncConsent | null;
  tarefas: SyncTask[];
  /** Só na concluída que tem resultado. */
  resultado: SyncModelResult | null;
  /** Histórico da marcação, do mais antigo ao mais recente. */
  marcacoes: SyncMarking[];
};

export type Local<T> = T & { id: number };

export type SyncAlias = { uuid_alias: string; uuid_principal: string };

export type IdentityTable = 'profissional' | 'paciente';

export type ConflictEntry = {
  type: 'versao_perdedora' | 'quarentena';
  table: string;
  recordUuid: string;
  hlc: string | null;
  reason: string;
  data: Record<string, unknown>;
};

/** Avaliação finalizada sem o conteúdo, para planejar os lotes. */
export type SyncAttendanceStamp = {
  uuid: string;
  origem_id: string;
  origem_seq: number;
  /** Bytes dos desenhos e da assinatura. */
  bytes_imagens: number;
  eventos: number;
};

export type SyncLogEntry = {
  direction: 'envio' | 'recebimento';
  peerId: string | null;
  startedAt: string;
  finishedAt: string;
  sent?: number;
  received?: number;
  conflicts?: number;
  quarantined?: number;
  /** `parcial`: parte dos lotes foi gravada ou enviada antes de a troca parar. */
  result: 'sucesso' | 'parcial' | 'recusado' | 'erro';
  reason?: string;
};

const STAMP_COLUMNS = 'versao_hlc, origem_id, origem_seq';

// Quem concedeu o perfil sai pelo `uuid`. A subconsulta, em vez de um JOIN, deixa as colunas
// sem prefixo para os filtros de `findProfessional`.
const SELECT_PROFESSIONAL = `SELECT id, uuid, nome, email, crm_numero, uf_crm, cpf_cifrado, senha_hash,
  criacao, last_update, ativo, desativacao, perfil,
  (SELECT g.uuid FROM profissional g WHERE g.id = profissional.superusuario_por) AS superusuario_por,
  ${STAMP_COLUMNS} FROM profissional`;

/** `id` daqui de quem concedeu o perfil, pelo `uuid` e seguindo o alias. Nulo se não estiver aqui. */
const GRANTOR_ID = `(SELECT g.id FROM profissional g WHERE g.uuid =
  coalesce((SELECT uuid_principal FROM profissional_alias WHERE uuid_alias = ?), ?))`;

const SELECT_PATIENT = `SELECT id, uuid, nome, cpf_cifrado, numero_ficha, data_nascimento,
  escolaridade_anos, sexo, criacao, last_update, ativo, exclusao, ${STAMP_COLUMNS} FROM paciente`;

const SELECT_ATTENDANCE = `SELECT a.id, a.uuid, p.uuid AS profissional_uuid, pa.uuid AS paciente_uuid,
  a.data_hora_inicio, a.estado, a.tarefa_interrupcao, a.motivo_interrupcao, a.data_hora_interrupcao,
  a.marcacao, a.marcado_em, a.ativo, a.exclusao, a.last_update, a.versao_hlc, a.origem_id,
  a.origem_seq
  FROM avaliacao a
  JOIN profissional p ON p.id = a.id_profissional
  JOIN paciente pa ON pa.id = a.id_paciente`;

const FINAL_STATES = FINAL_ATTENDANCE_STATES.map(() => '?').join(', ');
// Abaixo do limite de parâmetros do SQLite, com folga para os estados.
const UUIDS_PER_QUERY = 500;

const EVENT_COLUMNS = `ordem, tipo, ponteiro, coord_x, coord_y, instante, pressao, inclinacao_x,
  inclinacao_y`;

// Mesmo lote de `drawing-repository.ts`: 90 eventos × 10 colunas, abaixo de 999 parâmetros.
const EVENTS_PER_INSERT = 90;

const RESULT_COLUMNS = `probabilidade, contribuicao_relogio, contribuicao_cubo,
  contribuicao_trilhas, mapa_relogio, mapa_cubo, mapa_trilhas, versao_modelo, duracao_ms, data_hora`;

type ResultRow = Omit<SyncModelResult, 'mapa_relogio' | 'mapa_cubo' | 'mapa_trilhas'> & {
  mapa_relogio: Uint8Array;
  mapa_cubo: Uint8Array;
  mapa_trilhas: Uint8Array;
};

const markingKey = (marking: SyncMarking) =>
  `${marking.acao}|${marking.tipo ?? ''}|${marking.data_hora}`;

/** O último registro do histórico é a marcação de agora, como pede o gatilho da versão 12. */
export function matchesLastMarking(
  record: Pick<SyncAttendanceHeader, 'marcacao' | 'marcado_em'>,
  last: SyncMarking | undefined,
): boolean {
  if (record.marcacao === null) return last === undefined || last.acao === 'desmarcar';
  return (
    last !== undefined &&
    last.acao === 'marcar' &&
    last.tipo === record.marcacao &&
    last.data_hora === record.marcado_em
  );
}

type ConsentRow = Omit<SyncConsent, 'assinatura_png' | 'cpf_responsavel'> & {
  assinatura_png: Uint8Array | null;
  cpf_responsavel_cifrado: string | null;
};

type TaskRow = Omit<SyncTask, 'desenho' | 'eventos'> & {
  id: number;
  imagem_final: Uint8Array | null;
  data_hora_confirmacao: string | null;
};

type EventRow = {
  ordem: number;
  tipo: string;
  ponteiro: string | null;
  coord_x: number | null;
  coord_y: number | null;
  instante: number;
  pressao: number | null;
  inclinacao_x: number | null;
  inclinacao_y: number | null;
};

const toTraceEvent = (row: EventRow): SyncTraceEvent => [
  row.ordem,
  row.tipo,
  row.ponteiro,
  row.coord_x,
  row.coord_y,
  row.instante,
  row.pressao,
  row.inclinacao_x,
  row.inclinacao_y,
];

/** Busca pelo `uuid`, seguindo o alias se houver. */
const byUuid = (table: IdentityTable) =>
  `uuid = coalesce((SELECT uuid_principal FROM ${table}_alias WHERE uuid_alias = ?), ?)`;

// Igual à de `attendance-repository.ts`.
const LAST_RECORD_SEQUENCE = `SELECT COALESCE(MAX(CAST(substr(numero_ficha, 6) AS INTEGER)), 0) AS ultima
  FROM paciente WHERE numero_ficha LIKE ?`;

type ProfessionalRow = Omit<Local<SyncProfessional>, 'cpf'> & { cpf_cifrado: string };
type PatientRow = Omit<Local<SyncPatient>, 'cpf'> & { cpf_cifrado: string };

function syncOperations(database: SQLiteDatabase, protector: CpfProtector) {
  const professionalFromRow = async ({ cpf_cifrado, ...row }: ProfessionalRow) => ({
    ...row,
    cpf: await protector.decrypt(cpf_cifrado),
  });

  const patientFromRow = async ({ cpf_cifrado, ...row }: PatientRow) => ({
    ...row,
    cpf: await protector.decrypt(cpf_cifrado),
  });

  const findProfessional = async (where: string, params: (string | number)[]) => {
    const row = await database.getFirstAsync<ProfessionalRow>(
      `${SELECT_PROFESSIONAL} WHERE ${where} LIMIT 1`,
      params,
    );
    return row ? professionalFromRow(row) : null;
  };

  const findPatient = async (where: string, params: (string | number)[]) => {
    const row = await database.getFirstAsync<PatientRow>(
      `${SELECT_PATIENT} WHERE ${where} LIMIT 1`,
      params,
    );
    return row ? patientFromRow(row) : null;
  };

  const withoutId = <T extends { id: number }>({ id: _id, ...record }: T) => record;

  async function readConsent(attendanceId: number): Promise<SyncConsent | null> {
    const row = await database.getFirstAsync<ConsentRow>(
      `SELECT versao_tcle, aceito, assinado_por, assinatura_png, data_hora, autoriza_imagens_pesquisa,
         autoriza_dados_pesquisa_futura, cpf_responsavel_cifrado
       FROM consentimento WHERE id_avaliacao = ?`,
      [attendanceId],
    );
    if (!row) return null;
    const { assinatura_png, cpf_responsavel_cifrado, ...consent } = row;
    return {
      ...consent,
      assinatura_png: assinatura_png ? bytesToBase64(assinatura_png) : null,
      cpf_responsavel: cpf_responsavel_cifrado
        ? await protector.decrypt(cpf_responsavel_cifrado)
        : null,
    };
  }

  async function readTasks(attendanceId: number): Promise<SyncTask[]> {
    const rows = await database.getAllAsync<TaskRow>(
      `SELECT t.id, t.tipo, t.ordem, t.largura, t.altura, t.data_hora_inicio, t.data_hora_termino,
         d.imagem_final, d.data_hora_confirmacao
       FROM tarefa t LEFT JOIN desenho d ON d.id_tarefa = t.id
       WHERE t.id_avaliacao = ? ORDER BY t.ordem`,
      [attendanceId],
    );
    return Promise.all(
      rows.map(async ({ id, imagem_final, data_hora_confirmacao, ...task }) => {
        const events = await database.getAllAsync<EventRow>(
          `SELECT ${EVENT_COLUMNS} FROM evento_tracado WHERE id_tarefa = ? ORDER BY ordem`,
          [id],
        );
        return {
          ...task,
          desenho:
            imagem_final && data_hora_confirmacao
              ? { imagem_final: bytesToBase64(imagem_final), data_hora_confirmacao }
              : null,
          eventos: events.map(toTraceEvent),
        };
      }),
    );
  }

  // Uma por vez: cada uma pode ter centenas de KB de desenho e traçado.
  async function readFullAttendances(
    rows: Local<SyncAttendanceHeader>[],
  ): Promise<SyncAttendance[]> {
    const attendances: SyncAttendance[] = [];
    for (const { id, ...attendance } of rows) {
      attendances.push({
        ...attendance,
        estado: attendance.estado as FinalAttendanceState,
        consentimento: await readConsent(id),
        tarefas: await readTasks(id),
        resultado: await readResult(id),
        marcacoes: await readMarkings(id),
      });
    }
    return attendances;
  }

  async function readResult(attendanceId: number): Promise<SyncModelResult | null> {
    const row = await database.getFirstAsync<ResultRow>(
      `SELECT ${RESULT_COLUMNS} FROM resultado_modelo WHERE id_avaliacao = ?`,
      [attendanceId],
    );
    if (!row) return null;
    return {
      ...row,
      mapa_relogio: bytesToBase64(row.mapa_relogio),
      mapa_cubo: bytesToBase64(row.mapa_cubo),
      mapa_trilhas: bytesToBase64(row.mapa_trilhas),
    };
  }

  const readMarkings = (attendanceId: number) =>
    database.getAllAsync<SyncMarking>(
      'SELECT acao, tipo, data_hora FROM marcacao WHERE id_avaliacao = ? ORDER BY id',
      [attendanceId],
    );

  async function insertResult(attendanceId: number, result: SyncModelResult) {
    await database.runAsync(
      `INSERT INTO resultado_modelo (id_avaliacao, ${RESULT_COLUMNS})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attendanceId,
        result.probabilidade,
        result.contribuicao_relogio,
        result.contribuicao_cubo,
        result.contribuicao_trilhas,
        base64ToBytes(result.mapa_relogio),
        base64ToBytes(result.mapa_cubo),
        base64ToBytes(result.mapa_trilhas),
        result.versao_modelo,
        result.duracao_ms,
        result.data_hora,
      ],
    );
  }

  // O registro é de quem aplicou: o gatilho da versão 12 não aceita outro profissional.
  async function insertMarkings(attendanceId: number, markings: SyncMarking[]) {
    for (const marking of markings) {
      await database.runAsync(
        `INSERT INTO marcacao (id_avaliacao, acao, tipo, id_profissional, data_hora)
         SELECT id, ?, ?, id_profissional, ? FROM avaliacao WHERE id = ?`,
        [marking.acao, marking.tipo, marking.data_hora, attendanceId],
      );
    }
  }

  async function insertConsent(attendanceId: number, consent: SyncConsent) {
    await database.runAsync(
      `INSERT INTO consentimento (id_avaliacao, versao_tcle, aceito, assinado_por, assinatura_png,
         data_hora, autoriza_imagens_pesquisa, autoriza_dados_pesquisa_futura, cpf_responsavel_cifrado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attendanceId,
        consent.versao_tcle,
        consent.aceito,
        consent.assinado_por,
        consent.assinatura_png === null ? null : base64ToBytes(consent.assinatura_png),
        consent.data_hora,
        consent.autoriza_imagens_pesquisa,
        consent.autoriza_dados_pesquisa_futura,
        consent.cpf_responsavel === null ? null : await protector.encrypt(consent.cpf_responsavel),
      ],
    );
  }

  async function insertTask(attendanceId: number, task: SyncTask) {
    const { lastInsertRowId: taskId } = await database.runAsync(
      `INSERT INTO tarefa (id_avaliacao, tipo, ordem, largura, altura, data_hora_inicio,
         data_hora_termino)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        attendanceId,
        task.tipo,
        task.ordem,
        task.largura,
        task.altura,
        task.data_hora_inicio,
        task.data_hora_termino,
      ],
    );
    for (let start = 0; start < task.eventos.length; start += EVENTS_PER_INSERT) {
      const batch = task.eventos.slice(start, start + EVENTS_PER_INSERT);
      await database.runAsync(
        `INSERT INTO evento_tracado (id_tarefa, ${EVENT_COLUMNS})
         VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        batch.flatMap((event): SQLiteBindValue[] => [taskId, ...event]),
      );
    }
    if (task.desenho) {
      await database.runAsync(
        'INSERT INTO desenho (id_tarefa, imagem_final, data_hora_confirmacao) VALUES (?, ?, ?)',
        [taskId, base64ToBytes(task.desenho.imagem_final), task.desenho.data_hora_confirmacao],
      );
    }
  }

  return {
    getLocalDeviceId: () => getLocalDeviceId(database),

    observeRemoteHlc: (hlc: string, now?: number) => observeRemoteHlc(database, hlc, now),

    /** O que foi recebido de cada tablet mais o que este gravou. */
    async readVector(): Promise<VersionVector> {
      const rows = await database.getAllAsync<{ origem_id: string; seq: number }>(
        `SELECT origem_id, ultimo_seq_recebido AS seq FROM sync_vetor
         UNION ALL
         SELECT c.origem_id, c.ultimo_seq AS seq
           FROM sync_contador c JOIN dispositivo d ON d.id = c.origem_id WHERE d.local = 1`,
      );
      return Object.fromEntries(rows.map((row) => [row.origem_id, row.seq]));
    },

    /** Fica com o maior contador de cada origem. */
    async mergeVector(vector: VersionVector): Promise<void> {
      const localId = await getLocalDeviceId(database);
      for (const [originId, seq] of Object.entries(vector)) {
        if (originId === localId) continue;
        await database.runAsync(
          `INSERT INTO sync_vetor (origem_id, ultimo_seq_recebido) VALUES (?, ?)
           ON CONFLICT (origem_id) DO UPDATE
           SET ultimo_seq_recebido = max(ultimo_seq_recebido, excluded.ultimo_seq_recebido)`,
          [originId, seq],
        );
      }
    },

    // Profissionais

    async listProfessionals(): Promise<SyncProfessional[]> {
      const rows = await database.getAllAsync<ProfessionalRow>(
        `${SELECT_PROFESSIONAL} ORDER BY origem_id, origem_seq`,
      );
      return Promise.all(rows.map(async (row) => withoutId(await professionalFromRow(row))));
    },

    findProfessionalByUuid: (uuid: string) =>
      findProfessional(byUuid('profissional'), [uuid, uuid]),

    findProfessionalByCrm: (crmNumber: string, crmState: string) =>
      findProfessional('crm_numero = ? AND uf_crm = ?', [crmNumber, crmState]),

    findProfessionalByCpf: async (cpf: string) =>
      findProfessional('cpf_indice = ?', [await protector.blindIndex(cpf)]),

    findProfessionalByEmail: (email: string) => findProfessional('email = ?', [email]),

    async insertProfessional(record: SyncProfessional): Promise<void> {
      await database.runAsync(
        `INSERT INTO profissional (uuid, nome, email, crm_numero, uf_crm, cpf_cifrado, cpf_indice,
           senha_hash, criacao, last_update, ativo, desativacao, perfil, superusuario_por,
           ${STAMP_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${GRANTOR_ID}, ?, ?, ?)`,
        [
          record.uuid,
          record.nome,
          record.email,
          record.crm_numero,
          record.uf_crm,
          await protector.encrypt(record.cpf),
          await protector.blindIndex(record.cpf),
          record.senha_hash,
          record.criacao,
          record.last_update,
          record.ativo,
          record.desativacao,
          record.perfil,
          record.superusuario_por,
          record.superusuario_por,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
        ],
      );
    },

    /** Grava a versão vencedora. A criação fica com a data mais antiga. */
    async updateProfessional(localId: number, record: SyncProfessional): Promise<void> {
      await database.runAsync(
        `UPDATE profissional SET nome = ?, email = ?, crm_numero = ?, uf_crm = ?, senha_hash = ?,
           ativo = ?, desativacao = ?, perfil = ?, superusuario_por = ${GRANTOR_ID},
           last_update = ?, criacao = min(criacao, ?), versao_hlc = ?, origem_id = ?, origem_seq = ?
         WHERE id = ?`,
        [
          record.nome,
          record.email,
          record.crm_numero,
          record.uf_crm,
          record.senha_hash,
          record.ativo,
          record.desativacao,
          record.perfil,
          record.superusuario_por,
          record.superusuario_por,
          record.last_update,
          record.criacao,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
          localId,
        ],
      );
    },

    /**
     * Gravação local: o gatilho dá a marca nova. Guarda a data em que a conta foi
     * desativada no tablet de origem, para ela ficar igual em todos.
     */
    async deactivateProfessional(
      localId: number,
      now: string,
      deactivatedAt: string,
    ): Promise<void> {
      await database.runAsync(
        'UPDATE profissional SET ativo = 0, desativacao = ?, last_update = ? WHERE id = ?',
        [deactivatedAt, now, localId],
      );
    },

    /**
     * Gravação local, como `deactivateProfessional`: o gatilho dá a marca nova, para o
     * perfil chegar aos outros tablets. `grantedBy` é o `uuid` de quem concedeu.
     */
    async promoteProfessional(
      localId: number,
      grantedBy: string | null,
      now: string,
    ): Promise<void> {
      await database.runAsync(
        `UPDATE profissional SET perfil = 'superusuario', superusuario_por = ${GRANTOR_ID},
           last_update = ?
         WHERE id = ?`,
        [grantedBy, grantedBy, now, localId],
      );
    },

    /**
     * Quem concedeu o perfil pode chegar depois de quem o recebeu, no mesmo lote. Sem
     * marca nova: o registro fica como a versão que já chegou. Só preenche o que está vazio.
     */
    async fillGrantor(uuid: string, grantedBy: string): Promise<void> {
      await database.runAsync(
        `UPDATE profissional SET superusuario_por = ${GRANTOR_ID}
         WHERE ${byUuid('profissional')} AND perfil = 'superusuario'
           AND superusuario_por IS NULL AND ${GRANTOR_ID} IS NOT NULL`,
        [grantedBy, grantedBy, uuid, uuid, grantedBy, grantedBy],
      );
    },

    // Pacientes

    async listPatients(): Promise<SyncPatient[]> {
      const rows = await database.getAllAsync<PatientRow>(
        `${SELECT_PATIENT} ORDER BY origem_id, origem_seq`,
      );
      return Promise.all(rows.map(async (row) => withoutId(await patientFromRow(row))));
    },

    findPatientByUuid: (uuid: string) => findPatient(byUuid('paciente'), [uuid, uuid]),

    findPatientByCpf: async (cpf: string) =>
      findPatient('cpf_indice = ?', [await protector.blindIndex(cpf)]),

    /** A ficha de origem, se estiver livre aqui; senão, a próxima do ano. */
    async recordNumberFor(incoming: string): Promise<string> {
      const used = await database.getFirstAsync('SELECT 1 FROM paciente WHERE numero_ficha = ?', [
        incoming,
      ]);
      if (!used) return incoming;
      const year = Number(incoming.slice(0, 4));
      const row = await database.getFirstAsync<{ ultima: number }>(LAST_RECORD_SEQUENCE, [
        `${year}-%`,
      ]);
      return formatRecordNumber(year, (row?.ultima ?? 0) + 1);
    },

    async insertPatient(record: SyncPatient, recordNumber: string): Promise<void> {
      await database.runAsync(
        `INSERT INTO paciente (uuid, nome, cpf_cifrado, cpf_indice, numero_ficha, data_nascimento,
           escolaridade_anos, sexo, criacao, last_update, ativo, exclusao, ${STAMP_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.uuid,
          record.nome,
          await protector.encrypt(record.cpf),
          await protector.blindIndex(record.cpf),
          recordNumber,
          record.data_nascimento,
          record.escolaridade_anos,
          record.sexo,
          record.criacao,
          record.last_update,
          record.ativo,
          record.exclusao,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
        ],
      );
    },

    /** A ficha não muda: é local. */
    async updatePatient(localId: number, record: SyncPatient): Promise<void> {
      await database.runAsync(
        `UPDATE paciente SET nome = ?, data_nascimento = ?, escolaridade_anos = ?, sexo = ?,
           ativo = ?, exclusao = ?, last_update = ?, criacao = min(criacao, ?), versao_hlc = ?,
           origem_id = ?, origem_seq = ?
         WHERE id = ?`,
        [
          record.nome,
          record.data_nascimento,
          record.escolaridade_anos,
          record.sexo,
          record.ativo,
          record.exclusao,
          record.last_update,
          record.criacao,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
          localId,
        ],
      );
    },

    /** Gravação local, como `deactivateProfessional`: o gatilho dá a marca nova. */
    async deletePatient(localId: number, now: string, deletedAt: string): Promise<void> {
      await database.runAsync(
        'UPDATE paciente SET ativo = 0, exclusao = ?, last_update = ? WHERE id = ?',
        [deletedAt, now, localId],
      );
    },

    // Atendimentos

    /** Só as finalizadas, inteiras. As outras ainda podem mudar e ficam neste tablet. */
    async listAttendances(): Promise<SyncAttendance[]> {
      const rows = await database.getAllAsync<Local<SyncAttendanceHeader>>(
        `${SELECT_ATTENDANCE} WHERE a.estado IN (${FINAL_STATES})
         ORDER BY a.origem_id, a.origem_seq`,
        [...FINAL_ATTENDANCE_STATES],
      );
      return readFullAttendances(rows);
    },

    /**
     * As finalizadas sem ler os desenhos nem o traçado: só o carimbo e o tamanho
     * das imagens e do traçado, para dividir o envio em lotes.
     */
    listAttendanceStamps(): Promise<SyncAttendanceStamp[]> {
      return database.getAllAsync<SyncAttendanceStamp>(
        `SELECT a.uuid, a.origem_id, a.origem_seq,
           coalesce((SELECT sum(length(d.imagem_final)) FROM tarefa t
                      JOIN desenho d ON d.id_tarefa = t.id WHERE t.id_avaliacao = a.id), 0)
           + coalesce((SELECT length(c.assinatura_png) FROM consentimento c
                        WHERE c.id_avaliacao = a.id), 0)
           + coalesce((SELECT length(r.mapa_relogio) + length(r.mapa_cubo) + length(r.mapa_trilhas)
                        FROM resultado_modelo r WHERE r.id_avaliacao = a.id), 0) AS bytes_imagens,
           (SELECT count(*) FROM tarefa t JOIN evento_tracado e ON e.id_tarefa = t.id
             WHERE t.id_avaliacao = a.id) AS eventos
         FROM avaliacao a WHERE a.estado IN (${FINAL_STATES})
         ORDER BY a.origem_id, a.origem_seq`,
        [...FINAL_ATTENDANCE_STATES],
      );
    },

    /** As finalizadas pedidas, inteiras, na ordem de `listAttendances`. */
    async readAttendances(uuids: string[]): Promise<SyncAttendance[]> {
      const rows: Local<SyncAttendanceHeader>[] = [];
      for (let start = 0; start < uuids.length; start += UUIDS_PER_QUERY) {
        const chunk = uuids.slice(start, start + UUIDS_PER_QUERY);
        rows.push(
          ...(await database.getAllAsync<Local<SyncAttendanceHeader>>(
            `${SELECT_ATTENDANCE}
             WHERE a.estado IN (${FINAL_STATES}) AND a.uuid IN (${chunk.map(() => '?').join(', ')})`,
            [...FINAL_ATTENDANCE_STATES, ...chunk],
          )),
        );
      }
      rows.sort((a, b) =>
        a.origem_id === b.origem_id
          ? a.origem_seq - b.origem_seq
          : a.origem_id < b.origem_id
            ? -1
            : 1,
      );
      return readFullAttendances(rows);
    },

    findAttendanceByUuid: (uuid: string) =>
      database.getFirstAsync<Local<SyncAttendanceHeader>>(`${SELECT_ATTENDANCE} WHERE a.uuid = ?`, [
        uuid,
      ]),

    /**
     * Grava a avaliação e as tabelas ligadas a ela. Rode dentro da transação do
     * pacote: se uma parte falhar, nada fica. Enquanto grava, a avaliação fica com
     * `recebimento_pendente = 1`, que os gatilhos da finalizada deixam passar.
     */
    async insertAttendance(
      record: SyncAttendance,
      professionalId: number,
      patientId: number,
    ): Promise<void> {
      const { lastInsertRowId: attendanceId } = await database.runAsync(
        `INSERT INTO avaliacao (uuid, id_profissional, id_paciente, data_hora_inicio, estado,
           tarefa_interrupcao, motivo_interrupcao, data_hora_interrupcao, marcacao, marcado_em,
           marcado_por, ativo, exclusao, last_update, recebimento_pendente, ${STAMP_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          record.uuid,
          professionalId,
          patientId,
          record.data_hora_inicio,
          record.estado,
          record.tarefa_interrupcao,
          record.motivo_interrupcao,
          record.data_hora_interrupcao,
          record.marcacao,
          record.marcado_em,
          record.marcacao === null ? null : professionalId,
          record.ativo,
          record.exclusao,
          record.last_update,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
        ],
      );
      if (record.consentimento) await insertConsent(attendanceId, record.consentimento);
      for (const task of record.tarefas) await insertTask(attendanceId, task);
      // Depois das tarefas, como no tablet de origem, e ainda com `recebimento_pendente`.
      if (record.resultado) await insertResult(attendanceId, record.resultado);
      // A marcação de agora entrou no INSERT, que não passa pelos gatilhos da versão 12
      // nem gera marca deste tablet; o histórico vem logo depois.
      await insertMarkings(attendanceId, record.marcacoes);
      await database.runAsync('UPDATE avaliacao SET recebimento_pendente = 0 WHERE id = ?', [
        attendanceId,
      ]);
    },

    /**
     * Versão mais nova de uma avaliação que já está aqui: a marcação e a exclusão, com a
     * marca de lá. O que falta do histórico da marcação entra antes, e na ordem de lá.
     * Devolve `false`, sem gravar nada, se o histórico daqui terminaria em outra
     * marcação: duas marcações feitas ao mesmo tempo, que ficam para análise.
     */
    async updateAttendance(localId: number, record: SyncAttendance): Promise<boolean> {
      const local = await readMarkings(localId);
      const seen = new Map<string, number>();
      for (const marking of local) {
        seen.set(markingKey(marking), (seen.get(markingKey(marking)) ?? 0) + 1);
      }
      const missing = record.marcacoes.filter((marking) => {
        const left = seen.get(markingKey(marking)) ?? 0;
        if (left === 0) return true;
        seen.set(markingKey(marking), left - 1);
        return false;
      });
      const last = missing.length > 0 ? missing[missing.length - 1] : local[local.length - 1];
      if (!matchesLastMarking(record, last)) return false;

      await insertMarkings(localId, missing);
      await database.runAsync(
        `UPDATE avaliacao SET marcacao = ?, marcado_em = ?,
           marcado_por = CASE WHEN ? IS NULL THEN NULL ELSE id_profissional END,
           ativo = ?, exclusao = ?, last_update = ?, versao_hlc = ?, origem_id = ?, origem_seq = ?
         WHERE id = ?`,
        [
          record.marcacao,
          record.marcado_em,
          record.marcacao,
          record.ativo,
          // Sem data (banco antigo), a exclusão fica com a última alteração de lá.
          record.ativo === 0 ? (record.exclusao ?? record.last_update) : record.exclusao,
          record.last_update,
          record.versao_hlc,
          record.origem_id,
          record.origem_seq,
          localId,
        ],
      );
      return true;
    },

    /** Gravação local, como `deletePatient`: o gatilho dá a marca nova. */
    async deleteAttendance(localId: number, now: string, deletedAt: string): Promise<void> {
      await database.runAsync(
        'UPDATE avaliacao SET ativo = 0, exclusao = ?, last_update = ? WHERE id = ?',
        [deletedAt, now, localId],
      );
    },

    // Unificação de cadastros

    /** Gravação local, para a data chegar aos outros tablets. */
    async restampCreation(table: IdentityTable, localId: number, createdAt: string): Promise<void> {
      await database.runAsync(`UPDATE ${table} SET criacao = ? WHERE id = ?`, [createdAt, localId]);
    },

    /** O registro passa a usar `principal`, e os aliases apontam direto para ele. */
    async unify(
      table: IdentityTable,
      localId: number,
      principal: string,
      alias: string,
    ): Promise<void> {
      await database.runAsync(`UPDATE ${table} SET uuid = ? WHERE id = ?`, [principal, localId]);
      await database.runAsync(
        `UPDATE ${table}_alias SET uuid_principal = ? WHERE uuid_principal = ?`,
        [principal, alias],
      );
      await database.runAsync(
        `INSERT OR REPLACE INTO ${table}_alias (uuid_alias, uuid_principal) VALUES (?, ?)`,
        [alias, principal],
      );
    },

    listAliases(table: IdentityTable): Promise<SyncAlias[]> {
      return database.getAllAsync<SyncAlias>(
        `SELECT uuid_alias, uuid_principal FROM ${table}_alias ORDER BY uuid_alias`,
      );
    },

    /**
     * Unificação feita em outro tablet. Vale o menor `uuid`. Se os dois já têm
     * registros separados aqui, não junta: precisa de conferência manual.
     */
    async adoptAlias(
      table: IdentityTable,
      { uuid_alias: alias, uuid_principal: principal }: SyncAlias,
    ): Promise<void> {
      const resolve = async (uuid: string) =>
        (
          await database.getFirstAsync<{ uuid_principal: string }>(
            `SELECT uuid_principal FROM ${table}_alias WHERE uuid_alias = ?`,
            [uuid],
          )
        )?.uuid_principal ?? uuid;

      const first = await resolve(alias);
      const second = await resolve(principal);
      if (first === second) return;

      const [winner, loser] = first < second ? [first, second] : [second, first];
      const rows = await database.getAllAsync<{ id: number }>(
        `SELECT id FROM ${table} WHERE uuid IN (?, ?)`,
        [winner, loser],
      );
      if (rows.length === 2) return;

      await database.runAsync(`UPDATE ${table} SET uuid = ? WHERE uuid = ?`, [winner, loser]);
      await database.runAsync(
        `UPDATE ${table}_alias SET uuid_principal = ? WHERE uuid_principal = ?`,
        [winner, loser],
      );
      await database.runAsync(
        `INSERT OR REPLACE INTO ${table}_alias (uuid_alias, uuid_principal) VALUES (?, ?)`,
        [loser, winner],
      );
    },

    // Controle

    async recordConflict(entry: ConflictEntry, now: string): Promise<void> {
      await database.runAsync(
        `INSERT INTO sync_conflito (tipo, tabela, registro_uuid, versao_hlc, motivo, dados, criacao)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.type,
          entry.table,
          entry.recordUuid,
          entry.hlc,
          entry.reason,
          JSON.stringify(entry.data),
          now,
        ],
      );
    },

    async isDeviceRevoked(deviceId: string): Promise<boolean> {
      const row = await database.getFirstAsync(
        'SELECT 1 FROM dispositivo WHERE id = ? AND revogado_em IS NOT NULL',
        [deviceId],
      );
      return row !== null;
    },

    async registerPeerDevice(deviceId: string, now: string): Promise<void> {
      await database.runAsync(
        'INSERT OR IGNORE INTO dispositivo (id, local, criacao) VALUES (?, 0, ?)',
        [deviceId, now],
      );
    },

    async writeLog(entry: SyncLogEntry): Promise<void> {
      await database.runAsync(
        `INSERT INTO sync_log (direcao, par_id, inicio, fim, enviados, recebidos, conflitos, quarentena,
           resultado, motivo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.direction,
          entry.peerId,
          entry.startedAt,
          entry.finishedAt,
          entry.sent ?? 0,
          entry.received ?? 0,
          entry.conflicts ?? 0,
          entry.quarantined ?? 0,
          entry.result,
          entry.reason ?? null,
        ],
      );
    },

    async lastReceivedAt(): Promise<string | null> {
      const row = await database.getFirstAsync<{ fim: string }>(
        `SELECT fim FROM sync_log WHERE direcao = 'recebimento' AND resultado = 'sucesso'
         ORDER BY fim DESC LIMIT 1`,
      );
      return row?.fim ?? null;
    },
  };
}

export type SyncOperations = ReturnType<typeof syncOperations>;

/** Roda a tarefa numa transação exclusiva, com a conexão que a transação usa. */
export type ExclusiveTransaction = (task: (txn: SQLiteDatabase) => Promise<void>) => Promise<void>;

/**
 * O banco do aplicativo é cifrado, e a transação precisa de uma conexão com a
 * chave. Um banco injetado (os testes) usa a transação do próprio banco.
 */
function defaultTransaction(open: () => Promise<SQLiteDatabase>): ExclusiveTransaction {
  if (open === getDatabase) return withEncryptedExclusiveTransaction;
  return async (task) => (await open()).withExclusiveTransactionAsync(task);
}

export function createSyncRepository(
  open: () => Promise<SQLiteDatabase> = getDatabase,
  protector: CpfProtector = cpfProtector,
  exclusiveTransaction: ExclusiveTransaction = defaultTransaction(open),
) {
  return {
    async inTransaction<T>(task: (operations: SyncOperations) => Promise<T>): Promise<T> {
      // Carrega a chave antes, para a transação não esperar o Keystore.
      await protector.blindIndex('');
      let result: T | undefined;
      await exclusiveTransaction(async (txn) => {
        result = await task(syncOperations(txn, protector));
      });
      return result as T;
    },

    /** Fora de transação: leituras e log de recusas. */
    async direct(): Promise<SyncOperations> {
      return syncOperations(await open(), protector);
    },
  };
}

export type SyncRepository = ReturnType<typeof createSyncRepository>;
