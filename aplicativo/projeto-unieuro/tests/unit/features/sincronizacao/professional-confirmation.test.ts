import {
  CPF_DIGITS,
  createProfessionalConfirmation,
  onlyCpfDigits,
} from '@/features/sincronizacao/professional-confirmation';

const ANA_ID = 7;
const CPF_DA_ANA = '52998224725';

const repositoryWith = (account: { active: boolean } | null, cpf: string | null = CPF_DA_ANA) => ({
  findById: jest.fn(async () => account),
  getCpf: jest.fn(async () => cpf),
});

describe('confirmação pelos quatro primeiros dígitos do CPF do profissional da sessão', () => {
  it('pede os mesmos quatro dígitos da tela final do exame', () => {
    expect(CPF_DIGITS).toBe(4);
  });

  it('confirma com os quatro primeiros dígitos certos da conta ativa', async () => {
    const repository = repositoryWith({ active: true });

    await expect(createProfessionalConfirmation(repository)(ANA_ID, '5299')).resolves.toBe(true);
    expect(repository.findById).toHaveBeenCalledWith(ANA_ID);
    expect(repository.getCpf).toHaveBeenCalledWith(ANA_ID);
  });

  it('recusa os dígitos errados', async () => {
    const confirm = createProfessionalConfirmation(repositoryWith({ active: true }));

    await expect(confirm(ANA_ID, '1234')).resolves.toBe(false);
  });

  it('recusa os dígitos certos de outra parte do CPF', async () => {
    const confirm = createProfessionalConfirmation(repositoryWith({ active: true }));

    await expect(confirm(ANA_ID, '4725')).resolves.toBe(false);
  });

  it('recusa uma conta desativada, mesmo com os dígitos certos', async () => {
    const repository = repositoryWith({ active: false });

    await expect(createProfessionalConfirmation(repository)(ANA_ID, '5299')).resolves.toBe(false);
    expect(repository.getCpf).not.toHaveBeenCalled();
  });

  it('recusa quando a conta não existe neste tablet', async () => {
    await expect(
      createProfessionalConfirmation(repositoryWith(null))(ANA_ID, '5299'),
    ).resolves.toBe(false);
  });

  it.each(['', '529', '52998'])(
    'recusa "%s" sem consultar o banco, porque não tem quatro dígitos',
    async (digits) => {
      const repository = repositoryWith({ active: true });

      await expect(createProfessionalConfirmation(repository)(ANA_ID, digits)).resolves.toBe(false);
      expect(repository.findById).not.toHaveBeenCalled();
      expect(repository.getCpf).not.toHaveBeenCalled();
    },
  );

  it('falha, em vez de confirmar, quando o CPF gravado não pode ser lido', async () => {
    const confirm = createProfessionalConfirmation(repositoryWith({ active: true }, null));

    await expect(confirm(ANA_ID, '5299')).rejects.toThrow(/indisponível/);
  });
});

describe('campo dos dígitos', () => {
  it('fica só com os dígitos, até quatro', () => {
    expect(onlyCpfDigits('529.982.247-25')).toBe('5299');
    expect(onlyCpfDigits('52a9')).toBe('529');
    expect(onlyCpfDigits('')).toBe('');
  });
});
