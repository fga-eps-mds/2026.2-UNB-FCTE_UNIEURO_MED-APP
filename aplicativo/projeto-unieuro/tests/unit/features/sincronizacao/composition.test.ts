import { professionalRepository } from '@/db/professional-repository';
import { confirmProfessional, nearbyApi, syncService } from '@/features/sincronizacao/composition';

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

describe('composição da feature de sincronização', () => {
  it('oferece o serviço de sincronização completo', () => {
    expect(Object.keys(syncService).sort()).toEqual([
      'describeLocal',
      'exportPackage',
      'importPackage',
      'lastReceivedAt',
      'prepareBatchesFor',
      'receiveBatches',
    ]);
  });

  it('não tem o Nearby fora do aplicativo instalado, como no Expo Go', () => {
    expect(nearbyApi).toBeNull();
  });

  it('confere os dígitos do CPF pela conta guardada no banco', async () => {
    const findById = jest.spyOn(professionalRepository, 'findById').mockResolvedValueOnce(null);

    await expect(confirmProfessional(7, '5299')).resolves.toBe(false);
    expect(findById).toHaveBeenCalledWith(7);
    findById.mockRestore();
  });
});
