// Prepara el audio para Groq: lo convierte a WAV mono de 16 kHz (más liviano) y lo parte en trozos de 10 minutos.
// Si el formato no se puede decodificar en el equipo, se envía el archivo original tal cual.
{
  const TASA = 16000;
  const TROZO_SEG = 600;
  const MAX_ORIGINAL = 24 * 1024 * 1024;

  function wav(muestras) {
    const buf = new ArrayBuffer(44 + muestras.length * 2);
    const v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + muestras.length * 2, true); txt(8, 'WAVE');
    txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, TASA, true); v.setUint32(28, TASA * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    txt(36, 'data'); v.setUint32(40, muestras.length * 2, true);
    for (let i = 0; i < muestras.length; i++) {
      const s = Math.max(-1, Math.min(1, muestras[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }

  // true si los dos canales tienen voz y son distintos (no es el mismo sonido copiado en ambos lados).
  function canalesSeparados(buf) {
    if (buf.numberOfChannels !== 2) return false;
    const a = buf.getChannelData(0), b = buf.getChannelData(1);
    const paso = Math.max(1, Math.floor(a.length / 400000));
    let sa = 0, sb = 0, sab = 0, n = 0;
    for (let i = 0; i < a.length; i += paso) { sa += a[i] * a[i]; sb += b[i] * b[i]; sab += a[i] * b[i]; n++; }
    const ra = Math.sqrt(sa / n), rb = Math.sqrt(sb / n);
    if (ra < 0.003 || rb < 0.003) return false;
    return Math.abs(sab / Math.sqrt(sa * sb)) < 0.5;
  }

  async function aMono16k(buf, canal) {
    let fuenteBuf = buf;
    if (canal != null) {
      fuenteBuf = new AudioBuffer({ length: buf.length, numberOfChannels: 1, sampleRate: buf.sampleRate });
      fuenteBuf.copyToChannel(buf.getChannelData(canal), 0);
    }
    const off = new OfflineAudioContext(1, Math.ceil(buf.duration * TASA), TASA);
    const fuente = off.createBufferSource();
    fuente.buffer = fuenteBuf;
    fuente.connect(off.destination);
    fuente.start();
    return (await off.startRendering()).getChannelData(0);
  }

  // Detecta en qué momentos hay voz en un canal (tramos de 20 ms con energía sobre el ruido de fondo).
  // Sirve para medir los tiempos de respuesta con el audio real y no con los tiempos aproximados de Whisper.
  function tramosDeVoz(mono) {
    const marco = TASA * 0.02;
    const rms = [];
    for (let i = 0; i + marco <= mono.length; i += marco) {
      let s = 0;
      for (let j = i; j < i + marco; j++) s += mono[j] * mono[j];
      rms.push(Math.sqrt(s / marco));
    }
    if (!rms.length) return [];
    const orden = [...rms].sort((a, b) => a - b);
    const pct = p => orden[Math.min(orden.length - 1, Math.floor(p * orden.length))];
    const umbral = Math.max(pct(0.1) * 6, pct(0.9) * 0.1, 0.002);
    const tramos = [];
    let ini = null;
    rms.forEach((r, i) => {
      const t = i * 0.02;
      if (r > umbral && ini == null) ini = t;
      if (r <= umbral && ini != null) { tramos.push([ini, t]); ini = null; }
    });
    if (ini != null) tramos.push([ini, rms.length * 0.02]);
    const unidos = [];
    for (const [a, b] of tramos) {
      if (unidos.length && a - unidos.at(-1)[1] < 0.3) unidos.at(-1)[1] = b;
      else unidos.push([a, b]);
    }
    // Un tono (timbre, pitido de conexión) tiene volumen casi constante; la voz sube y baja. Los tonos no cuentan como voz.
    const esTono = ([a, b]) => {
      const v = rms.slice(Math.round(a / 0.02), Math.round(b / 0.02));
      if (b - a < 0.3 || v.length < 5) return false;
      const m = v.reduce((x, y) => x + y, 0) / v.length;
      const d = Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / v.length);
      return d / m < 0.25;
    };
    return unidos
      .filter(t => t[1] - t[0] >= 0.1 && !esTono(t))
      .map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);
  }

  async function prepararAudio(archivo) {
    const original = await archivo.arrayBuffer();
    let decodificado;
    try {
      const ctx = new AudioContext();
      decodificado = await ctx.decodeAudioData(original.slice(0));
      ctx.close();
    } catch {
      if (original.byteLength > MAX_ORIGINAL)
        throw new Error('No se pudo leer este formato de audio y el archivo pesa más de 24 MB. Conviértalo a MP3 o WAV.');
      return { duracion: null, partes: [{ datos: original, nombre: archivo.name, tipo: archivo.type || 'audio/wav', inicio: 0 }] };
    }
    const duracion = decodificado.duration;
    // Las grabaciones de la plataforma suelen venir en estéreo con el asesor en un canal y el cliente en el otro.
    // En ese caso se transcribe cada canal por separado: así se sabe quién habla y los tiempos de respuesta son exactos.
    const canales = canalesSeparados(decodificado) ? [0, 1] : [null];
    const partes = [];
    const voz = [];
    for (const canal of canales) {
      const mono = await aMono16k(decodificado, canal);
      if (canal != null) voz[canal] = tramosDeVoz(mono);
      const paso = TROZO_SEG * TASA;
      for (let i = 0; i < mono.length; i += paso) {
        partes.push({
          datos: wav(mono.subarray(i, i + paso)),
          nombre: `${canal == null ? 'mezcla' : 'canal' + (canal + 1)}-parte${Math.floor(i / paso) + 1}.wav`,
          tipo: 'audio/wav',
          inicio: i / TASA,
          canal
        });
      }
    }
    return { duracion, partes, voz: canales[0] == null ? null : voz };
  }

  window.prepararAudio = prepararAudio;
}
