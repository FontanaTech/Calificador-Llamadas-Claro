// Botón de tema: sistema → claro → oscuro.
{
  const nombres = { system: 'sistema', light: 'claro', dark: 'oscuro' };
  const orden = ['system', 'light', 'dark'];
  let tema = 'system';
  try { tema = localStorage.getItem('tema') || 'system'; } catch {}
  const btn = document.getElementById('btnTema');
  function aplicar() {
    if (tema === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = tema;
    btn.textContent = `Tema: ${nombres[tema]}`;
    try { localStorage.setItem('tema', tema); } catch {}
    window.api?.tema?.(tema);
  }
  btn.addEventListener('click', () => {
    tema = orden[(orden.indexOf(tema) + 1) % orden.length];
    aplicar();
  });
  aplicar();
}
