# Glossário

- **Motor**: programa que lê o `.fig`, resolve instâncias e devolve nós. Hoje é o figlens. No código: `engine`. _Evitar_: parser, backend.
- **Nó**: camada do Figma com id, nome e caixa. No código: `node`. _Evitar_: elemento, layer.
- **Contêiner**: nó que tem filhos, com ou sem Auto Layout. No código: `container`. _Evitar_: wrapper.
- **Nó pintado**: nó que mostra algo na própria caixa: texto, forma, preenchimento, borda ou efeito. No código: `painted`.
- **Gap**: distância entre as caixas de dois irmãos. É `declared` quando o design a declara, `auto` quando vem de tamanho ou alinhamento e `derived` quando não há Auto Layout.
- **Recuo interno**: distância entre a caixa de um nó e o primeiro nó pintado dentro dela, em um lado. No código: `inset`. _Evitar_: margem.
- **Padding**: parte do recuo interno que o design declara como padding.
- **Espaço livre**: parte do espaço que vem de tamanho ou alinhamento. É negativo quando o conteúdo passa da caixa. No código: `free`.
- **Espaço visual**: distância entre dois nós pintados. É a soma do gap com os recuos internos. No código: `visual`. _Evitar_: espaçamento real.
- **Perfil**: arquivo que diz quanto recuo cada componente do design system já tem no código, por plataforma. No código: `profile`.
- **Nome repetido**: nome do perfil que vale para dois ou mais componentes diferentes no nó medido. No código: `sameName`.
- **Cadeia**: componentes entre o irmão medido e o nó pintado mais próximo, em um lado. É o caminho do recuo interno. No código: `Chains`.
- **Desconto**: recuo que o componente de um lado já tem no código. Vale o primeiro componente com perfil na cadeia, de fora para dentro. Em empate de distância, vale o menor. No código: `discount`.
- **Aplicar**: valor que se escreve no código. É o espaço visual menos o espaço livre, ou seja, a soma de padding e gap. De cada desconto sai só a parte que passa do espaço livre positivo daquele lado. Um desconto que leva o resultado abaixo de zero é um conflito. No código: `apply`, `conflict`.
- **Escala**: lista de valores de espaçamento que a aplicação aceita. No código: `scale`. _Evitar_: tokens.
- **Desvio**: espaço visual que difere de todos os valores da escala em mais de 0,5 px. No código: `deviation`.
- **Referência**: valor de padding ou gap publicado no código de um design system. A validação compara a medida com ele. No código: `reference`.
- **Diferença conhecida**: referência que o design não segue, com o valor do design e o motivo provável. No código: `known`.
