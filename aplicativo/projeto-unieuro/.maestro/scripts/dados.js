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
