import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parquetReadObjects } from "hyparquet";
import {
  deliverToAgent,
  type Lead,
  makeLead,
  ReplyInbox,
  startSendReceiver,
} from "./omni-mock";

/**
 * Replay de conversas do dataset atraves do agente, via emulador omni.
 *
 * Pega uma conversa real (sintetica) do dataset, monta o lead a partir dela e injeta as
 * mensagens do LEAD em ordem no webhook — exatamente como o omni faria ao receber cada msg
 * no WhatsApp. As respostas do vendedor originais sao ignoradas (quem responde agora e o agente).
 * Util para avaliar o comportamento do agente em padroes reais (objeçao, dados soltos, etc.).
 *
 *   pnpm omni:replay                 -> primeira conversa do dataset
 *   pnpm omni:replay conv_00007      -> conversa especifica
 *
 * Fonte: dataset/conversations.parquet (2500 convs). PII nos logs sai redatada.
 */

interface Row {
  conversation_id: string;
  message_index: number;
  sender_role: string;
  sender_name: string;
  message_type: string;
  message_body: string;
}

const DATASET =
  process.env.DATASET_PATH ??
  join(process.cwd(), "..", "dataset", "conversations.parquet");
const RECEIVER_PORT = Number(
  new URL(process.env.OMNI_API_URL ?? "http://localhost:8882").port || 8882,
);

async function loadRows(): Promise<Row[]> {
  if (DATASET.endsWith(".jsonl")) {
    return readFileSync(DATASET, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Row);
  }
  const buf = readFileSync(DATASET);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return (await parquetReadObjects({ file: ab })) as unknown as Row[];
}

function bubble(prefix: string, text: string) {
  console.log(`${prefix} ${text}`);
}

async function main() {
  const wanted = process.argv[2];
  const rows = await loadRows();

  const convId = wanted ?? rows[0]?.conversation_id;
  const turns = rows
    .filter((r) => r.conversation_id === convId)
    .sort((a, b) => Number(a.message_index) - Number(b.message_index));

  if (!turns.length) {
    console.error(`Conversa "${convId}" nao encontrada no dataset.`);
    process.exit(1);
  }

  const leadName =
    turns.find((t) => t.sender_role === "lead")?.sender_name ?? "Lead";
  const lead: Lead = makeLead("5511999990000", leadName);

  // Fire-and-forget: as respostas chegam async via /api/v2/messages/send -> ReplyInbox.
  const inbox = new ReplyInbox();
  const receiver = startSendReceiver(RECEIVER_PORT, (msg) => inbox.push(msg));

  console.log("─".repeat(60));
  console.log(`Replay de ${convId} — lead: ${leadName} | chat: ${lead.chatId}`);
  console.log("─".repeat(60));

  for (const t of turns) {
    if (t.sender_role !== "lead") continue; // o agente substitui o vendedor original
    const text =
      t.message_type === "text"
        ? t.message_body
        : `[${t.message_type}] ${t.message_body}`;
    bubble("👤 lead>", text);
    try {
      await deliverToAgent(lead, text);
      const replies = await inbox.drain(); // espera as bolhas async assentarem
      for (const r of replies) {
        if (r.to === lead.chatId) bubble("🤖 agente>", r.text);
        else bubble(`📲 [PUSH → ${r.to}]`, r.text);
      }
    } catch (err) {
      console.error("⚠️  erro:", err instanceof Error ? err.message : err);
    }
  }

  receiver.close();
  console.log("─".repeat(60));
  console.log("Replay concluido. Trace completo em logs/trace.jsonl");
  process.exit(0);
}

void main();
