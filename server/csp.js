// Política de seguridad de contenido, la misma para la web publicada (como <meta>) y la app
// local (como cabecera). Las claves API viven en el navegador: esto limita a dónde puede
// enviarlas un script que se colara en la página.
export const CONNECT = ['https://api.anthropic.com', 'https://api.openai.com', 'https://openrouter.ai']

export const CSP = [
  "default-src 'self'",
  // Stockfish es WebAssembly: hay que permitir compilarlo, y solo eso.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  // La pieza que se arrastra se coloca con un estilo en línea.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self' ${CONNECT.join(' ')}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')
