# Calificador de Llamadas Claro

Hay un instalador por empresa, con su nombre, ícono, logo y colores: **Elite BPO** y **Contact Finanzas**. Por dentro es el mismo programa, así que toda corrección llega a ambos. Modo claro, oscuro o el del sistema (botón "Tema" arriba).

Las marcas están en `marcas/<id>/` (`marca.json` con nombre y colores, `logo-barra.png`, `icono.png`). Para agregar otra empresa, copie una carpeta, cambie esos archivos (un `appId` y `productName` nuevos) y agréguela en `.github/workflows/release.yml`.

Programa de escritorio para Windows que califica las llamadas de cobranza de la campaña Claro contra la rúbrica de **12 infaltables**.

1. Se descargan las grabaciones desde Control Next.
2. Se arrastran al programa: cada una se transcribe con **Groq (Whisper large-v3)** y se califica con un modelo de lenguaje de Groq.
3. El programa muestra **Apta / No apta**, una **lista numerada de faltas** con su minuto (respuesta tardía al saludo, falta de fluidez, información de la rúbrica que no se brindó), cuántos infaltables cumplió, **cuáles faltaron** y la frase exacta de la llamada que respalda cada punto (con su minuto).
4. Un **reproductor fijo** arriba del resultado permite escuchar toda la llamada (pausa, ±5 s, velocidad 1x a 2x) y tiene una marca roja por cada falta: al hacer clic en la marca o en cualquier minuto del reporte, salta a ese momento.
5. Si la calificación automática se equivoca en un punto, el supervisor pulsa **Corregir** en ese infaltable, escribe el motivo y el resultado se recalcula; queda marcado como corrección manual en la pantalla, el PDF y el Excel.
6. El reporte se descarga en **PDF** o **Excel** en la carpeta configurada. Con varias llamadas, "Excel de todas" genera un consolidado.

## Instalar

Descargue desde [Releases](../../releases/latest) el instalador de su empresa: `Calificador-Elite-BPO-Setup-x.y.z.exe` o `Calificador-Contact-Finanzas-Setup-x.y.z.exe` y ejecútelo. Windows puede mostrar "Windows protegió su PC" porque el instalador no tiene firma digital: pulse **Más información → Ejecutar de todas formas**.

La primera vez el programa pide:
- **Nombre del supervisor** (aparece en los reportes).
- **Clave de Groq**: se crea gratis en <https://console.groq.com/keys>. Se guarda cifrada con el usuario de Windows de ese equipo y nunca se sube a GitHub.
- **Carpeta de reportes**: por defecto `Documentos\Calificaciones Claro`. Se puede cambiar cuando se quiera.
- **Mínimo para ser apta** (por defecto 12 de 12: calidad exige todos los infaltables), **segundos para responder al "Aló"** (por defecto 4) y **pausa máxima durante la llamada** (por defecto 5).

Cada persona instala el programa en su equipo y tiene su propia configuración.

## Rúbrica

Definida en [`src/rubrica.js`](src/rubrica.js). Todos los puntos pesan igual y, según calidad, la llamada es apta solo si cumple los 12.

| # | Infaltable | Cómo se evalúa |
|---|---|---|
| 1 | Contestar rápidamente | Automático: el asesor debe hablar máximo 4 s después del saludo del cliente ("Aló"); en el resto de la llamada no debe haber pausas de más de 5 s antes de responder al cliente (ambos configurables) |
| 2 | Saludo | Modelo de lenguaje |
| 3 | Identificación (asesor y casa de cobro) | Modelo de lenguaje |
| 4 | Política de calidad (grabación de la llamada) | Modelo de lenguaje |
| 5 | Producto a cobrar (Hogar, Móvil, Equipos) | Modelo de lenguaje |
| 6 | Referencia de pago y valor a pagar | Modelo de lenguaje |
| 7 | Recordar la fecha de pago | Modelo de lenguaje |
| 8 | Preguntar por qué medio realiza sus pagos | Modelo de lenguaje |
| 9 | Medios de pago: autogestión | Modelo de lenguaje |
| 10 | Dudas o inquietudes | Modelo de lenguaje |
| 11 | Resumen de lo acordado | Modelo de lenguaje |
| 12 | Despedida | Modelo de lenguaje |

## Actualizaciones

El programa revisa GitHub Releases al abrir y cada 4 horas. Si hay una versión nueva, la descarga sola y la instala al cerrar (o con el botón "Reiniciar ahora").

Para publicar una versión nueva:

1. Suba el número de `version` en `package.json` (por ejemplo de 0.1.0 a 0.1.1).
2. Suba ese cambio a la rama `main`.

GitHub Actions construye el instalador y lo publica en Releases como `v0.1.1`. Si la versión ya existe, no hace nada.

## Desarrollo

```bash
npm install
npm start      # abre el programa
npm test       # pruebas
npm run dist           # instalador de Elite BPO en dist/elite
npm run dist:contact   # instalador de Contact Finanzas en dist/contact
```

Estructura:
- `src/main.js`: ventana, configuración, análisis, reportes y actualizaciones.
- `src/groq.js`: transcripción y calificación con la API de Groq.
- `src/calificacion.js`: arma el resultado final (puntaje, apta, faltantes).
- `src/reportes.js`: PDF y Excel.
- `renderer/`: la pantalla. `audio.js` convierte el audio a WAV mono 16 kHz y lo parte en trozos de 10 minutos para respetar el límite de 25 MB de Groq.

## Límites del plan gratuito de Groq

Consulte los límites vigentes en <https://console.groq.com/settings/limits>. La transcripción permite varias horas de audio al día; la calificación consume tokens del modelo de lenguaje (por defecto `openai/gpt-oss-120b`, configurable en Configuración → Avanzado).
