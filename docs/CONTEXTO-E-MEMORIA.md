# Contexto e memória do Relatório Vivo

## Como usar

- Na caixa de um equipamento, informe o fato e a pendência. Por exemplo, “Chegou, mas a montagem aguarda a obra civil”. Se houver mais de uma unidade, indique o código ou o lote.
- Informe o dia, mês e ano das datas conhecidas. Indique separadamente a data do fato e o prazo. Em documentos, prazos sem data completa comprovada no trecho ficam fora do campo de vencimento.
- Em transferências, informe origem e destino. Para linhas de transmissão, indique o terminal local e a outra ponta.
- Na conversa, uma divergência detectada suspende o conjunto de alterações. Esclareça o local, equipamento ou contrato na resposta.
- No Relatório Vivo, abra **Conferir subestações, frentes e possíveis duplicidades**. Os alertas são calculados durante a leitura. Compare os documentos e históricos antes de tomar uma decisão.
- Na revisão da fonte, **O que este envio trouxe** informa se a observação foi incorporada, repetida, anterior ou se exige confirmação. Em novas atualizações automáticas de assuntos existentes, também mostra o resumo anterior.
- Uma nova informação importada com enquadramento conflitante pode aparecer em **aguardando tópico** com atenção marcada. A fonte original continua disponível.

## Critérios e limites

Os caminhos dos tópicos ativos, o registro de subestações e os campos do assunto orientam a interpretação. A identificação de empresa, lote e família de equipamento combina regras de vocabulário e análise pelo modelo. Empresa citada na caixa não é necessariamente fornecedora. O registro manual com categoria escolhida respeita a escolha da pessoa.

Os avisos de duplicidade entre caixas usam títulos normalizados e instalação compatível. Há casos ambíguos e variações de redação que exigem consulta às fontes. A aplicação não transfere informações automaticamente entre contratos nem mescla os registros apontados. Uma previsão após uma entrega pode corresponder a um novo lote.

Não há migração de esquema, reclassificação em massa ou regeneração retroativa. A leitura de dados antigos não cria versões anteriores que nunca foram registradas. As novas observações de fontes guardam a versão encontrada durante a análise no campo JSON já existente. Conversas continuam usando o histórico e a função de desfazer.

## Validação local

Use Node 24 e dados fictícios. As duas suítes de integração usam instâncias TiDB locais independentes e descartáveis.

```sh
npm ci --include=dev --no-audit --no-fund
npm run check
npm test
npm run test:ui
npm run build
bash scripts/test-local-tidb.sh tests/ingestion.integration.mjs
bash scripts/test-local-tidb.sh tests/second-brain.integration.mjs
```
