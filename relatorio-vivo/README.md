# Relatório vivo

O serviço independente usa o mesmo servidor Node com REPORT_ONLY=true. Nesse modo apenas o login, o logout, a rota /relatorio-vivo e a verificação /health ficam acessíveis. O servidor não inicializa nem retoma os trabalhos do Organizador. A rota /health indica processo ativo, sem testar o provedor ou o banco.

O Blueprint desta pasta referencia variáveis do serviço organizador-grande-sertao no mesmo workspace. O Render atualiza as referências a cada sincronização. A sincronização automática e a implantação por push devem ficar desligadas. Use o login do Organizador. A aplicação utiliza as tabelas de usuários e sessões existentes. Apenas a conta BOOTSTRAP_EMAIL tem acesso inicial. Para liberar à equipe, configure REPORT_PROJECT_ID com o identificador do projeto autorizado, após conferir seus membros. Essa mudança dá aos membros acesso ao relatório completo.

Após provisionar, defina REPORT_STRUCTURE_GZ no ambiente privado do novo serviço. O conteúdo é o JSON da estrutura aprovada (projects, disciplines, lots, ties) comprimido em gzip e codificado em base64. O serviço bloqueia o relatório quando a estrutura não está configurada. Não publique a planilha nem o valor dessa variável. Preserve os códigos e números de linha usados nas chaves dos itens ao atualizar o cadastro.

A primeira consulta autenticada cria a tabela rv_entries no TiDB existente. Os registros do relatório anterior não são importados. O cliente de IA é requestAnalysis do Organizador. A atualização usa a mensagem, o resumo, até 40 contribuições recentes do tópico e o contexto do relatório. A versão anterior deve coincidir para salvar.

Execute npm ci --ignore-scripts e node --test server/report-vivo.test.mjs para validar com dados sintéticos. A suíte não chama o provedor nem requer credenciais reais.
