# Conexões entre áreas e assistente

## Relacionar duas etapas

1. Na estrutura, abra o assunto de recebimento. Em **Conexões entre áreas**, confirme o local e o código. Por exemplo, use SE Aurora e TR-02.
2. Repita no assunto de montagem. Dentro do projeto, o mesmo local e código formam uma identidade. A grafia TR02 também corresponde a TR-02. Confira especialmente zeros, sufixos e locais homônimos.
3. Abra **Conectar assunto**. A tela sugere relações usando a identidade, o código no título e menções a esperas no resumo. Também é possível escolher outro assunto manualmente.
4. No recebimento, escolha montagem e **O escolhido depende deste**. Confirme o vínculo. Para simples troca de informações, use **Este assunto informa o escolhido**.
5. Selecione **Compartilhar atualização** e confira o conteúdo. **Confirmar envio** publica a versão como referência no destino. O recebimento não conclui a montagem, não muda seu prazo e não gera novos envios em cadeia.

A página inicial e o Relatório vivo avisam quando uma etapa aberta recebe uma referência mais recente. Depois que a origem muda, a referência anterior aparece como desatualizada e sai do contexto enviado à IA. Compartilhe novamente para enviar a nova versão. Desvincular retira a referência. O histórico do assunto permanece disponível.

## Usar o Assistente IA

O campo interpreta pedidos em português por regras locais. Perguntas gerais e relatórios seguem para a consulta das sínteses e resumos publicados. A opção de análise detalhada continua disponível.

- **O transformador chegou hoje.** Confira o assunto e o caminho, abra a prévia e compare os campos antes de confirmar. A interpretação livre usa o provedor de IA configurado no projeto. Se houver dúvida, indique o equipamento e a etapa.
- **Corrija o prazo para sexta-feira.** Após confirmar uma alteração, o último assunto pode vir selecionado. A expressão simples usa a próxima sexta, no calendário de Brasília. Confira a data na prévia.
- **Quais equipamentos estão atrasados?** Na consulta comum, o painel filtra prazos vencidos de assuntos abertos. Considera identificações confirmadas e indícios no título ou caminho. Cada etapa tem prazo próprio.
- **O que mudou desde a última reunião?** A consulta comum usa a data de registro da fonte mais recente com “reunião” no título, exclui notas de tópico e mostra até 50 alterações posteriores. A data de registro pode diferir da data do encontro.
- **Prepare um resumo para a diretoria.** O pedido segue para o relatório do projeto. A qualidade depende das sínteses disponíveis.

Cada prévia vale por cinco minutos, para o autor e projeto, no processo que a gerou. Nova prévia ou reinicialização pode exigir nova revisão. A confirmação altera apenas um assunto existente. A opção **Desfazer** verifica se houve outra edição. Para um assunto novo, use a entrada da própria estrutura.

## Implantação

A inicialização cria as tabelas adicionais equipment_items e item_links se ainda não existirem. Não há carga inicial de vínculos nem recategorização em lote. Mantenha o banco atual e um backup verificado antes de publicar. Não há nova chave de serviço. A versão anterior pode ignorar as tabelas novas.
