# Projeto em desenvolvimento

O botão do menu lateral abre /relatorio-vivo no próprio Organizador. Todos os usuários autenticados podem consultar, registrar e corrigir o mesmo relatório, independentemente do projeto selecionado. O botão de retorno leva à tela principal sem encerrar a sessão.

O servidor usa o pool TiDB, a sessão do Organizador e requestAnalysis, com o provedor e o modelo do ambiente atual. Os registros e as sínteses ficam exclusivamente na tabela rv_entries, criada na primeira consulta autenticada. O histórico da versão anterior não é importado. A revisão do item usa o contexto, as últimas 40 mensagens e a síntese atual. Uma chave única impede duas gravações sobre a mesma versão.

A variável privada REPORT_STRUCTURE_GZ contém o JSON da estrutura aprovada (projects, disciplines, lots, ties) comprimido em gzip e codificado em base64. Não publique o valor ou a planilha. Preserve códigos e referências de linha em revisões da estrutura. A falta dessa configuração bloqueia somente a nova rota.

Execute npm ci --ignore-scripts e node --test server/report-vivo.test.mjs para validar com dados sintéticos. Os testes não enviam informações ao provedor de IA.

## Anexos na Entrada geral

O navegador lê um arquivo por vez, com limite de 20 MB e 300 mil caracteres. Aceita DOCX, XLSX, PDF de até 200 páginas, JPG, PNG e WebP. O OCR em português roda no dispositivo para imagens e páginas de PDF com menos de 35 caracteres extraídos. Não interpreta diagramas nem fotos sem texto. O leitor de Excel usa valores disponíveis, sem recalcular fórmulas. Arquivos antigos .doc e .xls precisam ser convertidos.

O comando npm run build prepara as bibliotecas em dist/rv-reader. Ao solicitar a análise, o navegador envia trechos de texto ao servidor autenticado e à IA. O arquivo original não é persistido. A prévia é temporária. Os itens incertos vêm desmarcados. O envio confirmado agrupa as informações pelo destino, com nome de arquivo e referência de origem no histórico. Se um grupo falhar, os anteriores ficam salvos. Retome na mesma tela para não reenviar grupos concluídos.
