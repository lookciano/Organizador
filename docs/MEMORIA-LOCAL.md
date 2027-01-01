# Memória do projeto

A navegação usa os IDs da árvore já cadastrada. Em **Estrutura**, abra um tópico e selecione um assunto para consultar a situação atual, acessar o histórico e procurar registros relacionados. A caixa de atualização continua pertencendo ao tópico. Se houver vários equipamentos, informe o código do equipamento na mensagem.

**Pesquisar** (Ctrl K ou ⌘ K) busca nos assuntos, nos textos extraídos de arquivos, no contexto, no histórico e no relatório. Confira o tipo e a data antes de usar um trecho antigo. A tela **Assistente IA** continua com escopo mais restrito. Usa as sínteses e os resumos publicados do relatório. A consulta aos originais pela busca local não os envia à LLM.

## Funcionamento

- O servidor executa multilingual-e5-small quantizado em CPU com ONNX Runtime. Os pesos e o vocabulário vêm do pacote de dados researchbook-e5-multi, fixado no package-lock.json. O modelo original é intfloat/multilingual-e5-small, conversão Xenova na revisão 761b726d, MIT. A execução da busca não requer chave nem conexão externa.
- O índice é reconstruível. Os vetores normalizados ficam em memória no processo, por projeto e conteúdo, com limite global de 6.000 entradas. Ao editar o texto o vetor anterior deixa de ser consultado. Ao reiniciar, a primeira busca precisa recalcular os vetores. A pesquisa não grava nem altera registros no banco.
- A classificação combina cosseno, texto, vocabulário de engenharia e identificadores. Correlação não comprova que duas entregas sejam a mesma. Confira as sugestões antes de atualizar. A comparação também auxilia a seleção de candidatos para a análise já existente pela LLM. Esta continua sujeita às configurações do provedor.
- Para controlar CPU, a busca passa pelo texto do material carregado e compara vetores de até 148 trechos selecionados. Exibe até 16 registros diferentes. Se houver recorte ou falha do modelo, a tela informa. Uma ausência de resultados não comprova que o fato inexiste.
- A leitura respeita os limites de loadKnowledge (até mil assuntos, cinco mil atualizações, 200 fontes, 200 entradas de contexto, 300 sínteses e 300 resumos, 40 anexos e 20 MB de arquivos no total, quatro milhões de caracteres). Arquivos digitalizados podem precisar de transcrição. Nenhum limite remove dados do projeto.
- Para hospedagem, use Node 22.13+ ou 24 e npm ci. ONNXRUNTIME_NODE_INSTALL=skip dispensa a instalação adicional de CUDA nos ambientes que ignoram o ajuste de CPU em .npmrc. Teste a memória disponível na hospedagem antes da promoção. O consumo depende do tamanho dos arquivos e das consultas simultâneas.

## Verificação

Execute npm run check, npm test, npm run test:ui e npm run build. Para integração, execute separadamente bash scripts/test-local-tidb.sh tests/second-brain.integration.mjs e bash scripts/test-local-tidb.sh tests/ingestion.integration.mjs com Docker local. Nunca aponte os testes para o banco real.
