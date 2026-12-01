import type { DeliveryScenario } from '../types/voice.ts';

export const DELIVERY_CALL_SCENARIOS: DeliveryScenario[] = [
  {
    id: 'pedido_demorado',
    title: 'Pedido Demorado (+45 min)',
    categoryLabel: 'Demora de Cocina / Retención',
    description:
      'Cliente llama molesto porque su pedido lleva más de 45 minutos en preparación y quiere saber si llega o cancelar.',
    recommendedEmotion: 'empatica',
    recommendedMood: 'paciente',
    order: {
      orderCode: 'DLV-4829',
      customerName: 'Martín Herrera',
      merchantName: 'Parrilla Don Julio Express',
      itemsSummary: '2x Milanesa napolitana con fritas + 1x Gaseosa 1.5L',
      deliveryAddress: 'Av. Santa Fe 3420, Piso 4 B (Palermo)',
      courierName: 'Lucas R. (Moto)',
      orderTotalArs: 28400,
      paymentMethod: 'Mercado Pago (Aprobado)',
      statusLabel: 'En retiro en local',
      delayMinutes: 48,
    },
    operatorOpening:
      'Hola Martín, gracias por comunicarte con Soporte de Delivery. Soy tu operadora asignada. Ya estoy viendo tu pedido DLV-4829 de Parrilla Don Julio Express, ¿me confirmás si llamás por la demora en la entrega?',
    customerPrompts: [
      {
        id: 'p1',
        label: 'Reclamo fuerte por demora',
        intent: 'reclamo_tiempo',
        text: 'Sí, hace casi 50 minutos que pedí y en la app sigue diciendo preparando. Necesito saber si viene o lo cancelo.',
      },
      {
        id: 'p2',
        label: 'Exigir compensación o cancelar',
        intent: 'pedir_cancelacion',
        text: 'Es muchísimo tiempo de espera para un martes a la noche. Si no sale ya mismo prefiero que me devuelvan la plata.',
      },
      {
        id: 'p3',
        label: 'Aceptar solución con cupón',
        intent: 'aceptar_solucion',
        text: 'Bueno, si el repartidor ya está saliendo y me aplican el cupón por la demora lo espero, pero avísenle que toque el 4B.',
      },
    ],
  },
  {
    id: 'producto_faltante',
    title: 'Producto Faltante o Erróneo',
    categoryLabel: 'Post-entrega / Reintegro',
    description:
      'El pedido acaba de llegar pero falta una bebida y una guarnición. La operadora debe contener, validar y resolver con reintegro o reenvío.',
    recommendedEmotion: 'comprensiva',
    recommendedMood: 'cercano',
    order: {
      orderCode: 'DLV-5104',
      customerName: 'Carla Benítez',
      merchantName: 'Burger Barrio Norte',
      itemsSummary: '2x Combo Doble Cheddar + 1x Aros de Cebolla + 2x Agua sin gas',
      deliveryAddress: 'Mitre 1450 (Posadas / Centro)',
      courierName: 'Diego M. (Bici)',
      orderTotalArs: 21900,
      paymentMethod: 'Tarjeta Débito Visa',
      statusLabel: 'Entregado hace 6 min',
      delayMinutes: 0,
    },
    operatorOpening:
      'Hola Carla, buenas noches. Hablás con Atención al Cliente de Delivery. Veo que tu pedido DLV-5104 de Burger Barrio Norte figura recién entregado, ¿tuviste algún inconveniente con lo que recibiste?',
    customerPrompts: [
      {
        id: 'f1',
        label: 'Reportar faltantes del combo',
        intent: 'faltante_item',
        text: 'Sí, me entregaron las dos hamburguesas pero faltan los aros de cebolla y las dos botellas de agua.',
      },
      {
        id: 'f2',
        label: 'Pedir reenvío urgente o devolución',
        intent: 'pedir_cancelacion',
        text: 'La verdad pagué el combo completo y me quedé sin bebida. ¿Me lo mandan ahora o me devuelven esa parte?',
      },
      {
        id: 'f3',
        label: 'Confirmar acreditación',
        intent: 'aceptar_solucion',
        text: 'Dale, prefiero el reintegro inmediato a la tarjeta si ya queda acreditado en el momento.',
      },
    ],
  },
  {
    id: 'cambio_direccion',
    title: 'Cambio de Dirección en Curso',
    categoryLabel: 'Logística en Ruta',
    description:
      'El cliente puso la dirección laboral en lugar de su casa y el repartidor ya está en camino.',
    recommendedEmotion: 'alegre',
    recommendedMood: 'profesional',
    order: {
      orderCode: 'DLV-6390',
      customerName: 'Santiago López',
      merchantName: 'Sushi Club Litoral',
      itemsSummary: '1x Combinado 30 piezas + 2x Salsa soja extra',
      deliveryAddress: 'Bv. Oroño 890 (Rosario)',
      courierName: 'Matías F. (Moto)',
      orderTotalArs: 34500,
      paymentMethod: 'Efectivo contra entrega',
      statusLabel: 'Repartidor en camino (800 m)',
      delayMinutes: 5,
    },
    operatorOpening:
      'Hola Santiago, gracias por llamar a Soporte de Delivery. Tengo en pantalla tu pedido DLV-6390 de Sushi Club Litoral que ya salió con Matías hacia Bulevar Oroño 890, ¿en qué te puedo ayudar?',
    customerPrompts: [
      {
        id: 'd1',
        label: 'Pedir cambio de domicilio',
        intent: 'cambio_domicilio',
        text: 'Me equivoqué y dejé la dirección del trabajo. Estoy en Córdoba 1240, a unas 5 cuadras de ahí, ¿lo pueden desviar?',
      },
      {
        id: 'd2',
        label: 'Consultar costo extra por desvío',
        intent: 'reclamo_tiempo',
        text: '¿Tiene algún recargo por esas cuadras de diferencia? Pago en efectivo con un billete grande.',
      },
      {
        id: 'd3',
        label: 'Confirmar puerta y vuelto',
        intent: 'aceptar_solucion',
        text: 'Perfecto, decile al repartidor que estoy en planta baja con reja negra y necesito cambio de 40 mil.',
      },
    ],
  },
  {
    id: 'pago_rechazado',
    title: 'Falla de Cobro / Doble Débito',
    categoryLabel: 'Pagos & Facturación',
    description:
      'Al cliente se le debitó el saldo pero el pedido quedó pendiente de confirmación en el comercio.',
    recommendedEmotion: 'calma',
    recommendedMood: 'equilibrado',
    order: {
      orderCode: 'DLV-7742',
      customerName: 'Luciana Méndez',
      merchantName: 'Farmacia Salud 24hs',
      itemsSummary: '1x Ibuprofeno 600mg + 1x Termómetro digital',
      deliveryAddress: 'Av. Colón 2180 (Córdoba)',
      courierName: 'Pendiente de asignación',
      orderTotalArs: 16800,
      paymentMethod: 'Mercado Pago (En validación)',
      statusLabel: 'Retenido por pasarela',
      delayMinutes: 12,
    },
    operatorOpening:
      'Hola Luciana, buenas tardes. Te atiende Soporte de Delivery. Revisé tu pedido DLV-7742 en Farmacia Salud 24hs y veo una alerta de validación en el pago, ¿te figura descontado en tu billetera?',
    customerPrompts: [
      {
        id: 'm1',
        label: 'Reclamar débito duplicado',
        intent: 'pago_error',
        text: 'Sí, me aparece el débito hecho dos veces en la tarjeta pero el pedido dice pago pendiente y es un remedio urgente.',
      },
      {
        id: 'm2',
        label: 'Pedir prioridad de envío',
        intent: 'reclamo_tiempo',
        text: 'Por favor liberen el pedido al local porque lo necesito ya y después revisamos el segundo cargo.',
      },
      {
        id: 'm3',
        label: 'Aceptar comprobante',
        intent: 'aceptar_solucion',
        text: 'Buenísimo, mandame el número de gestión de reversa al mail así me quedo tranquila.',
      },
    ],
  },
  {
    id: 'repartidor_en_puerta',
    title: 'Repartidor en Puerta sin Respuesta',
    categoryLabel: 'Última Milla / Tiempo Real',
    description:
      'La operadora contacta/recibe al cliente porque el repartidor está afuera, el timbre no anda y faltan 3 minutos antes de liberar el viaje.',
    recommendedEmotion: 'firme',
    recommendedMood: 'urgente',
    order: {
      orderCode: 'DLV-8195',
      customerName: 'Federico Quiroga',
      merchantName: 'Heladería Cremolatti',
      itemsSummary: '1x Kilo Helado Artesanal (Dulce de leche, Sambayón, Chocolate)',
      deliveryAddress: 'Av. San Martín 1120, Depto 2 (Mendoza)',
      courierName: 'Nicolás P. (Moto)',
      orderTotalArs: 19200,
      paymentMethod: 'Tarjeta Crédito',
      statusLabel: 'Repartidor esperando en puerta',
      delayMinutes: 4,
    },
    operatorOpening:
      'Hola Federico, te llamamos de urgencia desde Delivery por tu pedido DLV-8195 de Heladería Cremolatti. El repartidor Nicolás está en la puerta de Avenida San Martín 1120 y no responde el portero, ¿podés bajar o abrirle?',
    customerPrompts: [
      {
        id: 'r1',
        label: 'Avisar que el timbre no anda',
        intent: 'cambio_domicilio',
        text: 'Uh, perdón, no anda el timbre del 2. Decile que golpee el vidrio del hall o que me llame al celular que ya bajo.',
      },
      {
        id: 'r2',
        label: 'Pedir que espere 2 minutos',
        intent: 'reclamo_tiempo',
        text: 'Estoy bajando por la escalera, decile que aguante dos minutos por favor que no se vaya.',
      },
      {
        id: 'r3',
        label: 'Confirmar entrega recibida',
        intent: 'aceptar_solucion',
        text: 'Listo, ya lo tengo en la mano. Muchas gracias por llamar antes de que se vaya.',
      },
    ],
  },
];
