// Socorro: desliga o login em duas etapas do ADM quando o celular e os códigos reserva foram perdidos.
// Só funciona para quem já tem acesso ao servidor. A senha continua a mesma; todas as sessões abertas caem.
// Uso: DATA_DIR=/caminho node scripts/desligar-2fa.mjs
import { randomBytes } from "node:crypto";
import { atualizar, DATA_DIR } from "../lib/dados.js";

let estava = false;
await atualizar("config", null, (atual) => {
  if (!atual) throw new Error(`ADM ainda não configurado em ${DATA_DIR}.`);
  estava = Boolean(atual.totp?.segredo);
  delete atual.totp;
  delete atual.totpPendente;
  atual.segredo = randomBytes(32).toString("hex");
});
console.log(estava ? "Login em duas etapas DESLIGADO. Entre com a senha e ligue de novo em ADM > Config." : "O login em duas etapas já estava desligado.");
