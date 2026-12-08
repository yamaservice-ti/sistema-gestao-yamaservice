# Roteiro Executivo de Demonstração: Fluxo Integrado Yamaservice
## Módulos: Almoxarifado, Compras e Recebimento Fiscal com Integração Omie ERP

---

### Visão Geral da Arquitetura Integrada
O sistema Yamaservice foi desenhado para eliminar gargalos manuais, erros de digitação e retrabalho contábil, integrando os três pilares operacionais da empresa em um fluxo contínuo e sincronizado com o ERP Omie:

```mermaid
graph LR
    subgraph Almoxarifado
        A1[1. Necessidade de Compras] --> A2[Alerta de Estoque Mínimo]
        A3[6. Saída Balcão / O.S.] --> A4[Remessa Omie Automática]
        A5[5. Recebimento Físico] --> A6[Conferência Cega / Scanner]
    end

    subgraph Compras
        C1[2. Triagem de Requisições] --> C2[3. Mapa de Cotações com IA]
        C2 --> C3[4. Geração de Pedido Omie]
    end

    subgraph Recebimento Fiscal
        F1[Importação NF-e DFe / XML] --> F2[Conferência 7 Abas Oficiais]
        F2 --> F3[Abatimento de Falta Física]
        F3 --> F4[Conclusão e Baixa no ERP]
    end

    A1 --> C1
    C3 --> A5
    A5 -. Divergência / Falta .-> F3
    F1 --> F2
```

---

## 1. Módulo Almoxarifado (`DashboardAlmoxarifado`)
*Responsável pelo controle físico dos materiais, saídas de balcão para ordens de serviço, endereçamento e reposição.*

### Principais Funcionalidades e Telas:
1. **Controle de Estoque & Localização Física (`Estoque` & `ProdutoModal`):**
   - Rastreamento por Endereço físico (Corredor, Prateleira e Gaveta).
   - Validade com metodologia **FEFO** (*First Expire, First Out*) para materiais perecíveis e químicos.
   - Consulta instantânea de saldo real sincronizado com a Omie.
   - Cadastro e bipagem de código de barras / EAN.

2. **Saída Rápida de Balcão (`NovaRequisicao`):**
   - Focada em agilidade na entrega de peças para mecânicos e equipes de campo.
   - Bipagem contínua via scanner óptico.
   - Vinculação com o funcionário solicitante, centro de custo com pesquisa inteligente e número da Ordem de Serviço / Projeto.
   - **Campo de Observação Integrado:** repassado diretamente para a observação da Remessa no ERP Omie (`obs.cObs`).
   - Emissão de comprovante térmico padronizado (via dupla de 80mm/72mm, sem valores para o colaborador).
   - **Automação Fiscal Omie:** geração automática de Remessa (CFOP 5.949 / ICMS 40) vinculada ao centro de custo.

3. **Geração de Necessidade de Reposição (`NecessidadeCompras`):**
   - Identifica automaticamente produtos abaixo do ponto de reposição (estoque mínimo).
   - Com apenas um clique no botão **"Enviar para Compras"**, gera a requisição formal carimbando a data/hora exata do pedido.

4. **Recebimento Físico de Mercadorias (`RecebimentoProdutos`):**
   - Fila de pedidos de compras despachados pelos fornecedores.
   - Conferência cega via bipagem de itens entregues no armazém.
   - Caso falte algum item fisicamente, o sistema registra a divergência e bloqueia o faturamento integral até a tratativa comercial.

5. **Histórico de Saídas & Rastreabilidade (`RelatorioRequisicoes`):**
   - Extrato completo de todas as retiradas com filtros de data e OS.
   - Monitoramento do status da remessa na Omie (*Concluída*, *Pendente para Rateio* ou *Cancelada*).
   - Registro de devolução e estorno de peças com retorno automático ao saldo de estoque.

---

## 2. Módulo Compras & Inteligência Artificial (`DashboardCompras`)
*Responsável por cotações, mapa comparativo de preços, negociação e disparo de pedidos formais no Omie.*

### Principais Funcionalidades e Telas:
1. **Triagem de Requisições (`RequisicaoCompras`):**
   - Recebe as solicitações de compra disparadas pelo Almoxarifado ou chefes de setor.
   - Visualização imediata da data e hora da criação da requisição.
   - Análise de estoque antes de cotar: permite substituir por peça similar em estoque ou agrupar demandas.

2. **Cotações Inteligentes & Portal do Fornecedor (`Concorrencia`):**
   - Mapa de cotação comparando múltiplos fornecedores simultaneamente.
   - **Link Público Criptografado (`PortalFornecedor`):** envio de link direto pelo WhatsApp/E-mail para que os próprios fornecedores preencham seus preços, prazos e condições sem necessidade de login.

3. **Assistente IA de Propostas Comerciais (`AssistenteIAOrcamento` & `ChatIAOrcamento`):**
   - **Leitura Automática de PDF e Imagens (OCR com Groq IA):** o comprador apenas cola o texto ou sobe a foto da proposta do fornecedor e a inteligência artificial extrai automaticamente os preços unitários, fretes e prazos de cada item.
   - **Chat Consultor Global:** analisa as cotações e sugere 3 cenários imediatos para a tomada de decisão:
     - *Cenário 1: Menor Custo Financeiro (Melhor Preço Global).*
     - *Cenário 2: Maior Rapidez / Urgência (Menor Prazo de Entrega).*
     - *Cenário 3: Estratégia Mista (Split de Fornecedores por menor preço por item).*

4. **Fechamento de Orçamentos & Emissão Omie (`Orcamentos` & `Compras`):**
   - Aprovação da cotação vencedora e conversão em Pedido de Compra oficial no Omie.
   - Histórico de preços das últimas compras para evitar sobrepreço.

5. **Tratativa de Faltas Físicas (`DivergenciasDevolucao`):**
   - Notificação em tempo real quando o almoxarifado aponta que o fornecedor entregou menos do que faturou.
   - Registro da decisão comercial (Abatimento no boleto, Emissão de nota de devolução ou Aguardar entrega complementar).

---

## 3. Módulo Recebimento Fiscal (`DashboardRecebimentoFiscal`)
*Responsável pela entrada oficial da NF-e, classificação tributária, conferência de frete, conciliação financeira e rateio contábil idêntico ao Omie.*

### O Fluxo Oficial Omie em 3 Telas:
1. **Tela 1: Entrada e Captura da NF-e (`ModalBiparChaveNFe`):**
   - Bipagem de chave de acesso de 44 dígitos com leitor de código de barras.
   - Importação direta de arquivo `.xml` ou lote `.zip`.
   - Consulta automatizada via SEFAZ (mTLS com Certificado Digital A1) ou sincronização com o módulo DFe da Omie.
   - Cadastro manual para produtores rurais ou recibos sem NF-e eletrônica.

2. **Tela 2: Conferência Fiscal Completa nas 7 Abas Oficiais do ERP Omie:**
   - **Aba 1 (Itens da NF-e):** associação inteligente entre o código do fornecedor no XML e o produto cadastrado no almoxarifado.
   - **Aba 2 (Transporte):** conferência de modalidade do frete (CIF/FOB), transportadora, placa, volumes e peso bruto/líquido.
   - **Aba 3 (Totais):** espelho completo dos tributos da nota (ICMS, ICMS ST, IPI, PIS, COFINS, frete, seguro e reforma tributária IBS/CBS).
   - **Aba 4 (Parcelas & Financeiro):**
     - Cronograma de vencimentos a pagar.
     - **Conciliação de Falta Física com 1 Clique:** se o almoxarifado apontou falta física de mercadoria, o sistema calcula o desconto exato e abate o valor diretamente na primeira parcela do boleto a pagar.
   - **Aba 5 (Departamentos):** rateio contábil de 100% dos custos entre os centros de custo oficiais da Omie (Granja, Administrativo, Manutenção, etc.).
   - **Aba 6 (Informações Adicionais):** projetos vinculados (`nCodProj`), categoria de despesa e dados fiscais adicionais do emissor.
   - **Aba 7 (Observações):** notas de auditoria interna persistidas no banco MariaDB.

3. **Tela 3: Submodal de Tributos e Custos por Item:**
   - 8 sub-abas dedicadas por item (*ICMS, ICMS ST, IPI, PIS, COFINS, Informações Adicionais, Preço de Venda e Custo Médio do Estoque*).
   - Definição do CFOP de entrada de uso e consumo (`1.556`, `1.403`, `1.102`) e destino de estoque.

---

### Roteiro Recomendado para Apresentar na Reunião (Passo a Passo)

| Ordem | Módulo | Tela a Mostrar | O que Falar / Argumento de Impacto |
| :---: | :--- | :--- | :--- |
| **1º** | Almoxarifado | **Necessidade de Compras** | *"O sistema monitora o estoque mínimo e avisa antes de faltar peça. Com 1 clique no botão 'Enviar para Compras', o pedido vai para o setor de compras com data e hora registradas."* |
| **2º** | Compras | **Triagem de Requisições** | *"O comprador vê a demanda imediatamente com data de abertura, podendo cotar ou verificar se há peça equivalente no estoque."* |
| **3º** | Compras | **Concorrência & Cotações** | *"Disparamos um link seguro direto para os fornecedores responderem os preços pelo celular/computador sem precisarem de cadastro prévio."* |
| **4º** | Compras | **Assistente IA** | *"Para propostas que chegam em PDF ou fotos de papel, a nossa IA lê os preços e o Chat Inteligente monta os cenários de Menor Custo, Urgência ou Split."* |
| **5º** | Compras | **Geração de Pedido Omie** | *"Aprovada a cotação, o pedido oficial é gerado e registrado no Omie automaticamente."* |
| **6º** | Almoxarifado | **Recebimento de Produtos** | *"Quando o caminhão chega, o almoxarife bipe as caixas. Se faltar qualquer peça, o sistema acusa divergência e trava o pagamento total."* |
| **7º** | Recebimento Fiscal | **Conferência da NF-e (7 Abas)** | *"O fiscal importa o XML da nota da SEFAZ/Omie. Se houve falta no almoxarifado, um botão abate o valor exato no boleto a pagar com 1 clique, rateia os departamentos e conclui a nota no ERP."* |
| **8º** | Almoxarifado | **Nova Saída (Balcão / O.S.)** | *"Entrega física para a manutenção com leitor de código de barras, observação enviada para o Omie e emissão do cupom térmico padronizado."* |
