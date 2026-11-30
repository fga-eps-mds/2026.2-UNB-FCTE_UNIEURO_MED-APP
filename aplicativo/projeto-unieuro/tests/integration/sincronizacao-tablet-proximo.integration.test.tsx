import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { Colors } from '@/constants/theme';
import { createSyncRepository } from '@/db/sync-repository';
import {
  describeFailure,
  syncFailure,
  type SyncErrorCode,
} from '@/features/sincronizacao/error-codes';
import { createNearbySession, type NearbySession } from '@/features/sincronizacao/nearby-session';
import NearbySyncCard from '@/features/sincronizacao/nearby-sync-card';
import { createSyncStyles } from '@/features/sincronizacao/sync.styles';
import { createProfessionalConfirmation } from '@/features/sincronizacao/professional-confirmation';
import { createSyncService } from '@/features/sincronizacao/sync-service';

import { FakeAir, type FakeNearby, until } from '../test-support/fake-nearby';
import { abrirTablet, protetorComChave, type TabletDeTeste } from '../test-support/tablet';

// Cartão do Nearby de ponta a ponta. O outro tablet é conduzido pela sessão dele.

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('node:crypto');
  return {
    getRandomBytesAsync: async (size: number) => new Uint8Array(crypto.randomBytes(size)),
  };
});

const SLOW = { timeout: 5000 };
const styles = createSyncStyles(Colors.light);

const opened: TabletDeTeste[] = [];

/** Os dígitos do CPF de quem está logado, conferidos no banco como na tela final do exame. */
const confirmarNo = (tablet: TabletDeTeste, crm: string) => async (digits: string) => {
  const logado = await tablet.repository.findByEmail(`${crm}@unieuro.com.br`);
  return logado !== null && createProfessionalConfirmation(tablet.repository)(logado.id, digits);
};

async function tabletWith(name: string, crm: string, cpf: string, key: number) {
  const tablet = await abrirTablet(protetorComChave(key));
  opened.push(tablet);
  await tablet.repository.insert({
    name,
    email: `${crm}@unieuro.com.br`,
    crmNumber: crm,
    crmState: 'DF',
    cpf,
    passwordHash: 'hash',
    createdAt: new Date().toISOString(),
  });
  return {
    tablet,
    database: tablet.database,
    service: createSyncService({
      repository: createSyncRepository(async () => tablet.database, tablet.protector),
    }),
  };
}

let air: FakeAir;
let radioA: FakeNearby;
let radioB: FakeNearby;
let databaseA: SQLiteDatabase;
let serviceA: ReturnType<typeof createSyncService>;
let sessionB: NearbySession;
let brunoTablet: TabletDeTeste;
let confirmA: (digits: string) => Promise<boolean>;

beforeEach(async () => {
  air = new FakeAir();
  radioA = air.device('tablet-a');
  radioB = air.device('tablet-b');
  const ana = await tabletWith('Ana Souza', '11111', '11144477735', 1);
  const bruno = await tabletWith('Bruno Lima', '22222', '52998224725', 2);
  databaseA = ana.database;
  serviceA = ana.service;
  brunoTablet = bruno.tablet;
  confirmA = confirmarNo(ana.tablet, '11111');
  sessionB = createNearbySession({
    api: radioB,
    sync: bruno.service,
    confirmProfessional: confirmarNo(brunoTablet, '22222'),
    wait: async () => undefined,
  });
});

afterEach(async () => {
  sessionB.stop();
  await new Promise((resolve) => setTimeout(resolve, 10));
  for (const tablet of opened.splice(0)) await tablet.fechar();
});

function renderCard({
  onReceived = jest.fn(),
  openLocationSettings = jest.fn(async () => undefined),
} = {}) {
  render(
    <NearbySyncCard
      nearby={radioA}
      service={serviceA}
      confirmProfessional={confirmA}
      onReceived={onReceived}
      openLocationSettings={openLocationSettings}
      styles={styles}
      placeholderColor={Colors.light.placeholder}
    />,
  );
  return { onReceived, openLocationSettings };
}

/** Pelo rótulo que o leitor de tela lê, com o código por extenso. */
const error = (code: SyncErrorCode) =>
  screen.findByLabelText(`Erro. ${describeFailure(syncFailure(code)).spoken}`, undefined, SLOW);

async function reachConfirmation(user: ReturnType<typeof userEvent.setup>) {
  await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));
  await screen.findByText(/Este tablet aparece para os outros como/, undefined, SLOW);
  await sessionB.start();
  const connect = await screen.findByRole('button', { name: /^Conectar a Tablet / }, SLOW);
  await user.press(connect);
  await screen.findByText(/mostra o mesmo código/, undefined, SLOW);
}

async function confirmBoth(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Quatro primeiros dígitos do seu CPF'), '1114');
  await user.press(screen.getByRole('button', { name: 'Confirmar e sincronizar' }));
  await until(() => sessionB.getState().phase === 'confirming');
  await sessionB.confirm('5299');
}

describe('sincronizar com tablet próximo', () => {
  it('explica o que fazer antes de procurar', () => {
    renderCard();

    expect(
      screen.getByRole('header', { name: 'Sincronizar com tablet próximo' }),
    ).toBeOnTheScreen();
    expect(screen.getByText(/Abra esta mesma tela no outro tablet/)).toBeOnTheScreen();
  });

  it('sincroniza com o tablet próximo depois de conferir o código e os dígitos do CPF', async () => {
    const user = userEvent.setup();
    const { onReceived } = renderCard();

    await reachConfirmation(user);
    expect(screen.getByLabelText('Código de conferência: 4 8 2 1')).toBeOnTheScreen();
    await confirmBoth(user);

    expect(
      await screen.findByText(/Sincronização concluída com o Tablet /, undefined, SLOW),
    ).toBeOnTheScreen();
    expect(screen.getByText('Recebidos: 1 profissional novo.')).toBeOnTheScreen();
    expect(onReceived).toHaveBeenCalled();
    await expect(
      databaseA.getAllAsync('SELECT nome FROM profissional ORDER BY nome'),
    ).resolves.toEqual([{ nome: 'Ana Souza' }, { nome: 'Bruno Lima' }]);
  });

  it('avisa quando os dígitos do CPF estão errados e não conecta', async () => {
    const user = userEvent.setup();
    renderCard();
    await reachConfirmation(user);

    await user.type(screen.getByLabelText('Quatro primeiros dígitos do seu CPF'), '9999');
    await user.press(screen.getByRole('button', { name: 'Confirmar e sincronizar' }));

    expect(await error(202)).toBeOnTheScreen();
    expect(screen.getByText('Dígitos do CPF incorretos (Cód. de Erro: 202)')).toBeOnTheScreen();
    expect(radioA.accepted.size).toBe(0);
  });

  it('volta para a lista quando o código é diferente', async () => {
    const user = userEvent.setup();
    renderCard();
    await reachConfirmation(user);

    await user.press(screen.getByRole('button', { name: 'O código é diferente: cancelar' }));

    expect(
      await screen.findByRole('button', { name: /^Conectar a Tablet / }, SLOW),
    ).toBeOnTheScreen();
  });

  it('mostra a espera pelo outro tablet e permite cancelar', async () => {
    const user = userEvent.setup();
    renderCard();
    await reachConfirmation(user);
    await user.type(screen.getByLabelText('Quatro primeiros dígitos do seu CPF'), '1114');
    await user.press(screen.getByRole('button', { name: 'Confirmar e sincronizar' }));

    expect(
      await screen.findByText(/Aguardando a confirmação no Tablet /, undefined, SLOW),
    ).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(
      await screen.findByRole('button', { name: 'Procurar tablets próximos' }),
    ).toBeOnTheScreen();
  });

  it('pede as permissões e oferece tentar de novo', async () => {
    const user = userEvent.setup();
    radioA.permissionsGranted = false;
    renderCard();

    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));

    expect(await error(101)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Abrir configurações de localização' })).toBeNull();
    radioA.permissionsGranted = true;
    await user.press(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByText(/Este tablet aparece para os outros como/, undefined, SLOW),
    ).toBeOnTheScreen();
  });

  it('com o Bluetooth e a localização desligados, pede ao sistema para ligar e já procura', async () => {
    const user = userEvent.setup();
    radioA.radio = { ...radioA.radio, bluetooth: false, location: false };
    renderCard();

    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));

    expect(
      await screen.findByText(/Este tablet aparece para os outros como/, undefined, SLOW),
    ).toBeOnTheScreen();
    expect(radioA.requestEnableBluetooth).toHaveBeenCalledTimes(1);
    expect(radioA.requestEnableLocation).toHaveBeenCalledTimes(1);
    expect(radioA.advertising).toBe(true);
  });

  it('quando a pessoa não liga a localização, oferece abrir a configuração dela', async () => {
    const user = userEvent.setup();
    radioA.radio = { ...radioA.radio, location: false, sdkVersion: 36 };
    radioA.allowEnabling = false;
    const { openLocationSettings } = renderCard();

    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));
    expect(await error(103)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Abrir configurações de localização' }));

    expect(openLocationSettings).toHaveBeenCalled();
    expect(radioA.advertising).toBe(false);
  });

  it('avisa que o Wi-Fi desligado deixa a troca mais lenta', async () => {
    const user = userEvent.setup();
    radioA.radio = { ...radioA.radio, wifi: false };
    renderCard();

    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));

    expect(await screen.findByText(/O Wi-Fi está desligado/, undefined, SLOW)).toBeOnTheScreen();
  });

  it('para de procurar quando o profissional pede', async () => {
    const user = userEvent.setup();
    renderCard();
    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));
    await screen.findByText(/Procurando tablets próximos/, undefined, SLOW);

    await user.press(screen.getByRole('button', { name: 'Parar de procurar' }));

    expect(
      await screen.findByRole('button', { name: 'Procurar tablets próximos' }),
    ).toBeOnTheScreen();
    expect(radioA.advertising).toBe(false);
  });

  it('mostra o erro e oferece tentar de novo quando não consegue começar', async () => {
    const consoleErro = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    radioA.failStart = true;
    renderCard();

    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));

    expect(await error(119)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeOnTheScreen();
    consoleErro.mockRestore();
  });

  it('avisa para conferir o outro tablet quando a conexão cai depois de receber', async () => {
    air.dropWhen = (text, from) => from === 'tablet-b' && text.includes('"tipo":"lote_ok"');
    const user = userEvent.setup();
    renderCard();
    await reachConfirmation(user);
    await confirmBoth(user);

    expect(
      await screen.findByText(
        'O outro tablet não confirmou o fim da troca (Cód.: 341)',
        undefined,
        SLOW,
      ),
    ).toBeOnTheScreen();
  });

  it('mostra o progresso dos lotes e, se a conexão cai no meio, avisa que o resto vem na próxima troca', async () => {
    // O Bruno manda um lote por profissional e a conexão cai no segundo.
    await brunoTablet.repository.insert({
      name: 'Carla Dias',
      email: 'carla@unieuro.com.br',
      crmNumber: '33333',
      crmState: 'DF',
      cpf: '22233344405',
      passwordHash: 'hash',
      createdAt: new Date().toISOString(),
    });
    sessionB.stop();
    sessionB = createNearbySession({
      api: radioB,
      sync: createSyncService({
        repository: createSyncRepository(async () => brunoTablet.database, brunoTablet.protector),
        batchMaxBytes: 700,
      }),
      confirmProfessional: confirmarNo(brunoTablet, '22222'),
      wait: async () => undefined,
    });
    air.dropWhen = (text, from) => from === 'tablet-b' && text.includes('"tipo":"lote","indice":1');
    const user = userEvent.setup();
    const { onReceived } = renderCard();
    await reachConfirmation(user);
    await confirmBoth(user);

    expect(
      await screen.findByLabelText(
        `Informação. ${describeFailure(syncFailure(340)).spoken}`,
        undefined,
        SLOW,
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Cód\.: 341/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sincronizar de novo' })).toBeOnTheScreen();
    expect(onReceived).toHaveBeenCalled();
    const names = await databaseA.getAllAsync<{ nome: string }>(
      'SELECT nome FROM profissional ORDER BY nome',
    );
    expect(names.map((row) => row.nome)).toEqual(['Ana Souza', 'Bruno Lima']);
  });

  it('encerra a busca ao sair da tela', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <NearbySyncCard
        nearby={radioA}
        service={serviceA}
        confirmProfessional={confirmA}
        styles={styles}
        placeholderColor={Colors.light.placeholder}
      />,
    );
    await user.press(screen.getByRole('button', { name: 'Procurar tablets próximos' }));
    await screen.findByText(/Este tablet aparece para os outros como/, undefined, SLOW);

    unmount();

    await waitFor(() => expect(radioA.advertising).toBe(false));
  });
});
