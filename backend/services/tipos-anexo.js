// Tipos de anexo aceitos nos chamados do portal, decididos pela EXTENSÃO do arquivo.
// O tipo que o navegador informa não é confiável: no Windows ele vem do registro (PDF chega como
// application/octet-stream ou application/x-pdf quando um leitor de PDF bagunçou a associação),
// foto de iPhone chega como image/heic e .log/.xml/.msg nem têm tipo padrão. Por isso a extensão manda;
// o tipo do navegador só vale para arquivo sem extensão conhecida, e mesmo assim só se estiver na lista.

const TIPOS_POR_EXTENSAO = {
  // imagens (prints, fotos de celular)
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif',
  tif: 'image/tiff', tiff: 'image/tiff',
  // documentos
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // texto e dados (XML de NF-e/IDoc, logs, exportações)
  txt: 'text/plain', log: 'text/plain', csv: 'text/csv', md: 'text/markdown',
  json: 'application/json', xml: 'application/xml',
  // e-mail salvo do Outlook
  msg: 'application/vnd.ms-outlook', eml: 'message/rfc822',
  // compactados
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed'
};

const TIPOS_ACEITOS = new Set(Object.values(TIPOS_POR_EXTENSAO));
// Apelidos que alguns navegadores/sistemas mandam para os mesmos tipos
const APELIDOS = {
  'application/x-pdf': 'application/pdf', 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png', 'application/x-zip-compressed': 'application/zip', 'text/xml': 'application/xml',
  'application/x-rar-compressed': 'application/vnd.rar'
};

const LEGENDA_TIPOS = 'imagens (PNG, JPG, HEIC...), PDF, Word, Excel, PowerPoint, TXT, LOG, CSV, XML, JSON, e-mail (MSG/EML) e ZIP/RAR/7Z';

function extensao(nome) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(String(nome || '').trim());
  return m ? m[1].toLowerCase() : '';
}

// Devolve o tipo a gravar, ou null se o arquivo não é aceito
function tipoDoAnexo(nome, mimeNavegador) {
  const ext = extensao(nome);
  if (ext && TIPOS_POR_EXTENSAO[ext]) return TIPOS_POR_EXTENSAO[ext];
  if (ext) return null; // extensão conhecida do sistema, mas fora da lista (ex.: .exe, .bat)
  const mime = String(mimeNavegador || '').toLowerCase().split(';')[0].trim();
  const normal = APELIDOS[mime] || mime;
  return TIPOS_ACEITOS.has(normal) ? normal : null;
}

module.exports = { tipoDoAnexo, extensao, TIPOS_POR_EXTENSAO, LEGENDA_TIPOS };
