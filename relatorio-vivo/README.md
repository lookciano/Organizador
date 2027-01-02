# Projeto em desenvolvimento

O botão do menu lateral abre /relatorio-vivo no próprio Organizador. Todos os usuários autenticados podem consultar, registrar e corrigir o mesmo relatório, independentemente do projeto selecionado. O botão de retorno leva à tela principal sem encerrar a sessão.

O servidor usa o pool TiDB, a sessão do Organizador e requestAnalysis, com o provedor e o modelo do ambiente atual. Os registros e as sínteses ficam exclusivamente na tabela rv_entries, criada na primeira consulta autenticada. O histórico da versão anterior não é importado. A revisão do item usa o contexto, as últimas 40 mensagens e a síntese atual. Uma chave única impede duas gravações sobre a mesma versão.

A variável privada REPORT_STRUCTURE_GZ contém o JSON da estrutura aprovada (projects, disciplines, lots, ties) comprimido em gzip e codificado em base64. Não publique o valor ou a planilha. Preserve códigos e referências de linha em revisões da estrutura. A falta dessa configuração bloqueia somente a nova rota.

Execute npm ci --ignore-scripts e node --test server/report-vivo.test.mjs para validar com dados sintéticos. Os testes não enviam informações ao provedor de IA.
