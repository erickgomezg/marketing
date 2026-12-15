const LOGIN_PATHS = [
  /\/login(?:\/|$)/i,
  /\/accounts\/login(?:\/|$)/i,
  /\/checkpoint(?:\/|$)/i,
  /\/auth(?:\/|$)/i,
];

const LOGIN_TEXT = [
  /log in to continue/i,
  /log in to see more/i,
  /inicia sesi[oó]n para continuar/i,
  /inicia sesi[oó]n para ver/i,
  /sign in to continue/i,
];

export function detectLoginRequired({ url, title = '', html = '' }) {
  let parsed;
  try { parsed = new URL(url); } catch { return false; }

  if (LOGIN_PATHS.some((pattern) => pattern.test(parsed.pathname))) return true;

  const sample = String(title) + '\n' + String(html).slice(0, 100_000);
  if (LOGIN_TEXT.some((pattern) => pattern.test(sample))) return true;

  // A password field inside a login form is a strong access-wall signal.
  return /<form\b[^>]*>[\s\S]{0,12000}<input\b[^>]*type=["']password["']/i.test(sample);
}
