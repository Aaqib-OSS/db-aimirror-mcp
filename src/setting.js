// Settings are read once, when the server starts. A value that cannot be read
// stops the server with a message that names the setting, instead of being
// quietly ignored (such as MAX_ROWS=1,000, which would switch the limit off).
const stop = (name, expected, raw) => {
  console.error(`${name} must be ${expected}, but it is set to "${raw}". Fix it and start the server again.`);
  process.exit(1);
};

// A number. Unset or empty means the fallback.
export function numberSetting(name, fallback) {
  const raw = (process.env[name] ?? '').trim();
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) stop(name, `a number, such as ${fallback}`, raw);
  return value;
}

// On or off, in any letter case: true/false, 1/0, yes/no or on/off. Unset or
// empty means false. The 0, no and off forms were always read as false, so
// existing settings like MASK_PII=0 keep working.
const ON = new Set(['true', '1', 'yes', 'on']);
const OFF = new Set(['', 'false', '0', 'no', 'off']);
export function flagSetting(name) {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  if (ON.has(raw)) return true;
  if (OFF.has(raw)) return false;
  stop(name, 'true or false', process.env[name]);
}
