# Lista

Listas compartilhadas em tempo real (mercado, tarefas do apê, checklist de viagem…), sem backend e sem cadastro.
Quem tem o link participa, no estilo das salas de planning poker.

## Funcionalidades

- **Compartilhar por link** com dois papéis: **editor** e **leitor** (somente leitura).
- **Presença**: mostra quem está com a lista aberta agora e o papel de cada um.
- **Status por lista**: modelo `A fazer / Feito`, `A fazer / Fazendo / Atenção / Feito` ou status personalizados (nome, cor, ordem e se "conclui"). Dá para mudar depois; itens de status removidos são remapeados.
- **Importar texto** em qualquer formato: uma linha por item, marcadores, checklist (`[ ]`/`[x]`/✅), riscado (`~~x~~`), exportação do WhatsApp, linha única com vírgulas, CSV com cabeçalho e JSON. Mostra prévia antes de adicionar e remove duplicados. Se nada for reconhecido, explica os formatos aceitos.
- **Detalhe do item**: tocar no item abre a tela dele. Editar e excluir ficam só ali, e nada é gravado sem tocar em **Salvar**. O círculo de status continua sendo o atalho rápido na lista.
- **Comentários** por item (editores comentam; leitores veem).
- **Smart item (Top 5)**: gera um prompt para a IA de quem está usando (copiar, ou abrir direto no ChatGPT/Claude). A resposta colada de volta vira um Top 5 visível para todos: critérios do que avaliar, preço, loja com link, por que está no Top 5, destaques e ponto de atenção. Só links `http(s)` são aceitos.
- **Exportar** como texto (que o importador lê de volta).
- **PWA** instalável. **Offline = só consulta** (a edição volta com a internet).

## Como funciona (sem backend)

```
navegador A ◄──── WebRTC (cifrado, P2P) ────► navegador B
      │                                          │
      └──► relays Nostr públicos (só para se encontrarem; não veem o conteúdo)
```

| Camada | Tecnologia | Por quê |
|---|---|---|
| Dados | **Yjs** (CRDT) | Edições simultâneas mesclam sem conflito |
| Rede | **Trystero** (WebRTC + sinalização via Nostr) | Funciona em site estático (GitHub Pages) |
| Persistência | **IndexedDB** | Cada participante guarda sua cópia; serve para o modo offline |
| Permissões | **ECDSA P-256** (WebCrypto) | Garante o papel de leitor sem um servidor para impor regras |

**Leitor vs. editor.** Cada lista tem um par de chaves:

- link de leitor: `#/l/r<chave pública>`
- link de editor: `#/l/e<chave privada + pública>`

Toda alteração é um update Yjs **assinado** pelo editor. Os peers guardam e repassam o *log* de updates assinados e descartam o que não tiver assinatura válida. Por isso até um leitor pode repassar a lista para quem entra depois, sem conseguir alterá-la. O `#hash` nunca é enviado a servidor algum.

### Limitações conhecidas (trade-offs do "sem backend")

- **A sincronização exige duas pessoas online ao mesmo tempo.** Se ninguém mais estiver com a lista aberta, você vê a sua cópia local, que se atualiza quando cruzar com alguém.
- **Não dá para revogar acesso.** Quem tem o link de editor edita para sempre. Para "trocar a fechadura", crie uma lista nova (`Copiar como texto` → importar).
- **Nomes são autodeclarados**; a presença não é autenticada.
- O log de alterações só cresce (aprox. 100 bytes por operação). Para listas domésticas isso é irrelevante; compactar com snapshot assinado fica para o futuro.

## Desenvolvimento

```bash
npm install
npm run dev     # http://localhost:5173/lista/
npm test        # parser, assinaturas e modelo
npm run build
```

Relays próprios (opcional, útil para testes): `localStorage.setItem('lista:relays', 'wss://meu-relay')`.

## Deploy

O workflow `.github/workflows/deploy.yml` publica no GitHub Pages a cada push na `main`.
Uma única vez: **Settings → Pages → Source: GitHub Actions**.
