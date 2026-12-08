/**
 * Decodifica entidades HTML/XML comuns (&quot;, &apos;, &#39;, &amp; ...) vindas da Omie/SOAP.
 * Executa duas passadas para cobrir dupla codificacao (ex: &amp;quot;).
 */
export function decodificarEntidadesHtml(texto) {
  if (typeof texto !== 'string' || !texto.includes('&')) return texto;
  const passada = (s) => s
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
  return passada(passada(texto));
}

/**
 * Retorna nova lista de itens com o campo `descricao` decodificado.
 * Itens sem descricao em string permanecem inalterados.
 */
export function sanitizarDescricoesItens(itens) {
  if (!Array.isArray(itens)) return itens;
  return itens.map(item => (
    item && typeof item.descricao === 'string'
      ? { ...item, descricao: decodificarEntidadesHtml(item.descricao) }
      : item
  ));
}
