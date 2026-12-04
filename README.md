# Sonary Media Provider

Extensão de provedor de mídia para o **Sonary**, empacotada em bundle JavaScript isolado com verificação de integridade SHA-256.

## Instalação no Sonary

1. No Sonary, abra **Menu → Fonte de músicas**.
2. Cole a URL do manifesto:
   ```text
   https://raw.githubusercontent.com/appsonary/media_provider/main/dist/manifest.json
   ```
3. Revise os domínios autorizados e toque em **Instalar e ativar**.

## Desenvolvimento

```bash
npm install
npm run typecheck
npm run build
npm test
```

O comando `npm run build` gera `dist/bundle.js` e `dist/manifest.json` com o hash `sha256` atualizado (LF fixo via `.gitattributes`).

## Licença

Distribuído sob a licença **GNU General Public License v3.0 (GPL-3.0)**. Consulte [LICENSE](./LICENSE).
