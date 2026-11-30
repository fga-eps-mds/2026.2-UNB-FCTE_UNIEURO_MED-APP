import type { SQLiteDatabase } from 'expo-sqlite';

import { REQUESTER_IS_SUPERUSER } from '@/db/attendance-repository';
import type { CpfProtector } from '@/db/cpf-protection';
import { cpfProtector } from '@/db/cpf-runtime';
import { getDatabase } from '@/db/database';

export type ProfessionalInsert = {
  name: string;
  email: string;
  crmNumber: string;
  crmState: string;
  cpf: string;
  passwordHash: string;
  createdAt: string;
};

/** O CPF não faz parte da leitura comum: use `getCpf`, que o decifra sob demanda. */
export type Professional = {
  id: number;
  name: string;
  email: string;
  crmNumber: string;
  crmState: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
  deactivatedAt: string | null;
  /** Responsável pela pesquisa: vê os atendimentos de todos os profissionais (#49). */
  superuser: boolean;
  /**
   * Quem concedeu o perfil de superusuário. `null` num superusuário quer dizer
   * administrador inicial do tablet; num médico, é sempre `null`.
   */
  superuserGrantedBy: number | null;
  /**
   * Senha provisória (#122): o administrador nasce com uma senha gerada na configuração do tablet e
   * precisa trocá-la antes de entrar.
   */
  provisionalPassword: boolean;
};

export type ProfessionalProfile = {
  name: string;
  email: string;
  crmNumber: string;
  crmState: string;
};

type ProfessionalRow = {
  id: number;
  nome: string;
  email: string;
  crm_numero: string;
  uf_crm: string;
  senha_hash: string;
  criacao: string;
  last_update: string;
  ativo: number;
  desativacao: string | null;
  perfil: string;
  superusuario_por: number | null;
  senha_provisoria: number;
};

/** Conta como a área do superusuário lista. Não traz a senha nem o CPF. */
export type ProfessionalAccount = {
  id: number;
  name: string;
  email: string;
  crmNumber: string;
  crmState: string;
  active: boolean;
  superuser: boolean;
  examCount: number;
};

type ProfessionalAccountRow = {
  id: number;
  nome: string;
  email: string;
  crm_numero: string;
  uf_crm: string;
  ativo: number;
  perfil: string;
  exames: number;
};

const SELECT_PROFESSIONAL =
  'SELECT id, nome, email, crm_numero, uf_crm, senha_hash, criacao, last_update, ativo, desativacao, perfil, superusuario_por, senha_provisoria FROM profissional';

const INSERT_COLUMNS =
  'nome, email, crm_numero, uf_crm, cpf_cifrado, cpf_indice, senha_hash, criacao, last_update, perfil';

// Conta de superusuário (#49). Sem quem peça (`actorId` nulo), é a conta do
// administrador, criada uma única vez: só entra se o tablet nunca teve um
// superusuário. Com quem peça, só entra se ele for superusuário com a conta ativa.
// A condição vai no próprio INSERT, para valer por qualquer caminho do código e
// para dois pedidos ao mesmo tempo não criarem dois administradores.
const INSERT_SUPERUSER = `INSERT INTO profissional (${INSERT_COLUMNS}, superusuario_por)
  SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'superusuario', ?
  WHERE CASE WHEN ? IS NULL
    THEN NOT EXISTS (SELECT 1 FROM profissional WHERE perfil = 'superusuario')
    ELSE EXISTS (SELECT 1 FROM profissional WHERE id = ? AND perfil = 'superusuario' AND ativo = 1)
  END`;

// Administrador da configuração do tablet (#122): o mesmo administrador inicial do
// INSERT_SUPERUSER sem quem peça, já com a senha provisória marcada. A condição no próprio
// INSERT garante que ele só nasce num tablet que nunca teve superusuário.
const INSERT_ADMINISTRATOR = `INSERT INTO profissional (${INSERT_COLUMNS}, superusuario_por, senha_provisoria)
  SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'superusuario', NULL, 1
  WHERE NOT EXISTS (SELECT 1 FROM profissional WHERE perfil = 'superusuario')`;

// Uma linha por profissional, com quantos exames ele aplicou. Quem ainda não
// aplicou nenhum também aparece, com 0.
const LIST_ACCOUNTS = `SELECT p.id, p.nome, p.email, p.crm_numero, p.uf_crm, p.ativo, p.perfil,
    COUNT(a.id) AS exames
  FROM profissional p
  LEFT JOIN avaliacao a ON a.id_profissional = p.id
  WHERE ${REQUESTER_IS_SUPERUSER}
  GROUP BY p.id
  ORDER BY p.nome`;

const toProfessional = (row: ProfessionalRow): Professional => ({
  id: row.id,
  name: row.nome,
  email: row.email,
  crmNumber: row.crm_numero,
  crmState: row.uf_crm,
  passwordHash: row.senha_hash,
  createdAt: row.criacao,
  updatedAt: row.last_update,
  active: row.ativo === 1,
  deactivatedAt: row.desativacao,
  superuser: row.perfil === 'superusuario',
  superuserGrantedBy: row.superusuario_por,
  provisionalPassword: row.senha_provisoria === 1,
});

/**
 * Acesso à tabela `profissional`. Atende ao `ProfessionalRepository` usado no
 * cadastro, às consultas de que o login precisa e ao `AccountRepository` da
 * manutenção da conta.
 *
 * A conexão e o protetor de CPF são recebidos como parâmetro para que os testes
 * possam trocá-los. O e-mail é comparado sem diferenciar maiúsculas, pela
 * `COLLATE NOCASE` da coluna. O CPF nunca é gravado em texto: o banco guarda o
 * CPF cifrado e um índice de busca, e a checagem de duplicidade usa o índice.
 *
 * O perfil de superusuário (#49) segue o que o PO pediu em 09/11: um cadastro
 * master, que é a conta do administrador (`insertSuperuser` sem quem peça), e
 * depois disso um superusuário só nasce de outro superusuário (`insertSuperuser`
 * com quem peça, ou `promoteToSuperuser`). O cadastro comum (`insert`) cria
 * sempre um médico. Os dois caminhos gravam quem concedeu o perfil
 * (`superuserGrantedBy`): vazio é o administrador inicial.
 */
export function createProfessionalRepository(
  open: () => Promise<SQLiteDatabase> = getDatabase,
  protector: CpfProtector = cpfProtector,
) {
  const findFirst = async (where: string, ...params: (string | number)[]) => {
    const database = await open();
    const row = await database.getFirstAsync<ProfessionalRow>(
      `${SELECT_PROFESSIONAL} WHERE ${where} LIMIT 1`,
      params,
    );
    return row ? toProfessional(row) : null;
  };

  const encryptCpf = (cpf: string) =>
    Promise.all([protector.encrypt(cpf), protector.blindIndex(cpf)]);

  const insertParams = (
    professional: ProfessionalInsert,
    cpfCifrado: string,
    cpfIndice: string,
  ) => [
    professional.name,
    professional.email,
    professional.crmNumber,
    professional.crmState,
    cpfCifrado,
    cpfIndice,
    professional.passwordHash,
    professional.createdAt,
    professional.createdAt,
  ];

  return {
    async emailExists(email: string): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        'SELECT 1 FROM profissional WHERE email = ? LIMIT 1',
        [email.trim()],
      );
      return row !== null;
    },

    async crmExists(crmNumber: string, crmState: string): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        'SELECT 1 FROM profissional WHERE crm_numero = ? AND uf_crm = ? LIMIT 1',
        [crmNumber, crmState],
      );
      return row !== null;
    },

    async cpfExists(cpf: string): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        'SELECT 1 FROM profissional WHERE cpf_indice = ? LIMIT 1',
        [await protector.blindIndex(cpf)],
      );
      return row !== null;
    },

    /** Recuperação da senha (#48): a conta cujo CPF e CRM com UF conferem com os informados. */
    async findByCpfAndCrm(
      cpf: string,
      crmNumber: string,
      crmState: string,
    ): Promise<{ id: number; active: boolean } | null> {
      const database = await open();
      const row = await database.getFirstAsync<{ id: number; ativo: number }>(
        'SELECT id, ativo FROM profissional WHERE cpf_indice = ? AND crm_numero = ? AND uf_crm = ? LIMIT 1',
        [await protector.blindIndex(cpf), crmNumber, crmState],
      );
      return row ? { id: row.id, active: row.ativo === 1 } : null;
    },

    async getCpf(id: number): Promise<string | null> {
      const database = await open();
      const row = await database.getFirstAsync<{ cpf_cifrado: string }>(
        'SELECT cpf_cifrado FROM profissional WHERE id = ? LIMIT 1',
        [id],
      );
      return row ? protector.decrypt(row.cpf_cifrado) : null;
    },

    /** Cadastro comum: a conta nasce sempre como médico. */
    async insert(professional: ProfessionalInsert): Promise<void> {
      const database = await open();
      const [cpfCifrado, cpfIndice] = await encryptCpf(professional.cpf);
      await database.runAsync(
        `INSERT INTO profissional (${INSERT_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'medico')`,
        insertParams(professional, cpfCifrado, cpfIndice),
      );
    },

    /** Se o tablet já teve um superusuário. Sem ele, a tela oferece criar o administrador. */
    async hasSuperuser(): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        "SELECT 1 FROM profissional WHERE perfil = 'superusuario' LIMIT 1",
      );
      return row !== null;
    },

    /**
     * Cria uma conta de superusuário. Com `actorId` nulo, é a conta do
     * administrador e só é criada se o tablet nunca teve superusuário; com
     * `actorId`, só se quem pede é superusuário com a conta ativa. Devolve `false`
     * quando a conta não foi criada.
     */
    async insertSuperuser(
      professional: ProfessionalInsert,
      actorId: number | null,
    ): Promise<boolean> {
      const database = await open();
      const [cpfCifrado, cpfIndice] = await encryptCpf(professional.cpf);
      const result = await database.runAsync(INSERT_SUPERUSER, [
        ...insertParams(professional, cpfCifrado, cpfIndice),
        actorId,
        actorId,
        actorId,
      ]);
      return result.changes > 0;
    },

    /**
     * Cria o administrador na configuração do tablet (#122), com a senha provisória marcada.
     * Devolve `false` se o tablet já teve um superusuário: aí a conta não é criada.
     */
    async insertAdministrator(professional: ProfessionalInsert): Promise<boolean> {
      const database = await open();
      const [cpfCifrado, cpfIndice] = await encryptCpf(professional.cpf);
      const result = await database.runAsync(
        INSERT_ADMINISTRATOR,
        insertParams(professional, cpfCifrado, cpfIndice),
      );
      return result.changes > 0;
    },

    findByEmail(email: string): Promise<Professional | null> {
      return findFirst('email = ?', email.trim());
    },

    findById(id: number): Promise<Professional | null> {
      return findFirst('id = ?', id);
    },

    async emailInUseByOther(email: string, id: number): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        'SELECT 1 FROM profissional WHERE email = ? AND id <> ? LIMIT 1',
        [email.trim(), id],
      );
      return row !== null;
    },

    async crmInUseByOther(crmNumber: string, crmState: string, id: number): Promise<boolean> {
      const database = await open();
      const row = await database.getFirstAsync(
        'SELECT 1 FROM profissional WHERE crm_numero = ? AND uf_crm = ? AND id <> ? LIMIT 1',
        [crmNumber, crmState, id],
      );
      return row !== null;
    },

    async updateProfile(id: number, profile: ProfessionalProfile, updatedAt: string) {
      const database = await open();
      await database.runAsync(
        `UPDATE profissional SET nome = ?, email = ?, crm_numero = ?, uf_crm = ?, last_update = ?
         WHERE id = ?`,
        [profile.name, profile.email, profile.crmNumber, profile.crmState, updatedAt, id],
      );
    },

    async updatePasswordHash(id: number, passwordHash: string, updatedAt: string) {
      const database = await open();
      await database.runAsync(
        // Qualquer troca de senha desfaz a senha provisória do administrador (#122).
        'UPDATE profissional SET senha_hash = ?, last_update = ?, senha_provisoria = 0 WHERE id = ?',
        [passwordHash, updatedAt, id],
      );
    },

    /**
     * Torna a conta `targetId` superusuário, a pedido de `actorId`. Só acontece se
     * quem pede é um superusuário com a conta ativa e se a conta promovida também
     * está ativa: a condição vai no próprio UPDATE, para valer por qualquer caminho
     * do código. Devolve `false` quando nada mudou.
     */
    async promoteToSuperuser(
      targetId: number,
      actorId: number,
      updatedAt: string,
    ): Promise<boolean> {
      const database = await open();
      const result = await database.runAsync(
        `UPDATE profissional SET perfil = 'superusuario', superusuario_por = ?, last_update = ?
         WHERE id = ? AND ativo = 1 AND perfil = 'medico'
           AND EXISTS (SELECT 1 FROM profissional
                       WHERE id = ? AND perfil = 'superusuario' AND ativo = 1)`,
        [actorId, updatedAt, targetId, actorId],
      );
      return result.changes > 0;
    },

    async listAccounts(requesterId: number): Promise<ProfessionalAccount[]> {
      const database = await open();
      const rows = await database.getAllAsync<ProfessionalAccountRow>(LIST_ACCOUNTS, [requesterId]);
      return rows.map((row) => ({
        id: row.id,
        name: row.nome,
        email: row.email,
        crmNumber: row.crm_numero,
        crmState: row.uf_crm,
        active: row.ativo === 1,
        superuser: row.perfil === 'superusuario',
        examCount: row.exames,
      }));
    },

    /**
     * Desativa a conta sem apagar o registro: os exames aplicados por ela
     * continuam ligados ao profissional. Uma conta já desativada não muda.
     */
    async deactivate(id: number, deactivatedAt: string) {
      const database = await open();
      await database.runAsync(
        `UPDATE profissional SET ativo = 0, desativacao = ?, last_update = ?
         WHERE id = ? AND ativo = 1`,
        [deactivatedAt, deactivatedAt, id],
      );
    },

    /**
     * Desativa a conta do médico `targetId`, a pedido do superusuário `actorId`.
     * Só acontece se quem pede é superusuário com a conta ativa e se a conta alvo é de
     * um médico ainda ativo. A condição vai no
     * próprio UPDATE, como em `promoteToSuperuser`. Devolve `false` quando nada mudou.
     */
    async deactivateDoctor(
      targetId: number,
      actorId: number,
      deactivatedAt: string,
    ): Promise<boolean> {
      const database = await open();
      const result = await database.runAsync(
        `UPDATE profissional SET ativo = 0, desativacao = ?, last_update = ?
         WHERE id = ? AND ativo = 1 AND perfil = 'medico' AND ${REQUESTER_IS_SUPERUSER}`,
        [deactivatedAt, deactivatedAt, targetId, actorId],
      );
      return result.changes > 0;
    },

    /**
     * Troca a senha do médico `targetId`, a pedido do superusuário `actorId`, para
     * quando o médico esquece a senha. O alvo é
     * um médico com a conta ativa e quem pede é superusuário ativo. Devolve `false`
     * quando nada mudou.
     */
    async resetDoctorPassword(
      targetId: number,
      actorId: number,
      passwordHash: string,
      updatedAt: string,
    ): Promise<boolean> {
      const database = await open();
      const result = await database.runAsync(
        `UPDATE profissional SET senha_hash = ?, last_update = ?
         WHERE id = ? AND ativo = 1 AND perfil = 'medico' AND ${REQUESTER_IS_SUPERUSER}`,
        [passwordHash, updatedAt, targetId, actorId],
      );
      return result.changes > 0;
    },
  };
}

export type SqliteProfessionalRepository = ReturnType<typeof createProfessionalRepository>;

export const professionalRepository = createProfessionalRepository();
