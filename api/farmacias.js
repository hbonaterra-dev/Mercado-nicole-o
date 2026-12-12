const SOURCES = {
  elNorte: 'https://diarioelnorte.com.ar',
  opinando: 'https://www.opinandosannicolas.ar',
  directory: 'https://farmaciasdeturnosn.com/'
};

function localDateParts() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return {
    day: Number(values.day),
    month: values.month.toLocaleLowerCase('es-AR'),
    year: Number(values.year),
    weekday: values.weekday.toLocaleLowerCase('es-AR'),
    label: new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit', month: 'long', year: 'numeric'
    }).format(now)
  };
}

function cleanText(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&aacute;/gi, 'á').replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í').replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú').replace(/&ntilde;/gi, 'ñ')
    .replace(/&#8211;|&ndash;/gi, '–').replace(/&#8212;|&mdash;/gi, '—')
    .replace(/&#0*39;|&apos;|&#8217;/gi, "'")
    .replace(/&quot;|&#0*34;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\r/g, '\n')
    .split('\n').map(s => s.replace(/^[•*·-]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function normalize(value) {
  let result = String(value || '').toLocaleLowerCase('es-AR')
    .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  return result.replace(/\\b(?:pza|plaza)\\s+sarmiento\\b/g, 'sarmiento');
}

function extractGroup(lines) {
  for (const line of lines) {
    const match = line.match(/\b(?:turno|grupo)\s+([a-l])\b/i);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

function parsePharmacies(lines, group) {
  const start = lines.findIndex(line => new RegExp('\\b(?:turno|grupo)\\s+' + group + '\\b', 'i').test(line));
  if (start < 0) return [];
  const section = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/\b(?:turno|grupo)\s+[a-l]\b/i.test(lines[i])) break;
    if (/^(compartir|comentarios|noticias relacionadas|también puede interesarte)/i.test(lines[i])) break;
    section.push(lines[i]);
  }

  const entries = [];
  let pendingName = '';
  for (const line of section) {
    const dash = line.match(/^(.{2,45}?)\s+[–—-]\s+(.{3,90})$/);
    if (dash) {
      entries.push({ name: dash[1].trim(), address: dash[2].trim() });
      pendingName = '';
      continue;
    }
    const upperName = /^[A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ .'-]{1,35}$/.test(line);
    if (upperName && !/^(TURNO|GRUPO|FARMACIAS|SAN NICOLAS)$/.test(line)) {
      pendingName = line.trim();
      continue;
    }
    if (pendingName && /\d|\b(y|esquina|esq\.)\b/i.test(line)) {
      entries.push({ name: pendingName, address: line.trim() });
      pendingName = '';
    }
  }
  return entries.slice(0, 10);
}

async function getPage(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; MercadoNicoleno/1.0; +https://mercado-nicole-o.vercel.app)' },
    signal: AbortSignal.timeout(9000)
  });
  if (!response.ok) throw new Error('Fuente no disponible');
  return response.text();
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ verified: false, error: 'Método no permitido' }));
  }

  const date = localDateParts();
  const monthNumber = String(new Date().toLocaleString('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires', month: '2-digit'
  })).padStart(2, '0');
  const slugDate = date.day + '-de-' + date.month + '-de-' + date.year;
  const elNorteUrl = SOURCES.elNorte + '/farmacias-de-turno-en-san-nicolas-' +
    date.weekday + '-' + slugDate + '/';
  const opinandoUrl = SOURCES.opinando + '/' + date.year + '/' + monthNumber +
    '/farmacias-de-turno-en-san-nicolas-' + slugDate + '/';

  try {
    const [northHtml, opinionHtml, directoryHtml] = await Promise.all([
      getPage(elNorteUrl), getPage(opinandoUrl), getPage(SOURCES.directory)
    ]);
    const northLines = cleanText(northHtml);
    const opinionLines = cleanText(opinionHtml);
    const directoryText = normalize(cleanText(directoryHtml).join(' '));
    const northGroup = extractGroup(northLines);
    const opinionGroup = extractGroup(opinionLines);
    if (!northGroup || northGroup !== opinionGroup) {
      throw new Error('Las fuentes no coinciden en el grupo de turno');
    }

    const northList = parsePharmacies(northLines, northGroup);
    const opinionList = parsePharmacies(opinionLines, opinionGroup);
    if (northList.length < 4 || opinionList.length < 4) {
      throw new Error('No se pudo leer la lista completa de ambas fuentes');
    }

    const opinionByName = new Map(opinionList.map(item => [normalize(item.name), item]));
    const matches = northList.filter(item => {
      const other = opinionByName.get(normalize(item.name));
      // Los dos medios deben identificar la misma farmacia. Se toleran diferencias
      // editoriales menores en los domicilios; la dirección mostrada será la de El Norte.
      return Boolean(other);
    });
    if (matches.length < 4 || matches.length !== northList.length ||
        matches.length !== opinionList.length ||
        opinionList.some(item => !matches.some(match => normalize(match.name) === normalize(item.name)))) {
      throw new Error('Las fuentes no coinciden en el listado de farmacias');
    }

    if (!matches.every(item => directoryText.includes(normalize(item.name)))) {
      throw new Error('El directorio de referencia no confirma los nombres del grupo');
    }

    const pharmacies = matches.map(item => ({
      name: item.name.replace(/\s+/g, ' ').trim(),
      address: item.address.replace(/\s+/g, ' ').trim()
    }));
    const updatedAt = new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      dateStyle: 'short', timeStyle: 'short'
    }).format(new Date());

    return res.end(JSON.stringify({
      verified: true, city: 'San Nicolás de los Arroyos',
      date: date.label, group: northGroup, updatedAt, pharmacies,
      sources: ['Diario El Norte', 'Opinando San Nicolás', 'Directorio Farmacias de Turno San Nicolás']
    }));
  } catch (error) {
    res.statusCode = 503;
    return res.end(JSON.stringify({
      verified: false,
      date: date.label,
      message: 'No pudimos verificar la lista de hoy con dos fuentes locales. Para evitar mostrar datos viejos o incorrectos, no publicamos el listado en este momento.'
    }));
  }
};
