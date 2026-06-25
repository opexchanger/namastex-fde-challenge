import * as readline from "node:readline";
import { makeLead, deliverToAgent, startSendReceiver } from "./omni-mock";

/**
 * Chat interativo no terminal, emulando o omni. Voce digita como o LEAD; o agente responde
 * em bolhas. Envios proativos do agente (handoff/cotacao tardia) chegam pelo receptor
 * /api/v2/messages/send e aparecem marcados como [PUSH].
 *
 *   pnpm omni:chat              -> lead padrao
 *   pnpm omni:chat "Maria" 5511988887777
 *
 * Serve para gerar o "log de uma execucao completa" pedido no desafio (ver logs/trace.jsonl).
 */

const RECEIVER_PORT = Number(
  new URL(process.env.OMNI_API_URL ?? "http://localhost:8882").port || 8882,
);

function bubble(prefix: string, text: string) {
  console.log(`\n${prefix} ${text}\n`);
}

async function main() {
  const [, , nameArg, phoneArg] = process.argv;
  const lead = makeLead(phoneArg ?? "5511999990000", nameArg ?? "Lead Teste");

  // Fire-and-forget: TODA resposta do agente chega aqui (async). Se `to` for o chat do lead,
  // e uma bolha pro lead; senao e um envio proativo (ex.: handoff pro operador).
  const receiver = startSendReceiver(RECEIVER_PORT, ({ to, text }) => {
    if (to === lead.chatId) bubble("🤖 agente>", text);
    else bubble(`📲 [PUSH → ${to}]`, text);
  });

  console.log("─".repeat(60));
  console.log(`Emulador omni — chat com o agente AutoSeguro`);
  console.log(`Lead: ${lead.name} | chat: ${lead.chatId}`);
  console.log(`Receptor de push (/api/v2/messages/send) em :${RECEIVER_PORT}`);
  console.log(`Digite como o lead. Ctrl+C para sair.`);
  console.log("─".repeat(60));

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const ask = () =>
    rl.question("👤 lead> ", async (text) => {
      const t = text.trim();
      if (!t) return ask();
      try {
        await deliverToAgent(lead, t); // ACK; a resposta chega async pelo receptor acima
      } catch (err) {
        console.error("⚠️  erro:", err instanceof Error ? err.message : err);
      }
      ask();
    });

  rl.on("close", () => {
    receiver.close();
    console.log("\nAté!");
    process.exit(0);
  });
  ask();
}

void main();
