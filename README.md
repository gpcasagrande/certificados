# Estúdio de Certificados

Ferramenta interna para transformar uma arte de certificado pronta (PDF, PNG, JPG, WEBP ou SVG) em centenas ou milhares de certificados personalizados a partir de uma planilha.

Fluxo: **criar projeto → importar a arte → posicionar campos (`{{nome}}`, `{{evento}}`…) → importar planilha → conferir → exportar** (ZIP de PDFs, PDF único, PNG/JPG).

## Principais recursos

- **Arte como fundo fixo**: PDFs são incorporados como página vetorial no arquivo final (sem rasterizar); imagens mantêm a resolução original. Fundo bloqueado por padrão, com enquadramento (página/conter/cobrir), troca e remoção.
- **Editor visual** (Konva): campos variáveis, textos compostos, logotipos, assinaturas, linhas/retângulos/círculos; arrastar, redimensionar, rotacionar, alinhar/distribuir, agrupar, camadas, bloquear/ocultar, copiar/colar, encaixe magnético, guias e margens, coordenadas em mm e atalhos de teclado.
- **Tipografia**: 15 famílias livres (OFL/Apache) com acentuação completa, peso, itálico, tamanho, cor, opacidade, espaçamento, altura de linha, maiúsculas/minúsculas, alinhamento horizontal e vertical, margem interna.
- **Ajuste automático de nomes longos**: reduzir somente se necessário, quebrar em até N linhas, proporcional (maior tamanho entre mín. e máx.) ou fixo. Nomes curtos mantêm o tamanho configurado; quando nem o mínimo cabe, o certificado é **sinalizado** — o texto nunca é cortado.
- **Variáveis**: colunas da planilha, dados fixos (iguais para todos), derivadas (`primeiro_nome`, `sobrenome`) e filtros (`{{nome|upper}}`, `|lower`, `|title`, `|first`, `|last`).
- **Participantes**: importação XLSX/CSV/colar com prévia, mapeamento de colunas e validação (vazios, duplicados); tabela virtualizada com edição na célula, navegação por teclado, copiar/colar do Excel, busca, filtro, ordenação e seleção múltipla; edição em massa (definir valor, localizar e substituir, preencher vazios, padronizar texto) com prévia do número de registros afetados.
- **Edição individual**: “Editar somente este certificado” grava exceções separadas do modelo (posição, tamanho, ajuste, texto), com “Restaurar configuração global”.
- **Pré-visualização**: certificado a certificado (“Certificado 42 de 650”), galeria virtualizada e diagnóstico (nomes que não couberam, campos vazios, variáveis sem correspondência, elementos fora da página, modelo sem fundo, duplicidades) com acesso direto ao certificado.
- **Exportação em massa** num Web Worker: ZIP de PDFs individuais, PDF consolidado, PNG/JPG (150/300 DPI); todos/selecionados/filtrados/sem erros; nomes dinâmicos (`Certificado_{{nome}}`) com sanitização e sem sobrescrita; ZIP em uma pasta ou por coluna (ex.: categoria); progresso, cancelamento e “repetir falhas”. Em navegadores com File System Access API o ZIP pode ser gravado direto no disco.
- **Vários modelos** por projeto (ex.: participante, palestrante, organizador), cada um com arte, formato e campos próprios: criar, duplicar, renomear e excluir no editor; coluna “Modelo” na tabela e **regras por valor de coluna** (ex.: Categoria = Palestrante → modelo Palestrante), aplicadas também a novas importações; exportação e galeria por modelo e ZIP organizado por modelo.
- **Fontes personalizadas**: envio de TTF/OTF com leitura de família/peso/itálico, alerta de acentos ausentes e confirmação de licença; usadas no editor e embutidas no PDF. Fonte que deixar de existir cai na padrão e aparece no diagnóstico.
- **Réguas e guias**: réguas em mm que acompanham o zoom e destacam a seleção; arraste da régua para criar guias, que participam do encaixe magnético; remover arrastando de volta ou com duplo clique; bloquear/limpar no painel da página.
- **Histórico de versões do layout**: versões automáticas ao abrir o projeto e a cada 10 minutos de edição (até 30) e versões manuais nomeadas; restauração com miniatura, mantendo os participantes (também desfazível com Ctrl+Z). Versões vão junto no backup `.certproj`.
- **Projetos da equipe**: todos os projetos ficam num banco compartilhado (PostgreSQL + armazenamento de arquivos) — quem entra pelo Moura One vê e edita os mesmos projetos, com “editado por” e aviso de conflito quando duas pessoas salvam ao mesmo tempo.
- **Persistência**: salvamento automático no servidor (com rascunho de segurança no navegador e novas tentativas se a conexão cair), desfazer/refazer, recuperação após recarregar/fechar, Lixeira com restauração, backup e restauração do projeto em arquivo `.certproj`.

## Arquitetura

```
src/
  app/                    rotas (login, projetos, workspace) e API de autenticação
  proxy.ts                protege todas as páginas e APIs (exceto /login e arquivos estáticos públicos)
  lib/
    model/                modelo de documento (Project, Template, Element, Participant, overrides…)
    variables/            motor de variáveis, filtros e nomes de arquivo
    render/               layout de texto (fontkit), resolução modelo+participante, desenho em canvas, pdf.js
    export/               compositor PDF (pdf-lib), worker, ZIP em streaming, orquestração
    import/               artes (PDF/imagens) e planilhas (XLSX/CSV/colar), validação
    participants/         operações de edição em massa
    persistence/          ProjectRepository (interface) + IndexedDB, backup .certproj
    auth/                 sessão JWT, senha, limite de tentativas
  features/               interface: projetos, editor, participantes, pré-visualização, exportação
```

**Fidelidade tela × arquivo**: um único motor de layout (`src/lib/render/layout.ts`) mede o texto com as métricas reais das fontes TTF — exatamente como o pdf-lib calcula larguras — e decide quebra de linha, tamanho final e posição de cada linha. O canvas do editor/pré-visualização e o PDF desenham esse mesmo resultado. Um teste E2E compara o PDF exportado (renderizado pelo poppler) com a pré-visualização: diferença ≤ 1 px.

**Dados**: os projetos ficam no **PostgreSQL** do ecossistema Moura (schema próprio `certificados`, criado automaticamente na primeira conexão) e os arquivos (artes, fontes, miniaturas) num **bucket S3** privado do Railway — sempre passando pelo servidor deste app, que confere a sessão. A interface usa `RemoteRepository` (`src/lib/persistence/remote.ts`), que fala com as rotas `/api/projects`, `/api/assets`, `/api/trash` e `/api/versions`.

- **Conflitos**: cada projeto tem um número de versão. Ao salvar, o navegador informa a versão em que se baseou; se outra pessoa salvou antes, o servidor responde 409 e a tela pergunta se quer ver a versão da outra pessoa ou manter a sua.
- **Rascunho local**: antes de cada envio, uma cópia fica no IndexedDB (`moura-certificados-cache`). Se a conexão cair, o app tenta de novo sozinho e, ao reabrir o projeto, oferece recuperar o rascunho.
- **Lixeira**: excluir só move para a Lixeira (todos podem restaurar); “Excluir para sempre” é exclusivo de administradores.
- **Projetos antigos**: projetos criados antes do banco compartilhado (guardados só no navegador) aparecem com o selo “Só neste navegador” e o botão “Enviar para a equipe”.

## Desenvolvimento

Requisitos: Node.js 20.9+.

```bash
npm install            # também copia o worker do pdf.js para public/pdfjs
cp .env.example .env.local
# defina ADMIN_PASSWORD, AUTH_SECRET (openssl rand -base64 48) e DATABASE_URL
# sem S3_BUCKET, os arquivos ficam na pasta STORAGE_DIR (ex.: .data/storage)
npm run dev
```

Scripts:

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` / `npm start` | build e servidor de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript (`tsc --noEmit`) |
| `npm test` | testes unitários (Vitest): variáveis, layout/auto-ajuste, importação, edição em massa, PDF (1, 10, 100 e 1.000 páginas); com `TEST_DATABASE_URL`, também o banco (conflito, Lixeira, arquivos) |
| `npm run test:e2e` | testes de ponta a ponta (Playwright, requer `npm run build` antes) |
| `npm run fonts` | baixa novamente as fontes TTF para `public/fonts` |

Os testes E2E sobem `next start` com uma senha própria e cobrem: acesso sem autenticação, senha incorreta e limite de tentativas, cookie HttpOnly, token adulterado, fluxo completo (PDF → campo nome → CSV de 100 linhas → edição de célula → edição em massa → ajuste individual → ZIP → PDF único → recarregar e conferir persistência), PDF vertical, PNG/JPG como fundo, XLSX, ZIP por categoria com acentos, sinalização de nomes que não cabem, editor (arrastar, desfazer, atalhos, bloqueio), fidelidade tela × PDF (requer `pdftoppm`), vários modelos com regras + fonte própria + guias + histórico de versões, 1.000 participantes (≈ 17 s para gerar 1.000 PDFs) e trabalho em equipe (duas pessoas no mesmo projeto, conflito, Lixeira, envio de projeto local). Precisam de um PostgreSQL local (`E2E_DATABASE_URL`, padrão `postgres://postgres:postgres@localhost:5432/cert_e2e`); o schema é recriado a cada execução.

## Implantação no Railway

O app roda como serviço `moura-certificados` no projeto do ecossistema Moura no Railway, ao lado do PostgreSQL e do bucket `certificados-arquivos` — assim o banco não precisa ficar exposto na internet. O `railway.json` define build (`npm run build`), início (`npm start`, que respeita a porta `PORT`) e a verificação de saúde em `/api/health` (confere o banco). Cada merge no `main` gera um novo deploy.

Variáveis do serviço:

- `DATABASE_URL` — referência `${{Postgres.DATABASE_URL}}` (rede interna).
- `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` — referências ao bucket (`S3_URL_STYLE=path` só se o provedor exigir).
- `AUTH_SECRET` — segredo com **32+ caracteres** para assinar a sessão (`openssl rand -base64 48`). Trocar este valor encerra todas as sessões.
- `MOURA_ONE_SSO_SECRET` — segredo da entrada pelo Moura One (32+ caracteres). Deve ser **idêntico** ao `CERTIFICADOS_JWT_SECRET` do `moura-eventos`.
- `ADMIN_PASSWORD` — senha de emergência (opcional; validada só no servidor). Sem ela, só se entra pelo Moura One.

Ao acessar a URL, qualquer página ou API sem sessão válida redireciona para `/login` (APIs respondem 401).

## Entrada pelo Moura One (login automático)

O Estúdio de Certificados é um "satélite" do Moura One, como o RSVP e o Protocolo:

1. No Moura One, administradores e gestores veem **Certificados ↗** no menu.
2. Ao clicar, o Moura One gera um passe assinado de 5 minutos (`target: "certificados"`, `purpose: "sso"`, `jti` de uso único) e abre `/api/auth/sso?token=…` aqui.
3. Este app confere assinatura (HS256 com `MOURA_ONE_SSO_SECRET`), destino, finalidade, validade, papel (`admin` ou `gestor`) e se o passe ainda não foi usado; então cria a sessão com o nome e o e-mail da pessoa e abre a lista de projetos.
4. Se algo falhar, a pessoa cai na tela de acesso com uma mensagem clara (passe vencido, já usado, perfil sem acesso…).

No Moura One (`moura-eventos`), configure `CERTIFICADOS_API_URL` (endereço de produção deste app) e `CERTIFICADOS_JWT_SECRET` (mesmo valor de `MOURA_ONE_SSO_SECRET`). A senha única (`ADMIN_PASSWORD`) continua como entrada de emergência; remova a variável para desativá-la.

O controle de passes já usados fica na memória de cada instância: um passe só vale 5 minutos, então a janela de reaproveitamento é curta mesmo entre instâncias diferentes.

Detalhes de segurança:

- Sessão em cookie `HttpOnly`, `SameSite=Lax`, `Secure` em produção, expira em 12 horas; logout apaga o cookie.
- A senha é comparada em tempo constante; o login aceita até 5 tentativas erradas por IP a cada 15 minutos. O contador fica na memória do servidor — suficiente para uma ferramenta interna.
- Projetos e arquivos só são lidos ou gravados com sessão válida de administrador ou gestor; o banco e o bucket são privados e só o servidor deste app tem as credenciais. A geração de PDFs continua no navegador.
- Fontes (OFL) e o worker do pdf.js são servidos como arquivos públicos estáticos.

## Limitações conhecidas e próximos passos

- Duas pessoas editando o mesmo projeto ao mesmo tempo não veem as mudanças uma da outra em tempo real: quem salvar depois recebe o aviso de conflito e escolhe qual versão fica.
- Fontes personalizadas aceitam TTF e OTF (WOFF/WOFF2 não).
- Planilhas `.xls` (formato antigo) não são lidas: salve como `.xlsx` ou `.csv`.
