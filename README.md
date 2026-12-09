# Vacaciones

Aplicación personal para planificar vacaciones con los festivos de Madrid capital, el calendario escolar de la Comunidad de Madrid y las semanas sin niños. Se instala en el móvil como una app y funciona también en el ordenador.

## Cómo está montada

| Pieza | Dónde vive | Qué contiene |
|---|---|---|
| La app | Este repositorio (público), publicado con GitHub Pages | Código y calendario oficial. Ningún dato personal |
| Tus datos | Repositorio privado `vacaciones-datos`, archivo `datos.json` | Días de vacaciones, estados, notas, semanas sin niños y cupos |
| La llave | Cada dispositivo, por separado | Token de GitHub limitado al repositorio privado |

Cada cambio que haces en la app queda registrado en el historial del repositorio privado. Si te equivocas, se puede recuperar cualquier versión anterior.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Estructura de la pantalla |
| `styles.css` | Aspecto en ordenador y en móvil |
| `app.js` | Lógica: bolsas, semanas sin niños, puentes, sincronización |
| `calendario-oficial.json` | Festivos y calendario escolar. Lo actualiza Claude |
| `manifest.webmanifest`, `sw.js`, `icons/` | Instalación como app y uso sin conexión |

## Reglas que aplica

- **Bolsa ordinaria (STD):** 23 días laborables por año natural. Hay que pedirlos antes del 31 de diciembre. La app avisa de los que quedan sin asignar.
- **Bolsa de Navidad (Special):** 3 días laborables entre el 20 de diciembre y el 7 de enero. Los de enero cuentan para el año anterior. Si marcas uno mientras quedan ordinarios sin asignar, avisa (sin bloquear) de la norma de RR. HH.
- **Solo cuentan los laborables:** de lunes a viernes que no sean festivos en Madrid capital.
- **Estados:** planificado (sin pedir), pedido (pendiente) y aprobado. Un día ya pasado cuenta como disfrutado.
- **Niños (amarillo = sin niños):** se decide día a día con esta prioridad: día cambiado a mano, semana cambiada a mano, regla de vacaciones escolares (Navidad, Semana Santa o verano por mitades, según años pares o impares), cambio de alternancia desde una fecha y, por último, la alternancia estándar. Se cambia tocando un día → «Niños…».
- **Días a cubrir:** días sin cole, con niños y en los que trabajas. Se marcan en naranja y se cuentan por mes.
- **Resumen anual, deshacer (Ctrl+Z) y lista de solicitudes por pedir en el portal.**

## Actualizar festivos

Pídeselo a Claude, por ejemplo: «carga los festivos de Madrid de 2028 y el calendario escolar 2027-2028». Buscará las fuentes oficiales (BOE, BOCM, Ayuntamiento), te enseñará las fechas para que las revises y actualizará `calendario-oficial.json`. GitHub Pages publica el cambio en uno o dos minutos.

## Instalar en el móvil

- **iPhone:** abre la dirección en Safari → Compartir → Añadir a pantalla de inicio.
- **Android:** abre la dirección en Chrome → menú → Instalar aplicación.

La primera vez, en **Ajustes**, escribe tu usuario de GitHub, el repositorio `vacaciones-datos` y el token.

## App Niñeras

En `ninheras/` (dirección `…/vacaciones/ninheras/`) está la app de las cuentas de las niñeras, que se instala aparte con su propio icono. Usa la misma conexión con GitHub y comparte con Vacaciones los niños (`datos.json`), los festivos y el cole (`calendario-oficial.json`). Sus datos propios están en `ninheras.json` del repositorio privado.
