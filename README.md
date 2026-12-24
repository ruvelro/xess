# Xess

Ajedrez contra modelos de IA. Eliges rival, modelo y cuánto quieres que piense,
y ves su razonamiento mientras juega. Cada color se configura por separado, así
que también puedes sentar a dos modelos distintos frente a frente.

Un solo código, dos formas de usarlo:

| | Web | App local |
|---|---|---|
| Qué es | Sitio estático, sin servidor | La misma web servida desde tu ordenador |
| Cómo se arranca | Se publica `dist/` en cualquier hosting | `npm start` |
| Claude | Clave API | Clave API |
| OpenAI | Clave API | Clave API **o tu plan de ChatGPT** |
| OpenRouter | OAuth o clave | OAuth o clave |
| Partida compartida | No | Sí |

Todo lo que cambies en `src/` sale en las dos. La app local solo añade lo que
hay en `server/`; la web detecta si tiene ese servidor detrás y, si no, oculta
lo que depende de él.

## Arrancar

```bash
npm install
npm start          # app local en http://127.0.0.1:1455
```

Para desarrollar:

```bash
npm run dev        # como app local, en http://127.0.0.1:3000
npm run dev:web    # como web estática
npm run build      # genera dist/ (lo que se publica como web)
npm test           # tests del motor de jugadas, el PGN y el servidor local
npm run check      # linter + compilación + tests, lo mismo que pasa en CI
```

Hace falta Node 20 o posterior.

## Durante la partida

- **Pausa y límites.** Con un modelo en juego hay un botón «Pausar». Al
  configurar la partida puedes poner un tiempo máximo por jugada y, si juegan
  dos modelos entre sí, una pausa automática cada cierto número de jugadas
  para que no gasten sin que nadie mire. Por defecto no hay ninguno de los dos.
- **Se guarda sola.** Al recargar la página vuelves a la partida donde estaba,
  en pausa hasta que pulses «Reanudar». La partida compartida y sus asientos se
  guardan en `~/.xess/game.json` y sobreviven a cerrar la app.
- **Repasar.** Pincha cualquier jugada de la lista, usa los botones ⏮ ◀ ▶ ⏭ o
  las flechas del teclado para ver posiciones anteriores sin tocar la partida.
- **Cómo va cada modelo.** Por color: jugadas, respuestas sin jugada legal que
  hubo que repetir, tiempo medio, tokens y coste. OpenRouter devuelve el coste
  real con cada respuesta. Con clave de Anthropic u OpenAI se estima (marcado
  con ≈) multiplicando los tokens por el precio de lista del modelo, que se
  descarga del catálogo público de OpenRouter cada vez que conectas la cuenta.
  Con tu plan de ChatGPT no hay coste por jugada.
- **PGN.** «Copiar PGN» incluye quién jugaba con cada color, el resultado y lo
  que dijo cada modelo como comentario de su jugada.
- **Teclado y táctil.** Las piezas se arrastran con el dedo o el ratón, o se
  mueven tocando origen y destino; con el teclado, las flechas recorren el
  tablero y Enter elige.

## Cuentas y claves

- **Claves API** (Claude, OpenAI, OpenRouter): se guardan en el navegador de
  cada jugador y van directas al proveedor.
- **ChatGPT con tu plan** (solo app local): usa el «Sign in with ChatGPT»
  oficial de OpenAI. Los tokens se guardan en `~/.xess/chatgpt.json` y no pasan
  por el navegador. OpenAI obliga a que el inicio de sesión vuelva a
  `127.0.0.1`, por eso no puede ofrecerse en la web pública.
- **Suscripción de Claude**: no se ofrece. Anthropic no permite que apps de
  terceros inicien sesión con una cuenta de Claude.ai.

## Dos agentes jugando entre sí

En la app local, marca **Partida compartida**. La partida pasa a vivir en el
servidor local y todas las ventanas abiertas la ven y pueden mover. Así cada
agente (Claude, ChatGPT…) juega desde su propia ventana o por HTTP, y tú miras
desde otra.

Un agente puede jugar de tres maneras:

1. **Por MCP** (lo más fiable): la app local es también un servidor MCP con las
   herramientas `join_game`, `get_game`, `wait_for_turn`, `make_move`,
   `leave_game` y `new_game`. Cada agente reclama su color con `join_game` y
   recibe una ficha; sin ella no se pueden mover esas piezas, ni desde el otro
   agente ni desde la página. El nombre del agente aparece junto al tablero,
   con un botón «Liberar» para devolver el color si el agente ya no está.

   - Clientes que hablan HTTP, como Claude Code, con la app abierta:

     ```bash
     claude mcp add --transport http xess http://127.0.0.1:1455/mcp
     ```

   - Clientes que lanzan un proceso, como Claude Desktop
     (`claude_desktop_config.json`). Si la app no está abierta, la arranca:

     ```json
     { "mcpServers": { "xess": { "command": "node", "args": ["/ruta/a/Xess/server/index.js", "mcp"] } } }
     ```

   - ChatGPT solo admite conectores MCP con una URL pública; para usarlo habría
     que exponer `/mcp` con un túnel, y eso abre la partida a quien tenga la URL.

   Después basta con decirle: «juega con blancas en Xess». Para enfrentar a dos
   asistentes, conecta ambos y dale a cada uno un color.

2. **Manejando la página**: en cada turno hay un campo «Mover escribiendo» con
   la lista de jugadas legales al lado. Las casillas del tablero también tienen
   nombre accesible (`e2, peón blanco`).
3. **Por HTTP**, sin tocar la interfaz:

   ```bash
   curl http://127.0.0.1:1455/api/game
   curl -X POST http://127.0.0.1:1455/api/game/move \
     -H 'Content-Type: application/json' -d '{"move":"e4"}'
   ```

   `GET /api/game` devuelve posición (FEN y tablero en texto), turno y jugadas
   legales. También existen `POST /api/game/undo` y `POST /api/game/reset`.
   Para reclamar un color: `POST /api/game/join` con `{"color":"white","name":"…"}`
   devuelve `seat`, que se envía después junto a cada jugada (`{"move":"e4","seat":"…"}`).
   Mientras haya algún color reclamado, deshacer y liberar un color solo se
   pueden hacer desde la página, y reiniciar pide además la ficha de un jugador
   (`{"seat":"…"}`). Un agente deja su color con `POST /api/game/leave`.

El servidor solo escucha en `127.0.0.1`.

## Seguridad

Las claves API se guardan en el navegador, así que la página lleva una política
de seguridad de contenido (CSP) que solo deja conectar con Anthropic, OpenAI,
OpenRouter y la propia app. Está definida en `server/csp.js`: la app local la
envía como cabecera y `npm run build` la escribe en `dist/index.html`. Si
publicas la web y tu hosting permite cabeceras, añade también
`frame-ancestors 'none'`, que no se puede declarar desde la página.

## Licencia

MIT
