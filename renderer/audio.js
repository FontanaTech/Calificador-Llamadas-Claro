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
    const off = new OfflineAudioContext(1, Math.ceil(duracion * TASA), TASA);
    const fuente = off.createBufferSource();
    fuente.buffer = decodificado;
    fuente.connect(off.destination);
    fuente.start();
    const mono = (await off.startRendering()).getChannelData(0);
    const partes = [];
    const paso = TROZO_SEG * TASA;
    for (let i = 0; i < mono.length; i += paso) {
      partes.push({ datos: wav(mono.subarray(i, i + paso)), nombre: `parte${partes.length + 1}.wav`, tipo: 'audio/wav', inicio: i / TASA });
    }
    return { duracion, partes };
  }

  window.prepararAudio = prepararAudio;
}
