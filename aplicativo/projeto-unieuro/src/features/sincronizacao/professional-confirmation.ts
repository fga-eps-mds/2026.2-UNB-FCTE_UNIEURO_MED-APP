import {
  confirmarProfissional,
  type ProfessionalCpfRepository,
} from '@/features/avaliacao/confirmacao-profissional';

export type AccountSource = ProfessionalCpfRepository & {
  findById(id: number): Promise<{ active: boolean } | null>;
};

/** `true` se os dígitos conferem com o CPF do profissional da sessão. */
export type ConfirmProfessional = (professionalId: number, digits: string) => Promise<boolean>;

/** Quantos dígitos do CPF a troca pede, como a tela final do exame (#11). */
export const CPF_DIGITS = 4;

/** Só os dígitos, até o limite: o campo aceita colar ou digitar com pontuação. */
export const onlyCpfDigits = (text: string) => text.replace(/\D/g, '').slice(0, CPF_DIGITS);

/**
 * Os quatro primeiros dígitos do CPF do profissional logado, pedidos antes de qualquer troca,
 * com a mesma regra da tela final do exame. O CPF é lido do armazenamento protegido só na
 * conferência. Conta desativada não passa.
 */
export function createProfessionalConfirmation(repository: AccountSource): ConfirmProfessional {
  return async (professionalId, digits) => {
    if (digits.length !== CPF_DIGITS) return false;
    const account = await repository.findById(professionalId);
    if (!account?.active) return false;
    const result = await confirmarProfissional(digits, professionalId, repository);
    return result.confirmado;
  };
}
