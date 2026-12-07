import { attendanceRepository } from '@/db/attendance-repository';
import { consentRepository } from '@/db/consent-repository';
import { markingRepository } from '@/db/marking-repository';
import { professionalRepository } from '@/db/professional-repository';
import {
  getAttendancePatient,
  getTaskAccess,
  markExam,
  markPatient,
  professionalCpfRepository,
  registerAttendanceRepository,
  registerConsentDecision,
  unmarkExam,
  unmarkPatient,
} from '@/features/avaliacao/composition';
import {
  registrarDecisaoConsentimento,
  verificarAcessoTarefas,
} from '@/features/avaliacao/consentimento';
import {
  desmarcarExame,
  desmarcarPaciente,
  marcarExame,
  marcarPaciente,
} from '@/features/avaliacao/marcacao';

jest.mock('@/features/avaliacao/marcacao', () => ({
  ...jest.requireActual('@/features/avaliacao/marcacao'),
  marcarExame: jest.fn(),
  desmarcarExame: jest.fn(),
  marcarPaciente: jest.fn(),
  desmarcarPaciente: jest.fn(),
}));
jest.mock('@/features/avaliacao/consentimento', () => ({
  registrarDecisaoConsentimento: jest.fn(),
  verificarAcessoTarefas: jest.fn(),
}));

describe('composição da feature de avaliação', () => {
  it('liga o registro do atendimento ao repositório do banco', () => {
    expect(registerAttendanceRepository).toBe(attendanceRepository);
  });

  it('liga a confirmação final à leitura protegida do CPF', () => {
    expect(professionalCpfRepository).toBe(professionalRepository);
  });

  it('liga a decisão do consentimento ao repositório do banco', () => {
    const input = {
      atendimentoId: 12,
      aceito: true as const,
      assinaturaPng: new Uint8Array([137, 80, 78, 71]),
      versaoTermo: '2026-09-15',
      quemAssina: 'paciente' as const,
    };

    registerConsentDecision(input);

    expect(registrarDecisaoConsentimento).toHaveBeenCalledWith(input, consentRepository);
  });

  it('liga o portão das tarefas ao estado salvo no banco', () => {
    getTaskAccess(12);

    expect(verificarAcessoTarefas).toHaveBeenCalledWith(12, consentRepository);
  });

  it('liga o cabeçalho do termo ao paciente do atendimento no banco', () => {
    const buscar = jest
      .spyOn(attendanceRepository, 'findPatientOfAttendance')
      .mockResolvedValue({ name: 'José Alves Martins', recordNumber: '2026-0184' });

    void getAttendancePatient(12);

    expect(buscar).toHaveBeenCalledWith(12);
  });

  it('liga a marcação do exame ao banco e à confirmação por CPF (#175)', () => {
    const ana = {
      id: 7,
      name: 'Ana Carolina Souza',
      email: 'ana@unieuro.com.br',
      crmNumber: '12345',
      crmState: 'DF',
    };

    void markExam(12, ana, 'ensino', '1114');
    void unmarkExam(12, ana, '1114');

    expect(marcarExame).toHaveBeenCalledWith(
      { atendimentoId: 12, profissional: ana, tipo: 'ensino', digitosCpf: '1114' },
      markingRepository,
      professionalRepository,
    );
    expect(desmarcarExame).toHaveBeenCalledWith(
      { atendimentoId: 12, profissional: ana, digitosCpf: '1114' },
      markingRepository,
      professionalRepository,
    );
  });

  it('liga a marcação do paciente ao banco e à confirmação por CPF (#47)', () => {
    const ana = {
      id: 7,
      name: 'Ana Carolina Souza',
      email: 'ana@unieuro.com.br',
      crmNumber: '12345',
      crmState: 'DF',
    };

    void markPatient(5, ana, 'teste', '1114');
    void unmarkPatient(5, ana, '1114');

    expect(marcarPaciente).toHaveBeenCalledWith(
      { pacienteId: 5, profissional: ana, tipo: 'teste', digitosCpf: '1114' },
      markingRepository,
      professionalRepository,
    );
    expect(desmarcarPaciente).toHaveBeenCalledWith(
      { pacienteId: 5, profissional: ana, digitosCpf: '1114' },
      markingRepository,
      professionalRepository,
    );
  });
});
