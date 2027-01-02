# Reforma do Organizador

## Resultado esperado

Ao abrir um assunto, a pessoa deve reconhecer a instalação, o equipamento e a etapa, entender o que mudou e identificar a próxima ação com sua fonte. A estrutura cadastrada orienta a leitura. Cada ficha e cada atualização continuam consultáveis mesmo quando uma decisão reúne várias fichas no relatório.

A referência do repositório é `a927969`. Esta revisão reúne as mudanças de contexto e revisão que estavam em desenvolvimento com a nova leitura, navegação e assistência à consolidação. O estado de produção precisa ser verificado separadamente. Um retorno positivo de `/health` testa conectividade com o banco e não confirma login, qualidade das fichas ou capacidade do servidor.

## Sequência de trabalho

| Ordem | Entrega | Como aceitar | Situação |
| --- | --- | --- | --- |
| 1. Abrir o projeto | Resolver o link direto no projeto autorizado, inclusive quando outro estava selecionado. Exibir erro recuperável e evitar carregar cada atualização na abertura. | Conta membro abre a caixa certa. Conta externa e caixa arquivada recebem a mesma resposta. Contagem do histórico e última atualização coincidem. | Implementado localmente |
| 2. Entender o registro | Usar caminho, frente, equipamento, lote, responsável, data do fato e prazo como campos distintos. Comparar a informação nova com a versão atual. | Texto incompatível pede conferência. Uma entrega não encerra montagem. Uma previsão antiga não reabre automaticamente recebimento confirmado. | Implementado localmente |
| 3. Revisar o acervo | Analisar os históricos do projeto por demanda. Conferir vínculos e divergências, comparar fontes e consolidar de forma reversível. | Toda consolidação tem fontes, autor, versão e reversão. Alterar a ficha invalida a leitura anterior. Duas empresas ou etapas diferentes exigem verificação humana. | Ferramenta implementada. Acervo real pendente |
| 4. Ler e decidir | Filtrar por local, mostrar prioridades e bloqueios antes das conclusões, consultar fichas e alternar entre versão atual e texto integral. | Em Destaques, nenhum bloqueio da seleção fica escondido pelo limite. Todo assunto tem caminho para a origem. Conferir também a saída em PDF no navegador. | Implementado localmente. Impressão real a conferir |
| 5. Assistir com evidências | Sugerir texto com trechos literais e mostrar dúvidas antes de confirmar. Respeitar decisões válidas na conversa sobre o relatório. | Sugestão não escreve no banco. Um número ausente das fontes ou citação inválida impede o preenchimento do rascunho. A pessoa verifica o sentido e decide. | Testado com provedor simulado |
| 6. Validar e publicar | Comparar versões em amostra do projeto, conferir restauração, medir memória, publicar com reversão preparada e acompanhar erros. | Aprovar os critérios abaixo antes de expandir. | Pendente de acesso autenticado e publicação |

## Piloto de aceitação

1. Escolher duas subestações, uma frente compartilhada e pelo menos 30 situações de referência. Incluir casos com o mesmo termo e equipamentos distintos, documentos fora de ordem, contradição na mesma data, tópico sem local, transferência, pendência comercial e informação repetida.
2. Para cada situação, anotar fonte, versão, resultado esperado, resultado observado e motivo da diferença. Verificar a caixa, a leitura executiva, a síntese, a pergunta ao assistente e a impressão. A pergunta deve voltar à mesma decisão ou explicar a ausência de evidência.
3. Exigir zero alterações indevidas de caixa, perda de histórico, troca de equipamento, conclusão inventada ou bloqueio omitido na seleção de destaques. Exigir evidência de todos os prazos e responsáveis publicados. Nos demais casos, buscar ao menos 95% de acerto de local e etapa. Separar ambiguidades legítimas de erros.
4. Medir extensão em duas bases. Comparar o mesmo conjunto de assuntos antes e depois da revisão, com meta de reduzir 60% das palavras sem perder decisões, ressalvas ou ações importantes. Medir a primeira tela separadamente. Ocultar linhas não conta como melhoria da escrita.
5. Resolver divergências por lote de até seis fichas compatíveis. Primeiro revisar divergências de localização, depois versões superadas e por fim textos extensos. Registrar por que cada confirmação foi feita. Rever a amostra após uma atualização nova antes de avançar a outras instalações.

## Operação e preservação

- Conferir o serviço e a revisão efetivamente publicada, o plano do Render e a conexão autorizada ao projeto. Não inserir chaves no código ou nos documentos. Realizar o diagnóstico inicial com acesso somente de leitura. Abrir o aplicativo pode enfileirar sínteses pendentes, portanto separar a auditoria SQL da validação funcional.
- Obter uma cópia restaurável antes da mudança. Validar a restauração isolada. Comparar por projeto identificadores, vínculos de parentesco, títulos, quantidades e integridade de usuários, permissões, arquivos, fichas, atualizações, correções, conversas e histórico de sínteses. Não exportar o conteúdo para o repositório.
- A nova tabela `report_decisions` é adicional. A criação é idempotente. Não apagar a tabela ao reverter. Não reprocessar o projeto inteiro por causa da mudança de apresentação. A síntese salva e as fontes permanecem disponíveis.
- Na homologação, medir memória do processo e do serviço em repouso, abertura, análise, consulta semântica, geração e impressão. Comparar picos e latência com a versão anterior sob a mesma carga. Reservar 20% de margem em relação ao limite do plano como meta inicial. Ajustar a concorrência de sínteses se necessário e repetir o ensaio.
- Na publicação, confirmar revisão, saúde, login, link direto, histórico, impressão e ausência de reinícios. Acompanhar por 24 horas. Diante de falha de acesso, divergência dos registros, erro persistente ou memória próxima do limite, interromper a ampliação e voltar à última revisão confirmada. Preservar alterações legítimas feitas durante o período.

## Reproduzir a validação local

Usar Node 24 ou Node 22.13+ com banco descartável local e respostas de IA simuladas. Executar separadamente em um checkout com histórico Git e Docker disponível.

```sh
npm ci --include=dev --no-audit --no-fund
npm run check
npm test
npm run test:ui
npm run build
bash scripts/test-local-tidb.sh tests/ingestion.integration.mjs
bash scripts/test-local-tidb.sh tests/second-brain.integration.mjs
```

O teste de integração cria e encerra uma instância local de TiDB por execução. Nenhum teste requer chaves do Render, modelo real, conexão de produção ou cadastro de usuários reais. Para operar a revisão, consultar [Revisão do Relatório Vivo](REVISAO-RELATORIO.md).
