// Aplica el tema guardado antes de pintar la pantalla, para que no parpadee.
try {
  const t = localStorage.getItem('tema');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {}
