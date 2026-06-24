/**
 * Deteccao de mensagens de midia (R8).
 *
 * O dataset traz mensagens cujo corpo e um MARCADOR, sem transcricao:
 * `[documento] CNH_frente.pdf`, `[audio] mensagem de voz (18s)`, `[image] foto.jpg`.
 * O emulador (replay.ts) tambem monta nao-texto como `[<tipo>] <corpo>`.
 *
 * Nao processamos midia: degradamos com elegancia. Detectamos o marcador no ingresso (R8.1),
 * nunca inventamos o conteudo (R8.2), e a midia jamais avanca o perfil ou trip o gate (R8.4).
 */

const MEDIA_RE =
  /^\s*\[(image|imagem|audio|áudio|voice|document|documento|video|vídeo|sticker|figurinha|file|arquivo|location|localização|contact|contato)\b/i;

export function isMediaMarker(text: string | undefined | null): boolean {
  if (!text) return false;
  return MEDIA_RE.test(text);
}

// O pedido de texto ao lead NAO e mais uma string em codigo (hard rule): o codigo seta
// situacao=pedir_texto e a VOZ (speak) escreve a mensagem. Vide conversation/orchestrator.
