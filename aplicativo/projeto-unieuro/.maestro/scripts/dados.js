/* global output */ // objeto que o Maestro entrega aos scripts
// Dados fictícios dos testes de ponta a ponta (#145). Nada aqui é de pessoa real,
// e os CPFs são números de teste que passam na validação.
// Os textos não têm acento porque o Maestro não digita acentos no Android.
output.medico = {
  nome: 'Medica Teste',
  email: 'e2e@med.test',
  crm: '12345/DF',
  cpf: '52998224725',
  digitosCpf: '5299',
  senha: 'senha-e2e-123',
  // Usados pelos fluxos de conta e de administrador, que voltam à senha de cima.
  senhaNova: 'senha-nova-456',
  nomeEditado: 'Medica Teste Editada',
};

output.paciente = {
  nome: 'Paciente Teste',
  cpf: '11144477735',
  nascimento: '01011950',
  escolaridade: '5',
};

// Responsável legal que assina pelo paciente.
output.responsavel = {
  cpf: '12345678909',
};

// Coordenador da pesquisa, criado na configuração do tablet.
output.admin = {
  nome: 'Admin Teste',
  email: 'admin@med.test',
  crm: '54321/DF',
  cpf: '39053344705',
  senha: 'senha-adm-789',
};

// Valores que a validação do novo exame recusa.
output.invalido = {
  cpf: '11144477700',
  nascimento: '31022020',
  senha: 'senha-errada-000',
  digitosCpf: '0000',
};
