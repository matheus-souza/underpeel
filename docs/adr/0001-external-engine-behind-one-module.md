# Figlens is the engine, behind a single module

O `.fig` não tem formato público. Ler o arquivo e resolver instâncias exige manutenção constante. O figlens (MIT) já faz isso e aplica a geometria que o Figma grava em `derivedSymbolData`. Por isso não precisamos de Yoga nem de Taffy.

O underpeel fixa a versão exata do figlens. Só o módulo `engine` conhece o figlens. Os outros módulos recebem nós com nomes da API REST do Figma.

## Alternativas

- **openfig-core**: lê e expõe os overrides, mas deixa a resolução das instâncias conosco. É o plano B.
- **openfig-mcp**: resolve instâncias, mas a saída é HTML e CSS.
- **fig-mcp**: procura `itemSpacing` e `paddingTop`, que não existem no `.fig`, e estima o gap pela média.

## Consequências

- O figlens tem poucos meses e praticamente um mantenedor. Uma troca de motor altera só o módulo `engine`.
- Uma versão nova do figlens entra só depois dos testes de ponta a ponta.
