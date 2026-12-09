// Rúbrica de infaltables de la llamada Claro (cobranza).
// Para cambiar un criterio, edite su texto aquí: la evaluación y los reportes se generan desde esta lista.

const CRITERIOS = [
  {
    id: 'contestar_rapido',
    nombre: 'Contestar rápidamente',
    descripcion:
      'Después del saludo del cliente ("Aló") el asesor habla en máximo 4 segundos, y el resto de la llamada es fluida, sin pausas largas antes de responder al cliente.',
    automatico: true
  },
  {
    id: 'saludo',
    nombre: 'Saludo',
    descripcion: 'El asesor saluda de forma cordial (buenos días/tardes/noches, saludo al cliente por su nombre si lo conoce).'
  },
  {
    id: 'identificacion',
    nombre: 'Identificación (asesor y casa de cobro)',
    descripcion:
      'El asesor dice su nombre Y el nombre de la casa de cobro o empresa desde la que llama en representación de Claro. Si solo dice uno de los dos, no cumple.'
  },
  {
    id: 'politica_calidad',
    nombre: 'Política de calidad (grabación de la llamada)',
    descripcion: 'El asesor informa que la llamada está siendo grabada o monitoreada por calidad.'
  },
  {
    id: 'producto',
    nombre: 'Producto a cobrar (Hogar, Móvil, Equipos)',
    descripcion:
      'El asesor indica qué producto o servicio de Claro tiene la obligación pendiente: Hogar, Móvil o Equipos (por ejemplo "servicio hogar", "plan móvil", "factura del hogar", "equipo").'
  },
  {
    id: 'referencia_valor',
    nombre: 'Referencia de pago y valor a pagar',
    descripcion: 'El asesor informa el valor a pagar y la referencia de pago (número de cuenta, referencia o factura).'
  },
  {
    id: 'fecha_pago',
    nombre: 'Recordar la fecha de pago',
    descripcion: 'El asesor recuerda o acuerda una fecha concreta de pago.'
  },
  {
    id: 'pregunta_medio',
    nombre: 'Preguntar: ¿Por qué medio realiza sus pagos?',
    descripcion: 'El asesor pregunta al cliente por cuál medio o canal suele realizar o realizará el pago.'
  },
  {
    id: 'autogestion',
    nombre: 'Medios de pago: autogestión',
    descripcion:
      'El asesor ofrece o explica los medios de pago de autogestión (app Mi Claro, página web, PSE, corresponsales, puntos de pago, etc.).'
  },
  {
    id: 'dudas',
    nombre: 'Dudas o inquietudes',
    descripcion: 'El asesor pregunta si el cliente tiene dudas o inquietudes adicionales.'
  },
  {
    id: 'resumen',
    nombre: 'Resumen de lo acordado',
    descripcion:
      'El asesor confirma o repite lo acordado: por ejemplo la fecha del compromiso de pago, el valor, la referencia de pago o las fechas de corte. Puede hacerlo en cualquier momento después de llegar al acuerdo; no tiene que ser justo antes de la despedida. CUMPLE si, después de que el cliente acepta pagar, el asesor vuelve a mencionar la referencia de pago o el valor, o confirma la fecha del pago.'
  },
  {
    id: 'despedida',
    nombre: 'Despedida',
    descripcion: 'El asesor se despide de forma cordial y cierra la llamada.'
  }
];

const UMBRAL_APTA_DEFECTO = 12; // calidad: la llamada debe cumplir todos los infaltables
const SEGUNDOS_RESPUESTA_DEFECTO = 4; // tras el saludo del cliente
const PAUSA_MAXIMA_DEFECTO = 5; // resto de la llamada

module.exports = { CRITERIOS, UMBRAL_APTA_DEFECTO, SEGUNDOS_RESPUESTA_DEFECTO, PAUSA_MAXIMA_DEFECTO };
